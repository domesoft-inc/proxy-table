// Side bets on an online game of Magic, placed in the waiting room and locked when the game starts.
// A bet is a parlay: one stake on one or more legs, whose odds multiply, and every leg must come in.
// A leg that ties, or that nobody can judge, drops out and the rest still stand.
// You bet your own Pizza Rolls against the odds, which are worked out from the games your profile
// remembers, leaning on a plain guess while there are few. Pure.
import type { MatchRecord } from './history.js';

export const WAGER_KINDS = ['winner', 'mostlife', 'rounds', 'clock', 'life', 'exact', 'draws', 'spells', 'lands', 'damage', 'biggestHit', 'attacks', 'creaturesLost', 'tokens', 'lifeGained'] as const;
export type WagerKind = (typeof WAGER_KINDS)[number];

/** What is counted for a player, for the bets about their game. */
export const WAGER_STATS = ['draws', 'spells', 'lands', 'damage', 'biggestHit', 'attacks', 'creaturesLost', 'tokens', 'lifeGained'] as const;
export type WagerStat = (typeof WAGER_STATS)[number];

export interface Market {
  title: string;
  /** How it is judged, in words for the player. */
  about: string;
  group: 'match' | 'player' | 'battle';
  /** About one player, picked first. */
  seat: boolean;
  /** Only a rules table counts it. */
  rulesOnly: boolean;
}

const market = (group: Market['group'], title: string, about: string, seat: boolean, rulesOnly = false): Market => ({ title, about, group, seat, rulesOnly });

export const MARKETS: Record<WagerKind, Market> = {
  winner: market('match', 'Who wins', 'The last player standing. A drawn game drops the leg.', false),
  mostlife: market('match', 'Most life at the end', 'Who finishes with more life than anyone else. A tie for the most drops the leg.', false),
  rounds: market('match', 'How many rounds', 'A round is one turn for every player. Counted when the game ends.', false),
  clock: market('match', 'How long it takes', 'Real time from the first hand to the end of the game.', false),
  life: market('player', 'Life at the end', 'The life total as the game ends.', true),
  exact: market('player', 'Exact life at the end', 'One number, right on the nose. Long odds, big pay.', true),
  draws: market('player', 'Cards drawn', 'Every card they draw, opening hand included.', true),
  spells: market('battle', 'Spells cast', 'Every spell they cast over the game.', true, true),
  lands: market('battle', 'Lands played', 'Lands they put onto the battlefield by playing them.', true, true),
  damage: market('battle', 'Damage dealt', 'All the damage their cards and creatures deal.', true, true),
  biggestHit: market('battle', 'Biggest single hit', 'The most damage they deal at one time.', true, true),
  attacks: market('battle', 'Attacks made', 'How many times their creatures attack.', true, true),
  creaturesLost: market('battle', 'Creatures lost', 'How many of their creatures die.', true, true),
  tokens: market('battle', 'Tokens made', 'Tokens they create.', true, true),
  lifeGained: market('battle', 'Life gained', 'All the life they gain, added up.', true, true),
};

/** The most bets open at once. */
export const WAGERS_OPEN = 20;

export interface WagerLeg {
  kind: WagerKind;
  /** The seat it is about, or who is picked to win; 0 for bets on the whole game. */
  seat: number;
  /** That player's name, for the list; '' for bets on the whole game. */
  name: string;
  /** The range picked, or the exact life; 0 for 'winner' and 'mostlife'. */
  pick: number;
  /** This leg's own odds. */
  times: number;
}

export interface Wager {
  id: number;
  /** The room whose game it is on. */
  room: string;
  legs: WagerLeg[];
  amount: number;
  /** Paid back times this when every leg wins: the legs' odds multiplied. */
  times: number;
  startingLife: number;
  /** When its game started, in milliseconds: from then on it cannot be taken back. */
  locked?: number;
}

/** The most legs on one parlay, and the most it can pay, times the stake. */
export const PARLAY_LEGS = 10;
export const PARLAY_MAX_TIMES = 1000;

/** The legs' odds multiplied, in hundredths. Worked in whole numbers: a fraction would round 8.505 down. */
export function parlayTimes(legs: readonly { times: number }[]): number {
  const hundred = BigInt(100);
  const product = legs.reduce((all, leg) => all * BigInt(Math.round(leg.times * 100)), BigInt(1));
  const scale = hundred ** BigInt(legs.length);
  // Half a hundredth or more goes up.
  const hundredths = (product * hundred * BigInt(2) + scale) / (scale * BigInt(2));
  return Math.min(PARLAY_MAX_TIMES, Number(hundredths) / 100);
}

/** Two legs that answer the same question cannot share a parlay: only one winner, one range per figure. */
export const sameQuestion = (a: Pick<WagerLeg, 'kind' | 'seat'>, b: Pick<WagerLeg, 'kind' | 'seat'>): boolean =>
  a.kind === b.kind && (a.kind === 'winner' || a.kind === 'mostlife' || a.seat === b.seat);

