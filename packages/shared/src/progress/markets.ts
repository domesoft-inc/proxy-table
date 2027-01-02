// Everything in the Sportsbook that can be bet on: the title, the ranges to pick from, the plain
// guess at each one's chance, and which part of a deck moves that guess. Pure.
import { ADVANCED_GROUPS, VERSUS_ROWS, type AdvancedKey, type AdvancedKind, type AdvancedStats, type VersusKey } from './advanced.js';
import type { MatchStats } from './stats.js';

/** What a deck is made of, counted from its cards (scout.ts). */
export const TRAITS = [
  'lands', 'creatures', 'instants', 'artifacts', 'enchantments', 'walkers', 'legends', 'tokens', 'draw', 'lifegain', 'counters', 'burn', 'wipes', 'ramp', 'treasure', 'monarch', 'coin', 'dice',
  'flying', 'gear', 'vehicles', 'mill', 'discard', 'sacrifice', 'reanimate', 'copy', 'steal', 'counterspell', 'xspell', 'poison', 'extraturn', 'transform', 'cycling', 'bounce', 'exile', 'tutor',
  'nonbasic', 'commander', 'white', 'blue', 'black', 'red', 'green', 'colorless', 'multicolor',
] as const;
export type Trait = (typeof TRAITS)[number];

/** Bets with the same theme move together, so a parlay of them pays less. */
export type Theme = 'result' | 'damage' | 'life' | 'combat' | 'losses' | 'spells' | 'cards' | 'mana' | 'tokens' | 'board' | 'commander' | 'pace' | 'luck' | 'grudge';
export type MarketGroup = 'match' | 'player' | 'battle' | 'drama' | 'grudge';
/** table: the whole game. player: one player. who: each player is an outcome. pair: one player against another. */
export type Subject = 'table' | 'player' | 'who' | 'pair';

export interface Range {
  label: string;
  holds(value: number): boolean;
  /** The plain guess at its chance. */
  guess: number;
}

/** How the plain guess at a count is spread: how often it is nothing, and its middle when it is not. */
interface Spread {
  none: number;
  middle: number;
}

export interface Market {
  title: string;
  /** How it is judged, in words for the player. */
  about: string;
  group: MarketGroup;
  /** The heading it is listed under. */
  section: string;
  subject: Subject;
  theme: Theme;
  /** Only a rules table counts it. */
  rulesOnly: boolean;
  trait?: Trait;
  kind?: AdvancedKind;
  /** The ranges to pick from, with their plain guess; empty where a player is picked. */
  ranges: Range[];
  spread?: Spread;
  /** The plain guess at "yes". */
  yes?: number;
  /** The guess is for four players, and grows with them. */
  perSeat?: true;
  /** The most of it one game adds to a player's average, so that one endless combo does not settle the odds for good. */
  most?: number;
}

const clock = (s: number): string => (s >= 60 ? `${Math.floor(s / 60)} min${s % 60 ? ` ${s % 60} s` : ''}` : `${s} s`);
const say = (x: number, kind: AdvancedKind): string => (kind === 'percent' ? `${x}%` : kind === 'time' ? clock(x) : x.toLocaleString('en-US'));

const SIGMA = 0.75;
/** The chance that a figure with this middle is below `x`. */
function below(x: number, middle: number): number {
  if (x <= 0) return 0;
  const z = Math.log(x / middle) / SIGMA;
  return 1 / (1 + Math.exp(-1.702 * z));
}

/** A number somebody would say. */
function round(x: number, kind: AdvancedKind): number {
  if (kind === 'decimal') return x < 5 ? Math.round(x * 2) / 2 : Math.round(x);
  const step = kind === 'time' ? (x >= 120 ? 60 : x >= 30 ? 15 : 5) : x >= 200 ? 50 : x >= 60 ? 10 : x >= 15 ? 5 : 1;
  return Math.round(x / step) * step;
}

/** The chance of each range when the count is spread so. A whole number below an edge ends half way to it. */
function guesses(edges: readonly number[], hasNone: boolean, { none, middle }: Spread, kind: AdvancedKind): number[] {
  const half = kind === 'decimal' || kind === 'time' ? 0 : 0.5;
  const at = edges.map((e) => below(e - half, middle));
  const some = hasNone ? 1 - none : 1;
  const cuts = hasNone ? at.slice(1) : at;
  const out = [...cuts, 1].map((p, i) => (p - (i ? cuts[i - 1]! : 0)) * some);
  return hasNone ? [none, ...out] : out;
}

/** The edges between the ranges; with `none`, the first range is nothing at all. */
function edgesFor({ none, middle }: Spread, kind: AdvancedKind): { edges: number[]; hasNone: boolean } {
  const hasNone = none >= 0.05;
  const at = (q: number): number => middle * Math.exp((SIGMA * Math.log(q / (1 - q))) / 1.702);
  const least = hasNone || kind === 'turn' ? 2 : 1;
  const top = kind === 'percent' ? 95 : Infinity;
  const edges = (hasNone ? [0.4, 0.75, 0.94] : [0.2, 0.5, 0.8, 0.95]).map((q) => Math.min(top, round(at(q), kind)));
  const kept = [...new Set(edges.map((e) => Math.max(least, e)))].sort((a, b) => a - b);
  return { edges: hasNone ? [1, ...kept.filter((e) => e > 1)] : kept, hasNone };
}

