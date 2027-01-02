// What one player did in one game, and what that is worth.
import { FLOOR_XP, WIN_XP } from './levels.js';

export const MANA = ['W', 'U', 'B', 'R', 'G', 'C'] as const;
export type Mana = (typeof MANA)[number];

export interface MatchStats {
  draws: number;
  /** How many times damage was dealt. */
  hits: number;
  damage: number;
  exiled: number;
  graveyard: number;
  recurred: number;
  spells: number;
  lands: number;
  turns: number;
  /** Damage dealt to this player. */
  damageTaken: number;
  /** Damage dealt to this player's permanents. */
  soaked: number;
  /** Of the damage dealt: in combat. The rest of `damage` came from spells and abilities. */
  combatDamage: number;
  biggestHit: number;
  lifeGained: number;
  lifeLost: number;
  /** Creatures of other players that died or were exiled, whoever did it. */
  foesDestroyed: number;
  foesExiled: number;
  /** This player's creatures that died. */
  creaturesLost: number;
  attacks: number;
  blocks: number;
  activations: number;
  tokens: number;
  /** Counters this player put on things. */
  counters: number;
  ownTurns: number;
  /** This player's longest turn, in seconds. */
  longestTurn: number;
  creature: number;
  instant: number;
  sorcery: number;
  artifact: number;
  enchantment: number;
  planeswalker: number;
  mana: Record<Mana, number>;
  /** Cards played (cast, or put down as a land), by name. */
  played: Record<string, number>;
}

export const noStats = (): MatchStats => ({
  draws: 0, hits: 0, damage: 0, exiled: 0, graveyard: 0, recurred: 0, spells: 0, lands: 0, turns: 0,
  damageTaken: 0, soaked: 0, combatDamage: 0, biggestHit: 0, lifeGained: 0, lifeLost: 0, foesDestroyed: 0, foesExiled: 0,
  creaturesLost: 0, attacks: 0, blocks: 0, activations: 0, tokens: 0, counters: 0, ownTurns: 0, longestTurn: 0,
  creature: 0, instant: 0, sorcery: 0, artifact: 0, enchantment: 0, planeswalker: 0,
  mana: { W: 0, U: 0, B: 0, R: 0, G: 0, C: 0 }, played: {},
});

export const manaTotal = (s: MatchStats): number => MANA.reduce((n, c) => n + s.mana[c], 0);

/**
 * What each thing is worth towards the performance score, per unit, and the most of it that counts in
 * one game: an endless combo does any of them billions of times. `each`: that many for every opponent.
 */
const WEIGHTS = [
  { key: 'draws', label: 'Cards drawn', per: 1, most: 120 },
  { key: 'hits', label: 'Times damage was dealt', per: 1.5, most: 40, each: true },
  { key: 'damage', label: 'Total damage dealt', per: 0.5, most: 80, each: true },
  { key: 'exiled', label: 'Cards exiled', per: 2, most: 40 },
  { key: 'graveyard', label: 'Cards sent to the graveyard', per: 0.8, most: 100 },
  { key: 'recurred', label: 'Cards brought back from the graveyard', per: 3, most: 30 },
  { key: 'spells', label: 'Spells cast', per: 1, most: 100 },
  { key: 'lands', label: 'Lands played', per: 1, most: 40 },
] as const satisfies readonly { key: keyof MatchStats; label: string; per: number; most: number; each?: true }[];

export interface Factor {
  /** The statistic it was counted from. */
  key: (typeof WEIGHTS)[number]['key'];
  label: string;
  count: number;
  /** How many of them counted, where that is fewer. */
  counted?: number;
  points: number;
}

/** `players`: how many were at the table, which some of the limits go by. */
export const factorsOf = (s: MatchStats, players: number): Factor[] => WEIGHTS.map((w) => {
  const most = 'each' in w ? w.most * (Math.max(2, players) - 1) : w.most;
  const count = s[w.key];
  return { key: w.key, label: w.label, count, ...(count > most ? { counted: most } : {}), points: Math.floor(Math.min(count, most) * w.per) };
});

export const scoreOf = (s: MatchStats, players: number): number => factorsOf(s, players).reduce((n, f) => n + f.points, 0);

/** The most rounds a game is paid for. */
export const ROUNDS_PAID = 60;
/** The most of anything else that one game moves a challenge over many games on by. */
const MOST_A_GAME = 100;

/** How much of a statistic one game adds to what is counted over many games. */
export function countedOf(key: string, count: number, players: number): number {
  const w = WEIGHTS.find((x) => x.key === key);
  const seats = Math.max(2, players);
  const most = key === 'turns' ? ROUNDS_PAID * seats : !w ? MOST_A_GAME : 'each' in w ? w.most * (seats - 1) : w.most;
  return Math.min(count, most);
}

/**
 * Why a finished game does not pay a player as usual. 'byHand': a fix decided it for them, so it is no
 * win and no bonus, only the last place and what they did. 'idle': they did nothing on any turn of
 * theirs, or left before the first. 'short': it ended before one whole turn. Those two pay nothing.
 */
export type Unearned = 'byHand' | 'idle' | 'short';

const acts = (s: MatchStats): number => s.spells + s.lands + s.attacks + s.blocks + s.activations;
export const satOut = (s: MatchStats): boolean => acts(s) === 0;
/** Played on at least half of their turns, near enough: what bonus XP asks for. */
export const joinedIn = (s: MatchStats): boolean => acts(s) * 2 >= s.ownTurns;

/** Where one player finished: place 1 is the winner. */
export interface Standing {
  players: number;
  place: number;
}

export interface Placement extends Standing {
  /** Turns taken by each player, roughly. */
  rounds: number;
  /** Bigger tables are worth more: 1 for a duel, 2 for four players. */
  table: number;
  /** Longer games are worth more: a tenth more for every round, up to ROUNDS_PAID. */
  length: number;
  xp: number;
  rolls: number;
}

/** What finishing there is worth, before the match score. The last to finish still gets something. */
export function placementOf(s: MatchStats, { players, place }: Standing): Placement {
  const seats = Math.max(2, players);
  const beaten = Math.min(1, Math.max(0, (seats - place) / (seats - 1)));
  const rounds = Math.ceil(s.turns / seats);
  const table = seats / 2;
  const length = 1 + Math.min(rounds, ROUNDS_PAID) / 10;
  const scaled = (floor: number, top: number): number => Math.round((floor + (top - floor) * beaten) * table * length);
  return { players: seats, place, rounds, table, length, xp: scaled(FLOOR_XP, WIN_XP), rolls: scaled(10, 100) };
}

/** XP before the streak, and Pizza Rolls: the placement, plus a point for every point of score. */
export const baseXpFor = (s: MatchStats, at: Standing): number => placementOf(s, at).xp + scoreOf(s, at.players);
export const rollsFor = (s: MatchStats, at: Standing): number => placementOf(s, at).rolls + scoreOf(s, at.players);
