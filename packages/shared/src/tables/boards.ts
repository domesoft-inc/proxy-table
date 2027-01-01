// Four in a row, Othello, checkers and Go.
import { LEVEL, best, int, pick, range, shuffle, whole, type Random, type TableGame } from './game.js';

/** Looks ahead `deep` moves for two players: what the state is worth to whoever is to move. */
function ahead<S, M>(s: S, deep: number, low: number, high: number, o: { moves(s: S): M[]; after(s: S, m: M): S; worth(s: S): number; done(s: S): boolean; same?(a: S, b: S): boolean }): number {
  if (deep <= 0 || o.done(s)) return o.worth(s);
  const moves = o.moves(s);
  if (!moves.length) return o.worth(s);
  for (const m of moves) {
    const next = o.after(s, m);
    // A player who moves again goes on for themself.
    const got = o.same?.(s, next) ? ahead(next, deep - 1, low, high, o) : -ahead(next, deep - 1, -high, -low, o);
    if (got >= high) return got;
    if (got > low) low = got;
  }
  return low;
}

// ---- Connect 4 -----------------------------------------------------------------------------------

export interface FourState {
  /** 7 columns of 6, the lowest row first: 0 is empty, 1 and 2 the players'. */
  cells: number[];
  turn: number;
  last: number | null;
  line: number[];
  won: number | null;
  moves: number;
}
const FOURS = range(42).flatMap((i) => [[1, 0], [0, 1], [1, 1], [1, -1]].flatMap(([dx, dy]) => {
  const line = range(4).map((k) => ({ x: (i % 7) + dx! * k, y: Math.floor(i / 7) + dy! * k }));
  return line.every((c) => c.x < 7 && c.y >= 0 && c.y < 6) ? [line.map((c) => c.y * 7 + c.x)] : [];
}));
function dropIn(s: FourState, col: number): FourState {
  const row = range(6).find((y) => !s.cells[y * 7 + col])!;
  const cells = [...s.cells];
  const at = row * 7 + col;
  cells[at] = s.turn + 1;
  const line = FOURS.find((f) => f.includes(at) && f.every((c) => cells[c] === s.turn + 1)) ?? [];
  return { cells, turn: 1 - s.turn, last: at, line, won: line.length ? s.turn : null, moves: s.moves + 1 };
}
const columns = (s: FourState): number[] => [3, 2, 4, 1, 5, 0, 6].filter((c) => !s.cells[35 + c]);
const fourWorth = (s: FourState): number => {
  if (s.won !== null) return -1000 + s.moves;
  let sum = 0;
  for (const f of FOURS) {
    let mine = 0;
    let his = 0;
    for (const c of f) {
      if (s.cells[c] === s.turn + 1) mine++;
      else if (s.cells[c]) his++;
    }
    if (!his) sum += mine * mine;
    else if (!mine) sum -= his * his;
  }
  return sum;
};
interface Level { level: number }
export const CONNECT4: TableGame<FourState & Level> = {
  kind: 'connect4',
  name: 'Connect 4',
  seats: [2],
  options: [LEVEL],
  deal: (_, o, random) => ({ cells: Array<number>(42).fill(0), turn: int(random, 2), last: null, line: [], won: null, moves: 0, level: Number(o.level) }),
  turn: (s) => [s.turn],
  play(s, seat, m) {
    if (s.turn !== seat) return 'It is not your turn.';
    if (s.won !== null) return 'The game is over.';
    if (!whole(m, 0, 6)) return 'Pick a column.';
    if (s.cells[35 + m]) return 'That column is full.';
    Object.assign(s, dropIn(s, m));
  },
  bot(s, _, random) {
    const o = { moves: columns, after: dropIn, worth: fourWorth, done: (x: FourState) => x.won !== null || x.moves === 42 };
    if (s.level === 1 && random() < 0.35) return pick(columns(s), random);
    return best(columns(s), (c) => -ahead(dropIn(s, c), [1, 3, 6][s.level - 1]!, -9999, 9999, o), random);
  },
  see: ({ level: _, ...s }) => s,
  over: (s) => (s.won !== null ? [s.won] : s.moves === 42 ? [] : null),
  clock: 60,
};