function countRanges(spread: Spread, kind: AdvancedKind): Range[] {
  const { edges, hasNone } = edgesFor(spread, kind);
  const chance = guesses(edges, hasNone, spread, kind);
  const step = kind === 'decimal' ? 0.1 : 1;
  return chance.map((guess, i) => {
    const from = edges[i - 1] ?? -Infinity;
    const to = edges[i] ?? Infinity;
    const last = Math.round((to - step) * 10) / 10;
    const label = i === 0 ? (hasNone ? 'none' : `under ${say(to, kind)}`) : to === Infinity ? `${say(from, kind)} or more` : last === from ? `exactly ${say(from, kind)}` : kind === 'time' ? `${say(from, kind)} to under ${say(to, kind)}` : `${say(from, kind)} to ${say(last, kind)}`;
    return { label, guess, holds: (x) => x >= from && x < to };
  });
}

/** When something first happens; `none` is the chance it never does, which is counted as Infinity. */
function turnRanges(spread: Spread): Range[] {
  const edges = [...new Set([0.35, 0.7, 0.92].map((q) => Math.max(2, Math.round(spread.middle * Math.exp((SIGMA * Math.log(q / (1 - q))) / 1.702)) + 1)))];
  const some = 1 - spread.none;
  const at = edges.map((e) => below(e - 0.5, spread.middle));
  return [
    ...[...edges, Infinity].map((to, i): Range => {
      const from = edges[i - 1] ?? 1;
      return {
        label: to === Infinity ? `turn ${from} or later` : to - 1 === from ? `on turn ${from}` : `turn ${from} to ${to - 1}`,
        holds: (x) => x >= from && x < to,
        guess: ((at[i] ?? 1) - (i ? at[i - 1]! : 0)) * some,
      };
    }),
    { label: 'never', holds: (x) => x === Infinity, guess: spread.none },
  ];
}

const yesNo = (yes: number): Range[] => [
  { label: 'yes', holds: (x) => x === 1, guess: yes },
  { label: 'no', holds: (x) => x === 0, guess: 1 - yes },
];

/** Ranges that cover every number: under the first edge, between each, and from the last up. */
function ranges(edges: readonly number[], chances: readonly number[], unit = ''): Range[] {
  return chances.map((guess, i) => {
    const from = edges[i - 1] ?? -Infinity;
    const to = edges[i] ?? Infinity;
    const label = i === 0 ? (to === 1 ? 'none' : `under ${to}${unit}`) : to === Infinity ? `${from}${unit} or more` : `${from} to ${to - 1}${unit}`;
    return { label, holds: (x: number) => x >= from && x < to, guess };
  });
}

/** The life ranges, with the guess for one player among `players`. */
export function lifeRanges(start: number, players = 2): Range[] {
  const half = Math.floor(start / 2);
  const wins = 1 / players;
  return [
    { label: '0 or less', holds: (x) => x <= 0, guess: 1 - wins },
    // Starting on 1 life there is nothing between: a guess of 0 is not offered.
    { label: `1 to ${half}`, holds: (x) => x >= 1 && x <= half, guess: half ? wins * 0.4 : 0 },
    { label: `${half + 1} to ${start}`, holds: (x) => x > half && x <= start, guess: wins * (half ? 0.45 : 0.85) },
    { label: `more than ${start}`, holds: (x) => x > start, guess: wins * 0.15 },
  ];
}
const highestRanges = (start: number): Range[] => {
  // Twice the start, and far enough above it that there is something in between.
  const far = Math.max(start * 2, start + 20);
  return [
    { label: `never above ${start}`, holds: (x) => x <= start, guess: 0.5 },
    { label: `${start + 1} to ${start + 10}`, holds: (x) => x > start && x <= start + 10, guess: 0.28 },
    { label: `${start + 11} to ${far}`, holds: (x) => x > start + 10 && x <= far, guess: 0.17 },
    { label: `more than ${far}`, holds: (x) => x > far, guess: 0.05 },
  ];
};

/** How a player goes out, as the statistics say it. */
const WAYS = ['Out of life', 'Commander damage', 'Poison', 'Empty library', 'Conceded'] as const;
const WAY_GUESS = [0.66, 0.1, 0.04, 0.03, 0.14];
const outRanges = (players: number): Range[] => [
  { label: 'still standing at the end', holds: (x) => x === -1, guess: 1 / players },
  ...WAYS.map((label, i): Range => ({ label: label.toLowerCase(), holds: (x) => x === i, guess: (1 - 1 / players) * WAY_GUESS[i]! })),
  { label: 'some other way', holds: (x) => x >= WAYS.length, guess: (1 - 1 / players) * 0.03 },
];

/** So many of the others, each as likely as the next. */
function foeRanges(each: number, players: number): Range[] {
  const foes = players - 1;
  const choose = (k: number): number => Array.from({ length: k }, (_, i) => (foes - i) / (i + 1)).reduce((a, b) => a * b, 1);
  return [0, 1, 2, 3].map((k) => ({ label: k ? `exactly ${k}` : 'none', holds: (x) => x === k, guess: k > foes ? 0 : choose(k) * each ** k * (1 - each) ** (foes - k) }));
}

