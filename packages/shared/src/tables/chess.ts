// Chess, by the full rules: castling, taking in passing, promotion, and every kind of draw.
import { LEVEL, pick, range, type Random, type TableGame } from './game.js';

/** White pieces are 1 to 6, black 9 to 14: pawn, knight, bishop, rook, queen, king. Square 0 is a8, 63 is h1. */
export interface ChessState {
  cells: number[];
  turn: number;
  /** King's and queen's side, white then black. */
  castle: boolean[];
  passing: number | null;
  quiet: number;
  past: string[];
  last: number[];
  taken: number[];
  /** Who offers a draw. */
  offer: number | null;
  end: { winners: number[]; why: string } | null;
  /** The moves so far, as they are written down. */
  log: string[];
}
/** From, to, and what a pawn becomes. */
export type ChessMove = [from: number, to: number, into?: number];
type Board = Pick<ChessState, 'cells' | 'turn' | 'castle' | 'passing'>;
const white = (c: number): boolean => c < 8;
export const pieceSide = (c: number): number => (white(c) ? 0 : 1);
const WAYS: Record<number, readonly (readonly [number, number])[]> = {
  2: [[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]],
  3: [[1, 1], [1, -1], [-1, 1], [-1, -1]],
  4: [[1, 0], [-1, 0], [0, 1], [0, -1]],
  5: [[1, 1], [1, -1], [-1, 1], [-1, -1], [1, 0], [-1, 0], [0, 1], [0, -1]],
  6: [[1, 1], [1, -1], [-1, 1], [-1, -1], [1, 0], [-1, 0], [0, 1], [0, -1]],
};
export function attacked(cells: readonly number[], at: number, by: number): boolean {
  const x = at & 7;
  const y = at >> 3;
  const own = by ? 8 : 0;
  const see = (dx: number, dy: number): number => (x + dx < 0 || x + dx > 7 || y + dy < 0 || y + dy > 7 ? -1 : cells[(y + dy) * 8 + x + dx]!);
  const pawn = by ? -1 : 1;
  if (see(-1, pawn) === own + 1 || see(1, pawn) === own + 1) return true;
  for (const [dx, dy] of WAYS[2]!) if (see(dx, dy) === own + 2) return true;
  for (const [dx, dy] of WAYS[5]!) for (let k = 1; k < 8; k++) {
    const c = see(dx * k, dy * k);
    if (c < 0) break;
    if (!c) continue;
    if (c === own + 5 || (k === 1 && c === own + 6) || c === own + (dx && dy ? 3 : 4)) return true;
    break;
  }
  return false;
}
function loose(s: Board, taking = false): ChessMove[] {
  const out: ChessMove[] = [];
  const { cells, turn } = s;
  for (let from = 0; from < 64; from++) {
    const c = cells[from]!;
    if (!c || pieceSide(c) !== turn) continue;
    const kind = c & 7;
    const x = from & 7;
    const y = from >> 3;
    if (kind === 1) {
      const up = turn ? 8 : -8;
      const go = (to: number): void => {
        if (to < 8 || to > 55) for (const into of [5, 4, 3, 2]) out.push([from, to, into]);
        else out.push([from, to]);
      };
      if (!cells[from + up] && (!taking || from + up < 8 || from + up > 55)) {
        go(from + up);
        if (!taking && y === (turn ? 1 : 6) && !cells[from + up * 2]) out.push([from, from + up * 2]);
      }
      for (const dx of [-1, 1]) {
        if (x + dx < 0 || x + dx > 7) continue;
        const to = from + up + dx;
        if ((cells[to] && pieceSide(cells[to]!) !== turn) || to === s.passing) go(to);
      }
      continue;
    }
    for (const [dx, dy] of WAYS[kind]!) for (let k = 1; k < (kind === 2 || kind === 6 ? 2 : 8); k++) {
      const tx = x + dx * k;
      const ty = y + dy * k;
      if (tx < 0 || ty < 0 || tx > 7 || ty > 7) break;
      const to = ty * 8 + tx;
      if (!cells[to]) {
        if (!taking) out.push([from, to]);
        continue;
      }
      if (pieceSide(cells[to]!) !== turn) out.push([from, to]);
      break;
    }
    if (kind === 6 && !taking && (s.castle[turn * 2] || s.castle[turn * 2 + 1]) && !attacked(cells, from, 1 - turn)) {
      if (s.castle[turn * 2] && !cells[from + 1] && !cells[from + 2] && !attacked(cells, from + 1, 1 - turn)) out.push([from, from + 2]);
      if (s.castle[turn * 2 + 1] && !cells[from - 1] && !cells[from - 2] && !cells[from - 3] && !attacked(cells, from - 1, 1 - turn)) out.push([from, from - 2]);
    }
  }
  return out;
}
function make(s: Board, [from, to, into]: ChessMove): Board {
  const cells = [...s.cells];
  const c = cells[from]!;
  cells[from] = 0;
  cells[to] = into ? (c & 8) + into : c;
  if ((c & 7) === 1 && to === s.passing) cells[to + (s.turn ? -8 : 8)] = 0;
  if ((c & 7) === 6 && Math.abs(from - to) === 2) {
    const rook = to > from ? from + 3 : from - 4;
    cells[(from + to) / 2] = cells[rook]!;
    cells[rook] = 0;
  }
  const castle = s.castle.map((v, i) => v && ![[60, 63], [60, 56], [4, 7], [4, 0]][i]!.some((k) => k === from || k === to));
  return { cells, turn: 1 - s.turn, castle, passing: (c & 7) === 1 && Math.abs(from - to) === 16 ? (from + to) / 2 : null };
}
const safe = (s: Board, side: number): boolean => !attacked(s.cells, s.cells.indexOf(side * 8 + 6), 1 - side);
export const chessMoves = (s: Board): ChessMove[] => loose(s).filter((m) => safe(make(s, m), s.turn));
export const inCheck = (s: Board): boolean => !safe(s, s.turn);

