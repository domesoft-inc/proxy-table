// The casino: a three-reel slot machine played with Pizza Rolls. Pure; profile.ts makes the spin.
import { ARCADE_GAMES } from './arcade.js';

/** What a reel can stop on, rarest first. `weight`: its share of a reel; `pays`: times the bet, for three. */
export const SYMBOLS = [
  { name: 'Pizza roll', icon: '🍕', weight: 1, pays: 250 },
  { name: 'Crown', icon: '👑', weight: 2, pays: 75 },
  { name: 'Flame', icon: '🔥', weight: 3, pays: 25 },
  { name: 'Cheese', icon: '🧀', weight: 4, pays: 12 },
  { name: 'Pepper', icon: '🌶️', weight: 5, pays: 6 },
  { name: 'Cards', icon: '🃏', weight: 5, pays: 6 },
] as const;

export const BETS = [10, 25, 50, 100] as const;

/** One spin: the symbol (an index of SYMBOLS) each reel stopped on, what it cost and what it paid. */
export interface Spin {
  reels: [number, number, number];
  stake: number;
  win: number;
}

/** The open tables played for Pizza Rolls (tables/poker.ts). */
export const POKER_TABLES = ['holdem', 'omaha', 'stud', 'draw'] as const;
export const CASINO_GAMES = ['slots', 'blackjack', 'plinko', 'scratch', 'hilo', 'wheel', 'mines', 'marbles', 'roulette', 'poker', 'claw', 'horses', ...POKER_TABLES, ...ARCADE_GAMES] as const;
export type CasinoGame = (typeof CASINO_GAMES)[number];

/** One game's running totals: times played, rolls put in and rolls paid back. */
export interface GameStats {
  plays: number;
  spent: number;
  gained: number;
  /** Where a play can win either: how many won rolls, and how many an item. */
  money?: number;
  items?: number;
  /** The best score, where there is one. */
  best?: number;
  /** Which rules that score was made by, where they have changed. */
  rules?: number;
}

export type CasinoStats = Partial<Record<CasinoGame, GameStats>>;

export function tally(p: { casinoStats?: CasinoStats }, game: CasinoGame, plays: number, spent: number, gained: number, won: { money?: number; items?: number } = {}): void {
  const was: GameStats = p.casinoStats?.[game] ?? { plays: 0, spent: 0, gained: 0 };
  const now: GameStats = { ...was, plays: was.plays + plays, spent: was.spent + spent, gained: was.gained + gained };
  for (const kind of ['money', 'items'] as const) if (won[kind]) now[kind] = (was[kind] ?? 0) + won[kind];
  p.casinoStats = { ...p.casinoStats, [game]: now };
}

const TOTAL = SYMBOLS.reduce((sum, s) => sum + s.weight, 0);

function stop(random: () => number): number {
  let at = random() * TOTAL;
  const hit = SYMBOLS.findIndex((s) => (at -= s.weight) < 0);
  return hit < 0 ? SYMBOLS.length - 1 : hit;
}

export const spinReels = (random: () => number): Spin['reels'] => [stop(random), stop(random), stop(random)];

/** Three alike pay by the symbol, two alike give the bet back. */
export function payout([a, b, c]: readonly [number, number, number], bet: number): number {
  if (a === b && b === c) return bet * SYMBOLS[a]!.pays;
  return a === b || a === c || b === c ? bet : 0;
}