type Row = (typeof ADVANCED_GROUPS)[number]['rows'][number];
type Kinds<K extends AdvancedKind> = Row extends infer R ? (R extends readonly [infer Key, string, K] ? Key : never) : never;
type YesKey = Kinds<'yesno'>;
/** Judged some other way: a card's name, a player's name, or its own ranges below. */
type Apart = Kinds<'named' | 'text'> | 'finalLife' | 'highestLife' | 'lowestLife' | 'turnOrder' | 'opponentsHit' | 'knockedOut' | 'ownFirstBlood';
type CountKey = Exclude<AdvancedKey, YesKey | Apart>;

const YES: Record<Exclude<YesKey, 'ownFirstBlood'>, readonly [yes: number, theme: Theme, trait?: Trait]> = {
  dealt10Turn: [0.6, 'damage'], dealt20Turn: [0.33, 'damage'], dealt50: [0.33, 'damage'], hitEveryone: [0.2, 'damage', 'burn'], fellTo1: [0.07, 'life'], gained20: [0.16, 'life', 'lifegain'],
  endedAbove: [0.07, 'life', 'lifegain'], neverLostCreature: [0.07, 'losses'], noCombatDamage: [0.07, 'damage'], fiveColors: [0.05, 'spells', 'multicolor'], everyType: [0.05, 'spells', 'walkers'],
  fiveSpells: [0.07, 'spells', 'instants'], tenCreatures: [0.16, 'board', 'creatures'], twentyTokens: [0.1, 'tokens', 'tokens'], tenLands: [0.3, 'mana', 'lands'], drew20: [0.5, 'cards', 'draw'],
};

