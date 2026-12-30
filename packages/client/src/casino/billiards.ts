// Eight-ball: against a friend through the game server, or two players taking turns on this screen.
// The server works out every shot of an online game; this shows it by rolling the same shot again.
import './casino.css';
import { BALL_R, FRAME_S, MAX_SPEED, POCKETS, POOL_SEATS, TABLE, freeSpot, groupFor, rack, roll, shoot, versionProtocol, type Frame, type PoolServerMsg, type PoolState, type Shot } from '@proxytable/shared';
import { findServer } from '../net/serverAddress.js';
import { myPlayerId } from '../progress/profile.js';
import { button, make } from '../progress/ui.js';
import { motionLevel } from '../ui/motion.js';
import { clack, jingle, pocket, strike, womp } from './sound.js';
import { keepKey, seatKey } from './tableKey.js';

/** Canvas pixels for one table unit, and the rail round the cloth. */
const S = 5;
const RAIL = 44;
const WIDTH = TABLE.width * S + RAIL * 2;
const HEIGHT = TABLE.height * S + RAIL * 2;
const COLOURS = ['#f7f3e6', '#f4c20d', '#1d4fd8', '#d7262f', '#6b2fa0', '#e8730c', '#118a3c', '#7a1b24', '#111'];
const NAME_KEY = 'proxytable:name';
const RETRY_MS = 2000;

/** For a profile with no id (the testing screen): good for as long as the page is open. */
let passing = '';
const playerId = (): string => myPlayerId() ?? (passing ||= `guest-${crypto.getRandomValues(new Uint32Array(3)).join('-')}`);

interface Table {
  state: PoolState;
  names: string[];
  here: boolean[];
  /** Which seat this screen plays; null when all (practice). Even seats play odd ones. */
  seat: number | null;
  /** The seat whose shot it is. */
  shooter: number;
}