// ---- Othello -------------------------------------------------------------------------------------

export interface OthelloState { cells: number[]; turn: number; last: number | null; flipped: number[]; passed: boolean }
const WAYS8 = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]] as const;
/** What a disc at `at` would turn over. */
export function turned(cells: readonly number[], at: number, side: number): number[] {
  if (cells[at]) return [];
  return WAYS8.flatMap(([dx, dy]) => {
    const line: number[] = [];
    for (let x = (at % 8) + dx, y = Math.floor(at / 8) + dy; x >= 0 && y >= 0 && x < 8 && y < 8; x += dx, y += dy) {
      const c = cells[y * 8 + x];
      if (!c) return [];
      if (c === side + 1) return line;
      line.push(y * 8 + x);
    }
    return [];
  });
}
export const othelloMoves = (s: Pick<OthelloState, 'cells' | 'turn'>): number[] => range(64).filter((i) => turned(s.cells, i, s.turn).length);
function lay(s: OthelloState, at: number): OthelloState {
  const flipped = turned(s.cells, at, s.turn);
  const cells = [...s.cells];
  for (const c of [at, ...flipped]) cells[c] = s.turn + 1;
  const next = { cells, turn: 1 - s.turn, last: at, flipped, passed: false };
  // Who cannot move is passed over.
  return othelloMoves(next).length || !othelloMoves({ cells, turn: s.turn }).length ? next : { ...next, turn: s.turn, passed: true };
}
const SQUARE = [100, -20, 10, 5, -20, -50, -2, -2, 10, -2, 1, 1, 5, -2, 1, 0];
const squareWorth = range(64).map((i) => SQUARE[Math.min(i >> 3, 7 - (i >> 3)) * 4 + Math.min(i % 8, 7 - (i % 8))]!);
const discs = (cells: readonly number[], side: number): number => cells.filter((c) => c === side + 1).length;
const othelloDone = (s: OthelloState): boolean => !othelloMoves(s).length;
const othelloWorth = (s: OthelloState): number => {
  const mine = discs(s.cells, s.turn) - discs(s.cells, 1 - s.turn);
  const moves = othelloMoves(s).length;
  if (!moves) return mine * 1000;
  return s.cells.reduce((sum, c, i) => sum + (c ? (c === s.turn + 1 ? 1 : -1) * squareWorth[i]! : 0), 0) + 6 * (moves - othelloMoves({ cells: s.cells, turn: 1 - s.turn }).length) + (s.cells.filter((c) => c).length > 52 ? mine * 8 : 0);
};
export const OTHELLO: TableGame<OthelloState & Level> = {
  kind: 'othello',
  name: 'Othello',
  seats: [2],
  options: [LEVEL],
  deal: (_, o) => ({ cells: range(64).map((i) => (i === 27 || i === 36 ? 2 : i === 28 || i === 35 ? 1 : 0)), turn: 0, last: null, flipped: [], passed: false, level: Number(o.level) }),
  turn: (s) => [s.turn],
  play(s, seat, m) {
    if (s.turn !== seat) return 'It is not your turn.';
    if (!whole(m, 0, 63) || !turned(s.cells, m, seat).length) return 'A disc there turns nothing over.';
    Object.assign(s, lay(s, m));
  },
  bot(s, _, random) {
    const moves = othelloMoves(s);
    if (s.level === 1) return random() < 0.5 ? pick(moves, random) : best(moves, (m) => turned(s.cells, m, s.turn).length, random);
    const o = { moves: othelloMoves, after: lay, worth: othelloWorth, done: othelloDone, same: (a: OthelloState, b: OthelloState) => a.turn === b.turn };
    return best(moves, (m) => {
      const next = lay(s, m);
      const got = ahead(next, s.level === 3 ? 3 : 1, -1e9, 1e9, o);
      return next.turn === s.turn ? got : -got;
    }, random);
  },
  see: ({ level: _, ...s }, seat) => ({ ...s, can: seat === s.turn ? othelloMoves(s) : [] }),
  over(s) {
    if (!othelloDone(s)) return null;
    const [a, b] = [discs(s.cells, 0), discs(s.cells, 1)];
    return a === b ? [] : [a > b ? 0 : 1];
  },
  clock: 90,
};

