// Cornerstones: everyone lays the same twenty-one stones, from one square to five. Each has to touch
// another of yours at a corner and none of yours along a side.
import { LEVEL, best, int, range, shuffle, who, type Random, type TableGame } from './game.js';

export type Cell = readonly [x: number, y: number];
const level = (cells: readonly Cell[]): Cell[] => {
  const x = Math.min(...cells.map((c) => c[0]));
  const y = Math.min(...cells.map((c) => c[1]));
  return cells.map(([a, b]) => [a - x, b - y] as const).sort((a, b) => a[1] - b[1] || a[0] - b[0]);
};
/** The ways a stone can lie: turned four ways, and turned over. */
function waysOf(cells: readonly Cell[]): Cell[][] {
  const out = new Map<string, Cell[]>();
  let now = [...cells];
  for (let i = 0; i < 8; i++) {
    const flat = level(now);
    if (!out.has(flat.join(';'))) out.set(flat.join(';'), flat);
    now = now.map(([x, y]) => [-y, x] as const);
    if (i === 3) now = now.map(([x, y]) => [-x, y] as const);
  }
  return [...out.values()];
}
const SIDES4 = [[1, 0], [0, 1], [-1, 0], [0, -1]] as const;
const TIPS4 = [[1, 1], [-1, 1], [-1, -1], [1, -1]] as const;
/** Every shape of one to five squares, and for each the ways it lies. */
export const STONES: readonly (readonly (readonly Cell[])[])[] = ((): Cell[][][] => {
  const all: Cell[][][] = [];
  let last: Cell[][] = [[[0, 0]]];
  for (let size = 1; size <= 5; size++) {
    all.push(...last.map(waysOf));
    const next = new Map<string, Cell[]>();
    for (const cells of last) for (const [x, y] of cells) for (const [dx, dy] of SIDES4) {
      if (cells.some(([a, b]) => a === x + dx && b === y + dy)) continue;
      const ways = waysOf([...cells, [x + dx, y + dy]]);
      const name = ways.map((w) => w.join(';')).sort()[0]!;
      if (!next.has(name)) next.set(name, ways[0]!);
    }
    last = [...next.values()];
  }
  return all;
})();
const WIDE: Record<number, number> = { 2: 14, 3: 17, 4: 20 };
/** Where each has to begin. */
export const STARTS: Readonly<Record<number, readonly Cell[]>> = { 2: [[4, 9], [9, 4]], 3: [[0, 16], [16, 12], [5, 0]], 4: [[0, 19], [19, 19], [19, 0], [0, 0]] };
export const GEM = 3;
export const ALL_LAID = 10;

export interface Laying { stone: number; way: number; x: number; y: number; leap?: boolean }
export interface CornersState {
  wide: number;
  /** By square: 0 is free, -1 a ruin, else the player's number and one. */
  cells: number[];
  gems: number[];
  left: number[][];
  found: number[];
  /** Who can still leap. */
  leaps: boolean[];
  out: boolean[];
  turn: number;
  /** Every stone that lies, in the order they were laid. */
  laid: { seat: number; stone: number; way: number; x: number; y: number }[];
  level: number;
  over: boolean;
  said: string;
}
type Board = Pick<CornersState, 'wide' | 'cells' | 'left' | 'leaps'>;
const on = (s: Board, x: number, y: number): number => (x < 0 || y < 0 || x >= s.wide || y >= s.wide ? -2 : s.cells[y * s.wide + x]!);
export const startOf = (s: Board, seat: number): Cell => STARTS[s.left.length]![seat]!;