const VALUE = [0, 100, 320, 330, 500, 900, 0];
/** Towards the middle, pawns forward, the king in his corner until few are left. */
function worth(s: Board): number {
  let sum = 0;
  let men = 0;
  for (const c of s.cells) if (c && (c & 7) !== 1) men++;
  for (let i = 0; i < 64; i++) {
    const c = s.cells[i]!;
    if (!c) continue;
    const kind = c & 7;
    const x = Math.min(i & 7, 7 - (i & 7));
    const row = i >> 3;
    const y = pieceSide(c) ? row : 7 - row;
    const mid = x + Math.min(row, 7 - row);
    let v = VALUE[kind]!;
    if (kind === 1) v += y * (men < 7 ? 14 : 5) + (x === 3 ? (y > 2 ? 18 : -14) : 0);
    else if (kind === 2) v += mid * 9 - 25;
    else if (kind === 3) v += mid * 5 - (y === 0 ? 14 : 0);
    else if (kind === 4) v += y === 6 ? 22 : x === 3 ? 8 : 0;
    else if (kind === 5) v += mid * 2;
    else v += men < 7 ? mid * 8 : (y === 0 ? 20 : -30 * y) - (x > 2 ? 18 : 0);
    sum += pieceSide(c) === s.turn ? v : -v;
  }
  return sum;
}
const gain = (s: Board, m: ChessMove): number => (s.cells[m[1]] ? VALUE[s.cells[m[1]]! & 7]! * 10 - VALUE[s.cells[m[0]]! & 7]! + 5000 : 0) + (m[2] === 5 ? 4000 : 0);
/** Looks ahead, then on through every capture; `left` holds how many positions it may still look at. */
function search(s: Board, deep: number, low: number, high: number, left: { n: number }, ply: number): number {
  left.n -= 1;
  const quiet = deep <= 0;
  if (quiet) {
    const now = worth(s);
    if (now >= high || left.n <= 0 || deep < -6) return now;
    if (now > low) low = now;
  }
  let any = false;
  const moves = loose(s, quiet).sort((a, b) => gain(s, b) - gain(s, a));
  for (const m of moves) {
    const next = make(s, m);
    if (!safe(next, s.turn)) continue;
    any = true;
    const got = -search(next, deep - 1, -high, -low, left, ply + 1);
    if (got >= high) return got;
    if (got > low) low = got;
  }
  if (!any && !quiet) return inCheck(s) ? -100_000 + ply : 0;
  return low;
}
function botMove(s: ChessState & { level: number }, seat: number, random: Random): unknown {
  if (s.offer === 1 - seat) return { do: worth(s) * (s.turn === seat ? 1 : -1) < -150 ? 'accept' : 'decline' };
  const moves = chessMoves(s);
  if (s.level === 1 && random() < 0.3) return pick(moves, random);
  const left = { n: [3000, 14_000, 60_000][s.level - 1]! };
  let order = moves.sort((a, b) => gain(s, b) - gain(s, a));
  let found: ChessMove = order[0]!;
  for (let deep = 1; deep < 7 && left.n > 0; deep++) {
    let low = -Infinity;
    const scored: [ChessMove, number][] = [];
    for (const m of order) {
      const next = make(s, m);
      const again = s.past.filter((k) => k === keyOf(next)).length;
      const got = (again > 1 ? 0 : -search(next, deep - 1, -1e6, -low + 12, left, 1)) + random() * (s.level === 3 ? 4 : 12);
      if (left.n <= 0 && deep > 1) break;
      scored.push([m, got]);
      if (got > low) low = got;
    }
    if (scored.length < order.length && deep > 1) break;
    order = scored.sort((a, b) => b[1] - a[1]).map(([m]) => m);
    found = order[0]!;
  }
  return found;
}
/** The same position only if the same moves are open: a square to take in passing counts when a pawn can take there. */
const keyOf = (s: Board): string => `${s.cells.map((c) => String.fromCharCode(65 + c)).join('')}${s.turn}${s.castle.map(Number).join('')}${s.passing !== null && chessMoves(s).some(([from, to]) => to === s.passing && (s.cells[from]! & 7) === 1) ? s.passing : ''}`;
const square = (i: number): string => `${'abcdefgh'[i & 7]}${8 - (i >> 3)}`;
const LETTER = ['', '', 'N', 'B', 'R', 'Q', 'K'];
function written(s: ChessState, m: ChessMove): string {
  const [from, to, into] = m;
  const kind = s.cells[from]! & 7;
  if (kind === 6 && Math.abs(from - to) === 2) return to > from ? 'O-O' : 'O-O-O';
  const takes = !!s.cells[to] || (kind === 1 && (from - to) % 8 !== 0);
  const twins = kind === 1 ? [] : chessMoves(s).filter(([a, b]) => b === to && a !== from && s.cells[a] === s.cells[from]).map(([a]) => a);
  const which = !twins.length ? (kind === 1 && takes ? square(from)[0]! : '') : twins.every((a) => (a & 7) !== (from & 7)) ? square(from)[0]! : twins.every((a) => a >> 3 !== from >> 3) ? square(from)[1]! : square(from);
  return `${LETTER[kind]}${which}${takes ? 'x' : ''}${square(to)}${into ? `=${LETTER[into]}` : ''}`;
}
/** Too few men on the board for either to win. */
function bare(cells: readonly number[]): boolean {
  const men = range(64).filter((i) => cells[i] && (cells[i]! & 7) !== 6);
  if (men.length < 2) return men.every((i) => [2, 3].includes(cells[i]! & 7));
  return men.every((i) => (cells[i]! & 7) === 3) && new Set(men.map((i) => ((i >> 3) + i) % 2)).size === 1;
}
export const CHESS: TableGame<ChessState & { level: number }> = {
  kind: 'chess',
  name: 'Chess',
  seats: [2],
  options: [LEVEL],
  deal(_, o) {
    const back = [4, 2, 3, 5, 6, 3, 2, 4];
    const cells = range(64).map((i) => (i < 8 ? back[i]! + 8 : i < 16 ? 9 : i > 55 ? back[i - 56]! : i > 47 ? 1 : 0));
    const board: Board = { cells, turn: 0, castle: [true, true, true, true], passing: null };
    return { ...board, quiet: 0, past: [keyOf(board)], last: [], taken: [], offer: null, end: null, log: [], level: Number(o.level) };
  },
  turn: (s) => [s.offer !== null ? 1 - s.offer : s.turn],
  play(s, seat, m) {
    if (m?.do === 'resign') return void (s.end = { winners: [1 - seat], why: `{${seat}} gave up` });
    if (m?.do === 'draw') {
      if (s.offer !== null) return 'A draw is already offered.';
      return void (s.offer = seat);
    }
    if (m?.do === 'accept' || m?.do === 'decline') {
      if (s.offer !== 1 - seat) return 'Nobody offers a draw.';
      if (m.do === 'accept') s.end = { winners: [], why: 'A draw was agreed' };
      s.offer = null;
      return;
    }
    if (s.turn !== seat) return 'It is not your turn.';
    const move = Array.isArray(m) ? chessMoves(s).find(([a, b, c]) => a === m[0] && b === m[1] && (c ?? 0) === (m[2] ?? 0)) : undefined;
    if (!move) return inCheck(s) ? 'Your king is in check.' : 'It cannot go there.';
    const [from, to] = move;
    const pawn = (s.cells[from]! & 7) === 1;
    const victim = s.cells[to] || (pawn && to === s.passing ? (seat ? 1 : 9) : 0);
    const text = written(s, move);
    if (victim) s.taken.push(victim);
    Object.assign(s, make(s, move), { last: [from, to], quiet: victim || pawn ? 0 : s.quiet + 1, offer: null });
    const key = keyOf(s);
    s.past.push(key);
    const none = !chessMoves(s).length;
    const check = inCheck(s);
    s.log.push(`${text}${none && check ? '#' : check ? '+' : ''}`);
    if (none) s.end = check ? { winners: [seat], why: 'Checkmate' } : { winners: [], why: 'Stalemate' };
    else if (bare(s.cells)) s.end = { winners: [], why: 'Too few pieces to win' };
    else if (s.quiet >= 100) s.end = { winners: [], why: 'Fifty moves without a capture' };
    else if (s.past.filter((k) => k === key).length > 2) s.end = { winners: [], why: 'The same position three times' };
  },
  bot: botMove,
  see: ({ level: _, past: _past, ...s }, seat) => ({ ...s, log: s.log.slice(-60), check: inCheck(s as ChessState), can: seat === s.turn && !s.end ? chessMoves(s as ChessState) : [] }),
  over: (s) => s.end?.winners ?? null,
  clock: 300,
};
