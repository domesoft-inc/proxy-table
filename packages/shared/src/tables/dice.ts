// Yahtzee, backgammon and dominoes.
import { LEVEL, best, int, range, shuffle, who, type Random, type TableGame } from './game.js';

const die = (random: Random): number => 1 + int(random, 6);

// ---- Yahtzee -------------------------------------------------------------------------------------

export const BOXES = ['Ones', 'Twos', 'Threes', 'Fours', 'Fives', 'Sixes', 'Three of a kind', 'Four of a kind', 'Full house', 'Small straight', 'Large straight', 'Yahtzee', 'Chance'] as const;
export interface YahtzeeState {
  dice: number[];
  /** Rolls made in this turn. */
  rolls: number;
  turn: number;
  /** By player: the boxes, null while open. */
  cards: (number | null)[][];
  extra: number[];
  said: string;
  /** Counts the rolls, so that the dice are seen thrown. */
  thrown: number;
  held: number[];
}
const alike = (dice: readonly number[]): number => Math.max(...range(7).map((v) => dice.filter((d) => d === v).length));
/** What five dice bring in a box. `joker`: a second Yahtzee, which fills any of the lower boxes. */
export function boxWorth(dice: readonly number[], box: number, joker = false): number {
  const sum = dice.reduce((a, b) => a + b, 0);
  if (box < 6) return dice.filter((d) => d === box + 1).length * (box + 1);
  const has = (...v: number[]): boolean => v.every((x) => dice.includes(x));
  switch (box) {
    case 6: return alike(dice) >= 3 ? sum : 0;
    case 7: return alike(dice) >= 4 ? sum : 0;
    case 8: return joker || (new Set(dice).size === 2 && alike(dice) === 3) ? 25 : 0;
    case 9: return joker || has(1, 2, 3, 4) || has(2, 3, 4, 5) || has(3, 4, 5, 6) ? 30 : 0;
    case 10: return joker || has(1, 2, 3, 4, 5) || has(2, 3, 4, 5, 6) ? 40 : 0;
    case 11: return alike(dice) === 5 ? 50 : 0;
    default: return sum;
  }
}
/** Whether five alike count as a joker, and the boxes that may be filled. */
export function openBoxes(card: readonly (number | null)[], dice: readonly number[]): { joker: boolean; boxes: number[] } {
  const open = range(13).filter((b) => card[b] === null);
  const joker = alike(dice) === 5 && card[11] !== null;
  if (!joker) return { joker, boxes: open };
  const own = dice[0]! - 1;
  if (card[own] === null) return { joker, boxes: [own] };
  const low = open.filter((b) => b > 5);
  return { joker, boxes: low.length ? low : open };
}
export const upperOf = (card: readonly (number | null)[]): number => card.slice(0, 6).reduce<number>((a, b) => a + (b ?? 0), 0);
export const yahtzeeTotal = (card: readonly (number | null)[], extra: number): number => card.reduce<number>((a, b) => a + (b ?? 0), 0) + (upperOf(card) >= 63 ? 35 : 0) + extra * 100;
/** What each box brings on average: less than that is a poor use of it. */
const USUAL = [2, 5, 8, 12, 15, 19, 22, 14, 20, 24, 24, 14, 22];
const boxGain = (card: readonly (number | null)[], dice: readonly number[], box: number, joker: boolean): number => boxWorth(dice, box, joker) - USUAL[box]! + (box < 6 && boxWorth(dice, box) >= (box + 1) * 3 ? 5 : 0) + (box === 11 && alike(dice) === 5 ? 20 : 0) - (card.length ? 0 : 1);
export const YAHTZEE: TableGame<YahtzeeState> = {
  kind: 'yahtzee',
  name: 'Yahtzee',
  seats: [1, 2, 3, 4, 5, 6],
  options: [],
  deal: (players) => ({ dice: [1, 2, 3, 4, 5], rolls: 0, turn: 0, cards: range(players).map(() => Array<null>(13).fill(null)), extra: range(players).map(() => 0), said: '', thrown: 0, held: [] }),
  turn: (s) => [s.turn],
  play(s, seat, m, random) {
    if (s.turn !== seat) return 'It is not your turn.';
    if (m?.do === 'roll') {
      if (s.rolls > 2) return 'Three rolls are all there are: fill a box.';
      const keep = s.rolls && Array.isArray(m.keep) ? range(5).filter((i) => m.keep.includes(i)) : [];
      if (keep.length === 5) return 'You are keeping every die.';
      s.dice = s.dice.map((d, i) => (keep.includes(i) ? d : die(random)));
      Object.assign(s, { rolls: s.rolls + 1, thrown: s.thrown + 1, held: keep });
      s.said = alike(s.dice) === 5 ? 'YAHTZEE!' : '';
      return;
    }
    if (m?.do !== 'fill' || !s.rolls) return 'Roll the dice first.';
    const card = s.cards[seat]!;
    const { joker, boxes } = openBoxes(card, s.dice);
    if (!boxes.includes(m.box)) return card[m.box] === null ? 'Five alike go in their own box first.' : 'That box is filled.';
    const got = boxWorth(s.dice, m.box, joker);
    card[m.box] = got;
    if (joker && card[11]) s.extra[seat]! += 1;
    s.said = `${who(seat)}: ${BOXES[m.box]} for ${got}`;
    Object.assign(s, { turn: (seat + 1) % s.cards.length, rolls: 0, held: [] });
  },
  bot(s, seat, random) {
    const card = s.cards[seat]!;
    const top = (dice: readonly number[]): [number, number] => {
      const { joker, boxes } = openBoxes(card, dice);
      const box = best(boxes, (b) => boxGain(card, dice, b, joker), random)!;
      return [box, boxGain(card, dice, box, joker)];
    };
    if (!s.rolls) return { do: 'roll', keep: [] };
    const [box, now] = top(s.dice);
    if (s.rolls > 2) return { do: 'fill', box };
    const again = best(range(31), (bits) => {
      const keep = range(5).filter((i) => bits & (1 << i));
      let sum = 0;
      for (let r = 0; r < 24; r++) sum += top(s.dice.map((d, i) => (keep.includes(i) ? d : die(random))))[1];
      return sum / 24 + (s.rolls === 1 ? 2 : 0);
    }, random)!;
    const keep = range(5).filter((i) => again & (1 << i));
    let worth = 0;
    for (let r = 0; r < 60; r++) worth += top(s.dice.map((d, i) => (keep.includes(i) ? d : die(random))))[1];
    return worth / 60 + (s.rolls === 1 ? 2 : 0) > now ? { do: 'roll', keep } : { do: 'fill', box };
  },
  see: (s) => ({ ...s, totals: s.cards.map((c, i) => yahtzeeTotal(c, s.extra[i]!)) }),
  over(s) {
    if (!s.cards.every((c) => c.every((b) => b !== null))) return null;
    const totals = s.cards.map((c, i) => yahtzeeTotal(c, s.extra[i]!));
    return range(totals.length).filter((i) => totals[i] === Math.max(...totals));
  },
  pace: 1500,
  clock: 90,
};