/** Why a stone cannot lie there; nothing if it can. */
export function cannotLay(s: Board, seat: number, m: Laying): string | null {
  const shape = STONES[m.stone]?.[m.way];
  if (!shape || !s.left[seat]!.includes(m.stone)) return 'You do not have that stone.';
  const first = s.left[seat]!.length === STONES.length;
  let corner = false;
  for (const [dx, dy] of shape) {
    const [x, y] = [m.x + dx, m.y + dy];
    const there = on(s, x, y);
    if (there === -2) return 'It hangs over the edge.';
    if (there === -1) return 'There is a ruin in the way.';
    if (there) return 'Something lies there already.';
    if (SIDES4.some(([a, b]) => on(s, x + a, y + b) === seat + 1)) return 'It may not touch your own stones along a side.';
    const [sx, sy] = startOf(s, seat);
    corner ||= first ? x === sx && y === sy : TIPS4.some(([a, b]) => on(s, x + a, y + b) === seat + 1);
  }
  if (corner) return null;
  if (first) return 'Your first stone has to cover your starting square.';
  return m.leap && s.leaps[seat] ? null : 'It has to touch a corner of one of your stones.';
}
/** The free squares at the corners of a player's stones. */
function tips(s: Board, seat: number): Cell[] {
  if (s.left[seat]!.length === STONES.length) return [startOf(s, seat)];
  const out: Cell[] = [];
  for (let y = 0; y < s.wide; y++) for (let x = 0; x < s.wide; x++) {
    if (!on(s, x, y) && TIPS4.some(([a, b]) => on(s, x + a, y + b) === seat + 1) && !SIDES4.some(([a, b]) => on(s, x + a, y + b) === seat + 1)) out.push([x, y]);
  }
  return out;
}
/** What a player can lay, the biggest stones first, until `each` says it is enough. */
function layings(s: Board, seat: number, each: (m: Laying) => boolean): void {
  const at = tips(s, seat);
  for (const stone of [...s.left[seat]!].sort((a, b) => b - a)) for (const [way, shape] of STONES[stone]!.entries()) {
    const tried = new Set<number>();
    for (const [tx, ty] of at) for (const [dx, dy] of shape) {
      const m = { stone, way, x: tx - dx, y: ty - dy };
      const key = (m.y + 5) * 64 + m.x + 5;
      if (tried.has(key)) continue;
      tried.add(key);
      if (!cannotLay(s, seat, m) && each(m)) return;
    }
  }
}
function leaping(s: Board, seat: number): Laying | null {
  if (!s.leaps[seat]) return null;
  for (const stone of [...s.left[seat]!].sort((a, b) => b - a)) for (const way of STONES[stone]!.keys()) for (let y = 0; y < s.wide; y++) for (let x = 0; x < s.wide; x++) {
    const m = { stone, way, x, y, leap: true };
    if (!cannotLay(s, seat, m)) return m;
  }
  return null;
}
export function canLay(s: Board, seat: number): boolean {
  let can = false;
  layings(s, seat, () => (can = true));
  return can || !!leaping(s, seat);
}
export const squaresOf = (stones: readonly number[]): number => stones.reduce((sum, i) => sum + STONES[i]![0]!.length, 0);
const ALL = squaresOf(range(STONES.length));
export const cornerScore = (s: Pick<CornersState, 'left' | 'found'>, seat: number): number => ALL - squaresOf(s.left[seat]!) + s.found[seat]! * GEM + (s.left[seat]!.length ? 0 : ALL_LAID);

