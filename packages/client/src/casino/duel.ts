// What Battleship and air hockey share: the page, the choice of who to play, the friend's table with
// its wager, and keeping the profile in step with it.
import './casino.css';
import { knownName, type Machine } from './machine.js';
import { DUEL_PAYS, versionProtocol, type DuelGame, type DuelServerMsg, type Level, type Rink } from '@proxytable/shared';
import { findServer } from '../net/serverAddress.js';
import { act, myPlayerId, onProfile, profile } from '../progress/profile.js';
import { button, make } from '../progress/ui.js';
import { testRefill } from './refill.js';
import { blip, chips, jingle, womp } from './sound.js';
import { keepKey, seatKey } from './tableKey.js';

const NAME_KEY = 'proxytable:name';
const RETRY_MS = 2000;
export const n = (x: number): string => x.toLocaleString('en-US');

/** For a profile with no id (the testing screen): good for as long as the page is open. */
let passing = '';
const playerId = (): string => myPlayerId() ?? (passing ||= `guest-${crypto.getRandomValues(new Uint32Array(3)).join('-')}`);

export type DuelTable = Extract<DuelServerMsg, { t: 'duelTable' }>;

/** A friend's table, as the game's screen sees it. */
export interface Friend {
  readonly table: DuelTable | null;
  say(msg: object): void;
}

export interface DuelGameScreen {
  /** A game against the computer. `won` is called once if the player beats it. `stop` ends it. */
  computer(level: Level, stage: HTMLElement, said: HTMLElement, won: () => void, again: () => void, machine?: Machine): () => void;
  /** The screen at a friend's table: `show` for every change, `rink` for the puck. */
  friend(friend: Friend, stage: HTMLElement, said: HTMLElement, machine?: Machine): { show(table: DuelTable): void; rink?(rink: Rink): void; ready(): object; stop(): void };
}

