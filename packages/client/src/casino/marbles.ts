// Marble Race: pick how many marbles and how long, back one of them, and watch. The stake is taken
// at the start; the physics decides the winner; the profile pays when it is over. With friends, the
// server deals one seed and every screen runs the same race.
import { MARBLE_LENGTHS, MARBLE_SEATS, MOST_MARBLES, marbleBet, marblePays, seededRandom, versionProtocol, type MarbleLength, type MarbleServerMsg } from '@proxytable/shared';
import { findServer } from '../net/serverAddress.js';
import { act, myPlayerId, profile } from '../progress/profile.js';
import { button, make } from '../progress/ui.js';
import { motionLevel } from '../ui/motion.js';
import { HIGH, WIDE, createPainter, type Backer } from './marbleDraw.js';
import { MOST_SHOWN, STEP, makeRace, step, type Race } from './marbleSim.js';
import { knownName, type Machine } from './machine.js';
import { n, openRoom, type Room } from './room.js';
import { chips, clink, count as beep, crowd as cheer, jingle, obstacle, womp } from './sound.js';
import { keepKey, seatKey } from './tableKey.js';

const NAME_KEY = 'proxytable:name';
const RETRY_MS = 2000;
const COUNTDOWN_MS = 3000;
const CELEBRATE_MS = 3500;
/** The colour of each seat's marble. */
const SEAT_COLOURS = ['#ffd75e', '#ffffff', '#ff5fa8', '#5ff2ff'];

/** For a profile with no id (the testing screen): good for as long as the page is open. */
let passing = '';
const playerId = (): string => myPlayerId() ?? (passing ||= `guest-${crypto.getRandomValues(new Uint32Array(3)).join('-')}`);

/** What the screen in the hall shows: which race, and how far it has got. */
export interface RaceLook {
  table?: string;
  seed: number;
  count: number;
  seconds: number;
  /** Seconds of the race gone by. */
  time: number;
  backers: Backer[];
  banner: string;
  /** Only on show, before a race. */
  idle: boolean;
}
export const newSeed = (): number => Math.floor(Math.random() * 2 ** 31);