/** For each count: how often it is nothing, its middle when it is not (in a game of four, about ten rounds), its theme and the deck's part in it. */
const COUNTS: Record<CountKey, readonly [none: number, middle: number, theme: Theme, trait?: Trait]> = {
  firstBloodTurn: [0.01, 3, 'damage'], firstDeathTurn: [0.02, 4, 'losses'], leadChanges: [0.1, 4, 'life'], leadTurns: [0.25, 9, 'life', 'lifegain'], comeback: [0.5, 10, 'life', 'lifegain'],
  busiestTurn: [0, 8, 'spells'], tableDamage: [0, 170, 'damage'], tableDeaths: [0.02, 18, 'losses'], tableSpells: [0, 55, 'spells'], boardWipes: [0.3, 2, 'losses'], ownWipes: [0.65, 1.2, 'losses', 'wipes'],
  winningMargin: [0.01, 20, 'life'], quietStretch: [0.02, 6, 'damage'],
  firstCreature: [0.02, 2.5, 'spells', 'creatures'], firstInstant: [0.05, 3.5, 'spells', 'instants'], firstArtifact: [0.1, 2.5, 'spells', 'artifacts'], firstEnchantment: [0.25, 4, 'spells', 'enchantments'],
  firstWalker: [0.8, 5, 'spells', 'walkers'], firstToken: [0.25, 4, 'tokens', 'tokens'], firstBlock: [0.25, 5, 'combat', 'creatures'], firstAbility: [0.1, 3, 'spells'], firstGain: [0.35, 4, 'life', 'lifegain'],
  firstDealt: [0.03, 3.5, 'damage'], firstTaken: [0.02, 3.5, 'damage'], firstLost: [0.08, 4.5, 'losses', 'creatures'],
  toPlayers: [0.05, 32, 'damage'], toCreatures: [0.1, 12, 'damage', 'creatures'], toWalkers: [0.8, 4, 'damage'], byFlyers: [0.4, 10, 'damage', 'flying'], byTokens: [0.5, 9, 'damage', 'tokens'],
  bySpells: [0.5, 6, 'damage', 'burn'], mostDamageTurn: [0.03, 12, 'damage'], mostToOne: [0.05, 22, 'damage'], bestCombat: [0.06, 11, 'damage', 'creatures'], averageHit: [0.02, 3.5, 'damage'],
  damagePerTurn: [0.03, 4, 'damage'], biggestHitTaken: [0.02, 8, 'damage'], mostTakenTurn: [0.02, 13, 'damage'], prevented: [0.85, 5, 'damage'], untouchedTurns: [0, 22, 'damage'],
  biggestGain: [0.35, 4, 'life', 'lifegain'], timesGained: [0.35, 4, 'life', 'lifegain'], lifePaid: [0.55, 4, 'life', 'black'], lifeDrained: [0.45, 5, 'life'], biggestSwing: [0, 14, 'life'], poisonTaken: [0.93, 4, 'damage'],
  attackTurns: [0.06, 4, 'combat', 'creatures'], mostAttackers: [0.06, 3, 'combat', 'creatures'], differentAttackers: [0.06, 5, 'combat', 'creatures'], unblocked: [0.08, 7, 'combat', 'flying'],
  blocked: [0.25, 3, 'combat', 'creatures'], attackersLost: [0.35, 2, 'combat', 'creatures'], blockersLost: [0.4, 2, 'combat', 'creatures'], mostBlockersOnOne: [0.25, 1.2, 'combat'], timesAttacked: [0.03, 10, 'combat'],
  mostFaced: [0.03, 3, 'combat'], walkerAttacks: [0.8, 2, 'combat'], powerSent: [0.06, 30, 'combat', 'creatures'], firstAttack: [0.06, 3.5, 'combat', 'creatures'], cleanCombats: [0.1, 3, 'combat', 'flying'],
  attackSuccess: [0.01, 65, 'combat', 'flying'], vehiclesCrewed: [0.93, 2, 'combat', 'vehicles'],
  mostSpellsTurn: [0.01, 2.5, 'spells', 'instants'], firstSpell: [0.01, 2, 'spells'], manaValueTotal: [0.01, 42, 'mana', 'ramp'], manaValueAverage: [0.01, 3.2, 'mana'], spellsOwnTurn: [0.01, 11, 'spells'],
  spellsOtherTurns: [0.35, 2, 'spells', 'instants'], fromGraveyard: [0.8, 2, 'spells', 'reanimate'], fromExile: [0.8, 2, 'spells', 'exile'], white: [0.5, 6, 'spells', 'white'], blue: [0.5, 6, 'spells', 'blue'],
  black: [0.5, 6, 'spells', 'black'], red: [0.5, 6, 'spells', 'red'], green: [0.5, 6, 'spells', 'green'], colorless: [0.15, 3, 'spells', 'colorless'], multicolor: [0.35, 3, 'spells', 'multicolor'],
  legendary: [0.1, 2, 'spells', 'legends'], countered: [0.75, 1.2, 'spells'], foesCountered: [0.6, 1.5, 'spells', 'counterspell'], fizzled: [0.7, 1.2, 'spells'], triggers: [0.04, 14, 'spells'],
  mostTriggersTurn: [0.04, 4, 'spells'], copies: [0.88, 2, 'spells', 'copy'], biggestX: [0.75, 4, 'mana', 'xspell'], differentSpells: [0.01, 12, 'spells'], tallestStack: [0, 4, 'spells'],
  drawsPerTurn: [0, 2.5, 'cards', 'draw'], mostDrawnTurn: [0, 3, 'cards', 'draw'], extraDraws: [0.1, 7, 'cards', 'draw'], discarded: [0.5, 2, 'cards', 'discard'], milled: [0.65, 5, 'cards', 'mill'],
  cycled: [0.88, 1.5, 'cards', 'cycling'], sacrificed: [0.3, 3, 'losses', 'sacrifice'], reanimated: [0.75, 1.5, 'cards', 'reanimate'], returnedToHand: [0.7, 1.5, 'cards', 'reanimate'], largestHand: [0, 8, 'cards', 'draw'],
  averageHand: [0, 4.5, 'cards', 'draw'], finalHand: [0.12, 4, 'cards', 'draw'], emptyHandTurns: [0.7, 2, 'cards'], libraryLeft: [0.01, 75, 'cards'], largestGraveyard: [0.02, 11, 'cards', 'mill'],
  largestExile: [0.35, 2.5, 'cards', 'exile'], shuffles: [0.25, 2.5, 'cards', 'tutor'], mulligans: [0.72, 1.1, 'luck'], openingHand: [0, 7, 'luck'], revealed: [0.55, 3, 'cards'],
  mostManaTurn: [0, 9, 'mana', 'ramp'], manaPerTurn: [0, 4.5, 'mana', 'ramp'], manaLands: [0, 38, 'mana', 'lands'], manaCreatures: [0.55, 7, 'mana', 'ramp'], manaArtifacts: [0.25, 8, 'mana', 'artifacts'],
  manaTreasures: [0.7, 3, 'mana', 'treasure'], colorsMade: [0.03, 2, 'mana', 'multicolor'], missedDrops: [0.12, 3, 'mana'], landStreak: [0, 5, 'mana', 'lands'], extraDrops: [0.7, 2, 'mana', 'ramp'],
  finalLands: [0.01, 8, 'mana', 'lands'], mostLands: [0, 8, 'mana', 'lands'], landsLost: [0.8, 1.5, 'mana'], nonbasics: [0.1, 4, 'mana', 'nonbasic'], landsPutIn: [0.5, 2, 'mana', 'ramp'],
  biggestBoard: [0, 17, 'board', 'creatures'], finalBoard: [0.02, 14, 'board', 'creatures'], mostCreatures: [0.01, 5, 'board', 'creatures'], mostTokens: [0.25, 3, 'tokens', 'tokens'], highestPower: [0.01, 8, 'board'],
  highestToughness: [0.01, 7, 'board'], mostTotalPower: [0.01, 18, 'board', 'creatures'], finalTotalPower: [0.15, 13, 'board', 'creatures'], plusCounters: [0.45, 6, 'board', 'counters'],
  loyaltyCounters: [0.8, 6, 'board', 'walkers'], otherCounters: [0.6, 4, 'board', 'counters'], mostCountersOnOne: [0.3, 4, 'board', 'counters'], copiedTokens: [0.88, 2, 'tokens', 'copy'],
  treasures: [0.65, 3, 'tokens', 'treasure'], attachments: [0.5, 3, 'board', 'gear'], noncreaturesLost: [0.3, 2, 'losses'], foesNoncreaturesLost: [0.05, 5, 'losses'], destroyed: [0.1, 5, 'losses'],
  exiledPermanents: [0.35, 1.8, 'losses'], bounced: [0.55, 1.5, 'losses'], worstLoss: [0.03, 3, 'losses'], stolen: [0.88, 1.3, 'board', 'steal'], stolenFromYou: [0.88, 1.3, 'board'], transformed: [0.85, 1.5, 'board', 'transform'],
  targeted: [0.1, 6, 'losses'], targetedFoes: [0.1, 6, 'losses', 'instants'],
  cmdrCasts: [0.06, 1.6, 'commander', 'commander'], cmdrFirstCast: [0.06, 4.5, 'commander', 'commander'], cmdrDeaths: [0.45, 1.3, 'commander', 'commander'], cmdrTax: [0.45, 2.4, 'commander', 'commander'],
  cmdrDamage: [0.5, 9, 'commander', 'commander'], cmdrDamageBest: [0.5, 7, 'commander', 'commander'], cmdrDamageTaken: [0.35, 8, 'commander'], cmdrTurns: [0.07, 11, 'commander', 'commander'],
  cmdrAttacks: [0.35, 2.5, 'commander', 'commander'],
  thinkingTime: [0, 840, 'pace'], averageTurn: [0, 90, 'pace'], shortestTurn: [0.01, 20, 'pace'], slowestDecision: [0, 75, 'pace'], clockShare: [0, 24, 'pace'], passes: [0.01, 60, 'pace'], extraTurns: [0.93, 1.3, 'pace', 'extraturn'],
  outTurn: [0.25, 9, 'result'], monarchTimes: [0.9, 1.5, 'luck', 'monarch'], monarchTurns: [0.9, 6, 'luck', 'monarch'], flipsWon: [0.94, 1.5, 'luck', 'coin'], flipsLost: [0.94, 1.5, 'luck', 'coin'],
  diceRolled: [0.92, 2, 'luck', 'dice'], highestRoll: [0.01, 13, 'luck', 'dice'], averageRoll: [0.01, 9, 'luck', 'dice'], fixes: [0.85, 1.5, 'pace'],
};
/** The same for everyone, so bet on once. */
const TABLE_KEYS: readonly AdvancedKey[] = ['firstBloodTurn', 'firstDeathTurn', 'leadChanges', 'busiestTurn', 'tableDamage', 'tableDeaths', 'tableSpells', 'boardWipes', 'winningMargin', 'quietStretch', 'tallestStack'];
const PER_SEAT: readonly AdvancedKey[] = ['leadChanges', 'tableDamage', 'tableDeaths', 'tableSpells', 'boardWipes', 'quietStretch', 'timesAttacked', 'foesNoncreaturesLost', 'untouchedTurns', 'toPlayers', 'mostDamageTurn'];

