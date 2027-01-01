// Games of a steady hand and quick fingers: Jenga, Don't Break the Ice, Operation and Hungry Hungry
// Hippos; and the I Spy books. How steady the hand was is told by who plays.
import { LEVEL, best, int, pick, range, shuffle, who, whole, type Random, type TableGame } from './game.js';

const steadiness = (v: unknown): number => (typeof v === 'number' && v >= 0 && v <= 1 ? v : 1);

// ---- Jenga ---------------------------------------------------------------------------------------

export interface JengaState {
  /** Layers from the foot up, each of three places: how far a block is out of line, or null where it is gone. */
  layers: (number | null)[][];
  turn: number;
  moves: number;
  /** How the tower leans, 0 to 1: at 1 it falls. */
  lean: number;
  last: { layer: number; place: number; by: number; fell: boolean } | null;
  fell: number | null;
  said: string;
  level: number;
}
/** How hard the blocks above press on a layer, and how far off its middle; 1 falls. */
export function strain(layers: JengaState['layers'], without?: { layer: number; place: number }): number {
  let most = 0;
  const has = (l: number, p: number): boolean => layers[l]?.[p] !== null && layers[l]?.[p] !== undefined && !(without && without.layer === l && without.place === p);
  for (let l = layers.length - 2; l >= 0; l--) {
    const on = range(3).filter((p) => has(l, p));
    if (!on.length) return 2;
    // The middle of what is above, along and across this layer's blocks.
    let sum = 0;
    let many = 0;
    for (let k = l + 1; k < layers.length; k++) for (const p of range(3)) if (has(k, p)) {
      many += 1;
      if (k % 2 === l % 2) sum += p - 1;
    }
    const middle = many ? sum / many : 0;
    const [low, high] = [Math.min(...on) - 0.5 - 1, Math.max(...on) + 0.5 - 1];
    const room = Math.min(middle - low, high - middle);
    if (room <= 0) return 2;
    const width = on.length === 3 ? 0 : on.length === 2 ? (has(l, 1) ? 0.2 : 0.06) : 0.42;
    most = Math.max(most, width + Math.max(0, 0.5 - room) * 1.2 + (on.length === 1 ? many * 0.004 : 0));
  }
  return most;
}
/** Any block but those of the top, or of the one under an unfinished top. */
export const jengaFree = (s: Pick<JengaState, 'layers'>): { layer: number; place: number }[] => {
  const top = s.layers.length - 1;
  const last = s.layers[top]!.every((b) => b !== null) ? top : top - 1;
  return s.layers.slice(0, last).flatMap((l, layer) => l.flatMap((b, place) => (b === null ? [] : [{ layer, place }])));
};
export const JENGA: TableGame<JengaState> = {
  kind: 'jenga',
  name: 'Jenga',
  seats: [1, 2, 3, 4, 5, 6],
  options: [LEVEL],
  deal: (players, o, random) => ({ layers: range(18).map(() => range(3).map(() => random() * 0.1 - 0.05)), turn: players > 1 ? int(random, players) : 0, moves: 0, lean: 0, last: null, fell: null, said: '', level: Number(o.level), players }) as JengaState & { players: number },
  turn: (s) => (s.fell === null ? [s.turn] : []),
  play(s, seat, m, random) {
    if (s.fell !== null) return 'The game is over.';
    if (s.turn !== seat) return 'It is not your turn.';
    const { players } = s as JengaState & { players: number };
    if (!jengaFree(s).some((b) => b.layer === m?.layer && b.place === m?.place)) return 'That block cannot be taken.';
    const { layer, place } = m as { layer: number; place: number };
    // A hand that shakes moves the whole tower.
    const shake = steadiness(m.shake);
    const before = strain(s.layers);
    const after = strain(s.layers, { layer, place });
    s.lean = Math.min(1, s.lean + shake * 0.16 + Math.max(0, after - before) * 0.12 + (s.layers.length > 24 ? 0.01 : 0));
    const risk = after >= 2 ? 1 : Math.max(0, after - 0.5) * 0.25 + Math.max(0, s.lean - 0.3) * 0.5 + shake ** 3 * 0.75;
    const fell = after >= 2 || s.lean >= 1 || random() < risk;
    s.last = { layer, place, by: seat, fell };
    s.moves += 1;
    if (fell) {
      s.fell = seat;
      s.said = `${who(seat)} brings the tower down after ${s.moves - 1} ${s.moves === 2 ? 'block' : 'blocks'}`;
      return;
    }
    s.layers[layer]![place] = null;
    const off = random() * 0.16 - 0.08 + shake * (random() - 0.5) * 0.3;
    const top = s.layers.at(-1)!;
    if (top.every((b) => b !== null)) s.layers.push([off, null, null]);
    else top[top.indexOf(null)] = off;
    s.said = shake > 0.6 ? 'That was close!' : '';
    s.turn = (seat + 1) % players;
  },
  bot(s, _, random) {
    const free = shuffle(jengaFree(s), random).map((b) => ({ ...b, risk: strain(s.layers, b) })).sort((a, b) => a.risk - b.risk);
    const sloppy = [0.55, 0.34, 0.2][s.level - 1]!;
    const it = s.level === 1 ? pick(free.slice(0, 8), random) : free[0]!;
    return { layer: it.layer, place: it.place, shake: Math.min(1, random() * sloppy * 1.6) };
  },
  see: ({ level: _, ...s }) => s,
  over(s) {
    const { players } = s as JengaState & { players: number };
    return s.fell === null ? null : players === 1 ? [] : range(players).filter((i) => i !== s.fell);
  },
  pace: 2200,
  clock: 60,
};

