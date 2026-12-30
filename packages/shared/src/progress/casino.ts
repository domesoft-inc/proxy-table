// The casino: a three-reel slot machine played with Pizza Rolls. Pure; profile.ts makes the spin.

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
export const FREE_SPINS = 5;
export const FREE_BET = 25;

/** One spin: the symbol (an index of SYMBOLS) each reel stopped on, what it cost and what it paid. */
export interface Spin {
  reels: [number, number, number];
  stake: number;
  win: number;
  /** The stake was the house's. */
  free: boolean;
}

/** The free spins used, on the newest day any were. */
export interface CasinoDay {
  day: string;
  used: number;
}

export const CASINO_GAMES = ['slots', 'blackjack', 'plinko', 'scratch', 'hilo', 'wheel'] as const;
export type CasinoGame = (typeof CASINO_GAMES)[number];

/** One game's running totals: times played, rolls put in and rolls paid back. */
export interface GameStats {
  plays: number;
  spent: number;
  gained: number;
}

export type CasinoStats = Partial<Record<CasinoGame, GameStats>>;

export function tally(p: { casinoStats?: CasinoStats }, game: CasinoGame, plays: number, spent: number, gained: number): void {
  const was = p.casinoStats?.[game] ?? { plays: 0, spent: 0, gained: 0 };
  p.casinoStats = { ...p.casinoStats, [game]: { plays: was.plays + plays, spent: was.spent + spent, gained: was.gained + gained } };
}

/** By the computer's own clock. */
export const dayOf = (now: number): string => {
  const d = new Date(now);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export const freeSpinsLeft = (p: { casino?: CasinoDay }, now: number): number =>
  p.casino?.day === dayOf(now) ? Math.max(0, FREE_SPINS - p.casino.used) : FREE_SPINS;

export const usedFreeSpin = (p: { casino?: CasinoDay }, now: number): CasinoDay => ({ day: dayOf(now), used: FREE_SPINS - freeSpinsLeft(p, now) + 1 });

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