// ---- Backgammon ----------------------------------------------------------------------------------

/**
 * Points 1 to 24 as player 0 counts them, who moves down and off at 0; player 1 moves up and off at 25.
 * Above 0 are player 0's, below 0 player 1's.
 */
export interface GammonState {
  points: number[];
  bar: [number, number];
  off: [number, number];
  dice: number[];
  /** What was rolled, for all to see. */
  rolled: number[];
  thrown: number;
  turn: number;
  phase: 'roll' | 'move' | 'double';
  /** What the game counts, and who may double next. */
  cube: number;
  cubeWith: number | null;
  score: [number, number];
  target: number;
  end: { by: number; points: number; why: string } | null;
  won: number | null;
  said: string;
  level: number;
  /** The turn so far, for taking moves back. */
  before: string[];
}
type Men = Pick<GammonState, 'points' | 'bar' | 'off' | 'turn' | 'dice'>;
/** From, to (25 and 0 are the bar and off, as each moves), and the die used. */
export type GammonMove = [from: number, to: number, die: number];
const mine = (s: Men, p: number): number => (s.turn ? -s.points[p]! : s.points[p]!);
function oneDie(s: Men, d: number): GammonMove[] {
  const way = s.turn ? 1 : -1;
  const start = s.turn ? 0 : 25;
  const end = s.turn ? 25 : 0;
  const free = (to: number): boolean => mine(s, to) > -2;
  if (s.bar[s.turn as 0 | 1]) return free(start + way * d) ? [[start, start + way * d, d]] : [];
  const men = range(24).map((i) => i + 1).filter((p) => mine(s, p) > 0);
  const far = (p: number): number => Math.abs(end - p);
  const home = men.every((p) => far(p) <= 6);
  return men.flatMap((p): GammonMove[] => {
    const to = p + way * d;
    if (to > 0 && to < 25) return free(to) ? [[p, to, d]] : [];
    return home && (far(p) === d || men.every((q) => far(q) <= far(p))) ? [[p, end, d]] : [];
  });
}
function shift<T extends Men>(s: T, [from, to, d]: GammonMove): T {
  const next = { ...s, points: [...s.points], bar: [...s.bar] as [number, number], off: [...s.off] as [number, number], dice: [...s.dice] };
  const me = s.turn as 0 | 1;
  const one = me ? -1 : 1;
  next.dice.splice(next.dice.indexOf(d), 1);
  if (from === (me ? 0 : 25)) next.bar[me] -= 1;
  else next.points[from]! -= one;
  if (to === (me ? 25 : 0)) next.off[me] += 1;
  else {
    if (next.points[to] === -one) {
      next.points[to] = 0;
      next.bar[1 - me as 0 | 1] += 1;
    }
    next.points[to]! += one;
  }
  return next;
}
/** The longest way to use the dice from here: as many of them as can be must be played. */
function longest(s: Men): number {
  if (!s.dice.length) return 0;
  let most = 0;
  for (const d of new Set(s.dice)) for (const m of oneDie(s, d)) {
    most = Math.max(most, 1 + longest(shift(s, m)));
    if (most === s.dice.length) return most;
  }
  return most;
}
export function gammonMoves(s: Men): GammonMove[] {
  const most = longest(s);
  if (!most) return [];
  const all = [...new Set(s.dice)].flatMap((d) => oneDie(s, d)).filter((m) => 1 + longest(shift(s, m)) === most);
  // Only one of two can be played: it is the higher.
  const top = Math.max(...all.map((m) => m[2]));
  return most === 1 && s.dice.length === 2 ? all.filter((m) => m[2] === top) : all;
}
function gammonWorth(s: Men, side: number, hard: boolean): number {
  const own = (p: number): number => (side ? -s.points[25 - p]! : s.points[p]!);
  let pips = s.bar[side as 0 | 1] * 25;
  let his = s.bar[1 - side as 0 | 1] * 25;
  let worth = s.off[side as 0 | 1] * 5 - s.bar[side as 0 | 1] * 12 + s.bar[1 - side as 0 | 1] * 14;
  let wall = 0;
  for (let p = 1; p <= 24; p++) {
    const n = own(p);
    if (n > 0) pips += n * p;
    else his -= n * (25 - p);
    if (n > 1) {
      wall += 1;
      worth += p < 7 ? 5 : p < 12 ? 3 : 1;
      if (wall > 2) worth += wall * 1.5;
      if (n > 4) worth -= (n - 4) * 1.5;
    } else wall = 0;
    if (n === 1) {
      // A lone man, and who may hit him.
      let shots = s.bar[1 - side as 0 | 1] && p <= 6 ? 8 : 0;
      for (let q = p - 1; q > 0; q--) if (own(q) < 0) shots += p - q <= 6 ? 11 + (p - q) : p - q <= 12 ? 3 : 0.5;
      worth -= hard ? shots * (25 - p) * 0.028 + (shots ? 1 : 0) : shots * 0.15;
    }
  }
  return worth - pips * 0.32 + his * 0.32;
}
function bestPlay(s: Men, hard: boolean): { moves: GammonMove[]; worth: number } {
  const me = s.turn;
  let top = { moves: [] as GammonMove[], worth: -Infinity };
  const seen = new Set<string>();
  const go = (at: Men, moves: GammonMove[]): void => {
    const key = `${at.points.join()}|${at.bar.join()}|${at.dice.join()}`;
    if (seen.has(key) || seen.size > 4000) return;
    seen.add(key);
    const can = moves.length ? [...new Set(at.dice)].flatMap((d) => oneDie(at, d)) : gammonMoves(at);
    if (!can.length) {
      const worth = gammonWorth(at, me, hard);
      if (worth > top.worth) top = { moves, worth };
      return;
    }
    for (const m of can) go(shift(at, m), [...moves, m]);
  };
  go(s, []);
  return top;
}
const START = range(26).map((p) => ({ 24: 2, 13: 5, 8: 3, 6: 5, 1: -2, 12: -5, 17: -3, 19: -5 } as Record<number, number>)[p] ?? 0);
function gammonStart(s: GammonState, random: Random): void {
  let [a, b] = [0, 0];
  while (a === b) [a, b] = [die(random), die(random)];
  // Both dice are played by who threw the higher.
  Object.assign(s, { points: [...START], bar: [0, 0], off: [0, 0], dice: [a, b], rolled: [a, b], thrown: s.thrown + 1, turn: a > b ? 0 : 1, phase: 'move', cube: 1, cubeWith: null, end: null, before: [] });
  s.said = `${who(s.turn)} starts`;
}
function gammonNext(s: GammonState): void {
  Object.assign(s, { turn: 1 - s.turn, phase: 'roll', dice: [], before: [] });
}
function gammonEnd(s: GammonState, by: number, times: number, why: string): void {
  const points = s.cube * times;
  s.score[by as 0 | 1] += points;
  s.end = { by, points, why };
  s.said = `${who(by)} wins ${points} ${points === 1 ? 'point' : 'points'}: ${why}`;
  if (s.score[by as 0 | 1] >= s.target) s.won = by;
}
export const BACKGAMMON: TableGame<GammonState> = {
  kind: 'backgammon',
  name: 'Backgammon',
  seats: [2],
  options: [{ id: 'target', label: 'Play', choices: [{ value: 1, label: 'One game' }, { value: 3, label: 'To 3 points' }, { value: 5, label: 'To 5' }, { value: 7, label: 'To 7' }] }, LEVEL],
  deal(_, o, random) {
    const s = { score: [0, 0], target: Number(o.target), won: null, thrown: 0, level: Number(o.level) } as unknown as GammonState;
    gammonStart(s, random);
    return s;
  },
  turn: (s) => (s.end ? [] : [s.phase === 'double' ? 1 - s.turn : s.turn]),
  play(s, seat, m, random) {
    if (s.end) return 'The next game is about to start.';
    if (s.phase === 'double') {
      if (seat !== 1 - s.turn) return 'Wait for the other to answer.';
      if (m?.do === 'take') Object.assign(s, { cube: s.cube * 2, cubeWith: seat, phase: 'roll', said: `${who(seat)} takes the cube` });
      else if (m?.do === 'drop') gammonEnd(s, s.turn, 1, 'the double was refused');
      else return 'Take the double or give up the game.';
      return;
    }
    if (s.turn !== seat) return 'It is not your turn.';
    if (s.phase === 'roll') {
      if (m?.do === 'double') {
        if (s.target < 2 || (s.cubeWith !== null && s.cubeWith !== seat) || s.cube >= 64) return 'You cannot double now.';
        Object.assign(s, { phase: 'double', said: `${who(seat)} doubles to ${s.cube * 2}` });
        return;
      }
      if (m?.do !== 'roll') return 'Roll the dice.';
      const rolled = [die(random), die(random)];
      Object.assign(s, { rolled, dice: rolled[0] === rolled[1] ? [...rolled, ...rolled] : rolled, thrown: s.thrown + 1, phase: 'move', said: '' });
      if (!gammonMoves(s).length) {
        s.said = `${who(seat)} rolled ${rolled.join(' and ')} and cannot move`;
        gammonNext(s);
      }
      return;
    }
    if (m?.do === 'undo') {
      const was = s.before.pop();
      if (!was) return 'There is nothing to take back.';
      Object.assign(s, JSON.parse(was));
      return;
    }
    if (m?.do === 'done') {
      if (gammonMoves(s).length) return 'You can still move.';
      return gammonNext(s);
    }
    const move = Array.isArray(m) ? gammonMoves(s).find((x) => x[0] === m[0] && x[1] === m[1] && (m[2] === undefined || x[2] === m[2])) : undefined;
    if (!move) return 'It cannot go there.';
    s.before.push(JSON.stringify({ points: s.points, bar: s.bar, off: s.off, dice: s.dice }));
    Object.assign(s, shift(s, move));
    if (s.off[seat as 0 | 1] === 15) {
      const other = 1 - seat as 0 | 1;
      const none = !s.off[other];
      const deep = s.bar[other] > 0 || range(6).some((k) => (seat ? s.points[24 - k]! > 0 : s.points[1 + k]! < 0));
      // With the cube in play a gammon counts double, a backgammon three times.
      gammonEnd(s, seat, s.target < 2 || !none ? 1 : deep ? 3 : 2, none ? (deep ? 'a backgammon' : 'a gammon') : 'all men off');
    }
  },
  bot(s, seat, random) {
    const lead = gammonWorth(s, seat, true) - gammonWorth(s, 1 - seat, true);
    if (s.phase === 'double') return { do: lead > -42 ? 'take' : 'drop' };
    if (s.phase === 'roll') return { do: s.target > 1 && (s.cubeWith === null || s.cubeWith === seat) && s.cube < 8 && lead > 26 && lead < 80 && random() < 0.6 ? 'double' : 'roll' };
    const moves = gammonMoves(s);
    if (!moves.length) return { do: 'done' };
    if (s.level === 1 && random() < 0.5) return moves[int(random, moves.length)];
    return bestPlay(s, s.level === 3).moves[0];
  },
  see: ({ level: _, before, ...s }, seat) => ({ ...s, can: seat === s.turn && s.phase === 'move' && !s.end ? gammonMoves(s) : [], back: seat === s.turn && before.length > 0 }),
  over: (s) => (s.won === null ? null : [s.won]),
  auto: (s) => (s.end ? 6000 : s.phase === 'move' && !s.dice.length ? 700 : null),
  step(s, random) {
    if (s.end) gammonStart(s, random);
    else gammonNext(s);
  },
  pace: 900,
  clock: 90,
};