// ---- Don't Break the Ice -------------------------------------------------------------------------

export const ICE = 7;
/** The bear stands on the four blocks in the middle... of a 7 by 7 floor, on the one in the middle and those beside it. */
export const BEAR: readonly number[] = [24, 17, 23, 25, 31];
export interface IceState { ice: boolean[]; /** Cracks in a block; at 2 it drops. */ cracks: number[]; turn: number; players: number; last: { at: number; gone: number[]; by: number } | null; fell: number | null; taps: number; out: number[]; said: string }
/** The blocks that stay up: each is held from both sides one way or the other. */
export function held(ice: readonly boolean[]): boolean[] {
  const now = [...ice];
  for (let changed = true; changed;) {
    changed = false;
    for (const i of range(ICE * ICE)) {
      if (!now[i]) continue;
      const x = i % ICE;
      const y = Math.floor(i / ICE);
      const at = (dx: number, dy: number): boolean => x + dx < 0 || y + dy < 0 || x + dx >= ICE || y + dy >= ICE || now[(y + dy) * ICE + x + dx]!;
      if ((at(-1, 0) && at(1, 0)) || (at(0, -1) && at(0, 1))) continue;
      now[i] = false;
      changed = true;
    }
  }
  return now;
}
const afterTap = (ice: readonly boolean[], at: number): boolean[] => held(ice.map((b, i) => b && i !== at));
export const ICEBREAK: TableGame<IceState> = {
  kind: 'icebreak',
  name: 'Break the Ice',
  seats: [2, 3, 4],
  options: [],
  deal: (players, _, random) => ({ ice: range(ICE * ICE).map(() => true), cracks: range(ICE * ICE).map(() => 0), turn: int(random, players), players, last: null, fell: null, taps: 0, out: [], said: '' }),
  turn: (s) => (s.fell === null ? [s.turn] : []),
  play(s, seat, m, random) {
    if (s.fell !== null) return 'The game is over.';
    if (s.turn !== seat) return 'It is not your turn.';
    if (!whole(m?.at, 0, ICE * ICE - 1) || !s.ice[m.at]) return 'Tap a block of ice.';
    if (BEAR.includes(m.at)) return 'Not under the bear!';
    s.taps += 1;
    // It may take a second tap.
    s.cracks[m.at]! += 1;
    if (s.cracks[m.at]! < 2 && random() < 0.35) {
      s.last = { at: m.at, gone: [], by: seat };
      s.said = 'It cracks… tap again!';
      return;
    }
    const next = afterTap(s.ice, m.at);
    const gone = range(ICE * ICE).filter((i) => s.ice[i] && !next[i]);
    s.ice = next;
    s.last = { at: m.at, gone, by: seat };
    s.said = gone.length > 3 ? `${gone.length} blocks go down!` : '';
    if (BEAR.filter((i) => !next[i]).length > 2 || !next[24]) {
      s.fell = seat;
      s.said = `${who(seat)} drops the bear in the water`;
      return;
    }
    s.turn = (seat + 1) % s.players;
  },
  bot(s, _, random) {
    const cracked = range(ICE * ICE).find((i) => s.ice[i] && s.cracks[i] === 1 && s.last?.at === i);
    if (cracked !== undefined) return { at: cracked };
    const all = range(ICE * ICE).filter((i) => s.ice[i] && !BEAR.includes(i));
    return { at: best(all, (i) => {
      const next = afterTap(s.ice, i);
      const falls = BEAR.filter((b) => !next[b]).length > 2 || !next[24];
      // Leaves the next one as little as it can.
      const safe = falls ? 0 : all.filter((k) => next[k] && afterTap(next, k)[24]).length;
      return (falls ? -100 : 0) - safe * 0.2 + random() * 5;
    }, random) };
  },
  see: (s) => ({ ...s }),
  over: (s) => (s.fell === null ? null : range(s.players).filter((i) => i !== s.fell)),
  pace: 1500,
  clock: 40,
};