/** Free squares away from every start, the same for each side of the board. */
function scattered(wide: number, players: number, many: number, taken: Set<number>, random: Random): number[] {
  const open = shuffle(range(wide * wide).filter((i) => {
    const [x, y] = [i % wide, Math.floor(i / wide)];
    return !taken.has(i) && STARTS[players]!.every(([a, b]) => Math.max(Math.abs(a - x), Math.abs(b - y)) > 2);
  }), random);
  const out: number[] = [];
  for (const i of open) {
    if (out.length >= many) break;
    if (out.every((k) => Math.max(Math.abs((k % wide) - (i % wide)), Math.abs(Math.floor(k / wide) - Math.floor(i / wide))) > 1)) out.push(i);
  }
  for (const i of out) taken.add(i);
  return out;
}
export const CORNERSTONES: TableGame<CornersState> = {
  kind: 'corners',
  name: 'Cornerstones',
  seats: [2, 3, 4],
  options: [
    { id: 'extra', label: 'Add-on', choices: [{ value: 'none', label: 'None' }, { value: 'gems', label: 'Buried gems' }, { value: 'ruins', label: 'Ruins' }, { value: 'leaps', label: 'One leap each' }, { value: 'all', label: 'All of them' }] },
    LEVEL,
  ],
  deal(players, o, random) {
    const wide = WIDE[players]!;
    const has = (what: string): boolean => o.extra === what || o.extra === 'all';
    const taken = new Set<number>();
    const ruins = has('ruins') ? scattered(wide, players, Math.round(wide * 0.6), taken, random) : [];
    return {
      wide, cells: range(wide * wide).map((i) => (ruins.includes(i) ? -1 : 0)), gems: has('gems') ? scattered(wide, players, wide, taken, random) : [],
      left: range(players).map(() => range(STONES.length)), found: range(players).map(() => 0), leaps: range(players).map(() => has('leaps')), out: range(players).map(() => false),
      turn: int(random, players), laid: [], level: Number(o.level), over: false, said: '',
    };
  },
  turn: (s) => (s.over ? [] : [s.turn]),
  play(s, seat, m: Laying) {
    if (s.turn !== seat) return 'It is not your turn.';
    if (![m?.stone, m?.way, m?.x, m?.y].every(Number.isInteger)) return 'Pick a stone and a place for it.';
    const plain = cannotLay(s, seat, { ...m, leap: false });
    const why = plain && cannotLay(s, seat, m);
    if (why) return why;
    const at = STONES[m.stone]![m.way]!.map(([x, y]) => (m.y + y) * s.wide + m.x + x);
    for (const i of at) s.cells[i] = seat + 1;
    const gems = s.gems.filter((i) => at.includes(i)).length;
    s.gems = s.gems.filter((i) => !at.includes(i));
    s.found[seat]! += gems;
    s.left[seat] = s.left[seat]!.filter((i) => i !== m.stone);
    if (plain) s.leaps[seat] = false;
    s.laid.push({ seat, stone: m.stone, way: m.way, x: m.x, y: m.y });
    s.said = [plain ? `${who(seat)} leaps` : '', gems ? `${who(seat)} digs up ${gems > 1 ? `${gems} gems` : 'a gem'}` : ''].filter(Boolean).join(' · ');
    const n = s.left.length;
    for (let k = 1; k <= n; k++) {
      const next = (seat + k) % n;
      if (s.out[next]) continue;
      if (canLay(s, next)) return void (s.turn = next);
      s.out[next] = true;
    }
    s.over = true;
  },
  bot(s, seat, random) {
    const middle = (s.wide - 1) / 2;
    const all: Laying[] = [];
    layings(s, seat, (m) => (all.push(m), all.length >= (s.level === 3 ? 1400 : 500)));
    if (!all.length) return leaping(s, seat);
    const theirs = new Set(range(s.left.length).filter((i) => i !== seat && !s.out[i]).flatMap((i) => tips(s, i).map(([x, y]) => y * s.wide + x)));
    const early = s.left[seat]!.length > 14;
    return best(all, (m) => {
      const shape = STONES[m.stone]![m.way]!;
      const at = shape.map(([x, y]) => [m.x + x, m.y + y] as const);
      const open = at.reduce((sum, [x, y]) => sum + TIPS4.filter(([a, b]) => on(s, x + a, y + b) === 0 && !SIDES4.some(([c, d]) => on(s, x + a + c, y + b + d) === seat + 1 || at.some(([e, f]) => e === x + a + c && f === y + b + d))).length, 0);
      const shut = at.filter(([x, y]) => theirs.has(y * s.wide + x)).length;
      const gem = at.filter(([x, y]) => s.gems.includes(y * s.wide + x)).length;
      const inward = early ? -Math.min(...at.map(([x, y]) => Math.abs(x - middle) + Math.abs(y - middle))) * 0.35 : 0;
      return shape.length * 2 + gem * GEM * 1.5 + open * 0.7 + shut * (s.level === 3 ? 1.1 : 0.5) + inward + random() * (s.level === 1 ? 12 : 0.5);
    }, random);
  },
  see: ({ level: _, ...s }) => s,
  over(s) {
    if (!s.over) return null;
    const scores = s.left.map((_, i) => cornerScore(s, i));
    return range(scores.length).filter((i) => scores[i] === Math.max(...scores));
  },
  pace: 1300,
  clock: 120,
};