export function openBilliards(root: HTMLElement, onClose: () => void): void {
  const page = make('div', 'pg-page cs-scene cs-billiards-room');
  const body = make('div', 'cs-pool');
  let socket: WebSocket | null = null;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let frameTimer: ReturnType<typeof setInterval> | undefined;
  /** The view in use; one that has been left ignores what still arrives. */
  let view = 0;

  function leave(): void {
    view++;
    clearTimeout(retry);
    clearInterval(frameTimer);
    frameTimer = undefined;
    socket?.close();
    socket = null;
  }

  const head = make('div', 'pg-head');
  head.append(
    button('st-btn', '← Back', () => {
      leave();
      page.remove();
      onClose();
    }),
    make('h1', 'cs-neon', 'Billiards'),
    make('span'),
  );
  page.append(head, body);
  root.append(page);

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
  function tableView(send: (shot: Shot) => void, again: () => void) {
    const mine = view;
    let table: Table | null = null;
    /** While a shot is rolling: newer news waits for it to finish. */
    let rolling: Frame | null = null;
    let waiting: (() => void) | null = null;
    let aim: { x: number; y: number } | null = null;
    /** Where the cue ball has been put, when it is in hand. */
    let placed: { x: number; y: number } | null = null;
    let sent = false;
    /** The seat that took the last shot seen. */
    let last: number | null = null;

    const canvas = make('canvas', 'cs-table');
    canvas.width = WIDTH;
    canvas.height = HEIGHT;
    canvas.setAttribute('aria-label', 'The billiards table');
    const draw2d = canvas.getContext?.('2d') ?? null;
    const players = make('div', 'cs-pool-players');
    const said = make('p', 'cs-said');
    said.setAttribute('aria-live', 'polite');
    const power = make('input', 'cs-power');
    power.type = 'range';
    power.min = '5';
    power.max = '100';
    power.value = '60';
    power.setAttribute('aria-label', 'Strength of the shot');
    power.addEventListener('input', () => paint());
    const strength = make('label', 'cs-controls');
    strength.append(make('span', 'cs-label', 'STRENGTH'), power);
    const move = button('cs-bet cs-all', 'Move the cue ball again', () => {
      placed = null;
      paint();
      words();
    });
    const rematch = button('cs-spin', 'Play again', again);
    const element = make('section', 'cs-board cs-pool-board');
    element.append(players, canvas, strength, said, move, rematch);

    /** Someone sits on each side. */
    const playable = (names: string[]): boolean => [0, 1].every((side) => names.some((who, i) => who !== '' && i % 2 === side));
    const myShot = (): boolean => !!table && !rolling && !sent && table.state.winner === null && (table.seat === null || (table.shooter === table.seat && playable(table.names)));
    const cueAt = (): { x: number; y: number } | null => (placed ?? (table && !table.state.balls[0]!.down ? table.state.balls[0]! : null));
    /** True while the next click puts the cue ball down rather than striking it. */
    const placing = (): boolean => myShot() && table!.state.ballInHand && !placed;

    const spotOf = (e: MouseEvent): { x: number; y: number } => {
      const box = canvas.getBoundingClientRect();
      return { x: (((e.clientX - box.left) / box.width) * WIDTH - RAIL) / S, y: (((e.clientY - box.top) / box.height) * HEIGHT - RAIL) / S };
    };
    canvas.addEventListener('pointermove', (e) => {
      aim = spotOf(e as PointerEvent);
      if (!rolling) paint();
    });
    canvas.addEventListener('click', (e) => {
      if (!myShot()) return;
      const at = spotOf(e as MouseEvent);
      aim = at;
      if (placing()) {
        if (freeSpot(table!.state.balls, at.x, at.y)) placed = at;
        paint();
        return words();
      }
      const cue = cueAt();
      if (!cue) return;
      const dx = at.x - cue.x;
      const dy = at.y - cue.y;
      const far = Math.sqrt(dx * dx + dy * dy);
      if (far < 0.5) return;
      const speed = (Number(power.value) / 100) * MAX_SPEED;
      sent = true;
      send({ vx: (dx / far) * speed, vy: (dy / far) * speed, ...(placed ? { x: placed.x, y: placed.y } : {}) });
    });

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
        : placing() ? 'Click the cloth to put the cue ball down.'
          : myShot() ? `${seat === null ? name(shooter) : 'Your shot'}: point and click.` : `${name(shooter)}'s shot.`;
      said.textContent = came + next;
      strength.hidden = !myShot() || placing();
      move.hidden = !(myShot() && state.ballInHand && placed);
      rematch.hidden = state.winner === null || !!rolling;
    }

    function ball(n: number, x: number, y: number): void {
      const c = draw2d!;
      const px = RAIL + x * S;
      const py = RAIL + y * S;
      const r = BALL_R * S;
      const colour = COLOURS[n > 8 ? n - 8 : n]!;
      c.fillStyle = 'rgba(0,0,0,0.35)';
      c.beginPath();
      c.arc(px + 3, py + 4, r, 0, Math.PI * 2);
      c.fill();
      c.save();
      c.beginPath();
      c.arc(px, py, r, 0, Math.PI * 2);
      c.clip();
      c.fillStyle = n > 8 ? '#f7f3e6' : colour;
      c.fillRect(px - r, py - r, r * 2, r * 2);
      if (n > 8) {
        c.fillStyle = colour;
        c.fillRect(px - r, py - r * 0.55, r * 2, r * 1.1);
      }
      // Lit from above and to the left.
      const shine = c.createRadialGradient(px - r * 0.35, py - r * 0.4, 1, px, py, r * 1.1);
      shine.addColorStop(0, 'rgba(255,255,255,0.75)');
      shine.addColorStop(0.3, 'rgba(255,255,255,0.08)');
      shine.addColorStop(1, 'rgba(0,0,0,0.45)');
      c.fillStyle = shine;
      c.fillRect(px - r, py - r, r * 2, r * 2);
      c.restore();
      if (n > 0) {
        c.fillStyle = '#fff';
        c.beginPath();
        c.arc(px, py, r * 0.48, 0, Math.PI * 2);
        c.fill();
        c.fillStyle = '#111';
        c.font = `bold ${Math.round(r * 0.66)}px Arial`;
        c.textAlign = 'center';
        c.textBaseline = 'middle';
        c.fillText(String(n), px, py + 0.5);
      }
    }

    /** The line of the shot, up to the first thing it would reach, and the cue behind the ball. */
    function aimLine(cue: { x: number; y: number }): void {
      const c = draw2d!;
      const dx = aim!.x - cue.x;
      const dy = aim!.y - cue.y;
      const far = Math.sqrt(dx * dx + dy * dy);
      if (far < 0.5) return;
      const ux = dx / far;
      const uy = dy / far;
      let reach = Math.min(ux > 0 ? (TABLE.width - BALL_R - cue.x) / ux : ux < 0 ? (BALL_R - cue.x) / ux : Infinity, uy > 0 ? (TABLE.height - BALL_R - cue.y) / uy : uy < 0 ? (BALL_R - cue.y) / uy : Infinity);
      table!.state.balls.forEach((b, i) => {
        if (i === 0 || b.down) return;
        const along = (b.x - cue.x) * ux + (b.y - cue.y) * uy;
        const off2 = (b.x - cue.x) ** 2 + (b.y - cue.y) ** 2 - along * along;
        const near = 4 * BALL_R * BALL_R - off2;
        if (along > 0 && near > 0) reach = Math.min(reach, along - Math.sqrt(near));
      });
      const at = (d: number): [number, number] => [RAIL + (cue.x + ux * d) * S, RAIL + (cue.y + uy * d) * S];
      c.strokeStyle = 'rgba(255,255,255,0.7)';
      c.lineWidth = 2;
      c.setLineDash([8, 7]);
      c.beginPath();
      c.moveTo(...at(BALL_R));
      c.lineTo(...at(Math.max(BALL_R, reach)));
      c.stroke();
      c.setLineDash([]);
      c.beginPath();
      c.arc(...at(Math.max(0, reach)), BALL_R * S, 0, Math.PI * 2);
      c.stroke();
      // The cue draws further back the harder the shot.
      const back = BALL_R + 1 + (Number(power.value) / 100) * 14;
      c.lineCap = 'round';
      for (const [from, to, width, colour] of [[back, back + 80, 9, '#c99a55'], [back, back + 3, 9, '#e9f2ff'], [back + 52, back + 80, 11, '#3a1c08']] as const) {
        c.strokeStyle = colour;
        c.lineWidth = width;
        c.beginPath();
        c.moveTo(...at(-from));
        c.lineTo(...at(-to));
        c.stroke();
      }
    }

    function paint(): void {
      const c = draw2d;
      if (!c || !table) return;
      const wood = c.createLinearGradient(0, 0, 0, HEIGHT);
      wood.addColorStop(0, '#8a5526');
      wood.addColorStop(0.5, '#4d2a0e');
      wood.addColorStop(1, '#2a1404');
      c.fillStyle = wood;
      c.fillRect(0, 0, WIDTH, HEIGHT);
      const cloth = c.createRadialGradient(WIDTH / 2, HEIGHT / 2, 60, WIDTH / 2, HEIGHT / 2, WIDTH / 2);
      cloth.addColorStop(0, '#1fa15d');
      cloth.addColorStop(1, '#0b5a34');
      c.fillStyle = '#0a4327';
      c.fillRect(RAIL - 10, RAIL - 10, TABLE.width * S + 20, TABLE.height * S + 20);
      c.fillStyle = cloth;
      c.fillRect(RAIL, RAIL, TABLE.width * S, TABLE.height * S);
      c.fillStyle = '#f6e3a6';
      for (let i = 1; i < 8; i++) {
        if (i === 4) continue;
        for (const y of [RAIL / 2, HEIGHT - RAIL / 2]) c.fillRect(RAIL + (i * TABLE.width * S) / 8 - 3, y - 3, 6, 6);
      }
      for (const p of POCKETS) {
        c.fillStyle = '#c9972f';
        c.beginPath();
        c.arc(RAIL + p.x * S, RAIL + p.y * S, p.r * S + 4, 0, Math.PI * 2);
        c.fill();
        c.fillStyle = '#050505';
        c.beginPath();
        c.arc(RAIL + p.x * S, RAIL + p.y * S, p.r * S, 0, Math.PI * 2);
        c.fill();
      }
      if (rolling) {
        for (let i = 0; i < 16; i++) if (!Number.isNaN(rolling.at[i * 2]!)) ball(i, rolling.at[i * 2]!, rolling.at[i * 2 + 1]!);
        return;
      }
      table.state.balls.forEach((b, i) => {
        if (i > 0 && !b.down) ball(i, b.x, b.y);
      });
      const cue = cueAt();
      if (placing() && aim && freeSpot(table.state.balls, aim.x, aim.y)) ball(0, aim.x, aim.y);
      else if (cue) {
        ball(0, cue.x, cue.y);
        if (myShot() && !placing() && aim) aimLine(cue);
      }
    }

    function settle(next: Table): void {
      const before = table?.state;
      table = next;
      rolling = null;
      if (before && next.state.winner !== null && before.winner === null) jingle(true);
      paint();
      words();
    }

    /** New news of the table; with `shot`, the balls roll there first. */
    function show(next: Table, shot?: Shot & { from: PoolState['balls'] }): void {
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
      placed = null;
      const balls = shot.from.map((b) => ({ ...b }));
      if (shot.x !== undefined) balls[0] = { x: shot.x, y: shot.y!, down: false };
      const frames = roll(balls, shot.vx, shot.vy, true).frames;
      strike(Math.min(1, Math.hypot(shot.vx, shot.vy) / MAX_SPEED));
      if (motionLevel() !== 'full') return settle(next);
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
    const now = (): Table => ({ state, names, here: [true, true], seat: null, shooter: state.turn });
    const table = tableView(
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

  async function online(): Promise<void> {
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
    const say = (msg: object): void => socket?.send(JSON.stringify({ t: 'pool', ...msg }));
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
    let sitting: { id: string; name: string } | null = null;
    let table: ReturnType<typeof tableView> | null = null;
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
          if (!table) {
            table = tableView((shot) => say({ a: 'shot', ...shot }), () => say({ a: 'again' }));
            body.replaceChildren(table.element, button('st-btn', 'Leave the table', getUp));
          }
          table.show({ state: msg.state, names: msg.names, here: msg.here, seat: msg.seat, shooter: msg.shooter }, msg.shot);
        } else if (msg.t === 'poolError' || msg.t === 'error') {
          if (table) table.refused(msg.text);
          else status.textContent = msg.text;
          // The table went while the line was down.
          if (msg.text === 'That table is gone.' && sitting) {
            sitting = null;
            table = null;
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

  menu();
}