// ---- Operation -----------------------------------------------------------------------------------

/** What is to be taken out of the patient: where it lies on the table, how tight it sits, and what it pays. */
export const AILMENTS: readonly { name: string; x: number; y: number; w: number; h: number; pays: number; hard: number }[] = [
  { name: 'Brain Freeze', x: 0, y: -0.78, w: 0.16, h: 0.1, pays: 600, hard: 0.55 }, { name: 'Adam’s Apple', x: 0, y: -0.5, w: 0.08, h: 0.08, pays: 100, hard: 0.35 },
  { name: 'Broken Heart', x: 0.1, y: -0.27, w: 0.13, h: 0.12, pays: 100, hard: 0.3 }, { name: 'Butterflies in the Stomach', x: 0, y: 0.03, w: 0.15, h: 0.11, pays: 100, hard: 0.3 },
  { name: 'Spare Ribs', x: -0.14, y: -0.1, w: 0.14, h: 0.09, pays: 150, hard: 0.4 }, { name: 'Writer’s Cramp', x: -0.5, y: 0.04, w: 0.08, h: 0.18, pays: 200, hard: 0.5 },
  { name: 'Funny Bone', x: 0.4, y: -0.12, w: 0.07, h: 0.16, pays: 200, hard: 0.55 }, { name: 'Wish Bone', x: 0.13, y: -0.05, w: 0.09, h: 0.13, pays: 300, hard: 0.6 },
  { name: 'Bread Basket', x: 0, y: 0.19, w: 0.16, h: 0.09, pays: 1000, hard: 0.75 }, { name: 'Water on the Knee', x: -0.17, y: 0.62, w: 0.1, h: 0.1, pays: 150, hard: 0.4 },
  { name: 'Wrenched Ankle', x: 0.18, y: 0.85, w: 0.07, h: 0.13, pays: 500, hard: 0.65 }, { name: 'Charley Horse', x: 0.17, y: 0.4, w: 0.1, h: 0.14, pays: 200, hard: 0.45 },
];
export interface OperationState { left: number[]; cash: number[]; turn: number; /** The card drawn: which one to take out. */ card: number | null; last: { by: number; what: number; buzz: boolean } | null; count: number; players: number; said: string; level: number }
export const OPERATION: TableGame<OperationState> = {
  kind: 'operation',
  name: 'Operation',
  seats: [1, 2, 3, 4, 5, 6],
  options: [LEVEL],
  deal: (players, o, random) => ({ left: range(AILMENTS.length), cash: range(players).map(() => 0), turn: int(random, players), card: null, last: null, count: 0, players, said: '', level: Number(o.level) }),
  turn: (s) => [s.turn],
  play(s, seat, m, random) {
    if (s.turn !== seat) return 'It is not your turn.';
    if (m?.do === 'draw') {
      if (s.card !== null) return 'You have a card already.';
      s.card = pick(s.left, random);
      s.said = `${who(seat)}: take out the ${AILMENTS[s.card]!.name} for $${AILMENTS[s.card]!.pays}`;
      return;
    }
    if (s.card === null) return 'Draw a card first.';
    if (m?.do !== 'out' && m?.do !== 'buzz') return 'That is not a move.';
    const what = s.card;
    const it = AILMENTS[what]!;
    const buzz = m.do === 'buzz';
    s.last = { by: seat, what, buzz };
    s.count += 1;
    s.card = null;
    if (buzz) s.said = `BZZZT! ${who(seat)} touched the side`;
    else {
      s.cash[seat]! += it.pays;
      s.left = s.left.filter((i) => i !== what);
      s.said = `${who(seat)} takes out the ${it.name}: $${it.pays}`;
    }
    s.turn = (seat + 1) % s.players;
  },
  bot(s, _, random) {
    if (s.card === null) return { do: 'draw' };
    return { do: random() < AILMENTS[s.card]!.hard * [1.15, 0.85, 0.5][s.level - 1]! ? 'buzz' : 'out' };
  },
  see: ({ level: _, ...s }) => s,
  over: (s) => (s.left.length ? null : range(s.players).filter((i) => s.cash[i] === Math.max(...s.cash))),
  pace: 2300,
  clock: 60,
};

