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

/** What makes an operation hard: the walls beat, something flies about, the lamp is out, and so on. */
export type Trick = 'none' | 'shiver' | 'beat' | 'flutter' | 'cramp' | 'dark' | 'slip' | 'kick';
/** What is to be taken out of the patient: where it lies on him, how tight the way out is, what it pays, and its trick. */
export const AILMENTS: readonly { name: string; x: number; y: number; pays: number; hard: number; trick: Trick }[] = [
  { name: 'Brain Freeze', x: 0, y: -0.82, pays: 600, hard: 0.55, trick: 'shiver' }, { name: 'Adam’s Apple', x: 0, y: -0.47, pays: 100, hard: 0.2, trick: 'none' },
  { name: 'Broken Heart', x: 0.11, y: -0.27, pays: 250, hard: 0.35, trick: 'beat' }, { name: 'Butterflies in the Stomach', x: 0, y: 0.02, pays: 300, hard: 0.3, trick: 'flutter' },
  { name: 'Spare Ribs', x: -0.15, y: -0.14, pays: 150, hard: 0.35, trick: 'none' }, { name: 'Writer’s Cramp', x: -0.47, y: 0.06, pays: 250, hard: 0.4, trick: 'cramp' },
  { name: 'Funny Bone', x: 0.43, y: -0.08, pays: 450, hard: 0.4, trick: 'dark' }, { name: 'Wish Bone', x: 0.15, y: -0.06, pays: 300, hard: 0.6, trick: 'none' },
  { name: 'Bread Basket', x: 0, y: 0.18, pays: 1000, hard: 0.65, trick: 'beat' }, { name: 'Water on the Knee', x: -0.17, y: 0.6, pays: 300, hard: 0.25, trick: 'slip' },
  { name: 'Wrenched Ankle', x: 0.18, y: 0.83, pays: 500, hard: 0.65, trick: 'shiver' }, { name: 'Charley Horse', x: 0.17, y: 0.42, pays: 350, hard: 0.35, trick: 'kick' },
];
/** Touches of the side that end an operation. */
export const TOUCHES = 2;
export interface OperationState {
  left: number[];
  cash: number[];
  turn: number;
  /** What the doctor may choose from. */
  offer: number[];
  /** What is being taken out. */
  card: number | null;
  /** How far out it is, 0 to 1, and how often the side was touched. */
  part: number;
  touched: number;
  /** What the doctor before botched: it pays double. */
  double: number | null;
  /** How many more botched operations the patient will stand. */
  calm: number;
  last: { by: number; what: number; out: boolean; paid: number } | null;
  /** Operations so far. */
  count: number;
  players: number;
  said: string;
  level: number;
}
/** One easy, one middling and one hard, and what pays double. */
function offers(s: OperationState, random: Random): number[] {
  const by = [...s.left].sort((a, b) => AILMENTS[a]!.hard - AILMENTS[b]!.hard);
  if (by.length <= 3) return by;
  const third = by.length / 3;
  const out = range(3).map((k) => pick(by.slice(Math.floor(k * third), Math.floor((k + 1) * third)), random));
  if (s.double !== null && !out.includes(s.double)) out[Math.min(2, Math.floor(by.indexOf(s.double) / third))] = s.double;
  return out;
}
export const feeOf = (s: Pick<OperationState, 'double'>, what: number): number => AILMENTS[what]!.pays * (s.double === what ? 2 : 1);
export const OPERATION: TableGame<OperationState> = {
  kind: 'operation',
  name: 'Operation',
  seats: [1, 2, 3, 4, 5, 6],
  options: [LEVEL],
  deal(players, o, random) {
    const s: OperationState = { left: range(AILMENTS.length), cash: range(players).map(() => 0), turn: int(random, players), offer: [], card: null, part: 0, touched: 0, double: null, calm: 1 + players * 2, last: null, count: 0, players, said: '', level: Number(o.level) };
    s.offer = offers(s, random);
    return s;
  },
  turn: (s) => [s.turn],
  play(s, seat, m, random) {
    if (s.turn !== seat) return 'It is not your turn.';
    if (m?.do === 'pick') {
      if (s.card !== null) return 'One operation at a time.';
      if (!s.offer.includes(m.what)) return 'Choose one of those on the charts.';
      s.card = m.what as number;
      s.part = s.touched = 0;
      s.said = `${who(seat)} operates: ${AILMENTS[s.card]!.name}, for $${feeOf(s, s.card)}`;
      return;
    }
    if (s.card === null) return 'Choose an operation first.';
    const what = s.card;
    const { name } = AILMENTS[what]!;
    if (m?.do === 'at') {
      if (typeof m.part !== 'number' || !(m.part > 0 && m.part < 1)) return 'That is not a move.';
      s.part = m.part;
      return;
    }
    if (m?.do === 'touch' && s.touched + 1 < TOUCHES) {
      s.touched += 1;
      s.said = `BZZZT! ${who(seat)} touched the side. Once more and it is over`;
      return;
    }
    if (m?.do !== 'out' && m?.do !== 'touch' && m?.do !== 'late') return 'That is not a move.';
    const out = m.do === 'out';
    let paid = 0;
    if (out) {
      const fast = m.fast === true && !s.touched;
      paid = feeOf(s, what) * (s.touched ? 0.5 : fast ? 1.5 : 1);
      s.cash[seat]! += paid;
      s.left = s.left.filter((i) => i !== what);
      s.double = null;
      s.said = `${who(seat)} takes out the ${name}: $${paid}${s.touched ? ', half for a touch' : fast ? ', with a bonus for fast hands' : ''}`;
    } else {
      s.calm -= 1;
      s.double = what;
      s.said = !s.calm ? 'The patient has had enough. He gets up and walks out!' : `${m.do === 'late' ? `${who(seat)} ran out of time` : `BZZZT! ${who(seat)} botched it`}. The ${name} pays double now`;
    }
    s.last = { by: seat, what, out, paid };
    s.count += 1;
    s.card = null;
    s.part = s.touched = 0;
    s.turn = (seat + 1) % s.players;
    s.offer = offers(s, random);
  },
  bot(s, _, random) {
    const risk = (what: number): number => AILMENTS[what]!.hard * [1, 0.7, 0.4][s.level - 1]!;
    if (s.card === null) return { do: 'pick', what: best(s.offer, (i) => feeOf(s, i) * (1 - risk(i)) * (0.5 + random()), random) };
    if (random() < risk(s.card) * 0.55) return { do: 'touch' };
    if (s.part < 0.9) return { do: 'at', part: Math.min(0.94, s.part + 0.32) };
    return { do: 'out', fast: random() < 0.3 * s.level };
  },
  late: (s) => (s.card === null ? null : { do: 'late' }),
  see: ({ level: _, ...s }) => s,
  over(s) {
    if (s.left.length && s.calm > 0) return null;
    // Alone you lose if he walks out.
    if (s.left.length && s.players === 1) return [];
    return range(s.players).filter((i) => s.cash[i] === Math.max(...s.cash));
  },
  pace: 1300,
  clock: 50,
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
