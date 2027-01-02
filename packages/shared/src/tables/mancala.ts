// Mancala, in three of the ways it is played: with stores and free turns (Kalah), by feeding and
// reaping (Oware), and sown on and on (Avalanche).
import { LEVEL, best, int, range, who, type TableGame } from './game.js';

/** Pits 0 to 5 are the first player's, 6 their store; 7 to 12 and 13 the other's. */
export const storeOf = (seat: number): number => seat * 7 + 6;
const pitsOf = (seat: number): number[] => range(6).map((i) => seat * 7 + i);
const isStore = (i: number): boolean => i % 7 === 6;
export type Sowing = 'kalah' | 'oware' | 'avalanche';
export interface MancalaState {
  pits: number[];
  turn: number;
  rule: Sowing;
  /** Where the last seeds went, one by one, and from which pit. */
  from: number | null;
  path: number[];
  took: number;
  moves: number;
  level: number;
  done: boolean;
  said: string;
}
export interface Sown { pits: number[]; path: number[]; again: boolean; took: number }

/** What comes of emptying the pit `from`. */
export function sow(before: readonly number[], from: number, rule: Sowing): Sown {
  const pits = [...before];
  const seat = from < 7 ? 0 : 1;
  const own = storeOf(seat);
  const path: number[] = [];
  let hand = pits[from]!;
  pits[from] = 0;
  let at = from;
  let took = 0;
  for (let laps = 0; laps < 60; laps++) {
    while (hand > 0) {
      at = (at + 1) % 14;
      if (rule === 'oware' ? isStore(at) || at === from : at === storeOf(1 - seat)) continue;
      pits[at]! += 1;
      path.push(at);
      hand--;
    }
    if (rule !== 'avalanche' || at === own || pits[at]! < 2) break;
    hand = pits[at]!;
    pits[at] = 0;
  }
  if (rule === 'kalah' && !isStore(at) && pits[at] === 1 && Math.floor(at / 7) === seat && pits[12 - at]) {
    took = pits[12 - at]! + 1;
    pits[own]! += took;
    pits[at] = pits[12 - at] = 0;
  }
  if (rule === 'oware') {
    const theirs = pitsOf(1 - seat);
    const reaped: number[] = [];
    for (let i = at; theirs.includes(i) && (pits[i] === 2 || pits[i] === 3); i--) reaped.push(i);
    // To take everything the other has takes nothing.
    if (theirs.some((i) => pits[i] && !reaped.includes(i))) for (const i of reaped) {
      took += pits[i]!;
      pits[own]! += pits[i]!;
      pits[i] = 0;
    }
  }
  return { pits, path, took, again: rule !== 'oware' && at === own };
}
export function sowable(pits: readonly number[], seat: number, rule: Sowing): number[] {
  const full = pitsOf(seat).filter((i) => pits[i]);
  if (rule !== 'oware' || pitsOf(1 - seat).some((i) => pits[i])) return full;
  // Who has nothing left is to be fed.
  return full.filter((i) => pitsOf(1 - seat).some((k) => sow(pits, i, rule).pits[k]));
}
function finish(pits: number[]): void {
  for (const seat of [0, 1]) for (const i of pitsOf(seat)) {
    pits[storeOf(seat)]! += pits[i]!;
    pits[i] = 0;
  }
}
/** The game is over when whoever is to play cannot, or one side is bare. */
function ended(pits: readonly number[], turn: number, rule: Sowing): boolean {
  const half = pits.reduce((a, b) => a + b, 0) / 2;
  return pits[6]! > half || pits[13]! > half || !sowable(pits, turn, rule).length || (rule !== 'oware' && [0, 1].some((seat) => pitsOf(seat).every((i) => !pits[i])));
}
function search(pits: readonly number[], turn: number, me: number, rule: Sowing, deep: number, low: number, high: number): number {
  const over = ended(pits, turn, rule);
  if (over || !deep) {
    const end = [...pits];
    if (over) finish(end);
    return (end[storeOf(me)]! - end[storeOf(1 - me)]!) * (over ? 3 : 1);
  }
  let top = turn === me ? -Infinity : Infinity;
  for (const i of sowable(pits, turn, rule)) {
    const to = sow(pits, i, rule);
    const v = search(to.pits, to.again ? turn : 1 - turn, me, rule, deep - 1, low, high);
    if (turn === me) low = Math.max(low, (top = Math.max(top, v)));
    else high = Math.min(high, (top = Math.min(top, v)));
    if (low >= high) break;
  }
  return top;
}
export const MANCALA: TableGame<MancalaState> = {
  kind: 'mancala',
  name: 'Mancala',
  seats: [2],
  options: [
    { id: 'rule', label: 'Rules', choices: [{ value: 'kalah', label: 'Stores and free turns (Kalah)' }, { value: 'oware', label: 'Feed and reap (Oware)' }, { value: 'avalanche', label: 'Sow on and on (Avalanche)' }] },
    { id: 'seeds', label: 'Seeds in a pit', choices: [4, 3, 5, 6].map((value) => ({ value, label: String(value) })) },
    LEVEL,
  ],
  deal: (_, o, random) => ({ pits: range(14).map((i) => (isStore(i) ? 0 : Number(o.seeds))), turn: int(random, 2), rule: o.rule as Sowing, from: null, path: [], took: 0, moves: 0, level: Number(o.level), done: false, said: '' }),
  turn: (s) => [s.turn],
  play(s, seat, at) {
    if (s.turn !== seat) return 'It is not your turn.';
    if (!pitsOf(seat).includes(at)) return 'Pick one of the pits on your side.';
    if (!s.pits[at]) return 'That pit is empty.';
    if (!sowable(s.pits, seat, s.rule).includes(at)) return 'The other side has nothing left: you have to feed it.';
    const to = sow(s.pits, at, s.rule);
    Object.assign(s, { pits: to.pits, path: to.path, from: at, took: to.took, moves: s.moves + 1 });
    s.said = to.took ? `${who(seat)} takes ${to.took}` : to.again ? `${who(seat)} ends in the store and goes again` : '';
    if (!to.again) s.turn = 1 - seat;
    if (ended(s.pits, s.turn, s.rule) || s.moves > 400) {
      finish(s.pits);
      s.done = true;
    }
  },
  bot(s, seat, random) {
    const deep = [0, 0, 4, 8][s.level]!;
    return best(sowable(s.pits, seat, s.rule), (i) => {
      const to = sow(s.pits, i, s.rule);
      return search(to.pits, to.again ? seat : 1 - seat, seat, s.rule, deep, -Infinity, Infinity) + (s.level === 1 ? random() * 4 : 0);
    }, random);
  },
  see: ({ level: _, ...s }) => s,
  over: (s) => (!s.done ? null : s.pits[6] === s.pits[13] ? [] : [s.pits[6]! > s.pits[13]! ? 0 : 1]),
  pace: 1900,
  clock: 60,
};