/** The counts of the match statistics themselves (stats.ts). */
export type BaseStat = { [K in keyof MatchStats]: MatchStats[K] extends number ? K : never }[keyof MatchStats];
type Given = readonly [edges: readonly number[], guesses: readonly number[]];
const BASE = {
  draws: ['Cards drawn', 'Every card they draw, opening hand included.', [[10, 15, 20, 30], [0.2, 0.3, 0.25, 0.18, 0.07]], 'cards', 'draw'],
  spells: ['Spells cast', 'Every spell they cast over the game.', [[5, 10, 15, 25], [0.2, 0.3, 0.25, 0.18, 0.07]], 'spells', undefined],
  lands: ['Lands played', 'Lands they put onto the battlefield by playing them.', [[4, 7, 10, 13], [0.12, 0.33, 0.33, 0.15, 0.07]], 'mana', 'lands'],
  damage: ['Damage dealt', 'All the damage their cards and creatures deal.', [[10, 25, 40, 80], [0.25, 0.25, 0.2, 0.22, 0.08]], 'damage', undefined],
  biggestHit: ['Biggest single hit', 'The most damage they deal at one time.', [[4, 8, 15, 30], [0.2, 0.35, 0.28, 0.12, 0.05]], 'damage', undefined],
  attacks: ['Attacks made', 'How many times their creatures attack.', [[3, 8, 15, 30], [0.2, 0.3, 0.28, 0.17, 0.05]], 'combat', 'creatures'],
  creaturesLost: ['Creatures lost', 'How many of their creatures die.', [[1, 3, 6, 11], [0.15, 0.3, 0.3, 0.18, 0.07]], 'losses', 'creatures'],
  tokens: ['Tokens made', 'Tokens they create.', [[1, 4, 10, 20], [0.55, 0.18, 0.15, 0.08, 0.04]], 'tokens', 'tokens'],
  lifeGained: ['Life gained', 'All the life they gain, added up.', [[1, 6, 15, 30], [0.5, 0.2, 0.17, 0.09, 0.04]], 'life', 'lifegain'],
  hits: ['Times they dealt damage', 'Each time one of their cards deals damage.', [0.05, 11], 'damage', 'creatures'],
  combatDamage: ['Combat damage dealt', 'What their creatures deal in combat.', [0.07, 26], 'damage', 'creatures'],
  damageTaken: ['Damage taken', 'All the damage dealt to them.', [0.01, 34], 'damage', undefined],
  lifeLost: ['Life lost', 'All the life they lose, added up.', [0.01, 38], 'life', undefined],
  foesDestroyed: ['Opposing creatures that died', 'Whoever killed them.', [0.03, 12], 'losses', undefined],
  foesExiled: ['Opposing creatures exiled', 'Whoever exiled them.', [0.25, 3], 'losses', 'exile'],
  blocks: ['Blocks made', 'How many times their creatures block.', [0.25, 3], 'combat', 'creatures'],
  activations: ['Abilities activated', 'Activated abilities, mana abilities left out.', [0.08, 8], 'spells', undefined],
  counters: ['Counters placed', 'Counters of every kind they put on things.', [0.3, 7], 'board', 'counters'],
  graveyard: ['Cards sent to the graveyard', 'Theirs, from anywhere.', [0.01, 13], 'cards', 'mill'],
  exiled: ['Their cards exiled', 'From anywhere.', [0.35, 2.5], 'cards', 'exile'],
  recurred: ['Cards brought back from the graveyard', 'To the hand, the battlefield or the stack.', [0.55, 2], 'cards', 'reanimate'],
  creature: ['Creature spells cast', '', [0.02, 7], 'spells', 'creatures'],
  instant: ['Instants cast', '', [0.2, 2.5], 'spells', 'instants'],
  sorcery: ['Sorceries cast', '', [0.2, 2.5], 'spells', 'instants'],
  artifact: ['Artifact spells cast', '', [0.1, 3], 'spells', 'artifacts'],
  enchantment: ['Enchantment spells cast', '', [0.25, 2], 'spells', 'enchantments'],
  planeswalker: ['Planeswalkers cast', '', [0.8, 1.3], 'spells', 'walkers'],
  longestTurn: ['Longest turn', 'Their slowest turn, by the clock.', [0, 210], 'pace', undefined],
} as const satisfies Partial<Record<BaseStat, readonly [string, string, Given | readonly [number, number], Theme, Trait | undefined]>>;
export type WagerStat = keyof typeof BASE;
/** What is counted for a player at every rules table. */
export const WAGER_STATS = Object.keys(BASE) as WagerStat[];