export function openDuel(root: HTMLElement, onClose: () => void, game: DuelGame, title: string, blurb: string, screen: DuelGameScreen, machine?: Machine): () => void {
  const page = make('div', `pg-page cs-scene cs-duel cs-${game}-room`);
  const body = make('div', 'cs-pool');
  const purse = make('b');
  let fun = false;
  let stop: () => void = () => {};
  const paint = (): void => void (purse.textContent = `${n(profile().rolls)} Pizza Rolls`);
  const off = onProfile(paint);
  paint();

  function leave(): void {
    stop();
    stop = () => {};
  }

  const close = (): void => {
    leave();
    off();
    page.remove();
    onClose();
  };
  const head = make('div', 'pg-head');
  head.append(
    button('st-btn', '← Back', close),
    make('h1', 'cs-neon', title),
    make('span'),
  );
  page.append(head, body);
  root.append(page);

  /** A board with the purse on it, a place for the game, a line of words and a way to the menu. */
  function board(): { stage: HTMLElement; said: HTMLElement; card: HTMLElement } {
    const card = make('section', 'cs-board cs-duel-board');
    const meters = make('div', 'cs-meters');
    meters.append(purse);
    const stage = make('div', 'cs-duel-stage');
    const said = make('p', 'cs-said');
    said.setAttribute('aria-live', 'polite');
    card.append(meters, stage, said, button('cs-bet cs-all cs-duel-menu', 'Menu', menu));
    body.replaceChildren(card, ...testRefill());
    return { card, stage, said };
  }

  function menu(): void {
    leave();
    const card = make('section', 'cs-board cs-pool-menu');
    const forFun = button('cs-bet cs-all cs-duel-fun', '', () => {
      fun = !fun;
      draw();
    });
    const levels = (Object.keys(DUEL_PAYS) as Level[]).map((level) => button('cs-bet cs-all cs-duel-level', '', () => computer(level)));
    const draw = (): void => {
      forFun.textContent = fun ? 'Just for fun: no Pizza Rolls' : 'Playing for Pizza Rolls';
      forFun.setAttribute('aria-pressed', String(fun));
      (Object.keys(DUEL_PAYS) as Level[]).forEach((level, i) => {
        levels[i]!.textContent = `${level[0]!.toUpperCase()}${level.slice(1)} computer${fun ? '' : ` · ${DUEL_PAYS[level]} 🍕`}`;
      });
    };
    draw();
    card.append(
      make('p', 'cs-said', blurb),
      button('cs-spin cs-online', 'Play a friend', () => friends()),
      ...levels,
      forFun,
      make('p', 'pg-dim', 'Against a friend you agree on a wager, or none, and the winner takes both. You both need the same game server.'),
    );
    body.replaceChildren(card);
  }

  function computer(level: Level): void {
    leave();
    const { stage, said } = board();
    const paid = !fun;
    stop = screen.computer(level, stage, said, () => {
      void act({ k: 'won', game });
      if (!paid) return jingle(false);
      void act({ k: 'duelBot', level }).then((came) => {
        if (!came.ok) return;
        jingle(true);
        said.textContent = `You win! ${n(DUEL_PAYS[level])} Pizza Rolls.`;
      });
    }, () => computer(level), machine);
  }

  // ---- with a friend ---------------------------------------------------------------------------

  function friends(join?: string): void {
    leave();
    let socket: WebSocket | null = null;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let gone = false;
    let table: DuelTable | null = null;
    let sitting: { id: string; name: string } | null = null;
    let view: ReturnType<DuelGameScreen['friend']> | null = null;
    /** One money move at a time, in the order the table sent them. */
    let paying: Promise<unknown> = Promise.resolve();
    const { stage, said, card } = board();
    const say = (msg: object): void => void (socket && socket.readyState !== 0 && socket.send(JSON.stringify({ t: 'duel', ...msg })));

    const status = make('p', 'pg-dim', 'Looking for the game server…');
    const nameBox = make('input', 'cs-name-box');
    try {
      nameBox.value = localStorage.getItem(NAME_KEY) ?? '';
    } catch {
      // Asked for below.
    }
    nameBox.maxLength = 24;
    nameBox.setAttribute('aria-label', 'Your name');
    nameBox.placeholder = 'Your name';
    const list = make('div', 'cs-tables');
    const named = (): string | null => {
      const typed = nameBox.value.trim();
      if (!typed) status.textContent = 'Type your name first.';
      return typed || null;
    };
    const open = button('cs-bet cs-all cs-open', 'Open a table', () => {
      const who = named();
      if (who) say({ a: 'open', game, name: who, playerId: playerId(), key: seatKey() });
    });
    const front = make('div', 'cs-duel-front');
    front.append(status, nameBox, open, list);
    stage.append(front);

    // At the table: the two names, the wager and Ready, over the game itself.
    const names = make('p', 'cs-said');
    const wagerBox = make('input');
    wagerBox.type = 'number';
    wagerBox.min = '0';
    wagerBox.step = '1';
    wagerBox.value = '0';
    wagerBox.addEventListener('change', () => say({ a: 'wager', amount: Math.max(0, Math.floor(Number(wagerBox.value) || 0)) }));
    const wagerField = make('label', 'cs-field');
    wagerField.append(make('span', 'cs-label', 'WAGER'), wagerBox);
    const ready = button('cs-spin cs-ready-up', 'Ready', () => {
      const me = table?.players[table.seat];
      if (!table || !me || !view) return;
      say(me.ready ? { a: 'ready', ready: false, wager: table.wager } : { a: 'ready', ready: true, wager: table.wager, ...view.ready() });
    });
    const terms = make('div', 'cs-controls');
    terms.append(wagerField, ready);
    const play = make('div', 'cs-duel-play');
    const friend: Friend = {
      get table() {
        return table;
      },
      say,
    };

    const roundOf = (t: DuelTable): string => `${t.id}:${t.match}`;
    /** The wager is staked when the game starts and paid when it ends, each once. */
    function settle(t: DuelTable): void {
      // A game that ended while this player was away, at a table since set up again.
      const last = t.last;
      if (last) {
        paying = paying.then(async () => {
          const down = profile().duelStake;
          const round = `${t.id}:${last.match}`;
          if (down && !down.over && down.round === round) await act({ k: 'duelEnd', round, outcome: last.won ? 'win' : 'lose' });
        });
      }
      if (t.phase === 'setup' || !t.match) return;
      const round = roundOf(t);
      paying = paying.then(async () => {
        if (t.wager > 0 && t.phase === 'playing' && profile().duelStake?.round !== round) await act({ k: 'duelStake', round, bet: t.wager });
        const down = profile().duelStake;
        if (t.phase !== 'over' || t.winner === null || down?.round !== round || down.over) return;
        await act({ k: 'duelEnd', round, outcome: t.winner === t.seat ? 'win' : 'lose' });
      });
    }

    function seated(t: DuelTable): void {
      const before = table;
      table = t;
      const me = t.players[t.seat]!;
      const them = t.players[1 - t.seat];
      sitting = { id: t.id, name: me.name };
      if (before?.phase === 'playing' && t.phase === 'over' && t.winner === t.seat) void act({ k: 'won', game });
      // The stakes go down as the game starts.
      if (before?.phase === 'setup' && t.phase === 'playing' && t.wager) chips(6);
      if (before?.id !== t.id) {
        front.remove();
        view?.stop();
        play.replaceChildren();
        stage.replaceChildren(names, terms, play);
        view = screen.friend(friend, play, said, machine);
      }
      names.textContent = them ? `${me.name} (you) against ${them.name}${them.here ? '' : ' (gone)'}` : 'Waiting for a friend to sit down…';
      terms.hidden = t.phase === 'playing';
      wagerBox.disabled = t.seat !== 0;
      wagerBox.value = String(t.wager);
      ready.textContent = me.ready ? 'Not ready' : t.phase === 'over' ? 'Play again' : 'Ready';
      // One wager at a time: a second would be written over the one still open.
      const down = profile().duelStake;
      const owing = !!down && !down.over && !down.round.startsWith(`${t.id}:`);
      ready.disabled = !them || profile().rolls < t.wager || (owing && t.wager > 0);
      settle(t);
      view!.show(t);
      if (t.phase === 'over') {
        const won = t.winner === t.seat;
        said.textContent = `${won ? 'You win' : `${them?.name ?? 'They'} wins`}${t.wager ? (won ? ` ${n(t.wager)} Pizza Rolls!` : `. You lose ${n(t.wager)} Pizza Rolls.`) : '!'}`;
        if (before?.phase === 'playing') won ? jingle(t.wager > 0) : womp();
      } else if (t.phase === 'setup') {
        said.textContent = !them ? '' : owing && t.wager > 0 ? 'You still have a wager open in another game. Open that game with a friend to settle it.'
          : profile().rolls < t.wager ? 'You do not have that many Pizza Rolls.'
          : me.ready ? 'Waiting for your friend to be ready.' : t.seat === 0 ? 'Name a wager (0 is just for fun), then press Ready.' : `The wager is ${t.wager ? `${n(t.wager)} Pizza Rolls` : 'nothing: just for fun'}. Press Ready to take it.`;
        if (them?.ready && !me.ready) blip();
      }
    }

    // A wager still open for this game: the app was closed or reloaded, so sit back down to hear how
    // it ended. The server's "that table is gone" gives it back.
    const unfinished = profile().duelStake;
    if (unfinished && !unfinished.over && unfinished.round.startsWith(game[0]!)) sitting = { id: unfinished.round.split(':')[0]!, name: nameBox.value.trim() || 'Player' };
    else if (join) sitting = { id: join, name: knownName() };

    function connect(url: string): void {
      const ws = new WebSocket(url, versionProtocol());
      socket = ws;
      ws.onopen = () => {
        if (ws !== socket) return;
        if (sitting) say({ a: 'sit', table: sitting.id, name: sitting.name, playerId: playerId(), key: seatKey(sitting.id) });
        else say({ a: 'list', game });
      };
      ws.onmessage = (event) => {
        if (ws !== socket || gone || typeof event.data !== 'string') return;
        let msg: DuelServerMsg | { t: 'error'; text: string };
        try {
          msg = JSON.parse(event.data) as typeof msg;
        } catch {
          return;
        }
        if (msg.t === 'duelTables') {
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
        } else if (msg.t === 'duelTable') {
          keepKey(msg.id);
          seated(msg);
        } else if (msg.t === 'duelRink') view?.rink?.(msg.rink);
        else if (msg.t === 'duelError' || msg.t === 'error') {
          said.textContent = msg.text;
          if (msg.text === 'That table is gone.' && sitting) {
            // The server forgot the game: a wager on it comes back.
            // Behind what is already being paid, so a finished game is not refunded instead.
            const id = sitting.id;
            paying = paying.then(async () => {
              const down = profile().duelStake;
              if (down && !down.over && down.round.startsWith(`${id}:`)) await act({ k: 'duelEnd', round: down.round, outcome: 'back' });
            });
            sitting = null;
            table = null;
            view?.stop();
            view = null;
            stage.replaceChildren(front);
            say({ a: 'list', game });
          } else if (!table) {
            // Not let back in: a reconnect must not keep asking.
            sitting = null;
          }
        }
      };
      ws.onclose = () => {
        if (ws !== socket || gone) return;
        said.textContent = 'The connection dropped. Reconnecting…';
        retry = setTimeout(() => connect(url), RETRY_MS);
      };
    }

    stop = () => {
      gone = true;
      // Getting up in the middle of a game gives the wager up.
      // Queued behind the stake's own write, which may not have landed yet.
      const leaving = table?.phase === 'playing' ? roundOf(table) : null;
      if (leaving) {
        paying = paying.then(async () => {
          const down = profile().duelStake;
          if (down && !down.over && down.round === leaving) await act({ k: 'duelEnd', round: leaving, outcome: 'lose' });
        });
      }
      view?.stop();
      // A table not yet heard from keeps the seat, so an open wager is settled by how the game went.
      if (table) say({ a: 'leave' });
      clearTimeout(retry);
      socket?.close();
      socket = null;
    };
    void findServer().then((url) => {
      if (gone || !card.isConnected) return;
      if (!url) status.textContent = 'No game server is answering. Set one on the home screen.';
      else connect(url);
    });
  }

  if (machine?.join) friends(machine.join);
  else menu();
  return close;
}