/** How a game came out, as far as bets care. */
export interface GameFacts {
  /** The winning seat; null for a draw. */
  winner: number | null;
  /** By seat. */
  life: number[];
  /** The turn the game ended on. */
  turns: number | null;
  seconds: number | null;
  /** By seat: what was counted for them; null where nobody knows. */
  stats: (Partial<Record<WagerStat, number>> | null)[];
}

export interface Range {
  label: string;
  holds(value: number): boolean;
  /** The plain guess at its chance. */
  guess: number;
}

/** Ranges that cover every number: under the first edge, between each, and from the last up. */
function ranges(edges: readonly number[], guesses: readonly number[], unit = ''): Range[] {
  return guesses.map((guess, i) => {
    const from = edges[i - 1] ?? -Infinity;
    const to = edges[i] ?? Infinity;
    const label = i === 0 ? `under ${to}${unit}` : to === Infinity ? `${from}${unit} or more` : `${from} to ${to - 1}${unit}`;
    return { label, holds: (x: number) => x >= from && x < to, guess };
  });
}

const STAT_RANGES: Record<WagerStat, Range[]> = {
  draws: ranges([10, 15, 20, 30], [0.2, 0.3, 0.25, 0.18, 0.07]),
  spells: ranges([5, 10, 15, 25], [0.2, 0.3, 0.25, 0.18, 0.07]),
  lands: ranges([4, 7, 10, 13], [0.12, 0.33, 0.33, 0.15, 0.07]),
  damage: ranges([10, 25, 40, 80], [0.25, 0.25, 0.2, 0.22, 0.08]),
  biggestHit: ranges([4, 8, 15, 30], [0.2, 0.35, 0.28, 0.12, 0.05]),
  attacks: ranges([3, 8, 15, 30], [0.2, 0.3, 0.28, 0.17, 0.05]),
  creaturesLost: ranges([1, 3, 6, 11], [0.15, 0.3, 0.3, 0.18, 0.07]),
  tokens: ranges([1, 4, 10, 20], [0.55, 0.18, 0.15, 0.08, 0.04]),
  lifeGained: ranges([1, 6, 15, 30], [0.5, 0.2, 0.17, 0.09, 0.04]),
};
const ROUNDS = ranges([6, 9, 13], [0.18, 0.34, 0.32, 0.16]);
const CLOCK = ranges([20, 40, 60], [0.22, 0.38, 0.25, 0.15], ' minutes');

/** The life ranges, with the guess for one player among `players`. */
export function lifeRanges(start: number, players = 2): Range[] {
  const half = Math.floor(start / 2);
  const wins = 1 / players;
  return [
    { label: '0 or less', holds: (x) => x <= 0, guess: 1 - wins },
    { label: `1 to ${half}`, holds: (x) => x >= 1 && x <= half, guess: wins * 0.4 },
    { label: `${half + 1} to ${start}`, holds: (x) => x > half && x <= start, guess: wins * 0.45 },
    { label: `more than ${start}`, holds: (x) => x > start, guess: wins * 0.15 },
  ];
}

export function rangesFor(kind: WagerKind, startingLife: number, players = 2): Range[] {
  if (kind === 'life') return lifeRanges(startingLife, players);
  if (kind === 'rounds') return ROUNDS;
  if (kind === 'clock') return CLOCK;
  return (WAGER_STATS as readonly string[]).includes(kind) ? STAT_RANGES[kind as WagerStat] : [];
}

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

/** What the profile remembers that bears on a bet: the figures seen, newest games included. */
export function seenFor(ask: Pick<OddsAsk, 'kind' | 'seat' | 'names' | 'mine'>, matches: readonly MatchRecord[]): number[] {
  const { kind, seat, names, mine } = ask;
  if (kind === 'rounds') return matches.filter((m) => m.stats.turns > 0).map((m) => Math.ceil(m.stats.turns / Math.max(2, m.players)));
  if (kind === 'clock') return matches.filter((m) => m.seconds > 0).map((m) => Math.floor(m.seconds / 60));
  if (kind === 'life' || kind === 'exact') {
    // Your own by being you, anyone else's by name.
    return matches.flatMap((m) => m.table.filter((p) => (seat === mine ? p.you : p.name === names[seat])).map((p) => p.life));
  }
  // Only your own counts are remembered; for anyone else it is the guess.
  return (WAGER_STATS as readonly string[]).includes(kind) && seat === mine ? matches.map((m) => m.stats[kind as WagerStat]) : [];
}

