// Bets on an online game of Magic, placed in the Bookie Zone and locked when the game starts. You
// bet your own Pizza Rolls against the odds, which come from everyone's earlier games and decks
// (scout.ts), leaning on a plain guess (markets.ts) while there is little to go by. Pure.
import type { AdvancedStats } from './advanced.js';
import type { MatchRecord } from './history.js';
import { MARKETS, WAGER_STATS, figureOf, lifeRanges, marketOf, rangesFor, shifted, topOf, type Market, type Theme, type Trait, type WagerStat } from './markets.js';
import { settles, tooMuch } from './overlap.js';
import type { Scout } from './scout.js';

/** How long the Bookie Zone stays open. */
export const BOOKIE_ZONE_MS = 120_000;
/** The most bets open at once. */
export const WAGERS_OPEN = 20;
/** The most picks in one parlay. */
export const PARLAY_LEGS = 10;
/** The kind of a bet made of several picks. */
export const PARLAY = 'parlay';

/** What is picked. */
export interface Pick {
  kind: string;
  /** The seat it is about, or who is picked; 0 for bets on the whole game. */
  seat: number;
  /** In a grudge: the other player. */
  foe?: number;
  /** The range picked, or the exact life; 0 where a player is picked. */
  pick: number;
}

/** A pick as it was bet on, with the names it was about. */
export interface Leg extends Pick {
  /** That player's name; '' for bets on the whole game. */
  name: string;
  foeName?: string;
  startingLife: number;
  /** How many were playing. */
  players: number;
}

export interface Wager extends Leg {
  id: number;
  /** The room whose game it is on. */
  room: string;
  amount: number;
  /** Paid back times this on a win. */
  times: number;
  /** When its game started, in milliseconds: from then on it cannot be taken back. */
  locked?: number;
  /** The picks of a parlay, which must all come in. */
  legs?: Leg[];
}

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
  /** By seat as well, with everyone's names, which it speaks of people by. */
  advanced?: (AdvancedStats | null)[];
  names?: string[];
  /** A fix decided the game: a winning bet gives its stake back and no more. */
  byHand?: boolean;
}

/** The table as the odds see it. */
export interface TableAsk {
  /** Who is playing, by seat. */
  names: readonly string[];
  /** The bettor's own seat. */
  mine: number;
  startingLife: number;
  /** What is known of each player, by seat. Without it the bettor's own history is all there is. */
  scouts?: readonly (Scout | null)[];
}
export type OddsAsk = Pick & TableAsk;

/** How much the plain guess weighs against what has been seen, in games. */
const GUESS = 8;
const blend = (seen: number, of: number, guess: number): number => (seen + guess * GUESS) / (of + GUESS);

/** How many cards of each sort an ordinary deck of a hundred has. */
const ORDINARY: Record<Trait, number> = {
  lands: 36, creatures: 28, instants: 18, artifacts: 12, enchantments: 9, walkers: 1, legends: 8, tokens: 8, draw: 10, lifegain: 5, counters: 6, burn: 5, wipes: 3, ramp: 9, treasure: 2, monarch: 0.3, coin: 0.2, dice: 0.3,
  flying: 7, gear: 5, vehicles: 0.4, mill: 2, discard: 3, sacrifice: 5, reanimate: 2, copy: 2, steal: 1, counterspell: 2, xspell: 2, poison: 0.3, extraturn: 0.2, transform: 1, cycling: 1, bounce: 2, exile: 5, tutor: 5,
  nonbasic: 18, commander: 1, white: 15, blue: 15, black: 15, red: 15, green: 15, colorless: 12, multicolor: 10,
};

/** What a player's deck does to a count. */
function deckPull(trait: Trait | undefined, scout: Scout | null | undefined): { factor: number; without: boolean; sure: number } {
  const deck = scout?.deck;
  if (!trait || !deck || !deck.cards) return { factor: 1, without: false, sure: 1 };
  const had = deck.traits[trait] ?? 0;
  const ordinary = ORDINARY[trait];
  const share = trait === 'commander' ? had : (had * 100) / deck.cards;
  const factor = Math.max(0.25, Math.min(3, ((share + 0.5) / (ordinary + 0.5)) ** 0.7));
  // Few decks have any of these: a handful of them says much more than the plain guess does.
  return { factor, without: had === 0, sure: ordinary <= 1 && trait !== 'commander' ? 1 + share * 1.2 : factor };
}

