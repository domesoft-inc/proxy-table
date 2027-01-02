// The billiards table apart from how it looks: the menu, practice, a table on the game server, whose
// shot it is and the balls rolling. The room (billiards.ts) and the table in the 3D hall
// (floor/playBilliards.ts) are both faces of this one. The server works out every shot of an online
// game; this shows it by rolling the same shot again.
import { BALL_R, FRAME_S, MAX_SPEED, POOL_SEATS, TABLE, freeSpot, groupFor, rack, roll, shoot, versionProtocol, type Ball, type Frame, type PoolAim, type PoolServerMsg, type PoolState, type Shot } from '@proxytable/shared';
import { findServer } from '../net/serverAddress.js';
import { act, myPlayerId } from '../progress/profile.js';
import { button, make } from '../progress/ui.js';
import { clack, jingle, pocket, strike } from './sound.js';
import { knownName } from './machine.js';
import { keepKey, seatKey } from './tableKey.js';

/** By number, a stripe having the colour of the solid eight below it. */
export const COLOURS = ['#f7f3e6', '#f4c20d', '#1d4fd8', '#d7262f', '#6b2fa0', '#e8730c', '#118a3c', '#7a1b24', '#111'];
const NAME_KEY = 'proxytable:name';
const RETRY_MS = 2000;
/** How often the others are told how you aim, at the most. */
const AIM_MS = 70;

/** For a profile with no id (the testing screen): good for as long as the page is open. */
let passing = '';
const playerId = (): string => myPlayerId() ?? (passing ||= `guest-${crypto.getRandomValues(new Uint32Array(3)).join('-')}`);

const round = (v: number): number => Math.round(v * 1000) / 1000;

interface Seated {
  state: PoolState;
  names: string[];
  here: boolean[];
  /** Which seat this screen plays; null when all (practice). Even seats play odd ones. */
  seat: number | null;
  /** The seat whose shot it is. */
  shooter: number;
}

export interface Spot {
  x: number;
  y: number;
}

/** What a face may know of the table and do at it. */
export interface PoolTable {
  /** The same on every screen at this table. */
  readonly id: string;
  /** The shot now rolling, and the balls it was taken from. */
  readonly shot: { vx: number; vy: number; from: readonly Ball[] } | null;
  readonly state: PoolState | null;
  /** The balls on the move, while a shot is rolling. */
  readonly rolling: Frame | null;
  /** True while the shot is this screen's to take. */
  myShot(): boolean;
  /** True while the cue ball is to be put down first. */
  placing(): boolean;
  /** Where the cue ball lies, or has been put. */
  cue(): Spot | null;
  /** Puts the cue ball down. */
  put(at: Spot): void;
  /** Strikes it that way, with a part of the full strength. */
  strike(way: Spot, power: number): void;
  /** How another player stands to the shot that is theirs; null while there is nothing to see. */
  readonly theirs: PoolAim | null;
  /** Tells the others how you stand to yours: call it as often as you like. */
  aiming(aim: PoolAim | null): void;
}

export interface PoolFace {
  /** The table's picture, where it stands among the words. */
  picture?: HTMLElement;
  /** Shown while the shot is this screen's to take. */
  controls: HTMLElement;
  /** How to put the cue ball down, and how to shoot. */
  how: { place: string; shoot: string };
  /** Something on the table changed. */
  paint(): void;
  /** The table was left. */
  gone?(): void;
}

/** How far the cue ball gets that way (a direction of length 1), and the ball it would touch there. */
export function reachOf(balls: readonly Ball[], cue: Spot, ux: number, uy: number): { far: number; ball: number | null } {
  let far = Math.min(ux > 0 ? (TABLE.width - BALL_R - cue.x) / ux : ux < 0 ? (BALL_R - cue.x) / ux : Infinity, uy > 0 ? (TABLE.height - BALL_R - cue.y) / uy : uy < 0 ? (BALL_R - cue.y) / uy : Infinity);
  let ball: number | null = null;
  balls.forEach((b, i) => {
    if (i === 0 || b.down) return;
    const along = (b.x - cue.x) * ux + (b.y - cue.y) * uy;
    const off2 = (b.x - cue.x) ** 2 + (b.y - cue.y) ** 2 - along * along;
    const near = 4 * BALL_R * BALL_R - off2;
    if (along <= 0 || near <= 0 || along - Math.sqrt(near) >= far) return;
    far = along - Math.sqrt(near);
    ball = i;
  });
  return { far, ball };
}

