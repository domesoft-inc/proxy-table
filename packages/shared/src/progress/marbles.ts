// Marble Race's money. Pure. The race itself runs on the screen; the profile takes the stake before
// it starts and pays when it ends.

/** `share`: what of the fair prize a win pays. A longer race pays more of it. */
export const MARBLE_LENGTHS = [
  { id: 'short', name: 'Short', seconds: 15, share: 0.9 },
  { id: 'medium', name: 'Medium', seconds: 30, share: 0.94 },
  { id: 'long', name: 'Long', seconds: 60, share: 0.98 },
] as const;
export type MarbleLength = (typeof MARBLE_LENGTHS)[number]['id'];
export const marbleLength = (id: unknown) => MARBLE_LENGTHS.find((l) => l.id === id);

/** As many as keep every prize a whole number that can be counted exactly. */
export const MOST_MARBLES = 1_000_000_000;

/** Any whole stake, so long as its prize can still be counted exactly. */
export const marbleBet = (bet: number, marbles: number): boolean => Number.isInteger(bet) && bet >= 1 && Number.isSafeInteger(bet * marbles);

/** The race being run, or the last one. */
export interface MarbleRace {
  bet: number;
  marbles: number;
  length: MarbleLength;
  over: boolean;
}

/** What a win pays, the stake included: one marble in `marbles` wins. */
export function marblePays(bet: number, marbles: number, length: MarbleLength): number {
  // In whole numbers, as a share like 0.94 of them would pay a roll short now and then.
  return Number((BigInt(bet) * BigInt(marbles) * BigInt(Math.round(marbleLength(length)!.share * 100))) / 100n);
}