// ---- Checkers ------------------------------------------------------------------------------------

/** 1 and 2 are men, 3 and 4 kings, of the first and the second player. The first starts at the foot of the board. */
export interface CheckersState { cells: number[]; turn: number; /** The one that must go on jumping. */ must: number | null; last: number[]; quiet: number }
const sideOf = (c: number): number => (c - 1) % 2;
function steps(s: CheckersState, at: number, jumps: boolean): [number, number][] {
  const c = s.cells[at]!;
  const out: [number, number][] = [];
  for (const dy of c > 2 ? [-1, 1] : [s.turn ? 1 : -1]) for (const dx of [-1, 1]) {
    const x = at % 8;
    const y = at >> 3;
    const on = (k: number): number => (x + dx * k >= 0 && x + dx * k < 8 && y + dy * k >= 0 && y + dy * k < 8 ? (y + dy * k) * 8 + x + dx * k : -1);
    const a = on(1);
    const b = on(2);
    if (jumps) {
      if (b >= 0 && s.cells[a] && sideOf(s.cells[a]!) !== s.turn && !s.cells[b]) out.push([at, b]);
    } else if (a >= 0 && !s.cells[a]) out.push([at, a]);
  }
  return out;
}
/** A jump must be taken. */
export function checkersMoves(s: CheckersState): [number, number][] {
  const mine = s.must !== null ? [s.must] : range(64).filter((i) => s.cells[i] && sideOf(s.cells[i]!) === s.turn);
  const jumps = mine.flatMap((i) => steps(s, i, true));
  return jumps.length || s.must !== null ? jumps : mine.flatMap((i) => steps(s, i, false));
}
function step(s: CheckersState, [from, to]: readonly [number, number]): CheckersState {
  const cells = [...s.cells];
  const c = cells[from]!;
  const jump = Math.abs(from - to) > 9;
  const crowned = c < 3 && (to >> 3) === (s.turn ? 7 : 0);
  cells[from] = 0;
  cells[to] = crowned ? c + 2 : c;
  if (jump) cells[(from + to) / 2] = 0;
  const on: CheckersState = { cells, turn: s.turn, must: to, last: [from, to], quiet: jump || c < 3 ? 0 : s.quiet + 1 };
  // A man that has just been crowned stops there.
  if (jump && !crowned && checkersMoves(on).length) return on;
  return { ...on, turn: 1 - s.turn, must: null };
}
const checkersWorth = (s: CheckersState): number => {
  if (!checkersMoves(s).length) return -5000;
  return s.cells.reduce((sum, c, i) => {
    if (!c) return sum;
    const y = i >> 3;
    const worth = c > 2 ? 165 + (3.5 - Math.abs((i % 8) - 3.5) + 3.5 - Math.abs(y - 3.5)) * 2 : 100 + (sideOf(c) ? y : 7 - y) * 3 + (y === (sideOf(c) ? 0 : 7) ? 9 : 0);
    return sum + (sideOf(c) === s.turn ? worth : -worth);
  }, 0);
};
export const CHECKERS: TableGame<CheckersState & Level> = {
  kind: 'checkers',
  name: 'Checkers',
  seats: [2],
  options: [LEVEL],
  deal: (_, o) => ({ cells: range(64).map((i) => (((i >> 3) + i) % 2 === 0 ? 0 : i < 24 ? 2 : i > 39 ? 1 : 0)), turn: 0, must: null, last: [], quiet: 0, level: Number(o.level) }),
  turn: (s) => [s.turn],
  play(s, seat, m) {
    if (s.turn !== seat) return 'It is not your turn.';
    const moves = checkersMoves(s);
    const move = Array.isArray(m) ? moves.find(([a, b]) => a === m[0] && b === m[1]) : undefined;
    if (!move) return moves.some(([a, b]) => Math.abs(a - b) > 9) ? 'You have to jump.' : 'It cannot go there.';
    Object.assign(s, step(s, move));
  },
  bot(s, _, random) {
    const moves = checkersMoves(s);
    if (s.level === 1 && random() < 0.4) return pick(moves, random);
    const o = { moves: checkersMoves, after: step, worth: checkersWorth, done: () => false, same: (a: CheckersState, b: CheckersState) => a.turn === b.turn };
    return best(moves, (m) => {
      const next = step(s, m);
      const got = ahead(next, [1, 3, 6][s.level - 1]!, -1e6, 1e6, o);
      return next.turn === s.turn ? got : -got;
    }, random);
  },
  see: ({ level: _, ...s }, seat) => ({ ...s, can: seat === s.turn ? checkersMoves(s) : [] }),
  // Forty moves of kings with nothing taken is a draw.
  over: (s) => (!checkersMoves(s).length ? [1 - s.turn] : s.quiet >= 80 ? [] : null),
  clock: 120,
};