/** Opens the menu in `body`; `look` makes the face of each table sat down at. */
/** `join`: a friends' table to sit down at right away. */
export function openDesk(body: HTMLElement, look: (table: PoolTable) => PoolFace, join?: string): { leave(): void } {
  let socket: WebSocket | null = null;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let frameTimer: ReturnType<typeof setInterval> | undefined;
  /** The view in use; one that has been left ignores what still arrives. */
  let view = 0;
  let face: PoolFace | null = null;

  function leave(): void {
    view++;
    clearTimeout(retry);
    clearInterval(frameTimer);
    frameTimer = undefined;
    socket?.close();
    socket = null;
    face?.gone?.();
    face = null;
  }

  function menu(): void {
    leave();
    const card = make('section', 'cs-board cs-pool-menu');
    card.append(
      make('p', 'cs-said', `8-ball for two to ${POOL_SEATS}. With three or four, partners take their side's shots in turn.`),
      button('cs-spin cs-online', 'Play a friend', () => void online()),
      button('cs-bet cs-practice', 'Practice on this screen', practice),
      make('p', 'pg-dim', 'Playing a friend needs you both connected to the same game server.'),
    );
    body.replaceChildren(card);
  }

  // ---- the table ------------------------------------------------------------------------------

  /** The table on screen. `send` takes a shot; `again` racks for another game. */
  function tableView(id: string, send: (shot: Shot) => void, again: () => void, tell: (aim: PoolAim | null) => void = () => {}) {
    const mine = view;
    let table: Seated | null = null;
    /** While a shot is rolling: newer news waits for it to finish. */
    let rolling: Frame | null = null;
    let waiting: (() => void) | null = null;
    /** Where the cue ball has been put, when it is in hand. */
    let placed: Spot | null = null;
    let sent = false;
    let theirs: PoolAim | null = null;
    let told = 'null';
    let toldAt = 0;
    /** The seat that took the last shot seen. */
    let last: number | null = null;

    /** Someone sits on each side. */
    const playable = (names: string[]): boolean => [0, 1].every((side) => names.some((who, i) => who !== '' && i % 2 === side));
    const myShot = (): boolean => !!table && !rolling && !sent && table.state.winner === null && (table.seat === null || (table.shooter === table.seat && playable(table.names)));
    /** True while the next click puts the cue ball down rather than striking it. */
    const placing = (): boolean => myShot() && table!.state.ballInHand && !placed;
    let shotNow: PoolTable['shot'] = null;
    const mineLook = look({
      id,
      get shot() { return rolling && shotNow; },
      get state() { return table?.state ?? null; },
      get rolling() { return rolling; },
      myShot,
      placing,
      get theirs() { return rolling || myShot() ? null : theirs; },
      aiming(aim) {
        if (!myShot() || performance.now() - toldAt < AIM_MS) return;
        const short = aim && { x: round(aim.x), y: round(aim.y), dx: round(aim.dx), dy: round(aim.dy), pull: round(aim.pull) };
        const now = JSON.stringify(short);
        if (now === told) return;
        told = now;
        toldAt = performance.now();
        tell(short);
      },
      cue: () => placed ?? (table && !table.state.balls[0]!.down ? table.state.balls[0]! : null),
      put(at) {
        if (placing() && freeSpot(table!.state.balls, at.x, at.y)) placed = at;
        paint();
        words();
      },
      strike(way, power) {
        const far = Math.hypot(way.x, way.y);
        if (!myShot() || placing() || !far) return;
        const speed = Math.min(1, power) * MAX_SPEED;
        sent = true;
        send({ vx: (way.x / far) * speed, vy: (way.y / far) * speed, ...(placed ? { x: placed.x, y: placed.y } : {}) });
      },
    });
    face = mineLook;
    const paint = (): void => mineLook.paint();

    const players = make('div', 'cs-pool-players');
    const said = make('p', 'cs-said');
    said.setAttribute('aria-live', 'polite');
    const move = button('cs-bet cs-all', 'Move the cue ball again', () => {
      placed = null;
      paint();
      words();
    });
    const rematch = button('cs-spin', 'Play again', again);
    const element = make('section', 'cs-board cs-pool-board');
    element.append(players, ...(mineLook.picture ? [mineLook.picture] : []), mineLook.controls, said, move, rematch);

    function words(): void {
      if (!table) return;
      const { state, names, here, seat, shooter } = table;
      const name = (i: number): string => names[i] || 'Waiting…';
      // One chip for each side, naming who is on it.
      players.replaceChildren(...([0, 1] as const).map((side) => {
        const chip = make('div', `cs-player ${state.turn === side && state.winner === null ? 'turn' : ''}`);
        const members = names.flatMap((who, i) => (who && i % 2 === side ? [i] : []));
        const who = members.map((i) => `${names[i]}${seat === i ? ' (you)' : ''}${here[i] ? '' : ' (disconnected)'}`);
        chip.append(make('b', '', who.join(' & ') || 'Waiting…'), make('span', 'pg-dim', groupFor(state, side) ?? 'no balls yet'));
        return chip;
      }));
      const by = state.said.includes('to break') ? shooter : last;
      const came = by === null ? '' : `${state.said.replace('{p}', name(by))} `;
      const next = state.winner !== null ? '' : seat !== null && !playable(names) ? 'Waiting for someone to play against.'
        : placing() ? mineLook.how.place
          : myShot() ? `${seat === null ? name(shooter) : 'Your shot'}: ${mineLook.how.shoot}` : `${name(shooter)}'s shot.`;
      said.textContent = came + next;
      mineLook.controls.hidden = !myShot() || placing();
      move.hidden = !(myShot() && state.ballInHand && placed);
      rematch.hidden = state.winner === null || !!rolling;
    }

    function settle(next: Seated): void {
      const before = table?.state;
      table = next;
      rolling = null;
      if (before && next.state.winner !== null && before.winner === null) {
        jingle(true);
        if (next.seat !== null && next.seat % 2 === next.state.winner) void act({ k: 'won', game: 'billiards' });
      }
      paint();
      words();
    }

    /** New news of the table; with `shot`, the balls roll there first. */
    function show(next: Seated, shot?: Shot & { from: PoolState['balls'] }): void {
      if (mine !== view) return;
      sent = false;
      if (rolling) {
        waiting = () => show(next, shot);
        return;
      }
      if (!shot) {
        if (next.state.shots === 0) (last = null), (placed = null);
        return settle(next);
      }
      last = table?.shooter ?? null;
      theirs = null;
      told = 'null';
      placed = null;
      const balls = shot.from.map((b) => ({ ...b }));
      if (shot.x !== undefined) balls[0] = { x: shot.x, y: shot.y!, down: false };
      const frames = roll(balls, shot.vx, shot.vy, true).frames;
      shotNow = { vx: shot.vx, vy: shot.vy, from: balls };
      strike(Math.min(1, Math.hypot(shot.vx, shot.vy) / MAX_SPEED));
      // Also with less motion asked for: the balls rolling is the game itself.
      let i = 0;
      rolling = frames[0]!;
      words();
      const timer = setInterval(() => {
        rolling = frames[++i] ?? null;
        if (rolling) {
          if (rolling.drop) pocket();
          else if (rolling.clack) clack();
          return paint();
        }
        clearInterval(timer);
        settle(next);
        const then = waiting;
        waiting = null;
        then?.();
      }, FRAME_S * 1000);
      frameTimer = timer;
    }

    return {
      element,
      show,
      /** How the one whose shot it is stands to it. */
      aimed(seat: number, aim: PoolAim | null): void {
        if (mine !== view || seat === table?.seat) return;
        theirs = aim;
        if (!rolling) paint();
      },
      /** A shot was refused. */
      refused(text: string): void {
        sent = false;
        words();
        said.textContent = text;
      },
    };
  }

  // ---- practice -------------------------------------------------------------------------------

  function practice(): void {
    leave();
    let state = rack(0);
    const names = ['Player 1', 'Player 2'];
    const now = (): Seated => ({ state, names, here: [true, true], seat: null, shooter: state.turn });
    const table = tableView(
      `practice-${Math.random()}`,
      (shot) => {
        const from = state.balls;
        const next = shoot(state, shot);
        if (!next) return table.refused('That shot cannot be made.');
        state = next;
        table.show(now(), { ...shot, from });
      },
      () => {
        state = rack(0);
        table.show(now());
      },
    );
    body.replaceChildren(table.element, button('st-btn', 'Leave the table', menu));
    table.show(now());
  }

  // ---- against a friend -----------------------------------------------------------------------

  async function online(first?: string): Promise<void> {
    leave();
    const mine = view;
    const status = make('p', 'cs-said', 'Looking for the game server…');
    body.replaceChildren(status, button('st-btn', 'Cancel', menu));
    const url = await findServer();
    if (mine !== view) return;
    if (!url) {
      status.textContent = 'No game server is answering. Set one on the home screen, or practice on this screen.';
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
    const say = (msg: object): void => void (socket && socket.readyState !== 0 && socket.send(JSON.stringify({ t: 'pool', ...msg })));
    const named = (): string | null => {
      const typed = nameBox.value.trim();
      if (!typed) status.textContent = 'Type your name first.';
      return typed || null;
    };
    const openTable = button('cs-spin cs-open', 'Open a table', () => {
      const who = named();
      if (who) say({ a: 'open', name: who, playerId: playerId(), key: seatKey() });
    });
    lobby.append(status, nameBox, openTable, list);

    /** The table this screen sits at, to go back to after a dropped line. */
    let sitting: { id: string; name: string } | null = first ? { id: first, name: knownName() } : null;
    let table: ReturnType<typeof tableView> | null = null;
    let aims = false;
    const getUp = (): void => {
      say({ a: 'leave' });
      sitting = null;
      menu();
    };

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
        let msg: PoolServerMsg | { t: 'error'; text: string };
        try {
          msg = JSON.parse(event.data) as typeof msg;
        } catch {
          return;
        }
        if (msg.t === 'poolTables') {
          status.textContent = msg.tables.length ? 'Sit down at a table, or open your own.' : 'No tables yet. Open one and tell your friend.';
          list.replaceChildren(...msg.tables.map((t) => {
            const row = make('div', 'pg-line');
            const seated = t.names.filter(Boolean);
            const sit = button('cs-bet cs-all', 'Sit down', () => {
              const who = named();
              if (who) say({ a: 'sit', table: t.id, name: who, playerId: playerId(), key: seatKey(t.id) });
            });
            // Full tables stay listed, for one of theirs to come back to.
            row.append(make('span', '', `${seated.join(', ')} (${seated.length} of ${POOL_SEATS})`), sit);
            return row;
          }));
          if (!lobby.parentNode) body.replaceChildren(lobby, button('st-btn', 'Cancel', menu));
        } else if (msg.t === 'poolTable') {
          keepKey(msg.id);
          sitting = { id: msg.id, name: msg.names[msg.seat] ?? '' };
          aims = msg.aims === true;
          if (!table) {
            table = tableView(msg.id, (shot) => say({ a: 'shot', ...shot }), () => say({ a: 'again' }), (aim) => void (aims && say({ a: 'aim', aim })));
            body.replaceChildren(table.element, button('st-btn', 'Leave the table', getUp));
          }
          table.show({ state: msg.state, names: msg.names, here: msg.here, seat: msg.seat, shooter: msg.shooter }, msg.shot);
        } else if (msg.t === 'poolAim') table?.aimed(msg.seat, msg.aim);
        else if (msg.t === 'poolError' || msg.t === 'error') {
          if (table) table.refused(msg.text);
          else status.textContent = msg.text;
          // The table went while the line was down.
          if (msg.text === 'That table is gone.' && sitting) {
            sitting = null;
            table = null;
            face?.gone?.();
            face = null;
            clearInterval(frameTimer);
            body.replaceChildren(lobby, button('st-btn', 'Cancel', menu));
            say({ a: 'list' });
          }
        }
      };
      ws.onclose = () => {
        if (ws !== socket) return;
        if (table) table.refused('The connection dropped. Reconnecting…');
        else status.textContent = 'The connection dropped. Reconnecting…';
        retry = setTimeout(connect, RETRY_MS);
      };
    }
    connect();
  }

  if (join) void online(join);
  else menu();
  return { leave };
}