/** The chance of the bet coming off, between 0 and 1; 0 for a bet that cannot be made. */
export function chance(ask: OddsAsk, matches: readonly MatchRecord[]): number {
  const { kind, seat, pick, names, startingLife } = ask;
  const players = names.length;
  if (players < 2 || !Number.isInteger(seat) || seat < 0 || seat >= players) return 0;
  const even = 1 / players;
  if (kind === 'winner' || kind === 'mostlife') {
    // Each player's share of wins in the games seen with them at the table, then evened out to one.
    const shares = names.map((name) => {
      const theirs = matches.flatMap((m) => m.table.filter((p) => p.name === name));
      return blend(theirs.filter((p) => p.won).length, theirs.length, even);
    });
    const share = shares[seat]! / shares.reduce((a, b) => a + b, 0);
    // Now and then two tie on life, and nobody has the most.
    return kind === 'winner' ? share : share * 0.95;
  }
  const seen = seenFor(ask, matches);
  if (kind === 'exact') {
    const top = startingLife * 2;
    if (!Number.isInteger(pick) || pick < 1 || pick > top) return 0;
    // Likeliest a little over half the starting life, thinning out either side.
    const peak = Math.round(startingLife * 0.6);
    const weight = (x: number): number => (x <= peak ? 0.25 + (0.75 * x) / peak : Math.max(0.05, (top - x) / (top - peak)));
    let total = 0;
    for (let x = 1; x <= top; x++) total += weight(x);
    return blend(seen.filter((x) => x === pick).length, seen.length, (even * weight(pick)) / total);
  }
  const range = rangesFor(kind, startingLife, players)[pick];
  return range ? blend(seen.filter(range.holds).length, seen.length, range.guess) : 0;
}

/** What a win pays, times the bet: a tenth less than fair, never under 1.01 nor over 200. */
export function timesFor(p: number): number {
  return Math.max(1.01, Math.min(200, Math.floor(90 / p) / 100));
}

export type LegResult = 'won' | 'lost' | 'push';

/** How a leg came out; null while the facts do not say. */
export function legResult(leg: WagerLeg, startingLife: number, facts: GameFacts): LegResult | null {
  const { kind, seat, pick } = leg;
  const is = (won: boolean): LegResult => (won ? 'won' : 'lost');
  if (kind === 'winner') return facts.winner === null ? 'push' : is(facts.winner === seat);
  if (kind === 'mostlife') {
    const most = Math.max(...facts.life);
    if (facts.life[seat] !== most) return 'lost';
    return facts.life.filter((x) => x === most).length === 1 ? 'won' : 'push';
  }
  let value: number | null | undefined;
  if (kind === 'rounds') value = facts.turns === null ? null : Math.ceil(facts.turns / Math.max(1, facts.life.length));
  else if (kind === 'clock') value = facts.seconds === null ? null : Math.floor(facts.seconds / 60);
  else if (kind === 'life' || kind === 'exact') value = facts.life[seat];
  else value = facts.stats[seat]?.[kind];
  if (value === null || value === undefined) return null;
  return is(kind === 'exact' ? value === pick : (rangesFor(kind, startingLife)[pick]?.holds(value) ?? false));
}

/**
 * What a parlay pays back, the stake included; null to leave it open. One lost leg loses it at once.
 * A push drops its leg, and so, when `final`, does a leg nobody can judge; with none left the stake
 * comes back.
 */
export function parlayBack(wager: Wager, facts: GameFacts, final: boolean): number | null {
  const results = wager.legs.map((leg) => legResult(leg, wager.startingLife, facts));
  if (results.includes('lost')) return 0;
  if (!final && results.includes(null)) return null;
  const won = wager.legs.filter((_, i) => results[i] === 'won');
  if (won.length === 0) return wager.amount;
  return wagerPays({ amount: wager.amount, times: won.length === wager.legs.length ? wager.times : parlayTimes(won) });
}

export function describeLeg(w: Pick<WagerLeg, 'kind' | 'pick' | 'name'>, startingLife: number): string {
  if (w.kind === 'winner') return `${w.name} wins`;
  if (w.kind === 'mostlife') return `${w.name} ends with the most life`;
  if (w.kind === 'exact') return `${w.name} ends on exactly ${w.pick} life`;
  const label = rangesFor(w.kind, startingLife)[w.pick]?.label;
  if (w.kind === 'rounds') return `The game takes ${label} rounds`;
  if (w.kind === 'clock') return `The game takes ${label}`;
  if (w.kind === 'life') return `${w.name} ends on ${label} life`;
  return `${MARKETS[w.kind].title}, ${w.name}: ${label}`;
}

/** A winning bet's pay, the stake included. In hundredths, as 1.15 as a fraction would pay a roll short. */
export const wagerPays = (w: Pick<Wager, 'amount' | 'times'>): number => Number((BigInt(w.amount) * BigInt(Math.round(w.times * 100))) / 100n);

/** The XP that comes with winnings: a tenth of what the winning bets pay. */
export const wagerXp = (paid: number): number => Math.floor(paid / 10);