/** "Who has the most", for these. Level at the top, nobody does. */
const TOPS = {
  damage: 'Most damage dealt', biggestHit: 'Biggest single hit', spells: 'Most spells cast', draws: 'Most cards drawn', lands: 'Most lands played', tokens: 'Most tokens made', lifeGained: 'Most life gained',
  creaturesLost: 'Most creatures lost', attacks: 'Most attacks made', counters: 'Most counters placed', damageTaken: 'Takes the most damage', biggestBoard: 'Biggest board', highestPower: 'Strongest creature',
  mostManaTurn: 'Most mana in one turn', largestGraveyard: 'Fullest graveyard', knockedOut: 'Knocks out the most players', targeted: 'Most picked on', thinkingTime: 'Slowest thinker', slowestDecision: 'Longest single think',
  treasures: 'Most Treasures made', triggers: 'Most abilities triggered',
} as const satisfies Partial<Record<WagerStat | AdvancedKey, string>>;

const VERSUS: Record<VersusKey, readonly [none: number, middle: number]> = {
  dealt: [0.25, 12], taken: [0.25, 12], attacksOn: [0.3, 4], attacksFrom: [0.3, 4], bestHit: [0.25, 7], worstHit: [0.25, 7], targetedThem: [0.4, 2.5], targetedYou: [0.4, 2.5], turnsAhead: [0.08, 16], lifeGap: [0, 0],
};
const VERSUS_TITLES: Record<VersusKey, string> = {
  dealt: 'Damage dealt to them', taken: 'Damage taken from them', attacksOn: 'Attacks on them', attacksFrom: 'Attacks from them', bestHit: 'Biggest hit on them', worstHit: 'Biggest hit from them',
  targetedThem: 'Times they are targeted', targetedYou: 'Times targeted by them', turnsAhead: 'Turns ahead of them in life', lifeGap: 'Life gap at the end',
};
const GAP: Range[] = [
  { label: 'behind by 20 or more', holds: (x) => x <= -20, guess: 0.17 },
  { label: 'behind by 1 to 19', holds: (x) => x < 0 && x > -20, guess: 0.25 },
  { label: 'level', holds: (x) => x === 0, guess: 0.16 },
  { label: 'ahead by 1 to 19', holds: (x) => x > 0 && x < 20, guess: 0.25 },
  { label: 'ahead by 20 or more', holds: (x) => x >= 20, guess: 0.17 },
];

/** A great game does this many times what an ordinary one does; past that it is all the same to an average. */
const USUAL = 5;

const all = new Map<string, Market>();
const put = (key: string, m: Omit<Market, 'rulesOnly' | 'about'> & { about?: string; rulesOnly?: boolean }): void => void all.set(key, { rulesOnly: true, about: '', ...m });