// ---- Dominoes ------------------------------------------------------------------------------------

/** A bone as it lies: its two ends, the first towards the start of the line; `by` who laid it. */
export interface Bone { a: number; b: number; by: number }
export interface DominoState {
  hands: [number, number][][];
  yard: [number, number][];
  line: Bone[];
  turn: number;
  passes: number;
  scores: number[];
  target: number;
  block: boolean;
  fives: boolean;
  round: { by: number | null; points: number } | null;
  starter: number;
  won: number | null;
  said: string;
}
const pips = (hand: readonly (readonly [number, number])[]): number => hand.reduce((sum, [a, b]) => sum + a + b, 0);
export const lineEnds = (line: readonly Bone[]): [number, number] | null => (line.length ? [line[0]!.a, line.at(-1)!.b] : null);
/** The ends added up, a double counting twice. */
const endSum = (line: readonly Bone[]): number => {
  const [l, r] = [line[0]!, line.at(-1)!];
  if (line.length === 1) return l.a + l.b;
  return (l.a === l.b ? l.a * 2 : l.a) + (r.a === r.b ? r.b * 2 : r.b);
};
/** 'l' and 'r': the ends of the line a bone can go to. */
export function dominoMoves(s: Pick<DominoState, 'line'>, hand: readonly (readonly [number, number])[]): [number, 'l' | 'r'][] {
  const ends = lineEnds(s.line);
  if (!ends) return hand.map((_, i) => [i, 'r']);
  return hand.flatMap(([a, b], i) => (['l', 'r'] as const).filter((_, k) => a === ends[k] || b === ends[k]).map((end): [number, 'l' | 'r'] => [i, end]));
}
function dominoDeal(s: DominoState, random: Random): void {
  const all = shuffle(range(7).flatMap((a) => range(a + 1).map((b): [number, number] => [a, b])), random);
  const each = s.hands.length === 2 ? 7 : 5;
  s.hands = s.hands.map(() => all.splice(-each));
  Object.assign(s, { yard: all, line: [], passes: 0, round: null });
  // The highest double starts the first round, and later who won the last.
  if (s.starter < 0) s.starter = best(range(s.hands.length), (i) => Math.max(...s.hands[i]!.map(([a, b]) => (a === b ? 100 + a : a + b))), random)!;
  s.turn = s.starter;
  s.said = `${who(s.turn)} starts`;
}
function dominoEnd(s: DominoState, out: number | null): void {
  const left = s.hands.map(pips);
  const least = Math.min(...left);
  const by = out ?? (left.filter((v) => v === least).length === 1 ? left.indexOf(least) : null);
  let points = by === null ? 0 : left.reduce((a, b) => a + b, 0) - left[by]! * (out === null ? 2 : 1);
  points = s.fives ? Math.round(points / 5) * 5 : Math.max(0, points);
  if (by !== null) s.scores[by]! += points;
  s.round = { by, points };
  s.starter = by ?? s.starter;
  s.said = by === null ? 'Blocked, and nobody has the fewest: no points' : `${who(by)} ${out === null ? 'has the fewest left' : 'is out'} and gets ${points}`;
  const top = Math.max(...s.scores);
  if (!s.target ? by !== null : top >= s.target) s.won = s.target ? s.scores.indexOf(top) : by;
}
export const DOMINOES: TableGame<DominoState> = {
  kind: 'dominoes',
  name: 'Dominoes',
  seats: [2, 3, 4],
  options: [
    { id: 'rule', label: 'Game', choices: [{ value: 'draw', label: 'Draw' }, { value: 'block', label: 'Block' }, { value: 'fives', label: 'All fives' }] },
    { id: 'target', label: 'Play', choices: [{ value: 100, label: 'To 100' }, { value: 0, label: 'One round' }, { value: 200, label: 'To 200' }] },
  ],
  deal(players, o, random) {
    const s = { hands: range(players).map(() => []), scores: range(players).map(() => 0), target: Number(o.target), block: o.rule === 'block', fives: o.rule === 'fives', starter: -1, won: null } as unknown as DominoState;
    dominoDeal(s, random);
    return s;
  },
  turn: (s) => (s.round ? [] : [s.turn]),
  play(s, seat, m) {
    if (s.round) return 'The next round is about to start.';
    if (s.turn !== seat) return 'It is not your turn.';
    const hand = s.hands[seat]!;
    const moves = dominoMoves(s, hand);
    if (m?.do === 'draw' || m?.do === 'pass') {
      if (moves.length) return 'You have one that fits.';
      if (m.do === 'draw') {
        if (s.block || !s.yard.length) return 'There is nothing to draw.';
        hand.push(s.yard.pop()!);
        s.said = `${who(seat)} draws`;
        return;
      }
      if (!s.block && s.yard.length) return 'Draw until one fits.';
      s.passes += 1;
      s.said = `${who(seat)} passes`;
      s.turn = (seat + 1) % s.hands.length;
      if (s.passes >= s.hands.length) dominoEnd(s, null);
      return;
    }
    if (!Array.isArray(m) || !moves.some(([i, end]) => i === m[0] && end === m[1])) return 'It does not fit there.';
    const [[a, b]] = hand.splice(m[0] as number, 1) as [[number, number]];
    const ends = lineEnds(s.line);
    if (!ends) s.line.push({ a, b, by: seat });
    else if (m[1] === 'r') s.line.push(a === ends[1] ? { a, b, by: seat } : { a: b, b: a, by: seat });
    else s.line.unshift(b === ends[0] ? { a, b, by: seat } : { a: b, b: a, by: seat });
    s.passes = 0;
    s.said = '';
    if (s.fives) {
      const sum = endSum(s.line);
      if (sum && sum % 5 === 0) {
        s.scores[seat]! += sum;
        s.said = `${who(seat)} scores ${sum}`;
      }
    }
    if (!hand.length) return dominoEnd(s, seat);
    s.turn = (seat + 1) % s.hands.length;
  },
  bot(s, seat, random) {
    const hand = s.hands[seat]!;
    const moves = dominoMoves(s, hand);
    if (!moves.length) return { do: !s.block && s.yard.length ? 'draw' : 'pass' };
    return best(moves, ([i]) => {
      const [a, b] = hand[i]!;
      return a + b + (a === b ? 4 : 0) + hand.filter((h, k) => k !== i && (h.includes(a) || h.includes(b))).length * 1.5;
    }, random);
  },
  see: (s, seat) => ({ ...s, hands: undefined, yard: s.yard.length, hand: seat === null ? [] : s.hands[seat], counts: s.hands.map((h) => h.length), left: s.round ? s.hands : null, can: seat === s.turn && !s.round ? dominoMoves(s, s.hands[seat]!) : [] }),
  over: (s) => (s.won === null ? null : [s.won]),
  auto: (s) => (s.round ? 6500 : null),
  step: dominoDeal,
  pace: 1200,
  clock: 60,
};