// ---- Go ------------------------------------------------------------------------------------------

export const KOMI = 6.5;
export interface GoState {
  size: number;
  cells: number[];
  turn: number;
  last: number | null;
  /** Stones taken by each player. */
  took: number[];
  /** Positions that were on the board: none may come back. */
  past: string[];
  passes: number;
  /** Once both have passed: the stones marked dead, and who agrees. */
  counting: { dead: number[]; agree: boolean[] } | null;
  over: { score: [number, number]; land: number[]; gaveUp?: number } | null;
}
const around = (size: number, i: number): number[] => [...(i % size ? [i - 1] : []), ...(i % size < size - 1 ? [i + 1] : []), ...(i >= size ? [i - size] : []), ...(i < size * (size - 1) ? [i + size] : [])];
/** The stones joined to the one at `at`, and the free points about them. */
export function chain(size: number, cells: readonly number[], at: number): { stones: number[]; free: Set<number> } {
  const colour = cells[at];
  const stones = [at];
  const seen = new Set(stones);
  const free = new Set<number>();
  for (let k = 0; k < stones.length; k++) for (const n of around(size, stones[k]!)) {
    if (!cells[n]) free.add(n);
    else if (cells[n] === colour && !seen.has(n)) {
      seen.add(n);
      stones.push(n);
    }
  }
  return { stones, free };
}
/** The board after a stone, or null where it has no room to live. */
function place(size: number, cells: readonly number[], at: number, side: number): { cells: number[]; taken: number } | null {
  if (cells[at]) return null;
  const next = [...cells];
  next[at] = side + 1;
  let taken = 0;
  for (const n of around(size, at)) if (next[n] === 2 - side) {
    const c = chain(size, next, n);
    if (c.free.size) continue;
    for (const stone of c.stones) next[stone] = 0;
    taken += c.stones.length;
  }
  return chain(size, next, at).free.size ? { cells: next, taken } : null;
}
/** Whose each empty point is: 1, 2 or 0 for nobody's. */
export function territory(size: number, cells: readonly number[]): number[] {
  const land = cells.map(() => 0);
  const seen = new Set<number>();
  for (const i of range(cells.length)) {
    if (cells[i] || seen.has(i)) continue;
    const { stones, free } = chain(size, cells.map((c) => (c ? 0 : 3)), i);
    const edge = new Set([...free].map((n) => cells[n]!));
    for (const p of stones) {
      seen.add(p);
      land[p] = edge.size === 1 ? [...edge][0]! : 0;
    }
  }
  return land;
}
/** Chinese counting: stones on the board and points about them. */
function count(s: GoState, dead: readonly number[]): { score: [number, number]; land: number[] } {
  const cells = s.cells.map((c, i) => (dead.includes(i) ? 0 : c));
  const land = territory(s.size, cells);
  const of = (side: number): number => cells.filter((c) => c === side).length + land.filter((c) => c === side).length;
  return { score: [of(1), of(2) + KOMI], land };
}
/** Plays on at random to the end, filling no eyes of one's own. */
function playout(size: number, start: readonly number[], turn: number, random: Random): number[] {
  let cells = [...start];
  let passes = 0;
  for (let k = 0; k < size * size * 2 && passes < 2; k++, turn = 1 - turn) {
    let went = false;
    for (let tries = 0; tries < 12 && !went; tries++) {
      const at = int(random, cells.length);
      if (cells[at] || around(size, at).every((n) => cells[n] === turn + 1)) continue;
      const got = place(size, cells, at, turn);
      if (!got) continue;
      cells = got.cells;
      went = true;
    }
    passes = went ? 0 : passes + 1;
  }
  return cells;
}
/** What each stone and point most often ends as, after playing on: above 0 is the first player's. */
function fate(s: GoState, random: Random, runs: number): number[] {
  const sum = s.cells.map(() => 0);
  for (let r = 0; r < runs; r++) {
    const end = playout(s.size, s.cells, r % 2, random);
    const land = territory(s.size, end);
    end.forEach((c, i) => (sum[i]! += (c || land[i]) === 1 ? 1 : (c || land[i]) === 2 ? -1 : 0));
  }
  return sum.map((v) => v / runs);
}
function goBot(s: GoState & Level, seat: number, random: Random): unknown {
  const { size, cells } = s;
  if (s.counting) return { do: 'agree' };
  const stones = cells.filter((c) => c).length;
  const middle = (size - 1) / 2;
  const spots = shuffle(range(cells.length), random).flatMap((at) => {
    const near = around(size, at);
    if (cells[at] || near.every((n) => cells[n] === seat + 1)) return [];
    const got = place(size, cells, at, seat);
    if (!got || s.past.includes(got.cells.join(''))) return [];
    let worth = got.taken * 12 + random() * 2;
    const own = chain(size, got.cells, at).free.size;
    if (own === 1) worth -= 14;
    for (const n of near) {
      if (!cells[n]) continue;
      const c = chain(size, cells, n);
      // Out of danger, and into it.
      if (cells[n] === seat + 1 && c.free.size === 1 && own > 1) worth += 10 + c.stones.length * 2;
      if (cells[n] === 2 - seat && c.free.size === 2 && own > 1) worth += 5 + c.stones.length;
      worth += cells[n] === 2 - seat ? 2 : 0.5;
    }
    const line = Math.min(at % size, size - 1 - (at % size), Math.floor(at / size), size - 1 - Math.floor(at / size));
    worth += [-5, -1, 3, 3][Math.min(3, line)]! * (stones < size * 3 ? 1.4 : 0.4);
    if (stones < size) worth -= (Math.abs((at % size) - middle) + Math.abs(Math.floor(at / size) - middle)) * 0.1;
    // Somewhere new while the board is empty, near the fight later.
    let close = 99;
    cells.forEach((c, i) => void (c && (close = Math.min(close, Math.abs((i % size) - (at % size)) + Math.abs(Math.floor(i / size) - Math.floor(at / size))))));
    worth += stones < size * 1.5 ? (close < 2 ? -3 : close < 6 ? 2 : 1) : close > 3 ? -2 : 1;
    return [{ at, worth, cells: got.cells }];
  }).sort((a, b) => b.worth - a.worth);
  if (!spots.length) return { do: 'pass' };
  if (s.level === 1) return { at: pick(spots.slice(0, 4), random).at };
  const runs = Math.round((s.level === 3 ? 90_000 : 30_000) / (size * size * 10));
  const tried = spots.slice(0, 9).map((m) => {
    let sum = 0;
    for (let r = 0; r < runs; r++) {
      const end = playout(size, m.cells, 1 - seat, random);
      const land = territory(size, end);
      let score = -KOMI;
      end.forEach((c, i) => (score += (c || land[i]) === 1 ? 1 : (c || land[i]) === 2 ? -1 : 0));
      const mine = seat ? -score : score;
      sum += (mine > 0 ? 1 : 0) + mine / 400;
    }
    return { ...m, rate: sum / runs + m.worth / 130 };
  });
  const top = tried.sort((a, b) => b.rate - a.rate)[0]!;
  // The other passed: does the same when that wins, or when nothing is left to do.
  if (s.passes || stones > size * size * 0.6) {
    const held = fate(s, random, 12);
    const now = held.reduce((sum, v) => sum + Math.sign(Math.round(v * 2)), -KOMI) * (seat ? -1 : 1);
    if ((s.passes && now > 0) || held.every((v) => Math.abs(v) > 0.6)) return { do: 'pass' };
  }
  return { at: top.at };
}
export const GO: TableGame<GoState & Level> = {
  kind: 'go',
  name: 'Go',
  seats: [2],
  options: [{ id: 'size', label: 'Board', choices: [9, 13, 19].map((n) => ({ value: n, label: `${n} × ${n}` })) }, LEVEL],
  deal: (_, o) => {
    const size = Number(o.size);
    return { size, cells: Array<number>(size * size).fill(0), turn: 0, last: null, took: [0, 0], past: [], passes: 0, counting: null, over: null, level: Number(o.level) };
  },
  turn: (s) => (s.counting ? [0, 1].filter((i) => !s.counting!.agree[i]) : [s.turn]),
  play(s, seat, m, random) {
    if (m?.do === 'resign') {
      s.over = { score: [0, 0], land: [], gaveUp: seat };
      return;
    }
    if (s.counting) {
      if (m?.do === 'mark' && whole(m.at, 0, s.cells.length - 1) && s.cells[m.at]) {
        const { stones } = chain(s.size, s.cells, m.at);
        const { dead } = s.counting;
        s.counting = { dead: dead.includes(m.at) ? dead.filter((i) => !stones.includes(i)) : [...dead, ...stones], agree: [false, false] };
      } else if (m?.do === 'agree') {
        s.counting.agree[seat] = true;
        if (s.counting.agree.every((a) => a)) s.over = count(s, s.counting.dead);
      } else if (m?.do === 'resume') Object.assign(s, { counting: null, passes: 0 });
      else return 'Click dead stones, then agree on the count.';
      return;
    }
    if (s.turn !== seat) return 'It is not your turn.';
    if (m?.do === 'pass') {
      s.passes += 1;
      s.turn = 1 - seat;
      s.last = null;
      if (s.passes === 2) {
        const held = fate(s, random, 40);
        s.counting = { dead: range(s.cells.length).filter((i) => s.cells[i] && (s.cells[i] === 1 ? held[i]! < -0.3 : held[i]! > 0.3)), agree: [false, false] };
      }
      return;
    }
    if (!whole(m?.at, 0, s.cells.length - 1)) return 'Put a stone on a crossing.';
    const got = place(s.size, s.cells, m.at, seat);
    if (!got) return s.cells[m.at] ? 'There is a stone there.' : 'A stone there would have no room.';
    const key = got.cells.join('');
    if (s.past.includes(key)) return 'That would bring back an earlier position (ko).';
    s.past.push(key);
    // Far enough back for any real repetition.
    s.past = s.past.slice(-60);
    s.cells = got.cells;
    s.took[seat]! += got.taken;
    Object.assign(s, { turn: 1 - seat, last: m.at, passes: 0 });
  },
  bot: goBot,
  see: ({ level: _, past: _past, ...s }) => ({ ...s, count: s.counting ? count(s as GoState, s.counting.dead) : null }),
  over: (s) => (!s.over ? null : s.over.gaveUp !== undefined ? [1 - s.over.gaveUp] : [s.over.score[0] > s.over.score[1] ? 0 : 1]),
  clock: 180,
};
