// Games of getting there first: Chinese checkers, Candyland and Trouble.
import { LEVEL, best, int, range, shuffle, who, type Random, type TableGame } from './game.js';

// ---- Chinese checkers ----------------------------------------------------------------------------

/** The 121 holes of the star, as steps to the right and down-right from its middle. */
export const STAR: readonly (readonly [q: number, r: number])[] = range(17).flatMap((j) => range(17).map((i) => [i - 8, j - 8] as const)).filter(([q, r]) => {
  const s = -q - r;
  return (q <= 4 && r <= 4 && s <= 4) || (q >= -4 && r >= -4 && s >= -4);
});
const HOLE = new Map(STAR.map(([q, r], i) => [`${q},${r}`, i] as const));
const WAYS6 = [[1, 0], [0, 1], [-1, 1], [-1, 0], [0, -1], [1, -1]] as const;
const NEAR = STAR.map(([q, r]) => WAYS6.map(([dq, dr]) => HOLE.get(`${q + dq},${r + dr}`) ?? -1));
/** The six points of the star, going round from the lowest; each faces the one three on. */
export const CORNERS: readonly number[][] = [([, r]: readonly [number, number]) => r > 4, ([q]: readonly [number, number]) => q < -4, ([q, r]: readonly [number, number]) => -q - r > 4, ([, r]: readonly [number, number]) => r < -4, ([q]: readonly [number, number]) => q > 4, ([q, r]: readonly [number, number]) => -q - r < -4].map((test) => range(STAR.length).filter((i) => test(STAR[i]!)));
/** The tip of each. */
const TIPS = CORNERS.map((c) => c.find((i) => NEAR[i]!.filter((n) => n >= 0).length === 2)!);
/** Which points are played with so many. */
const SIDES: Record<number, number[]> = { 2: [0, 3], 3: [0, 2, 4], 4: [0, 1, 3, 4], 6: [0, 1, 2, 3, 4, 5] };
const far = (a: number, b: number): number => {
  const [q, r] = [STAR[a]![0] - STAR[b]![0], STAR[a]![1] - STAR[b]![1]];
  return (Math.abs(q) + Math.abs(r) + Math.abs(q + r)) / 2;
};
export interface StarState {
  /** By hole: 0 is empty, else the player's number and one. */
  cells: number[];
  corners: number[];
  turn: number;
  path: number[];
  done: number[];
  moves: number;
  level: number;
}
/** Where a marble can get to, with the holes it goes through. */
export function starMoves(cells: readonly number[], from: number): Map<number, number[]> {
  const out = new Map<number, number[]>();
  for (const n of NEAR[from]!) if (n >= 0 && !cells[n]) out.set(n, [from, n]);
  const queue: number[][] = [[from]];
  const seen = new Set([from]);
  for (const path of queue) WAYS6.forEach((_, way) => {
    const over = NEAR[path.at(-1)!]![way]!;
    const to = over < 0 ? -1 : NEAR[over]![way]!;
    if (to < 0 || seen.has(to) || !cells[over] || over === from || cells[to]) return;
    seen.add(to);
    queue.push([...path, to]);
    if (!out.has(to)) out.set(to, [...path, to]);
  });
  return out;
}
/** Everyone home, or all but one and the last hole kept by another's marble. */
const starHome = (s: StarState, i: number): boolean => {
  const goal = CORNERS[(s.corners[i]! + 3) % 6]!;
  return goal.every((h) => s.cells[h]) && goal.filter((h) => s.cells[h] === i + 1).length >= goal.length - 1;
};
export const CHINESE: TableGame<StarState> = {
  kind: 'chinese',
  name: 'Chinese Checkers',
  seats: [2, 3, 4, 6],
  options: [LEVEL],
  deal(players, o, random) {
    const corners = SIDES[players]!;
    const cells = STAR.map((_, h) => corners.findIndex((c) => CORNERS[c]!.includes(h)) + 1);
    return { cells, corners, turn: int(random, players), path: [], done: [], moves: 0, level: Number(o.level) };
  },
  turn: (s) => [s.turn],
  play(s, seat, m) {
    if (s.turn !== seat) return 'It is not your turn.';
    const [from, to] = Array.isArray(m) ? m : [];
    if (s.cells[from] !== seat + 1) return 'Pick one of your marbles.';
    const path = starMoves(s.cells, from).get(to);
    if (!path) return 'It cannot get there.';
    s.cells[to] = seat + 1;
    s.cells[from] = 0;
    s.path = path;
    s.moves += 1;
    if (starHome(s, seat)) s.done.push(seat);
    const left = s.corners.length;
    do s.turn = (s.turn + 1) % left; while (s.done.includes(s.turn) && s.done.length < left);
  },
  bot(s, seat, random) {
    const corner = (s.corners[seat]! + 3) % 6;
    const goal = CORNERS[corner]!;
    const tip = TIPS[corner]!;
    const mine = range(STAR.length).filter((h) => s.cells[h] === seat + 1);
    const behind = Math.max(...mine.map((h) => far(h, tip)));
    const all = mine.flatMap((from) => [...starMoves(s.cells, from).keys()].map((to) => [from, to] as const));
    // Every marble it has is shut in: any other way out, or none.
    return best(all, ([from, to]) => {
      const gain = far(from, tip) - far(to, tip);
      const leaves = goal.includes(from) && !goal.includes(to) ? -8 : 0;
      const slow = s.level === 1 ? random() * 5 : random() * 0.6;
      // Later in the game the last one is brought along.
      const last = (far(from, tip) / behind) * (s.level === 3 ? 2.4 : 1.2);
      const next = s.level === 3 && gain >= 0 ? Math.max(0, ...[...starMoves(s.cells.map((c, i) => (i === from ? 0 : i === to ? seat + 1 : c)), to).keys()].map((h) => far(to, tip) - far(h, tip))) * 0.35 : 0;
      return gain * 1.6 + leaves + last + next + slow + (gain > 0 && goal.includes(to) && !goal.includes(from) ? 2 : 0);
    }, random);
  },
  see: ({ level: _, ...s }) => s,
  // A game that goes nowhere ends too.
  over: (s) => (s.done.length ? [s.done[0]!] : s.moves > 2400 ? [] : null),
  clock: 90,
};