// ---- Hungry Hungry Hippos ------------------------------------------------------------------------

export const HIPPO_TICK = 90;
export const POND = 1;
/** Marbles as x, y and their speeds, in pond widths, then whether it is the golden one, and its number. */
export interface HippoState { balls: number[][]; ate: number[]; /** Seconds since each last chomped. */ chomp: number[]; gold: number; time: number; level: number; won: number[] | null; next: number[]; ready: number; bots: number[] }
const BALLS = 24;
export const hippoAt = (seat: number): { x: number; y: number } => [{ x: 0, y: 1 }, { x: 0, y: -1 }, { x: -1, y: 0 }, { x: 1, y: 0 }][seat]!;
export const HIPPOS: TableGame<HippoState> = {
  kind: 'hippos',
  name: 'Hungry Hungry Hippos',
  seats: [2, 3, 4],
  options: [LEVEL],
  deal: (players, o, random) => ({
    balls: range(BALLS).map((i) => {
      const a = random() * Math.PI * 2;
      const r = Math.sqrt(random()) * 0.5;
      return [Math.cos(a) * r, Math.sin(a) * r, random() - 0.5, random() - 0.5, i ? 0 : 1, i];
    }),
    ate: range(players).map(() => 0), chomp: range(players).map(() => 9), gold: -1, time: 0, level: Number(o.level), won: null, next: range(players).map(() => 3.5 + random()), ready: 3, bots: [],
  }),
  // Everyone at once: nobody is waited for.
  turn: () => [],
  play(s, seat, m) {
    if (m?.do !== 'chomp') return 'Press to chomp.';
    if (s.ready > 0 || s.chomp[seat]! < 0.26) return;
    s.chomp[seat] = 0;
  },
  bot: () => ({ do: 'chomp' }),
  see: (s) => ({ balls: s.balls.map((b) => [Math.round(b[0]! * 500) / 500, Math.round(b[1]! * 500) / 500, b[4]!, b[5]!]), ate: s.ate, chomp: s.chomp.map((c) => Math.min(9, Math.round(c * 100) / 100)), ready: Math.ceil(s.ready), gold: s.gold }),
  over: (s) => s.won,
  auto: () => HIPPO_TICK,
  bots: (s, seats) => void (s.bots = [...seats]),
  step(s, random) {
    const dt = HIPPO_TICK / 1000;
    if (s.ready > 0) {
      s.ready -= dt;
      return;
    }
    s.time += dt;
    for (const seat of range(s.ate.length)) {
      s.chomp[seat]! += dt;
      if (!s.bots.includes(seat)) continue;
      const at = hippoAt(seat);
      const near = s.balls.some((b) => Math.hypot(b[0]! - at.x * 0.72, b[1]! - at.y * 0.72) < 0.2);
      s.next[seat]! -= dt;
      if (s.next[seat]! <= 0 && (near || random() < 0.1) && s.chomp[seat]! > 0.3) {
        s.chomp[seat] = 0;
        s.next[seat] = [0.65, 0.34, 0.14][s.level - 1]! * (0.6 + random());
      }
    }
    for (const b of s.balls) {
      b[0]! += b[2]! * dt;
      b[1]! += b[3]! * dt;
      const r = Math.hypot(b[0]!, b[1]!);
      if (r > 0.86) {
        const [nx, ny] = [b[0]! / r, b[1]! / r];
        const out = b[2]! * nx + b[3]! * ny;
        if (out > 0) {
          b[2]! -= 1.8 * out * nx;
          b[3]! -= 1.8 * out * ny;
        }
        b[0] = nx * 0.86;
        b[1] = ny * 0.86;
      }
      // The pond shakes as long as anyone is chomping.
      b[2] = b[2]! * 0.985 + (random() - 0.5) * 0.28;
      b[3] = b[3]! * 0.985 + (random() - 0.5) * 0.28;
      const v = Math.hypot(b[2]!, b[3]!);
      if (v < 0.35) {
        b[2]! *= 1.15;
        b[3]! *= 1.15;
      }
    }
    for (const seat of range(s.ate.length)) {
      if (s.chomp[seat]! > 0.16) continue;
      const at = hippoAt(seat);
      s.balls = s.balls.filter((b) => {
        const along = b[0]! * at.x + b[1]! * at.y;
        const across = Math.abs(b[0]! * at.y - b[1]! * at.x);
        if (along < 0.52 || across > 0.17) return true;
        // The golden one counts five.
        s.ate[seat]! += b[4] ? 5 : 1;
        if (b[4]) s.gold = seat;
        return false;
      });
    }
    if (!s.balls.length || s.time > 120) s.won = range(s.ate.length).filter((i) => s.ate[i] === Math.max(...s.ate));
  },
};

