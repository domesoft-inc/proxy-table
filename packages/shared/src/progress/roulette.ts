// Roulette with one zero: the wheel, the places on the table and what they pay. Pure; profile.ts takes
// the bets and pays.

/** The numbers in order round the wheel. */
export const WHEEL_NUMBERS = [0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26] as const;
const REDS: ReadonlySet<number> = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);
export const rouletteColour = (n: number): 'red' | 'black' | 'green' => (n === 0 ? 'green' : REDS.has(n) ? 'red' : 'black');

export interface RouletteSpot {
  label: string;
  /** What a win pays on top of the bet, times the bet. */
  pays: number;
  covers(n: number): boolean;
}
/** A bet on several numbers at once, its chip on the line or the corner between them. */
const among = (...numbers: number[]): RouletteSpot => ({ label: numbers.join(', ').replace(/, (\d+)$/, ' and $1'), pays: 36 / numbers.length - 1, covers: (n) => numbers.includes(n) });
const COLUMNS = Array.from({ length: 12 }, (_, i) => i * 3);
/** The numbers of each split and corner, in the order of their places. */
export const ROULETTE_GROUPS: readonly (readonly number[])[] = [
  [0, 1], [0, 2], [0, 3],
  ...COLUMNS.flatMap((c) => [[c + 1, c + 2], [c + 2, c + 3]]),
  ...COLUMNS.slice(1).flatMap((c) => [1, 2, 3].map((k) => [c - 3 + k, c + k])),
  ...COLUMNS.slice(1).flatMap((c) => [1, 2].map((k) => [c - 3 + k, c - 2 + k, c + k, c + k + 1])),
];
/** The place of the first of them. */
export const FIRST_GROUP = 49;
/** Every place a chip can lie: 0 to 36, each its own number, then the wider ones, then the splits and corners. */
export const ROULETTE_SPOTS: readonly RouletteSpot[] = [
  ...Array.from({ length: 37 }, (_, i) => ({ label: String(i), pays: 35, covers: (n: number) => n === i })),
  ...[1, 2, 3].map((d) => ({ label: `${d * 12 - 11} to ${d * 12}`, pays: 2, covers: (n: number) => n > (d - 1) * 12 && n <= d * 12 })),
  ...[1, 2, 3].map((c) => ({ label: `Column ${c}`, pays: 2, covers: (n: number) => n > 0 && n % 3 === c % 3 })),
  { label: '1 to 18', pays: 1, covers: (n) => n >= 1 && n <= 18 },
  { label: 'Even', pays: 1, covers: (n) => n > 0 && n % 2 === 0 },
  { label: 'Red', pays: 1, covers: (n) => rouletteColour(n) === 'red' },
  { label: 'Black', pays: 1, covers: (n) => rouletteColour(n) === 'black' },
  { label: 'Odd', pays: 1, covers: (n) => n % 2 === 1 },
  { label: '19 to 36', pays: 1, covers: (n) => n >= 19 },
  ...ROULETTE_GROUPS.map((g) => among(...g)),
];

/** A chip or more on one place: which of ROULETTE_SPOTS, and how much. */
export type RouletteBet = readonly [spot: number, amount: number];

/** What is on the table, or null if it is not a set of bets. */
export function rouletteStake(bets: readonly RouletteBet[]): number | null {
  if (!Array.isArray(bets) || !bets.length || bets.length > ROULETTE_SPOTS.length) return null;
  if (new Set(bets.map(([spot]) => spot)).size !== bets.length) return null;
  if (!bets.every(([spot, amount]) => ROULETTE_SPOTS[spot] && Number.isSafeInteger(amount) && amount > 0)) return null;
  return bets.reduce((sum, [, amount]) => sum + amount, 0);
}

/** What comes back for a number, the winning bets themselves with it. */
export const roulettePays = (bets: readonly RouletteBet[], n: number): number =>
  bets.reduce((sum, [spot, amount]) => sum + (ROULETTE_SPOTS[spot]!.covers(n) ? amount * (ROULETTE_SPOTS[spot]!.pays + 1) : 0), 0);

export const isPocket = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= 0 && (n as number) <= 36;
export const spinRoulette = (random: () => number): number => Math.min(36, Math.floor(random() * 37));