// ---- Candyland -----------------------------------------------------------------------------------

export const CANDY_COLOURS = 6;
/** The places with a picture, and where they lie on the path. */
export const TREATS = [{ name: 'Gumdrop Grove', at: 9 }, { name: 'Lollipop Lane', at: 20 }, { name: 'Peppermint Peak', at: 42 }, { name: 'Brittle Bluff', at: 69 }, { name: 'Frosting Falls', at: 92 }, { name: 'Cocoa Cove', at: 102 }] as const;
export const CANDY_END = 133;
/** From here to there, for who stops on it. */
export const SHORTCUTS: Readonly<Record<number, number>> = { 5: 59, 34: 47 };
/** Who stops here waits for a card of its colour. */
export const STICKY: readonly number[] = [48, 86, 121];
/** What colour each place of the path is; -1 is a picture, -2 the end. */
export const CANDY_PATH: readonly number[] = ((): number[] => {
  let colour = -1;
  return range(CANDY_END + 1).map((i) => (i === 0 ? -3 : i === CANDY_END ? -2 : TREATS.some((t) => t.at === i) ? -1 : (colour = (colour + 1) % CANDY_COLOURS)));
})();
/** A card: a colour, one or two of it; or a picture. */
export interface Candy { colour: number; two?: boolean; treat?: number }
export interface CandyState { at: number[]; stuck: boolean[]; deck: Candy[]; card: Candy | null; drawn: number; turn: number; from: number; via: number | null; won: number | null; said: string }
const candyDeck = (random: Random): Candy[] => shuffle([...range(CANDY_COLOURS).flatMap((colour) => [...range(6).map(() => ({ colour })), ...range(4).map(() => ({ colour, two: true }))]), ...TREATS.map((_, treat) => ({ colour: -1, treat }))], random);
export const CANDYLAND: TableGame<CandyState> = {
  kind: 'candyland',
  name: 'Candyland',
  seats: [2, 3, 4],
  options: [],
  deal: (players, _, random) => ({ at: range(players).map(() => 0), stuck: range(players).map(() => false), deck: candyDeck(random), card: null, drawn: 0, turn: int(random, players), from: 0, via: null, won: null, said: '' }),
  turn: (s) => [s.turn],
  play(s, seat, _, random) {
    if (s.turn !== seat) return 'It is not your turn.';
    if (!s.deck.length) s.deck = candyDeck(random);
    const card = s.deck.pop()!;
    Object.assign(s, { card, drawn: s.drawn + 1, from: s.at[seat], via: null, said: '' });
    s.turn = (seat + 1) % s.at.length;
    const was = s.at[seat]!;
    if (s.stuck[seat]) {
      if (card.colour !== CANDY_PATH[was]) return void (s.said = `${who(seat)} is stuck in the syrup`);
      s.stuck[seat] = false;
    }
    let to = was;
    if (card.treat !== undefined) {
      to = TREATS[card.treat]!.at;
      s.said = `${who(seat)} goes to ${TREATS[card.treat]!.name}`;
    } else for (let k = 0; k < (card.two ? 2 : 1); k++) {
      const next = CANDY_PATH.indexOf(card.colour, to + 1);
      to = next < 0 ? CANDY_END : next;
    }
    if (SHORTCUTS[to]) {
      s.via = to;
      to = SHORTCUTS[to]!;
      s.said = `${who(seat)} takes a shortcut!`;
    }
    s.at[seat] = to;
    if (STICKY.includes(to)) {
      s.stuck[seat] = true;
      s.said = `${who(seat)} steps in syrup`;
    }
    if (to === CANDY_END) s.won = seat;
  },
  bot: () => ({}),
  see: ({ deck, ...s }) => ({ ...s, left: deck.length }),
  over: (s) => (s.won === null ? null : [s.won]),
  pace: 1900,
  clock: 30,
};