// ---- I Spy ---------------------------------------------------------------------------------------

export const SPY_PAGES = 10;
export interface SpyState { book: number; page: number; found: Record<string, number>; marks: { item: number; by: number }[]; count: number; players: number }
/** `items`: how many there are to find on a page (the pages themselves are the client's: ispy/). */
export const SPY_ITEMS = 8;
export const ISPY: TableGame<SpyState> = {
  kind: 'ispy',
  name: 'I Spy',
  seats: [1, 2, 3, 4],
  options: [{ id: 'book', label: 'Book', choices: ['Toy Chest', 'Wizard’s Study', 'Night Market', 'Under the Sea', 'Haunted Attic'].map((label, value) => ({ value, label })) }],
  noBots: true,
  deal: (players, o) => ({ book: Number(o.book), page: 0, found: {}, marks: [], count: 0, players }),
  turn: () => [],
  play(s, seat, m) {
    if (m?.do === 'page') {
      if (!whole(m.page, 0, SPY_PAGES - 1)) return 'There is no such page.';
      s.page = m.page;
      return;
    }
    if (m?.do === 'book') {
      if (!whole(m.book, 0, 4)) return 'There is no such book.';
      Object.assign(s, { book: m.book, page: 0 });
      return;
    }
    if (m?.do !== 'found' || !whole(m.item, 0, SPY_ITEMS - 1)) return 'That is not it.';
    const key = `${s.book}:${s.page}:${m.item}`;
    if (s.found[key] === undefined) {
      s.found[key] = seat;
      s.count += 1;
    }
  },
  bot: () => null,
  see: (s) => ({ book: s.book, page: s.page, count: s.count, found: range(SPY_ITEMS).map((i) => s.found[`${s.book}:${s.page}:${i}`] ?? null), pages: range(SPY_PAGES).map((p) => range(SPY_ITEMS).filter((i) => s.found[`${s.book}:${p}:${i}`] !== undefined).length) }),
  over: () => null,
};
export type { Random };
