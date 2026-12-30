// Marble Race: pick how many marbles and how long, back one of them, and watch. The stake is taken
// at the start; the physics decides the winner; the profile pays when it is over. With friends, the
// server deals one seed and every screen runs the same race.
import { MARBLE_LENGTHS, MARBLE_SEATS, MOST_MARBLES, marblePays, seededRandom, versionProtocol, type MarbleLength, type MarbleServerMsg } from '@proxytable/shared';
import { findServer } from '../net/serverAddress.js';
import { act, myPlayerId, profile } from '../progress/profile.js';
import { button, make } from '../progress/ui.js';
import { motionLevel } from '../ui/motion.js';
import { STEP, makeRace, step, type Race } from './marbleSim.js';
import { betRow, n, openRoom, type Room } from './room.js';
import { jingle, thunk, tick } from './sound.js';

const WIDE = 640;
const HIGH = 480;
const QUICK = [2, 10, 100, 1000, 1_000_000];
const NAME_KEY = 'proxytable:name';
const RETRY_MS = 2000;
/** The colour of each seat's marble. */
const SEAT_COLOURS = ['#ffd75e', '#ffffff', '#ff5fa8', '#5ff2ff'];

/** Someone's marble in a race: what it is called on the course, and its colour. */
interface Backer { marble: number; label: string; colour: string }

/** For a profile with no id (the testing screen): good for as long as the page is open. */
let passing = '';
const playerId = (): string => myPlayerId() ?? (passing ||= `guest-${crypto.getRandomValues(new Uint32Array(3)).join('-')}`);
const hue = (i: number): string => `hsl(${(i * 137.5) % 360} 78% 58%)`;
const short = (x: number): string => (x >= 1_000_000 ? `${x / 1_000_000}M` : x >= 1000 ? `${x / 1000}K` : String(x));