// ---- Trouble -------------------------------------------------------------------------------------

/** 28 places round the board; each player comes out at their own, and has four places at the end. */
export const TRACK = 28;
/** A peg: -1 is at home, 0 to 27 steps from its own start, 28 to 31 in the finish. */
export interface TroubleState { pegs: number[][]; turn: number; die: number | null; pops: number; face: number; won: number | null; said: string; level: number; sixes: number; last: { seat: number; peg: number; from: number } | null }
export const trackPlace = (seat: number, steps: number): number => (seat * 7 + steps) % TRACK;
export function troubleMoves(s: Pick<TroubleState, 'pegs' | 'die'>, seat: number): number[] {
  const { die } = s;
  if (die === null) return [];
  const mine = s.pegs[seat]!;
  return range(4).filter((i) => {
    const at = mine[i]!;
    if (at < 0) return die === 6 && !mine.includes(0);
    return at + die < TRACK + 4 && !mine.includes(at + die);
  });
}
export const TROUBLE: TableGame<TroubleState> = {
  kind: 'trouble',
  name: 'Trouble',
  seats: [2, 3, 4],
  options: [LEVEL],
  deal: (players, o, random) => ({ pegs: range(players).map(() => [-1, -1, -1, -1]), turn: int(random, players), die: null, pops: 0, face: 6, won: null, said: '', level: Number(o.level), sixes: 0, last: null }),
  turn: (s) => [s.turn],
  play(s, seat, m, random) {
    if (s.turn !== seat) return 'It is not your turn.';
    const pass = (): void => void Object.assign(s, { turn: (seat + 1) % s.pegs.length, die: null });
    if (m?.do === 'pop') {
      if (s.die !== null) return 'Move a peg.';
      s.die = s.face = 1 + int(random, 6);
      s.pops += 1;
      s.said = '';
      if (!troubleMoves(s, seat).length) {
        s.said = `${who(seat)} popped ${s.face}: no move`;
        // A six always brings another turn.
        if (s.die === 6) s.die = null;
        else pass();
      }
      return;
    }
    if (s.die === null) return 'Pop the bubble first.';
    if (!troubleMoves(s, seat).includes(m?.peg)) return 'That peg cannot move.';
    const peg = m.peg as number;
    const from = s.pegs[seat]![peg]!;
    const to = from < 0 ? 0 : from + s.die;
    s.pegs[seat]![peg] = to;
    s.last = { seat, peg, from };
    s.said = '';
    if (to < TRACK) s.pegs.forEach((pegs, other) => pegs.forEach((p, i) => {
      if (other === seat || p < 0 || p >= TRACK || trackPlace(other, p) !== trackPlace(seat, to)) return;
      pegs[i] = -1;
      s.said = `Trouble! ${who(seat)} sends ${who(other)} home`;
    }));
    if (s.pegs[seat]!.every((p) => p >= TRACK)) s.won = seat;
    if (s.die === 6) s.die = null;
    else pass();
  },
  bot(s, seat, random) {
    if (s.die === null) return { do: 'pop' };
    return { peg: best(troubleMoves(s, seat), (i) => {
      if (s.level === 1) return random();
      const from = s.pegs[seat]![i]!;
      const to = from < 0 ? 0 : from + s.die!;
      const foes = s.pegs.flatMap((pegs, o) => (o === seat ? [] : pegs.filter((p) => p >= 0 && p < TRACK).map((p) => ({ p, place: trackPlace(o, p) }))));
      const hit = to < TRACK ? foes.find((f) => f.place === trackPlace(seat, to)) : undefined;
      const danger = (steps: number): number => (steps < 0 || steps >= TRACK ? 0 : foes.filter((f) => [1, 2, 3, 4, 5, 6].includes((trackPlace(seat, steps) - f.place + TRACK) % TRACK)).length);
      return (hit ? 20 + hit.p : 0) + (from < 0 ? 12 : 0) + (to >= TRACK && from < TRACK ? 14 : 0) + to * 0.2 + (danger(from) - danger(to)) * 5;
    }, random) };
  },
  see: ({ level: _, ...s }, seat) => ({ ...s, can: seat === s.turn ? troubleMoves(s, seat) : [] }),
  over: (s) => (s.won === null ? null : [s.won]),
  pace: 1100,
  clock: 45,
};