put('winner', { title: 'Who wins', about: 'The last player standing. A drawn game loses the bet.', group: 'match', section: 'The result', subject: 'who', theme: 'result', rulesOnly: false, ranges: [] });
put('mostlife', { title: 'Most life at the end', about: 'Who finishes with more life than anyone else. A tie loses the bet.', group: 'match', section: 'The result', subject: 'who', theme: 'life', rulesOnly: false, ranges: [] });
put('firstBlood', { title: 'First blood', about: 'Who is first to deal damage to another player.', group: 'match', section: 'The result', subject: 'who', theme: 'damage', ranges: [] });
put('firstOut', { title: 'First player out', about: 'Who leaves the game before anyone else.', group: 'match', section: 'The result', subject: 'who', theme: 'result', ranges: [] });
put('rounds', { title: 'How many rounds', about: 'A round is one turn for every player. Counted when the game ends.', group: 'match', section: 'How long', subject: 'table', theme: 'pace', rulesOnly: false, ranges: ranges([6, 9, 13], [0.18, 0.34, 0.32, 0.16]) });
put('clock', { title: 'How long it takes', about: 'Real time from the first hand to the end of the game.', group: 'match', section: 'How long', subject: 'table', theme: 'pace', rulesOnly: false, ranges: ranges([20, 40, 60], [0.22, 0.38, 0.25, 0.15], ' minutes') });
put('life', { title: 'Life at the end', about: 'The life total as the game ends.', group: 'player', section: 'Life', subject: 'player', theme: 'life', rulesOnly: false, ranges: [] });
put('exact', { title: 'Exact life at the end', about: 'One number, right on the nose. Long odds, big pay.', group: 'player', section: 'Life', subject: 'player', theme: 'life', rulesOnly: false, ranges: [] });
put('outHow', { title: 'How they go out', about: 'What the results screen says ended their game.', group: 'player', section: 'Life', subject: 'player', theme: 'result', ranges: [] });
for (const [key, title] of [['highestLife', 'Highest life'], ['lowestLife', 'Lowest life']] as const) put(key, { title, group: 'player', section: 'Life', subject: 'player', theme: 'life', ...(key === 'highestLife' ? { trait: 'lifegain' as const } : {}), ranges: [] });
put('opponentsHit', { title: 'Opponents they damage', group: 'player', section: 'Damage and life', subject: 'player', theme: 'damage', ranges: [] });
put('knockedOut', { title: 'Players they knock out', about: 'Whoever lands the blow that ends them.', group: 'player', section: 'Damage and life', subject: 'player', theme: 'result', ranges: [] });
put('turnOrder', { title: 'Place in the turn order', about: 'Pure luck: the dice decide.', group: 'player', section: 'Pace and luck', subject: 'player', theme: 'luck', ranges: [] });
for (const key of WAGER_STATS) {
  const [title, about, given, theme, trait] = BASE[key];
  const fixed = typeof given[0] !== 'number';
  const spread = fixed ? undefined : { none: given[0] as number, middle: given[1] as number };
  const kind = key === 'longestTurn' ? 'time' : 'count';
  put(key, { title, about, group: 'player', section: 'The box score', subject: 'player', theme, ...(trait ? { trait } : {}), kind, rulesOnly: key !== 'draws', ranges: spread ? countRanges(spread, kind) : ranges(...(given as Given)), most: spread ? spread.middle * USUAL : (given as Given)[0].at(-1)! * 2, ...(spread ? { spread } : {}) });
}
/** The results screen speaks to its reader; here the words are about whoever is bet on. */
const theirs = (label: string): string => label.replace(/Turns you led/, 'Turns leading').replace(/^Your /, 'Their ').replace(/\byou and yours\b/g, 'them and theirs').replace(/\byours\b/g, 'theirs').replace(/\byour\b/g, 'their').replace(/\b(from|attacked) you\b/g, '$1 them').replace(/\byou or yours\b/g, 'they or theirs').replace(/\byou\b/g, 'they').replace(/^(.)/, (c) => c.toUpperCase());
for (const { title: section, rows } of ADVANCED_GROUPS) {
  for (const [key, label, kind = 'count'] of rows as readonly (readonly [AdvancedKey, string, AdvancedKind?])[]) {
    if (all.has(key) || (kind === 'yesno' && !(key in YES)) || (kind !== 'yesno' && !(key in COUNTS))) continue;
    const table = TABLE_KEYS.includes(key);
    const group = kind === 'yesno' ? 'drama' : table ? 'match' : ['Firsts', 'Pace and luck', 'Whole-game drama'].includes(section) ? 'player' : 'battle';
    const words = { title: theirs(label), group, section: table ? 'The whole table' : section, subject: table ? 'table' : 'player', kind } as const;
    if (kind === 'yesno') {
      const [yes, theme, trait]: readonly [number, Theme, Trait?] = YES[key as keyof typeof YES];
      put(key, { ...words, theme, ...(trait ? { trait } : {}), yes, ranges: yesNo(yes) });
    } else {
      const [none, middle, theme, trait]: readonly [number, number, Theme, Trait?] = COUNTS[key as CountKey];
      const spread = { none, middle };
      put(key, { ...words, theme, ...(trait ? { trait } : {}), spread, most: middle * USUAL, ...(PER_SEAT.includes(key) ? { perSeat: true as const } : {}), ranges: kind === 'turn' ? turnRanges(spread) : countRanges(spread, kind) });
    }
  }
}
for (const [key, title] of Object.entries(TOPS)) {
  const about = all.get(key)!;
  put(`top:${key}`, { title, about: 'If two tie, the bet loses.', group: 'match', section: 'Table leaders', subject: 'who', theme: about.theme, ...(about.trait ? { trait: about.trait } : {}), ranges: [] });
}
for (const [key] of VERSUS_ROWS) {
  const [none, middle] = VERSUS[key];
  const spread = { none, middle };
  put(`vs:${key}`, { title: VERSUS_TITLES[key], group: 'grudge', section: 'Grudges', subject: 'pair', theme: 'grudge', ...(key === 'lifeGap' ? { ranges: GAP } : { spread, ranges: countRanges(spread, 'count') }) });
}
put('vs:favorite', { title: 'Attacks them the most', about: 'Whether this is the player they attack more than any other.', group: 'grudge', section: 'Grudges', subject: 'pair', theme: 'grudge', ranges: yesNo(1 / 3) });

