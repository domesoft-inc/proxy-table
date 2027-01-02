// Tic-tac-toe: against the computer, two on this screen, or a friend through the game server.
import './casino.css';
import { knownName, type Machine } from './machine.js';
import { NOUGHTS_PAYS, type NoughtsFoe, blankNoughts, botMove, outcome, play, toMove, versionProtocol, winningLine, type Mark, type Noughts, type NoughtsServerMsg } from '@proxytable/shared';
import { findServer } from '../net/serverAddress.js';
import { act, myPlayerId } from '../progress/profile.js';
import { button, make } from '../progress/ui.js';
import { chalk, draws, jingle, slash, womp } from './sound.js';
import { keepKey, seatKey } from './tableKey.js';

const NAME_KEY = 'proxytable:name';
const RETRY_MS = 2000;
const THINK_MS = 450;

/** For a profile with no id (the testing screen): good for as long as the page is open. */
let passing = '';
const playerId = (): string => myPlayerId() ?? (passing ||= `guest-${crypto.getRandomValues(new Uint32Array(3)).join('-')}`);

export function openTicTacToe(root: HTMLElement, onClose: () => void, machine?: Machine): () => void {
  const page = make('div', 'pg-page cs-scene cs-ttt-room');
  const body = make('div', 'cs-pool');
  let socket: WebSocket | null = null;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let thinking: ReturnType<typeof setTimeout> | undefined;
  /** The view in use; one that has been left ignores what still arrives. */
  let view = 0;

  function leave(): void {
    view++;
    clearTimeout(retry);
    clearTimeout(thinking);
    socket?.close();
    socket = null;
    bare();
  }
  /** The table that was left, or went, is no longer there to join. */
  function bare(): void {
    delete machine?.press;
    machine?.show({ seat: 0, board: '.........', line: [] });
  }

  const close = (): void => {
    leave();
    page.remove();
    onClose();
  };
  const head = make('div', 'pg-head');
  head.append(
    button('st-btn', '← Back', close),
    make('h1', 'cs-neon', 'Tic-Tac-Toe'),
    make('span'),
  );
  page.append(head, body);
  root.append(page);

  function menu(): void {
    leave();
    const card = make('section', 'cs-board cs-pool-menu');
    card.append(
      make('p', 'cs-said', `Three in a row wins. Beat the easy computer for ${NOUGHTS_PAYS.easy} Pizza Rolls, the unbeatable one or a friend for ${NOUGHTS_PAYS.friend}.`),
      button('cs-spin cs-online', 'Play a friend', () => void online()),
      button('cs-bet cs-all cs-bot-easy', 'Easy computer', () => local(0.6)),
      button('cs-bet cs-all cs-bot-hard', 'Unbeatable computer', () => local(0)),
      button('cs-bet cs-all cs-practice', 'Two on this screen', () => local(null)),
      make('p', 'pg-dim', 'Playing a friend needs you both connected to the same game server.'),
    );
    body.replaceChildren(card);
  }

  function pay(beat: NoughtsFoe, said: HTMLElement): void {
    jingle(false);
    void act({ k: 'ttt', beat }).then((came) => {
      if (came.ok) said.textContent = `You win ${NOUGHTS_PAYS[beat]} Pizza Rolls!`;
    });
  }

  /** The board on screen. `press` is a click on a place; `again` starts another game. */
  function boardView(press: (at: number) => void, again: () => void) {
    if (machine) machine.press = (at) => void (cells[at]?.disabled || press(at));
    const players = make('p', 'cs-said');
    const said = make('p', 'cs-said');
    said.setAttribute('aria-live', 'polite');
    const cells = Array.from({ length: 9 }, (_, at) => button('cs-nought', '', () => press(at)));
    const grid = make('div', 'cs-noughts');
    grid.append(...cells);
    const rematch = button('cs-spin cs-again', 'Play again', again);
    const element = make('section', 'cs-board cs-ttt-board');
    element.append(players, grid, said, rematch);
    let marks = 0;
    return {
      element,
      players,
      said,
      /** `at`: the friends' table and the seat there. */
      show(board: Noughts, words: string, myTurn: boolean, at: { table?: string; seat: number; foe?: boolean } = { seat: 0 }): void {
        const line = winningLine(board);
        machine?.show({ ...at, board: board.map((mark) => mark || '.').join(''), line: line ?? [] });
        cells.forEach((cell, at) => {
          cell.textContent = board[at]!;
          cell.className = `cs-nought ${board[at] === 'O' ? 'o' : 'x'} ${line?.includes(at) ? 'won' : ''}`;
          cell.disabled = !myTurn || board[at] !== '' || !!outcome(board);
          cell.setAttribute('aria-label', `Row ${Math.floor(at / 3) + 1}, column ${(at % 3) + 1}: ${board[at] || 'empty'}`);
        });
        const now = board.filter(Boolean).length;
        if (now > marks) {
          // The mark just made: X goes first, so an odd number ends on X.
          chalk(now % 2 ? 'X' : 'O');
          if (line) setTimeout(slash, 250);
          else if (outcome(board) === 'draw') setTimeout(draws, 300);
        }
        marks = now;
        said.textContent = words;
        rematch.hidden = !outcome(board);
      },
    };
  }

  // ---- on this screen --------------------------------------------------------------------------

  /** `careless` null: a second person, not the computer. */
  function local(careless: number | null): void {
    leave();
    let board = blankNoughts();
    /** The person's mark against the computer: it swaps each game. */
    let mine: Mark = 'X';
    const score = { mine: 0, theirs: 0, draws: 0 };
    const botsTurn = (): boolean => careless !== null && !outcome(board) && toMove(board) !== mine;
    const names = (mark: Mark): string => (careless === null ? mark : mark === mine ? 'You' : 'The computer');
    const table = boardView(
      (at) => {
        if (botsTurn()) return;
        move(at);
      },
      () => {
        board = blankNoughts();
        if (careless !== null) mine = mine === 'X' ? 'O' : 'X';
        next();
      },
    );

    function move(at: number): void {
      const after = play(board, at);
      if (!after) return;
      board = after;
      const done = outcome(board);
      if (done === 'draw') score.draws += 1;
      else if (done) score[careless === null ? (done === 'X' ? 'mine' : 'theirs') : done === mine ? 'mine' : 'theirs'] += 1;
      next();
      if (done && done !== 'draw') {
        if (careless === null) jingle(false);
        else if (done === mine) {
          void act({ k: 'won', game: 'ttt' });
          pay(careless > 0 ? 'easy' : 'hard', table.said);
        }
        else setTimeout(womp, 500);
      }
    }

    function next(): void {
      const done = outcome(board);
      const turn = toMove(board);
      const words = done === 'draw' ? 'A draw.' : done ? `${names(done)} ${names(done) === 'You' ? 'win' : 'wins'}!`
        : careless === null ? `${turn} to move.` : turn === mine ? `Your turn: you are ${mine}.` : 'The computer is thinking…';
      table.players.textContent = careless === null
        ? `X ${score.mine} · O ${score.theirs} · draws ${score.draws}`
        : `You ${score.mine} · computer ${score.theirs} · draws ${score.draws}`;
      table.show(board, words, !botsTurn(), { seat: 0, foe: careless !== null });
      if (botsTurn()) thinking = setTimeout(() => move(botMove(board, careless!, Math.random)), THINK_MS);
    }

    body.replaceChildren(table.element, button('st-btn', 'Leave the table', menu));
    next();
  }

  // ---- against a friend ------------------------------------------------------------------------

  async function online(join?: string): Promise<void> {
    leave();
    const mine = view;
    const status = make('p', 'cs-said', 'Looking for the game server…');
    body.replaceChildren(status, button('st-btn', 'Cancel', menu));
    const url = await findServer();
    if (mine !== view) return;
    if (!url) {
      status.textContent = 'No game server is answering. Set one on the home screen, or play on this screen.';
      return;
    }

    let name = '';
    try {
      name = localStorage.getItem(NAME_KEY) ?? '';
    } catch {
      // Asked for below.
    }
    const nameBox = make('input', 'cs-name-box');
    nameBox.value = name;
    nameBox.maxLength = 24;
    nameBox.setAttribute('aria-label', 'Your name');
    nameBox.placeholder = 'Your name';
    const list = make('div', 'cs-tables');
    const lobby = make('section', 'cs-board cs-pool-menu');
    const say = (msg: object): void => void (socket && socket.readyState !== 0 && socket.send(JSON.stringify({ t: 'ttt', ...msg })));
    const named = (): string | null => {
      const typed = nameBox.value.trim();
      if (!typed) status.textContent = 'Type your name first.';
      return typed || null;
    };
    lobby.append(status, nameBox, button('cs-spin cs-open', 'Open a table', () => {
      const who = named();
      if (who) say({ a: 'open', name: who, playerId: playerId(), key: seatKey() });
    }), list);

    /** The table this screen sits at, to go back to after a dropped line. */
    let sitting: { id: string; name: string } | null = join ? { id: join, name: knownName() } : null;
    let table: ReturnType<typeof boardView> | null = null;
    /** A game seen being played here, so that its end pays once and a finished one found again does not. */
    let live = false;
    const getUp = (): void => {
      say({ a: 'leave' });
      sitting = null;
      menu();
    };

    function seated(msg: Extract<NoughtsServerMsg, { t: 'tttTable' }>): void {
      sitting = { id: msg.id, name: msg.names[msg.seat] ?? '' };
      if (!table) {
        table = boardView((at) => say({ a: 'play', at }), () => say({ a: 'again' }));
        body.replaceChildren(table.element, button('st-btn', 'Leave the table', getUp));
      }
      const other = msg.names[1 - msg.seat];
      const done = outcome(msg.board);
      const myTurn = !done && !!other && toMove(msg.board) === msg.mark;
      table.players.textContent = `You (${msg.mark}) against ${other ? `${other}${msg.here[1 - msg.seat] ? '' : ' (disconnected)'}` : 'nobody yet'}`;
      const words = done === 'draw' ? 'A draw.' : done ? (done === msg.mark ? 'You win!' : `${other || 'They'} wins.`)
        : !other ? 'Waiting for someone to play against.' : myTurn ? 'Your turn.' : `${other}'s turn.`;
      table.show(msg.board, words, myTurn, { table: msg.id, seat: msg.seat });
      if (live && done === msg.mark) {
        void act({ k: 'won', game: 'ttt' });
        pay('friend', table.said);
      }
      live = !done && !!other;
    }

    function connect(): void {
      const ws = new WebSocket(url!, versionProtocol());
      socket = ws;
      ws.onopen = () => {
        if (ws !== socket) return;
        if (sitting) say({ a: 'sit', table: sitting.id, name: sitting.name, playerId: playerId(), key: seatKey(sitting.id) });
        else say({ a: 'list' });
      };
      ws.onmessage = (event) => {
        if (ws !== socket || typeof event.data !== 'string') return;
        let msg: NoughtsServerMsg | { t: 'error'; text: string };
        try {
          msg = JSON.parse(event.data) as typeof msg;
        } catch {
          return;
        }
        if (msg.t === 'tttTables') {
          status.textContent = msg.tables.length ? 'Sit down at a table, or open your own.' : 'No tables yet. Open one and tell your friend.';
          list.replaceChildren(...msg.tables.map((t) => {
            const row = make('div', 'pg-line');
            const there = t.names.filter(Boolean);
            row.append(make('span', '', `${there.join(', ')} (${there.length} of 2)`), button('cs-bet cs-all', 'Sit down', () => {
              const who = named();
              if (who) say({ a: 'sit', table: t.id, name: who, playerId: playerId(), key: seatKey(t.id) });
            }));
            return row;
          }));
          if (!lobby.parentNode) body.replaceChildren(lobby, button('st-btn', 'Cancel', menu));
        } else if (msg.t === 'tttTable') {
          keepKey(msg.id);
          seated(msg);
        } else if (msg.t === 'tttError' || msg.t === 'error') {
          (table?.said ?? status).textContent = msg.text;
          // The table went while the line was down.
          if (msg.text === 'That table is gone.' && sitting) {
            sitting = null;
            table = null;
            bare();
            body.replaceChildren(lobby, button('st-btn', 'Cancel', menu));
            say({ a: 'list' });
          }
        }
      };
      ws.onclose = () => {
        if (ws !== socket) return;
        (table?.said ?? status).textContent = 'The connection dropped. Reconnecting…';
        retry = setTimeout(connect, RETRY_MS);
      };
    }
    connect();
  }

  if (machine?.join) void online(machine.join);
  else menu();
  return close;
}