export function openMarbles(root: HTMLElement, onClose: () => void): void {
  let length: MarbleLength = 'short';
  let racing = false;
  let timer: ReturnType<typeof setInterval> | undefined;

  const field = (label: string, value: string): [HTMLElement, HTMLInputElement] => {
    const box = make('label', 'cs-field');
    const input = make('input');
    input.type = 'number';
    input.min = '1';
    input.value = value;
    input.addEventListener('input', () => room.draw());
    // Sent to the table once typed, not at every keystroke.
    input.addEventListener('change', () => (input === many ? changed() : pick()));
    box.append(make('span', 'cs-label', label), input);
    return [box, input];
  };
  const [manyBox, many] = field('MARBLES', '10');
  const [mineBox, mine] = field('YOUR MARBLE', '1');
  many.min = '2';
  const whole = (input: HTMLInputElement): number => Math.floor(Number(input.value) || 0);
  const marbles = (): number => Math.max(2, Math.min(MOST_MARBLES, whole(many)));
  const picked = (): number => Math.max(1, Math.min(marbles(), whole(mine)));

  const quick = QUICK.map((count) => button('st-btn cs-bet', short(count), () => {
    many.value = String(count);
    changed();
  }));
  const lengths = MARBLE_LENGTHS.map((l) => button('st-btn cs-bet cs-length', `${l.name} ${l.seconds}s`, () => {
    length = l.id;
    changed();
  }));
  const bets = betRow(() => {
    room.draw();
    pick();
  });
  const go = button('cs-spin cs-race', 'Race', () => void (online ? sendReady() : start()));
  bets.element.append(go);

  // ---- with friends ----
  let socket: WebSocket | null = null;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let online = false;
  let sitting: { id: string; name: string } | null = null;
  let seats: Extract<MarbleServerMsg, { t: 'marbleTable' }> | null = null;
  const say = (msg: object): void => socket?.send(JSON.stringify({ t: 'marbles', ...msg }));
  const alone = button('st-btn cs-bet cs-length cs-alone', 'Alone', () => leaveFriends());
  const friends = button('st-btn cs-bet cs-length cs-friends', 'With friends', () => void joinFriends());
  const modes = make('div', 'cs-controls');
  modes.append(alone, friends);
  const lobby = make('div', 'cs-marble-lobby');

  const top = make('div', 'cs-controls');
  top.append(manyBox, ...quick);
  const second = make('div', 'cs-controls');
  second.append(mineBox, ...lengths);
  const prize = make('b', 'cs-prize');
  const standing = make('p', 'cs-standing');
  const canvas = make('canvas', 'cs-marbles');
  canvas.width = WIDE;
  canvas.height = HIGH;

  const room: Room = openRoom(root, () => {
    leaveFriends();
    onClose();
  }, {
    game: 'marbles',
    title: 'Marble Race',
    pays: MARBLE_LENGTHS.map((l) => [`${l.name} race, about ${l.seconds} seconds`, `${l.share}× each marble`] as const),
    footnote: 'A win pays your bet × the marbles × the figure above: two marbles, short, is 1.8× your bet. Leaving during a race loses the bet.',
    draw() {
      const count = marbles();
      bets.draw();
      quick.forEach((b, i) => b.setAttribute('aria-pressed', String(QUICK[i] === count)));
      lengths.forEach((b, i) => b.setAttribute('aria-pressed', String(MARBLE_LENGTHS[i]!.id === length)));
      alone.setAttribute('aria-pressed', String(!online));
      friends.setAttribute('aria-pressed', String(online));
      for (const control of [many, mine, ...quick, ...lengths, alone, friends]) control.disabled = racing;
      const me = seats?.players[seats.seat];
      go.textContent = !online ? 'Race' : me?.ready ? 'Not ready' : 'Ready';
      go.disabled = racing || profile().rolls < bets.bet || (online && !me);
      lobby.hidden = !online;
      prize.textContent = `1 in ${n(count)} · a win pays ${n(marblePays(bets.bet, count, length))} Pizza Rolls`;
    },
  });
  room.play.append(modes, lobby, top, second, prize, canvas, standing, bets.element);
  room.said.textContent = 'Back a marble and start the race.';
  room.draw();

  /** The course around the leader, with each backer's marble marked. */
  function paint(race: Race, backers: readonly Backer[]): void {
    const g = canvas.getContext?.('2d');
    if (!g) return;
    const scale = WIDE / race.width;
    const view = HIGH / scale;
    const from = Math.max(-view * 0.35, Math.min(race.finish - view * 0.7, race.y[race.leader]! - view * 0.6));
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = '#10202c';
    g.fillRect(0, 0, WIDE, HIGH);
    g.setTransform(scale, 0, 0, scale, 0, -from * scale);
    g.lineCap = 'round';
    g.fillStyle = '#f4ecd8';
    for (let x = 0; x < race.width; x += 24) g.fillRect(x, race.finish + ((x / 24) % 2) * 8, 24, 8);
    const near = (y: number): boolean => y > from - 120 && y < from + view + 120;
    g.fillStyle = '#e8b64a';
    for (const p of race.pegs) {
      if (!near(p.y)) continue;
      g.beginPath();
      g.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      g.fill();
    }
    g.strokeStyle = '#7fa7c4';
    g.lineWidth = 6;
    for (const s of race.ramps) {
      if (!near(s.y1)) continue;
      g.beginPath();
      g.moveTo(s.x1, s.y1);
      g.lineTo(s.x2, s.y2);
      g.stroke();
    }
    g.strokeStyle = '#ff6b4a';
    g.lineWidth = 8;
    for (const s of race.spinners) {
      if (!near(s.y)) continue;
      const turn = s.phase + s.speed * race.time;
      g.beginPath();
      g.moveTo(s.x - Math.cos(turn) * s.half, s.y - Math.sin(turn) * s.half);
      g.lineTo(s.x + Math.cos(turn) * s.half, s.y + Math.sin(turn) * s.half);
      g.stroke();
    }
    const marble = (i: number, colour: string): void => {
      g.fillStyle = colour;
      g.beginPath();
      g.arc(race.x[i]!, race.y[i]!, race.r, 0, Math.PI * 2);
      g.fill();
      if (race.count > 200) return;
      g.fillStyle = 'rgba(255,255,255,.55)';
      g.beginPath();
      g.arc(race.x[i]! - race.r * 0.32, race.y[i]! - race.r * 0.32, race.r * 0.28, 0, Math.PI * 2);
      g.fill();
    };
    if (race.count <= 200) {
      for (let i = 0; i < race.count; i++) if (near(race.y[i]!)) marble(i, hue(i));
    } else {
      // A crowd is a few dots wide on screen: squares, a colour at a time, are far quicker to draw.
      const r = race.r;
      for (let shade = 0; shade < 8; shade++) {
        g.fillStyle = hue(shade);
        for (let i = shade; i < race.count; i += 8) {
          if (near(race.y[i]!)) g.fillRect(race.x[i]! - r * 0.89, race.y[i]! - r * 0.89, r * 1.78, r * 1.78);
        }
      }
    }
    // Each backer's marble: its colour, a white ring, and a pointer big enough to find in a crowd.
    g.textAlign = 'center';
    for (const { marble: i, label, colour } of backers) {
      marble(i, colour);
      const x = race.x[i]!;
      const y = Math.max(from + 40, Math.min(from + view - 12, race.y[i]!));
      g.strokeStyle = '#fff';
      g.lineWidth = 3 / Math.min(1, scale);
      g.beginPath();
      g.arc(x, race.y[i]!, race.r + 3, 0, Math.PI * 2);
      g.stroke();
      g.fillStyle = colour;
      g.font = `bold ${14 / scale}px system-ui, sans-serif`;
      g.fillText(`${label} ▼`, x, y - race.r - 8 / scale);
    }
  }

  /** Runs a race on screen to its winner. `backers[0]` is the one the line under the course follows. */
  function run(race: Race, backers: readonly Backer[], mineCalled: string, done: (winner: number) => void): void {
    const stand = (): void => {
      const yours = backers[0]!.marble;
      let place = 1;
      for (let i = 0; i < race.count; i++) if (race.y[i]! > race.y[yours]!) place += 1;
      standing.textContent = `${mineCalled}: ${n(place)} of ${n(race.count)} · ${Math.round(Math.min(1, race.lead / race.finish) * 100)}% run`;
    };
    const advance = (steps: number): void => {
      for (let i = 0; i < steps && race.winner === null; i++) step(race);
    };
    const end = (): void => {
      clearInterval(timer);
      paint(race, backers);
      stand();
      done(race.winner ?? race.leader);
    };
    if (motionLevel() !== 'full') {
      while (race.winner === null && race.time < race.seconds * 4) advance(120);
      return end();
    }
    let was = Date.now();
    let clicks = 0;
    paint(race, backers);
    clearInterval(timer);
    timer = setInterval(() => {
      // Left while they were running.
      if (!canvas.isConnected) return clearInterval(timer);
      const now = Date.now();
      // At most four steps a frame: a machine that cannot keep up runs the race in slow motion, smoothly.
      advance(Math.max(1, Math.min(4, Math.round((now - was) / 1000 / STEP))));
      was = now;
      if (++clicks % 40 === 0) tick();
      paint(race, backers);
      stand();
      if (race.winner !== null || race.time > race.seconds * 4) end();
    }, 16);
  }

  /** Takes the stake; null if the profile would not. */
  async function stakeRace(bet: number, count: number): Promise<{ id: number } | { reason: string }> {
    const came = await act({ k: 'marbleStart', bet, marbles: count, length });
    if (!came.ok) return { reason: came.reason ?? 'That did not go through.' };
    return { id: profile().casinoStats?.marbles?.plays ?? 0 };
  }

  const seconds = (): number => MARBLE_LENGTHS.find((l) => l.id === length)!.seconds;

  async function start(): Promise<void> {
    if (racing) return;
    racing = true;
    const bet = bets.bet;
    const count = marbles();
    const yourNumber = picked();
    many.value = String(count);
    mine.value = String(yourNumber);
    const taken = await stakeRace(bet, count);
    if ('reason' in taken) {
      racing = false;
      room.said.textContent = taken.reason;
      return room.draw();
    }
    const race = makeRace(count, seconds(), Math.random);
    // In a crowd too big to race, each marble on the course is a pack, and yours is in one of them.
    const packed = count > race.count;
    const yours = packed ? Math.floor(Math.random() * race.count) : yourNumber - 1;
    room.said.textContent = packed ? `Each marble you see is a pack of about ${n(Math.round(count / race.count))}. Yours is in the gold one.` : 'And they’re off!';
    room.draw();
    const name = packed ? 'Your pack' : `Marble ${n(yourNumber)}`;
    run(race, [{ marble: yours, label: 'YOU', colour: SEAT_COLOURS[0]! }], name, async (winner) => {
      // A pack that wins has a photo finish among its own, so the chance stays one in the whole field.
      const won = winner === yours && (!packed || Math.random() < race.count / count);
      await act({ k: 'marbleEnd', race: taken.id, won });
      racing = false;
      if (won) {
        room.said.textContent = `Your marble wins! You won ${n(marblePays(bet, count, length))} Pizza Rolls.`;
        jingle(count >= 10);
      } else {
        room.said.textContent = winner === yours ? 'Your pack got there first, but another marble in it took the photo finish.' : packed ? 'Another pack got there first.' : `Marble ${n(winner + 1)} wins. Better luck next race.`;
        thunk(0);
      }
      room.draw();
    });
  }

  // ---- with friends ----------------------------------------------------------------------------

  /** The shared race was changed here: tell the table. */
  function changed(): void {
    room.draw();
    if (online && seats) say({ a: 'set', marbles: marbles(), length });
  }

  /** One's own marble or bet was changed. */
  function pick(): void {
    if (online && seats) say({ a: 'pick', marble: picked(), bet: bets.bet });
  }

  function sendReady(): void {
    const me = seats?.players[seats.seat];
    if (!me || racing) return;
    // What is on screen goes first, in case a box was typed in and not yet sent.
    if (!me.ready) pick();
    say({ a: 'ready', ready: !me.ready });
  }

  function leaveFriends(): void {
    if (!online) return;
    say({ a: 'leave' });
    online = false;
    clearTimeout(retry);
    socket?.close();
    socket = null;
    sitting = null;
    seats = null;
    lobby.replaceChildren();
    room.said.textContent = 'Back a marble and start the race.';
    room.draw();
  }

  function players(msg: Extract<MarbleServerMsg, { t: 'marbleTable' }>): void {
    seats = msg;
    sitting = { id: msg.id, name: msg.players[msg.seat]?.name ?? '' };
    // A race on screen keeps its own settings until it ends.
    if (!racing) {
      length = msg.length;
      many.value = String(msg.marbles);
      mine.value = String(msg.players[msg.seat]?.marble ?? 1);
    }
    const rows = msg.players.flatMap((who, i) => {
      if (!who) return [];
      const row = make('div', 'pg-line');
      const label = make('span', '', `${who.name}${i === msg.seat ? ' (you)' : ''}: marble ${n(who.marble)}, bets ${who.bet}`);
      label.setAttribute('style', `color: ${SEAT_COLOURS[i]}`);
      row.append(label, make('b', who.ready ? 'cs-ready' : '', !who.here ? 'Disconnected' : who.ready ? 'Ready' : 'Not ready'));
      return [row];
    });
    const seated = rows.length;
    lobby.replaceChildren(
      make('p', 'pg-dim', seated < 2 ? `Waiting for friends (up to ${MARBLE_SEATS}). They join this table from With friends.` : 'The race starts when everyone is ready. Anyone can change the marbles or length.'),
      ...rows,
    );
    room.draw();
  }

  async function together(msg: Extract<MarbleServerMsg, { t: 'marbleGo' }>): Promise<void> {
    const seat = seats?.seat ?? 0;
    const me = msg.players.find((p) => p.seat === seat);
    if (!me) return;
    racing = true;
    length = msg.length;
    const count = msg.marbles;
    many.value = String(count);
    mine.value = String(me.marble);
    const taken = await stakeRace(me.bet, count);
    // Every screen draws the same numbers in the same order, so all see one race and one finish.
    const random = seededRandom(msg.seed);
    const race = makeRace(count, seconds(), random);
    const packed = count > race.count;
    const slots: number[] = [];
    for (const p of msg.players) {
      let slot = packed ? Math.floor(random() * race.count) : p.marble - 1;
      while (slots.includes(slot)) slot = (slot + 1) % race.count;
      slots.push(slot);
    }
    const photo = random();
    const at = msg.players.indexOf(me);
    const backers = msg.players.map((p, i) => ({ marble: slots[i]!, label: i === at ? 'YOU' : p.name, colour: SEAT_COLOURS[p.seat]! }));
    backers.unshift(...backers.splice(at, 1));
    room.said.textContent = 'reason' in taken ? `${taken.reason} You are only watching.` : packed ? `Each marble you see is a pack of about ${n(Math.round(count / race.count))}.` : 'And they’re off!';
    room.draw();
    run(race, backers, packed ? 'Your pack' : `Marble ${n(me.marble)}`, async (winner) => {
      const first = msg.players.find((_, i) => slots[i] === winner);
      const takes = first && (!packed || photo < race.count / count) ? first : null;
      if (!('reason' in taken)) await act({ k: 'marbleEnd', race: taken.id, won: takes === me });
      racing = false;
      if (takes === me && !('reason' in taken)) {
        room.said.textContent = `Your marble wins! You won ${n(marblePays(me.bet, count, length))} Pizza Rolls.`;
        jingle(true);
      } else {
        room.said.textContent = takes ? `${takes.name}’s marble wins!` : first ? 'A backed pack got there first, but another marble in it took the photo finish.' : packed ? 'Nobody’s pack got there first.' : `Marble ${n(winner + 1)} wins. Nobody backed it.`;
        thunk(0);
      }
      if (seats) players(seats);
    });
  }

  async function joinFriends(): Promise<void> {
    if (online || racing) return;
    online = true;
    const status = make('p', 'pg-dim', 'Looking for the game server…');
    lobby.replaceChildren(status);
    room.draw();
    const url = await findServer();
    if (!online || !canvas.isConnected) return;
    if (!url) {
      status.textContent = 'No game server is answering. Set one on the home screen.';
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
    const named = (): string | null => {
      const typed = nameBox.value.trim();
      if (!typed) status.textContent = 'Type your name first.';
      return typed || null;
    };
    const open = button('cs-bet cs-all cs-open', 'Open a table', () => {
      const who = named();
      if (who) say({ a: 'open', name: who, playerId: playerId() });
    });
    const front = [status, nameBox, open, list];
    lobby.replaceChildren(...front);

    function connect(): void {
      const ws = new WebSocket(url!, versionProtocol());
      socket = ws;
      ws.onopen = () => {
        if (ws !== socket) return;
        if (sitting) say({ a: 'sit', table: sitting.id, name: sitting.name, playerId: playerId() });
        else say({ a: 'list' });
      };
      ws.onmessage = (event) => {
        if (ws !== socket || !canvas.isConnected || typeof event.data !== 'string') return;
        let msg: MarbleServerMsg | { t: 'error'; text: string };
        try {
          msg = JSON.parse(event.data) as typeof msg;
        } catch {
          return;
        }
        if (msg.t === 'marbleTables') {
          status.textContent = msg.tables.length ? 'Sit down at a table, or open your own.' : 'No tables yet. Open one and tell your friends.';
          list.replaceChildren(...msg.tables.map((t) => {
            const row = make('div', 'pg-line');
            const there = t.names.filter(Boolean);
            row.append(make('span', '', `${there.join(', ')} (${there.length} of ${MARBLE_SEATS})`), button('cs-bet cs-all', 'Sit down', () => {
              const who = named();
              if (who) say({ a: 'sit', table: t.id, name: who, playerId: playerId() });
            }));
            return row;
          }));
        } else if (msg.t === 'marbleTable') players(msg);
        else if (msg.t === 'marbleGo') void together(msg);
        else if (msg.t === 'marbleError' || msg.t === 'error') {
          room.said.textContent = msg.text;
          if (msg.text === 'That table is gone.' && sitting) {
            sitting = null;
            seats = null;
            lobby.replaceChildren(...front);
            say({ a: 'list' });
          } else if (seats) players(seats);
        }
      };
      ws.onclose = () => {
        if (ws !== socket) return;
        room.said.textContent = 'The connection dropped. Reconnecting…';
        retry = setTimeout(connect, RETRY_MS);
      };
    }
    connect();
  }
}