export const MARKETS: ReadonlyMap<string, Market> = all;
export const marketOf = (kind: string): Market | undefined => all.get(kind);
/** The statistic a "who has the most" bet compares. */
export const topOf = (kind: string): string | null => (kind.startsWith('top:') ? kind.slice(4) : null);

/** What can be picked in a market at a table like this, each with its plain guess. */
export function rangesFor(kind: string, startingLife: number, players = 2): Range[] {
  switch (kind) {
    case 'life':
      return lifeRanges(startingLife, players);
    case 'lowestLife':
      return lifeRanges(startingLife, players).slice(0, 3);
    case 'highestLife':
      return highestRanges(startingLife);
    case 'outHow':
      return outRanges(players);
    case 'opponentsHit':
      return foeRanges(0.8, players);
    case 'knockedOut':
      return foeRanges(0.6 / players, players);
    case 'turnOrder':
      return [1, 2, 3, 4].map((at) => ({ label: ['goes first', 'goes second', 'goes third', 'goes fourth'][at - 1]!, holds: (x) => x === at, guess: at > players ? 0 : 1 / players }));
    case 'vs:favorite':
      return yesNo(players > 2 ? 0.95 / (players - 1) : 0.94);
    default:
      return marketOf(kind)?.ranges ?? [];
  }
}

/**
 * The chance of each range once a deck has moved the middle by `factor`. `without`: it has nothing
 * that does this. `sure`: how much likelier than the next deck it is to do it at all.
 */
export function shifted(market: Market, factor: number, without: boolean, sure = factor): number[] {
  if (market.yes !== undefined) {
    const odds = (market.yes / (1 - market.yes)) * sure;
    const yes = without ? Math.min(0.03, market.yes) : odds / (1 + odds);
    return [yes, 1 - yes];
  }
  const { spread } = market;
  if (!spread) {
    // Ranges set by hand: each weighs more the further up it is, or less.
    const weights = market.ranges.map((r, i) => r.guess * factor ** (i - 1));
    const total = weights.reduce((a, b) => a + b, 0);
    return weights.map((w) => w / total);
  }
  const none = without ? Math.max(spread.none, 0.93) : spread.none ** Math.max(0.4, sure);
  if (market.kind === 'turn') {
    // A deck full of them has its first one sooner.
    const moved = { none, middle: spread.middle / Math.sqrt(factor) };
    const edges = market.ranges.slice(0, -2).map((r) => firstAbove(r));
    const at = edges.map((e) => below(e - 0.5, moved.middle));
    return [...[...at, 1].map((p, i) => (p - (i ? at[i - 1]! : 0)) * (1 - none)), none];
  }
  const { edges, hasNone } = edgesFor(spread, market.kind ?? 'count');
  return guesses(edges, hasNone, { none, middle: spread.middle * factor }, market.kind ?? 'count');
}
function firstAbove(range: Range): number {
  let x = 1;
  while (!range.holds(x)) x += 1;
  while (range.holds(x)) x += 1;
  return x;
}

/** The figure a market is about, for one player; null while nobody knows it. */
export function figureOf(kind: string, stats: Partial<Record<WagerStat, number>> | null | undefined, advanced: AdvancedStats | null | undefined): number | null {
  if ((WAGER_STATS as readonly string[]).includes(kind)) return stats?.[kind as WagerStat] ?? null;
  if (!advanced) return null;
  const value = advanced.values[kind as AdvancedKey];
  if (kind === 'outHow') {
    if (value === undefined) return -1;
    const way = (WAYS as readonly unknown[]).indexOf(value);
    return way < 0 ? WAYS.length : way;
  }
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (typeof value === 'number') return value;
  // What never happened has no turn. Anything else left out does not apply.
  return value === undefined && marketOf(kind)?.kind === 'turn' ? Infinity : null;
}