function tablePull(kind: string, market: Market, ask: TableAsk): number {
  const players = ask.names.length;
  let pull = market.perSeat ? players / 4 : kind === 'clockShare' ? 4 / players : market.subject === 'pair' ? 3 / (players - 1) : 1;
  if (market.theme === 'damage') pull *= Math.sqrt(ask.startingLife / 40);
  return pull;
}

/** Each range's plain chance for this player at this table, adding up to one. */
function plain(ask: OddsAsk, market: Market): number[] {
  const scout = ask.scouts?.[ask.seat];
  const ranges = rangesFor(ask.kind, ask.startingLife, ask.names.length);
  const { factor, without, sure } = deckPull(market.subject === 'player' ? market.trait : undefined, scout);
  const moved = factor * tablePull(ask.kind, market, ask);
  const own = ranges === market.ranges && (market.spread || market.yes !== undefined || market.trait);
  const out = own ? shifted(market, moved, without, market.trait ? sure : moved) : ranges.map((r) => r.guess);
  const total = out.reduce((a, b) => a + b, 0);
  return total > 0 ? out.map((p) => p / total) : out;
}

/** What the bettor's own profile remembers that bears on a bet: the figures seen, newest games included. */
export function seenFor(ask: Omit<OddsAsk, 'pick' | 'startingLife'>, matches: readonly MatchRecord[]): number[] {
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

/** How many earlier games there are to go by, and how many fell in each range. */
function history(ask: OddsAsk, matches: readonly MatchRecord[], ranges: readonly { holds(x: number): boolean }[]): { of: number; fell: number[] } {
  const { kind, seat, scouts } = ask;
  const fell = ranges.map(() => 0);
  const market = marketOf(kind)!;
  if (!scouts || (kind !== 'life' && !scouts.some((s) => s && s.form.games > 0))) {
    const seen = seenFor(ask, matches);
    for (const x of seen) ranges.forEach((r, i) => void (r.holds(x) && (fell[i]! += 1)));
    return { of: seen.length, fell };
  }
  // The whole table's games say how long games take; a player's own say the rest.
  const about = market.subject === 'table' ? scouts : [scouts[seat]];
  for (const scout of about) {
    if (!scout) continue;
    if (kind === 'life') for (const x of scout.form.lives) ranges.forEach((r, i) => void (r.holds(x) && (fell[i]! += 1)));
    else scout.form.seen[kind]?.forEach((n, i) => void (i < fell.length && (fell[i]! += n)));
  }
  return { of: fell.reduce((a, b) => a + b, 0), fell };
}

/** Each player's share of winning. */
function winShares({ names, scouts }: TableAsk, matches: readonly MatchRecord[]): number[] {
  const even = 1 / names.length;
  const shares = names.map((name, seat) => {
    const form = scouts?.[seat]?.form;
    // What they did with this very deck says more than the rest.
    if (form?.games) return blend(form.wins + form.deckWins, form.games + form.deckGames, even);
    const theirs = matches.flatMap((m) => m.table.filter((p) => p.name === name));
    return blend(theirs.filter((p) => p.won).length, theirs.length, even);
  });
  const total = shares.reduce((a, b) => a + b, 0);
  return shares.map((s) => s / total);
}

/** How much of something each player is likely to do, next to the others. */
function weightsFor(kind: string, ask: TableAsk): number[] {
  return ask.names.map((_, seat) => {
    const scout = ask.scouts?.[seat];
    const key = topOf(kind) ?? 'firstDealt';
    const market = marketOf(key)!;
    const { factor } = deckPull(market.trait ?? (kind === 'firstBlood' ? 'creatures' : undefined), scout);
    if (kind === 'firstBlood') return (factor * 3.2) / Math.max(1.5, scout?.deck?.average || 3.2);
    const middle = (market.spread ? market.spread.middle * (1 - market.spread.none) : 10) * factor;
    const sum = scout?.form.sums[key];
    return sum ? (sum[1] + middle * GUESS) / (sum[0] + GUESS) : middle;
  });
}

const seated = (seat: number | undefined, players: number): boolean => Number.isInteger(seat) && seat! >= 0 && seat! < players;

/** The chance of the bet coming off, between 0 and 1; 0 for a bet that cannot be made. */
export function chance(ask: OddsAsk, matches: readonly MatchRecord[]): number {
  const { kind, seat, pick, names, startingLife } = ask;
  const players = names.length;
  const market = marketOf(kind);
  if (!market || players < 2 || !seated(seat, players)) return 0;
  if (market.subject === 'pair' && (!seated(ask.foe, players) || ask.foe === seat)) return 0;
  if (market.subject === 'who') {
    const shares = winShares(ask, matches);
    if (kind === 'winner') return shares[seat]!;
    // Now and then two tie on life, and nobody has the most.
    if (kind === 'mostlife') return shares[seat]! * 0.95;
    if (kind === 'firstOut') return (1 - shares[seat]!) / (players - 1);
    const weights = weightsFor(kind, ask).map((w) => Math.max(0.01, w) ** 1.3);
    return (weights[seat]! / weights.reduce((a, b) => a + b, 0)) * (kind === 'firstBlood' ? 0.99 : 0.94);
  }
  if (kind === 'exact') {
    const top = startingLife * 2;
    if (!Number.isInteger(pick) || pick < 1 || pick > top) return 0;
    // Likeliest a little over half the starting life, thinning out either side.
    const peak = Math.round(startingLife * 0.6);
    const weight = (x: number): number => (x <= peak ? 0.25 + (0.75 * x) / peak : Math.max(0.05, (top - x) / (top - peak)));
    let total = 0;
    for (let x = 1; x <= top; x++) total += weight(x);
    const seen = ask.scouts?.[seat]?.form.lives ?? seenFor(ask, matches);
    return blend(seen.filter((x) => x === pick).length, seen.length, (weight(pick) / total) / players);
  }
  const ranges = rangesFor(kind, startingLife, players);
  if (!Number.isInteger(pick) || !ranges[pick]) return 0;
  const guess = plain(ask, market)[pick]!;
  const { of, fell } = history(ask, matches, ranges);
  // What cannot happen at a table this small is no bet, whatever was seen at a bigger one.
  return ranges[pick]!.guess === 0 ? 0 : blend(fell[pick]!, of, guess);
}

/** The most any bet pays, times the stake, a parlay too: a player can build a deck that does the unlikely every time. */
export const MOST_TIMES = 100;
/** What a win pays, times the bet: a tenth less than fair, never under 1.01 nor over MOST_TIMES. */
export const timesFor = (p: number): number => Math.min(MOST_TIMES, Math.max(1.01, Math.floor(90 / p) / 100));

/** The odds as shown: the big ones without their hundredths, and from a million on in short. */
export const sayTimes = (times: number): string =>
  `${times < 1000 ? times : times < 1e6 ? Math.floor(times).toLocaleString('en-US') : times < 1e15 ? times.toLocaleString('en-US', { notation: 'compact', maximumFractionDigits: 1 }) : times.toExponential(1).replace('e+', 'e')}×`;

/* ------------------------------------------------------------------ parlays */

/** How far one pick coming in makes another likelier, 0 to 1. */
function linked(a: Pick, b: Pick): number {
  const one = marketOf(a.kind)!;
  const two = marketOf(b.kind)!;
  const whole = one.subject === 'table' || two.subject === 'table';
  const shares = (x: Pick, y: Pick): boolean => x.seat === y.seat || (x.foe !== undefined && x.foe === y.seat) || (y.foe !== undefined && y.foe === x.seat);
  const together = whole || shares(a, b);
  const close = (x: Theme, y: Theme): boolean => [one.theme, two.theme].includes(x) && [one.theme, two.theme].includes(y) && one.theme !== two.theme;
  if (one.theme === two.theme) return whole ? 0.6 : together ? 0.85 : 0.25;
  if (!together) return 0.1;
  if (close('result', 'life') || close('grudge', 'damage') || close('damage', 'combat') || close('tokens', 'board') || close('cards', 'spells') || close('commander', 'combat')) return 0.6;
  return 0.25;
}

/**
 * Why two picks cannot share a parlay at a table of `players` that starts on `life`, in words for the
 * player; null when they can. Either they cannot both come in, or one of them settles the other.
 */
export function clash(a: Pick, b: Pick, life: number, players: number): string | null {
  const one = marketOf(a.kind);
  const two = marketOf(b.kind);
  if (!one || !two) return 'That wager cannot be made.';
  if (a.kind === b.kind) {
    if (one.subject === 'who') return 'Only one player can come in there.';
    if (one.subject === 'table' || (a.seat === b.seat && a.foe === b.foe)) return 'Two picks of the same bet cannot both come in.';
  }
  const pair = (x: Pick, y: Pick): string | null => {
    if (x.kind === 'exact' && y.kind === 'life' && x.seat === y.seat && !lifeRanges(life)[y.pick]?.holds(x.pick)) return 'Nobody ends on two life totals.';
    if (x.kind !== 'winner') return null;
    if (y.kind === 'firstOut' && x.seat === y.seat) return 'The winner cannot be first out.';
    if (y.kind === 'outHow' && (x.seat === y.seat) !== (y.pick === 0)) return 'Only the winner is still standing at the end.';
    if (y.kind === 'life' && x.seat === y.seat && y.pick === 0) return 'The winner does not end on 0 life.';
    if (y.kind === 'outTurn' && (x.seat === y.seat) !== (y.pick === rangesFor('outTurn', 40).length - 1)) return 'Only the winner never goes out.';
    return null;
  };
  return pair(a, b) ?? pair(b, a) ?? (settles(a, b, life, players) ? 'One of those picks already settles the other, so they cannot share a parlay.' : null);
}

export interface Quote {
  p: number;
  times: number;
  /** Some picks move together, so it pays less than they would apart. */
  linked: boolean;
  /** Why it cannot be bet; absent when it can. */
  reason?: string;
}

/** The odds of every pick coming in. */
export function quoteParlay(picks: readonly Pick[], table: TableAsk, matches: readonly MatchRecord[]): Quote {
  const bad = (reason: string): Quote => ({ p: 0, times: 0, linked: false, reason });
  if (picks.length < 2) return bad('A parlay needs at least two picks.');
  if (picks.length > PARLAY_LEGS) return bad(`A parlay holds at most ${PARLAY_LEGS} picks.`);
  const odds = picks.map((pick) => ({ pick, p: chance({ ...pick, ...table }, matches) })).sort((a, b) => a.p - b.p);
  if (odds.some((o) => !o.p)) return bad('One of those picks cannot be bet on.');
  if (tooMuch(picks, table.startingLife, table.names.length)) return bad('Those picks cannot all come in together.');
  let all = 1;
  let apart = 1;
  for (const [i, { pick, p }] of odds.entries()) {
    let most = 0;
    for (const { pick: other } of odds.slice(0, i)) {
      const why = clash(pick, other, table.startingLife, table.names.length);
      if (why) return bad(why);
      most = Math.max(most, linked(pick, other));
    }
    // The likelier of two that go together is the one that comes along.
    all *= p + (1 - p) * most;
    apart *= p;
  }
  return { p: all, times: timesFor(all), linked: all > apart * 1.35 };
}

/* ------------------------------------------------------------------ judging */

function cameIn(leg: Leg, facts: GameFacts): boolean | null {
  const { kind, seat, pick } = leg;
  const market = marketOf(kind);
  if (!market) return null;
  if (kind === 'winner') return facts.winner === seat;
  /** Whether the seat has more of it than anyone. */
  const leads = (all: readonly (number | null)[]): boolean | null => {
    if (all.some((x) => x === null)) return null;
    const most = Math.max(...(all as number[]));
    return all[seat] === most && all.filter((x) => x === most).length === 1;
  };
  if (kind === 'mostlife') return leads(facts.life);
  const seats = facts.life.map((_, i) => i);
  const top = topOf(kind);
  if (top) return leads(seats.map((i) => figureOf(top, facts.stats[i], facts.advanced?.[i])));
  const known = facts.advanced?.find((a) => a);
  if (kind === 'firstBlood' || kind === 'firstOut') {
    const named = known?.values[kind];
    return !known ? null : named === undefined ? false : named === facts.names?.[seat];
  }
  let value: number | null;
  if (kind === 'rounds') value = facts.turns === null ? null : Math.ceil(facts.turns / Math.max(1, facts.life.length));
  else if (kind === 'clock') value = facts.seconds === null ? null : Math.floor(facts.seconds / 60);
  else if (kind === 'life' || kind === 'exact') value = facts.life[seat] ?? null;
  else if (market.subject === 'pair') {
    const own = facts.advanced?.[seat];
    const foe = leg.foe ?? -1;
    if (!own) return null;
    if (kind === 'vs:favorite') value = own.values.favoriteTarget === facts.names?.[foe] && facts.names?.[foe] !== undefined ? 1 : 0;
    // One line for each opponent, in seat order: the seat itself is left out.
    else value = own.versus[foe > seat ? foe - 1 : foe]?.[kind.slice(3) as 'dealt'] ?? null;
  } else if (market.subject === 'table') value = known ? figureOf(kind, null, known) : null;
  else value = figureOf(kind, facts.stats[seat], facts.advanced?.[seat]);
  if (value === null) return null;
  return kind === 'exact' ? value === pick : (rangesFor(kind, leg.startingLife, leg.players)[pick]?.holds(value) ?? false);
}

/**
 * Whether a game that ended on this turn was played at all: one whole turn has to be over, so a game
 * given up before that settles no bets and gives no bonus XP. Turns are counted from 1, one player's at a time.
 */
export const wasPlayed = (turns: number | null): boolean => turns === null || turns > 1;

/** Whether the bet came in; null while the facts do not say, and for a game that was never played. */
export function won(wager: Wager, facts: GameFacts): boolean | null {
  if (!wasPlayed(facts.turns)) return null;
  if (!wager.legs) return cameIn(wager, facts);
  const came = wager.legs.map((leg) => cameIn(leg, facts));
  return came.includes(false) ? false : came.includes(null) ? null : true;
}

export function describePick(w: Omit<Leg, 'seat'>): string {
  const market = marketOf(w.kind);
  if (!market) return 'Unknown bet';
  const label = rangesFor(w.kind, w.startingLife, w.players)[w.pick]?.label ?? '';
  if (w.kind === 'winner') return `${w.name} wins`;
  if (w.kind === 'mostlife') return `${w.name} ends with the most life`;
  if (w.kind === 'exact') return `${w.name} ends on exactly ${w.pick} life`;
  if (w.kind === 'rounds') return `The game takes ${label} rounds`;
  if (w.kind === 'clock') return `The game takes ${label}`;
  if (w.kind === 'life') return `${w.name} ends on ${label} life`;
  if (market.subject === 'who') return `${market.title}: ${w.name}`;
  if (market.subject === 'table') return `${market.title}: ${label}`;
  if (market.subject === 'pair') return `${w.name} v. ${w.foeName ?? '?'}, ${market.title.charAt(0).toLowerCase()}${market.title.slice(1)}: ${label}`;
  return `${market.title}, ${w.name}: ${label}`;
}

export const describeWager = (w: Wager): string => (w.legs ? `Parlay of ${w.legs.length}: ${w.legs.map(describePick).join(' + ')}` : describePick(w));

/** A pick with the names and numbers it needs to be judged by later. */
export function legOf({ kind, seat, foe, pick }: Pick, { names, startingLife }: TableAsk): Leg {
  const whole = marketOf(kind)?.subject === 'table';
  return { kind, seat: whole ? 0 : seat, ...(foe === undefined ? {} : { foe, foeName: names[foe] ?? '' }), name: whole ? '' : (names[seat] ?? ''), pick, startingLife, players: names.length };
}

/**
 * A winning bet's pay, the stake included. In hundredths, as 1.15 as a fraction would pay a roll short.
 * Nine quadrillion is as far as a purse can count to the roll; no more than that is paid at once.
 */
export function wagerPays(w: { amount: number; times: number }): number {
  const pay = (BigInt(w.amount) * BigInt(Math.round(w.times * 100))) / 100n;
  return pay > BigInt(Number.MAX_SAFE_INTEGER) ? Number.MAX_SAFE_INTEGER : Number(pay);
}

/** The XP that comes with winnings: a tenth of what the winning bets pay. */
export const wagerXp = (paid: number): number => Math.floor(paid / 10);

/* ------------------------------------------------------------------ the bookie's suggestions */

export interface Special {
  name: string;
  about: string;
  picks: Pick[];
}

const lastOf = (kind: string): number => rangesFor(kind, 40, 4).length - 1;

/** Ready-made parlays for a table, the ones that can be bet on here. */
export function specials(table: TableAsk, matches: readonly MatchRecord[], rules: boolean): Special[] {
  const { names } = table;
  const shares = names.map((_, seat) => chance({ kind: 'winner', seat, pick: 0, ...table }, matches));
  const best = shares.indexOf(Math.max(...shares));
  const worst = shares.lastIndexOf(Math.min(...shares));
  /** Whose deck has the most of something. */
  const lead = (trait: Trait): number => {
    const had = names.map((_, seat) => table.scouts?.[seat]?.deck?.traits[trait] ?? 0);
    return had.indexOf(Math.max(...had));
  };
  /** Whether anyone could do it at all: a deck nobody has looked at may hold anything. */
  const holds = (trait: Trait): boolean => names.some((_, seat) => {
    const deck = table.scouts?.[seat]?.deck;
    return !deck || !!deck.traits[trait];
  });
  const who = (seat: number): string => names[seat] ?? '';
  const pick = (kind: string, seat: number, at = 0): Pick => ({ kind, seat, pick: at });
  const all: Special[] = [
    { name: 'Quick knockout', about: `${who(worst)} wins, and it is over in under 6 rounds`, picks: [pick('winner', worst), pick('rounds', 0, 0)] },
    { name: 'The long haul', about: `${who(best)} wins after 13 rounds or more`, picks: [pick('winner', best), pick('rounds', 0, 3)] },
    { name: 'Bloodbath', about: 'Huge damage, a pile of bodies and exactly two board wipes', picks: [pick('tableDamage', 0, lastOf('tableDamage') - 1), pick('tableDeaths', 0, lastOf('tableDeaths') - 1), pick('boardWipes', 0, 2)] },
    ...(holds('tokens') ? [{ name: 'Token factory', about: `${who(lead('tokens'))} floods the table with tokens`, picks: [pick('tokens', lead('tokens'), 3), pick('tenCreatures', lead('tokens'), 0)] }] : []),
    { name: 'Library card', about: `${who(lead('draw'))} draws the most and never stops`, picks: [pick('top:draws', lead('draw')), pick('draws', lead('draw'), 3)] },
    { name: 'Untouchable', about: `${who(best)} wins without taking any combat damage`, picks: [pick('winner', best), pick('noCombatDamage', best, 0)] },
    { name: 'Glass cannon', about: `${who(lead('burn'))} draws first blood, then is first out`, picks: [pick('firstBlood', lead('burn')), pick('firstOut', lead('burn'))] },
    { name: 'One life to live', about: `${who(worst)} falls to exactly 1 life and still wins`, picks: [pick('fellTo1', worst, 0), pick('winner', worst)] },
  ];
  return all.filter((s) => s.picks.every((p) => rules || !marketOf(p.kind)!.rulesOnly) && !quoteParlay(s.picks, table, matches).reason);
}

/** The longest odds on the board, no two of them from the same bet. */
export function unhinged(table: TableAsk, matches: readonly MatchRecord[], rules: boolean, most = 24): Pick[] {
  const out: { pick: Pick; p: number }[] = [];
  for (const [kind, market] of MARKETS) {
    if ((market.rulesOnly && !rules) || kind === 'exact' || market.subject === 'pair') continue;
    let found: { pick: Pick; p: number } | null = null;
    // Starting with another player each time: where they are all alike, it should not always be the first.
    for (const seat of market.subject === 'table' ? [0] : table.names.map((_, i) => (i + out.length) % table.names.length)) {
      const picks = market.subject === 'who' ? [0] : rangesFor(kind, table.startingLife, table.names.length).keys();
      for (const pick of picks) {
        const p = chance({ kind, seat, pick, ...table }, matches);
        if (p > 0 && (!found || p < found.p)) found = { pick: { kind, seat, pick }, p };
      }
    }
    if (found) out.push(found);
  }
  return out.sort((a, b) => a.p - b.p).slice(0, most).map((o) => o.pick);
}

export { lifeRanges, rangesFor };
