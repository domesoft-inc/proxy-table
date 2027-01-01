// Poker hands: what five cards are worth, and the best five of more. Cards are 0 to 51: the rank is
// the card modulo 13, 0 for an ace.
/** 2 to 14. */
export const rankOf = (card: number): number => (card % 13 === 0 ? 14 : (card % 13) + 1);
const suitOf = (card: number): number => Math.floor(card / 13);
export const HAND_NAMES = ['High card', 'A pair', 'Two pair', 'Three of a kind', 'A straight', 'A flush', 'A full house', 'Four of a kind', 'A straight flush'] as const;

/** Higher is better; equal hands are equal. */
export function worthOf(five: readonly number[]): number {
  const ranks = five.map(rankOf).sort((a, b) => b - a);
  const counts: [number, number][] = [];
  for (const r of ranks) {
    const had = counts.find((c) => c[0] === r);
    if (had) had[1] += 1;
    else counts.push([r, 1]);
  }
  counts.sort((a, b) => b[1] - a[1] || b[0] - a[0]);
  const flush = five.every((c) => suitOf(c) === suitOf(five[0]!));
  const wheel = ranks.join() === '14,5,4,3,2';
  const straight = counts.length === 5 && (ranks[0]! - ranks[4]! === 4 || wheel);
  const [a, b] = [counts[0]![1], counts[1]?.[1] ?? 0];
  const kind = straight && flush ? 8 : a === 4 ? 7 : a === 3 && b === 2 ? 6 : flush ? 5 : straight ? 4 : a === 3 ? 3 : a === 2 && b === 2 ? 2 : a === 2 ? 1 : 0;
  let worth = kind;
  const order = wheel ? [5] : counts.map((c) => c[0]);
  for (let i = 0; i < 5; i++) worth = worth * 15 + (order[i] ?? 0);
  return worth;
}
export const nameOfHand = (worth: number): string => HAND_NAMES[Math.floor(worth / 15 ** 5)]!;

export function choose<T>(list: readonly T[], k: number): T[][] {
  if (k === 0) return [[]];
  return list.flatMap((first, i) => (list.length - i < k ? [] : choose(list.slice(i + 1), k - 1).map((rest) => [first, ...rest])));
}
const PICKS = new Map<string, number[][]>();
const picks = (n: number, k: number): number[][] => {
  const key = `${n},${k}`;
  let got = PICKS.get(key);
  if (!got) PICKS.set(key, (got = choose(Array.from({ length: n }, (_, i) => i), k)));
  return got;
};
/** The best five of your own cards and the board's; `two`: exactly two must be your own (Omaha). */
export function bestHand(own: readonly number[], board: readonly number[], two = false): { worth: number; cards: number[] } {
  let worth = -1;
  let cards: number[] = [];
  const look = (five: number[]): void => {
    const w = worthOf(five);
    if (w > worth) [worth, cards] = [w, five];
  };
  if (two) for (const a of picks(own.length, 2)) for (const b of picks(board.length, 3)) look([...a.map((i) => own[i]!), ...b.map((i) => board[i]!)]);
  else {
    const all = [...own, ...board];
    for (const five of picks(all.length, 5)) look(five.map((i) => all[i]!));
  }
  return { worth, cards };
}
