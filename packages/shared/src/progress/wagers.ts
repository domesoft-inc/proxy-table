// Side bets on an online game of Magic: who wins, your life at the end, and how many cards a player
// draws. You bet your own Pizza Rolls against the odds, which are worked out from the games your
// profile remembers, leaning on a plain guess while there are few. Pure.
import type { MatchRecord } from './history.js';

export const WAGER_KINDS = ['winner', 'life', 'exact', 'draws'] as const;
export type WagerKind = (typeof WAGER_KINDS)[number];

/** The most bets open at once. */
export const WAGERS_OPEN = 6;

export interface Wager {
  id: number;
  /** The room whose game it is on. */
  room: string;
  kind: WagerKind;
  /** The seat it is about: who wins, or whose draws. Your own for the life bets. */
  seat: number;
  /** That player's name, for the list. */
  name: string;
  /** The range picked (life, draws), or the exact life; 0 for 'winner'. */
  pick: number;
  amount: number;
  /** Paid back times this on a win. */
  times: number;
  startingLife: number;
}

/** How a game came out, as far as bets care. */
export interface GameFacts {
  /** The winning seat; null for a draw. */
  winner: number | null;
  /** By seat. */
  life: number[];
  /** By seat; null where nobody knows. */
  draws: (number | null)[];
}

export function lifeRanges(start: number): { label: string; holds(life: number): boolean }[] {
  const half = Math.floor(start / 2);
  return [
    { label: '0 or less', holds: (x) => x <= 0 },
    { label: `1 to ${half}`, holds: (x) => x >= 1 && x <= half },
    { label: `${half + 1} to ${start}`, holds: (x) => x > half && x <= start },
    { label: `more than ${start}`, holds: (x) => x > start },
  ];
}

export const DRAW_RANGES = [
  { label: 'under 10', holds: (x: number) => x < 10 },
  { label: '10 to 14', holds: (x: number) => x >= 10 && x <= 14 },
  { label: '15 to 19', holds: (x: number) => x >= 15 && x <= 19 },
  { label: '20 to 29', holds: (x: number) => x >= 20 && x <= 29 },
  { label: '30 or more', holds: (x: number) => x >= 30 },
] as const;

/** How much the plain guess weighs against what has been seen, in games. */
const GUESS = 8;
const blend = (seen: number, of: number, guess: number): number => (seen + guess * GUESS) / (of + GUESS);

export interface OddsAsk {
  kind: WagerKind;
  seat: number;
  pick: number;
  /** Who is playing, by seat. */
  names: readonly string[];
  /** The bettor's own seat. */
  mine: number;
  startingLife: number;
}

/** The chance of the bet coming off, between 0 and 1; 0 for a bet that cannot be made. */
export function chance(ask: OddsAsk, matches: readonly MatchRecord[]): number {
  const { kind, seat, pick, names, mine, startingLife } = ask;
  const players = names.length;
  if (players < 2 || !Number.isInteger(seat) || seat < 0 || seat >= players) return 0;
  const even = 1 / players;
  const lives = matches.flatMap((m) => m.table.filter((p) => p.you).map((p) => p.life));
  if (kind === 'winner') {
    // Each player's share of wins in the games seen with them at the table, then evened out to one.
    const shares = names.map((name) => {
      const theirs = matches.flatMap((m) => m.table.filter((p) => p.name === name));
      return blend(theirs.filter((p) => p.won).length, theirs.length, even);
    });
    return shares[seat]! / shares.reduce((a, b) => a + b, 0);
  }
  if (kind === 'life') {
    const range = lifeRanges(startingLife)[pick];
    const guess = [1 - even, even * 0.4, even * 0.45, even * 0.15][pick];
    return range && guess !== undefined ? blend(lives.filter(range.holds).length, lives.length, guess) : 0;
  }
  if (kind === 'exact') {
    const top = startingLife * 2;
    if (!Number.isInteger(pick) || pick < 1 || pick > top) return 0;
    // Likeliest a little over half the starting life, thinning out either side.
    const peak = Math.round(startingLife * 0.6);
    const weight = (x: number): number => (x <= peak ? 0.25 + (0.75 * x) / peak : Math.max(0.05, (top - x) / (top - peak)));
    let total = 0;
    for (let x = 1; x <= top; x++) total += weight(x);
    return blend(lives.filter((x) => x === pick).length, lives.length, (even * weight(pick)) / total);
  }
  const range = DRAW_RANGES[pick];
  const guess = [0.2, 0.3, 0.25, 0.18, 0.07][pick];
  if (!range || guess === undefined) return 0;
  // Only your own draws are remembered; for anyone else it is the guess.
  const seen = seat === mine ? matches.map((m) => m.stats.draws) : [];
  return blend(seen.filter(range.holds).length, seen.length, guess);
}

/** What a win pays, times the bet: a tenth less than fair, never under 1.1 nor over 200. */
export function timesFor(p: number): number {
  return Math.max(1.1, Math.min(200, Math.floor(90 / p) / 100));
}

export function won(wager: Wager, facts: GameFacts): boolean | null {
  if (wager.kind === 'winner') return facts.winner === wager.seat;
  if (wager.kind === 'draws') {
    const drawn = facts.draws[wager.seat];
    return drawn === null || drawn === undefined ? null : DRAW_RANGES[wager.pick]!.holds(drawn);
  }
  const life = facts.life[wager.seat];
  if (life === undefined) return null;
  return wager.kind === 'exact' ? life === wager.pick : lifeRanges(wager.startingLife)[wager.pick]!.holds(life);
}

export function describeWager(w: Pick<Wager, 'kind' | 'pick' | 'name' | 'startingLife'>): string {
  if (w.kind === 'winner') return `${w.name} wins`;
  if (w.kind === 'draws') return `${w.name} draws ${DRAW_RANGES[w.pick]?.label} cards`;
  if (w.kind === 'exact') return `You end on exactly ${w.pick} life`;
  return `You end on ${lifeRanges(w.startingLife)[w.pick]?.label} life`;
}