export function openMarbles(root: HTMLElement, onClose: () => void, machine?: Machine): () => void {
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
    input.addEventListener('change', () => {
      if (input === many) {
        many.value = String(marbles());
        changed();
      } else pick();
    });
    box.append(make('span', 'cs-label', label), input);
    return [box, input];
  };
  const [manyBox, many] = field('MARBLES', '10');
  const [mineBox, mine] = field('BET ON MARBLE #', '1');
  const [betBox, stakeBox] = field('BET', '25');
  many.min = '2';
  many.step = mine.step = stakeBox.step = '1';
  const whole = (input: HTMLInputElement): number => Math.floor(Number(input.value) || 0);
  const marbles = (): number => Math.max(2, Math.min(MOST_MARBLES, whole(many)));
  const picked = (): number => Math.max(1, Math.min(marbles(), whole(mine)));

  const lengths = MARBLE_LENGTHS.map((l) => button('st-btn cs-bet cs-length', `${l.name} ${l.seconds}s`, () => {
    length = l.id;
    changed();
  }));
  const stakeNow = (): number => Math.max(0, whole(stakeBox));
  const allIn = button('st-btn cs-bet cs-length', 'All in', () => {
    stakeBox.value = String(profile().rolls);
    room.draw();
    pick();
  });
  const go = button('cs-spin cs-race', 'Race', () => void (online ? sendReady() : start()));
  const betting = make('div', 'cs-controls');
  betting.append(betBox, allIn, go);
  const which = make('p', 'cs-which');

  // ---- with friends ----
  let socket: WebSocket | null = null;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let online = false;
  let sitting: { id: string; name: string } | null = null;
  let seats: Extract<MarbleServerMsg, { t: 'marbleTable' }> | null = null;
  const say = (msg: object): void => void (socket && socket.readyState !== 0 && socket.send(JSON.stringify({ t: 'marbles', ...msg })));
  const alone = button('st-btn cs-bet cs-length cs-alone', 'Alone', () => leaveFriends());
  const friends = button('st-btn cs-bet cs-length cs-friends', 'With friends', () => void joinFriends());
  const modes = make('div', 'cs-controls');
  modes.append(alone, friends);
  const lobby = make('div', 'cs-marble-lobby');

  const top = make('div', 'cs-controls');
  top.append(manyBox);
  const second = make('div', 'cs-controls');
  second.append(mineBox, ...lengths);
  const prize = make('b', 'cs-prize');
  const standing = make('p', 'cs-standing');
  const canvas = make('canvas', 'cs-marbles');
  canvas.width = WIDE;
  canvas.height = HIGH;
  const painter = createPainter(canvas);
  // The course on screen. During a race it takes the whole window, unless that is turned off.
  const track = make('div', 'cs-track');
  const shrink = button('st-btn cs-shrink', 'Show the controls', () => theatre(false));
  track.append(canvas, shrink);
  const theatre = (on: boolean): void => void track.classList.toggle('live', on);
  /** A course to look at before anything is raced. */
  const showSeed = newSeed();
  const showcase = makeRace(10, MARBLE_LENGTHS[0]!.seconds, seededRandom(showSeed));
  const tell = (seed: number, race: Race, backers: readonly Backer[], banner = '', idle = false): void => machine?.show({
    ...(seats ? { table: seats.id } : {}), seed, count: race.count, seconds: race.seconds, time: race.time, backers: [...backers], banner, idle,
  } satisfies RaceLook);
  /** Tells the last picture of a race again, with the table there is now. */
  let retell: (() => void) | null = null;
  /** Draws the finish of the last race again, once there is one. */
  let finish: (() => void) | null = null;
  let preview = true;
  // A few seconds in, so that there is something to see.
  for (let i = 0; i < 4 / STEP; i++) step(showcase);
  const show = (): void => {
    if (!canvas.isConnected) return;
    if (!preview) {
      finish?.();
      return retell?.();
    }
    painter.paint(showcase, [], '', true);
    tell(showSeed, showcase, [], '', true);
  };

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
      const bet = stakeNow();
      which.textContent = count > MOST_SHOWN
        ? 'With this many, you are given a pack of marbles at random: the number above does not matter.'
        : `Every marble wears a number, 1 to ${n(count)}. Type the one you think will finish first.`;
      lengths.forEach((b, i) => b.setAttribute('aria-pressed', String(MARBLE_LENGTHS[i]!.id === length)));
      alone.setAttribute('aria-pressed', String(!online));
      friends.setAttribute('aria-pressed', String(online));
      for (const control of [many, mine, stakeBox, allIn, ...lengths, alone, friends]) control.disabled = racing;
      const me = seats?.players[seats.seat];
      go.textContent = !online ? 'Race' : me?.ready ? 'Not ready' : 'Ready';
      go.disabled = racing || !marbleBet(bet, count) || profile().rolls < bet || (online && !me);
      lobby.hidden = !online;
      prize.textContent = `1 in ${n(count)} · a win pays ${n(marblePays(bet, count, length))} Pizza Rolls`;
    },
  });
  track.append(standing);
  const deck = make('div', 'cs-deck');
  deck.append(modes, top, second, betting);
  room.play.append(track, lobby, deck, prize, which);
  room.said.textContent = 'Back a marble and start the race.';
  room.draw();
  show();
  if (machine?.join) void joinFriends(machine.join);
  if (typeof ResizeObserver === 'function') new ResizeObserver(show).observe(canvas);

  /** Runs a race on screen to its winner. `backers[0]` is the one the line under the course follows. */
  function run(seed: number, race: Race, backers: readonly Backer[], mineCalled: string, crowd: boolean, done: (winner: number) => void): void {
    const stand = (): void => {
      const yours = backers[0]!.marble;
      let place = 1;
      for (let i = 0; i < race.count; i++) if (race.y[i]! > race.y[yours]!) place += 1;
      standing.textContent = `${mineCalled}: ${n(place)} of ${n(race.count)} · ${Math.round(Math.min(1, race.lead / race.finish) * 100)}% run`;
    };
    const advance = (steps: number): void => {
      for (let i = 0; i < steps && race.winner === null; i++) step(race);
    };
    const settle = (): void => {
      stand();
      // At the size the course has now: it may just have left the whole window.
      finish = () => painter.paint(race, backers);
      finish();
      done(race.winner ?? race.leader);
    };
    const name = sitting?.name || knownName();
    /** To the others you are not YOU. */
    const others = backers.map((b, i) => (i ? b : { ...b, label: name }));
    clearTimeout(timer);
    preview = false;
    finish = null;
    if (motionLevel() !== 'full') {
      // A few milliseconds at a time: thousands of marbles take long enough to freeze the screen.
      const slice = (): void => {
        const began = Date.now();
        while (race.winner === null && race.time < race.seconds * 4 && Date.now() - began < 30) advance(1);
        if (race.winner === null && race.time < race.seconds * 4) {
          timer = setTimeout(() => {
            // Left while they were running.
            if (canvas.isConnected) slice();
          }, 0);
          return;
        }
        // Only the finish is drawn (by settle): with motion off nothing is shown moving.
        retell = () => tell(seed, race, others);
        retell();
        settle();
      };
      return slice();
    }
    let was = Date.now();
    const from = was;
    /** The last count of the start that was sounded. */
    let said = '';
    /** When the line was crossed, on the screen's clock. */
    let over = 0;
    let words = '';
    theatre(true);
    painter.paint(race, backers, '3');
    tell(seed, race, others, '3');
    /** Race time owed to the screen but not yet stepped, in seconds. */
    let owed = 0;
    // A throwaway race, run behind the countdown: the browser has then made the race code fast before
    // it is needed, not during the first moments of the real one.
    setTimeout(() => {
      const warm = makeRace(Math.min(race.count, 60), race.seconds, Math.random);
      for (let i = 0; i < 600 && warm.winner === null; i++) step(warm);
    }, 200);
    // One picture for each the screen shows; a hidden window shows none, so a timer stands in.
    const next = (): void => {
      let ran = false;
      const once = (): void => {
        if (ran) return;
        ran = true;
        clearTimeout(timer);
        frame();
      };
      timer = setTimeout(once, typeof requestAnimationFrame === 'function' ? 100 : 16);
      if (typeof requestAnimationFrame === 'function') requestAnimationFrame(once);
    };
    const frame = (): void => {
      // Left while they were running.
      if (!canvas.isConnected) return;
      const now = Date.now();
      const waited = now - from;
      const passed = Math.min(0.1, (now - was) / 1000);
      was = now;
      let banner = '';
      if (waited < COUNTDOWN_MS) banner = String(Math.ceil((COUNTDOWN_MS - waited) / 1000));
      else if (over) {
        // Fireworks for a while before the stakes are settled.
        banner = words;
        if (now - over > CELEBRATE_MS) {
          theatre(false);
          return settle();
        }
      } else {
        if (waited < COUNTDOWN_MS + 700) banner = 'GO!';
        // The last stretch is shown at half speed. The steps are the same ones, so is the winner.
        const pace = race.lead > race.finish * 0.93 ? 0.45 : 1;
        // At most four steps a picture: a machine that cannot keep up runs in slow motion, smoothly.
        owed = Math.min(4 * STEP, owed + passed * pace);
        const steps = Math.floor(owed / STEP);
        owed -= steps * STEP;
        advance(steps);
        if (Math.random() < passed * 15) clink();
        // Before the painter takes them.
        // Only what the camera has in view is heard.
        for (const hit of race.hits) if (painter.shows(hit.y)) obstacle[hit.kind]();
        stand();
        if (race.winner !== null || race.time > race.seconds * 4) {
          over = now;
          const winner = race.winner ?? race.leader;
          const backer = backers.find((b) => b.marble === winner);
          // In a crowd the first across is a pack, and a photo finish follows.
          words = crowd ? (backer ? `${backer === backers[0] ? 'YOUR' : backer.label} PACK IS FIRST!` : 'PHOTO FINISH!')
            : backer ? (backer === backers[0] ? 'YOU WIN!' : `${backer.label} WINS!`) : `NO. ${winner + 1} WINS!`;
          painter.celebrate(race);
          cheer();
          banner = words;
        }
      }
      const call = banner === 'GO!' || /^\d$/.test(banner) ? banner : '';
      if (call && call !== said) beep(call === 'GO!');
      said = call;
      painter.paint(race, backers, banner);
      retell = () => tell(seed, race, others, banner === 'YOU WIN!' ? `${name.toUpperCase()} WINS!` : banner.replace(/^YOUR /, `${name.toUpperCase()}’S `));
      retell();
      next();
    };
    next();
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
    const bet = stakeNow();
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
    chips(5);
    const seed = newSeed();
    const race = makeRace(count, seconds(), seededRandom(seed));
    // In a crowd too big to race, each marble on the course is a pack, and yours is in one of them.
    const packed = count > race.count;
    const yours = packed ? Math.floor(Math.random() * race.count) : yourNumber - 1;
    room.said.textContent = packed ? `Each marble you see is a pack of about ${n(Math.round(count / race.count))}. Yours is in the gold one.` : 'And they’re off!';
    room.draw();
    const name = packed ? 'Your pack' : `Marble ${n(yourNumber)}`;
    run(seed, race, [{ marble: yours, label: 'YOU', colour: SEAT_COLOURS[0]! }], name, packed, async (winner) => {
      // A pack that wins has a photo finish among its own, so the chance stays one in the whole field.
      const won = winner === yours && (!packed || Math.random() < race.count / count);
      await act({ k: 'marbleEnd', race: taken.id, won });
      racing = false;
      if (won) {
        room.said.textContent = `Your marble wins! You won ${n(marblePays(bet, count, length))} Pizza Rolls.`;
        jingle(count >= 10);
      } else {
        womp();
        room.said.textContent = winner === yours ? 'Your pack got there first, but another marble in it took the photo finish.' : packed ? 'Another pack got there first.' : `Marble ${n(winner + 1)} wins. Better luck next race.`;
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
    if (online && seats) say({ a: 'pick', marble: picked(), bet: stakeNow() });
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
    show();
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
      stakeBox.value = String(msg.players[msg.seat]?.bet ?? 25);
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
    show();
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
    // The lots are drawn from numbers of their own: who only looks on draws none, and must see the same race.
    const random = seededRandom(msg.seed + 1);
    const race = makeRace(count, seconds(), seededRandom(msg.seed));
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
    run(msg.seed, race, backers, packed ? 'Your pack' : `Marble ${n(me.marble)}`, packed, async (winner) => {
      const first = msg.players.find((_, i) => slots[i] === winner);
      const takes = first && (!packed || photo < race.count / count) ? first : null;
      if (!('reason' in taken)) await act({ k: 'marbleEnd', race: taken.id, won: takes === me });
      racing = false;
      if (takes === me && !('reason' in taken)) {
        room.said.textContent = `Your marble wins! You won ${n(marblePays(me.bet, count, length))} Pizza Rolls.`;
        jingle(true);
      } else {
        womp();
        room.said.textContent = takes ? `${takes.name}’s marble wins!` : first ? 'A backed pack got there first, but another marble in it took the photo finish.' : packed ? 'Nobody’s pack got there first.' : `Marble ${n(winner + 1)} wins. Nobody backed it.`;
      }
      if (seats) players(seats);
      else room.draw();
    });
  }

  async function joinFriends(join?: string): Promise<void> {
    if (online || racing) return;
    online = true;
    if (join) sitting = { id: join, name: knownName() };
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
      if (who) say({ a: 'open', name: who, playerId: playerId(), key: seatKey() });
    });
    const front = [status, nameBox, open, list];
    lobby.replaceChildren(...front);

    function connect(): void {
      const ws = new WebSocket(url!, versionProtocol());
      socket = ws;
      ws.onopen = () => {
        if (ws !== socket) return;
        if (sitting) say({ a: 'sit', table: sitting.id, name: sitting.name, playerId: playerId(), key: seatKey(sitting.id) });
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
              if (who) say({ a: 'sit', table: t.id, name: who, playerId: playerId(), key: seatKey(t.id) });
            }));
            return row;
          }));
        } else if (msg.t === 'marbleTable') {
          keepKey(msg.id);
          players(msg);
        } else if (msg.t === 'marbleGo') void together(msg);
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

  return () => room.leave();
}
