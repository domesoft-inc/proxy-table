// Video poker, Jacks or Better: five cards, keep what you like, draw the rest once. Pure; profile.ts
// takes the bet and pays.
import { shuffled } from './blackjack.js';

/** The hands that pay, best first: times the bet, the bet itself with it. */
export const POKER_PAYS = [
  { name: 'Royal flush', pays: 800 },
  { name: 'Straight flush', pays: 50 },
  { name: 'Four of a kind', pays: 25 },
  { name: 'Full house', pays: 9 },
  { name: 'Flush', pays: 6 },
  { name: 'Straight', pays: 4 },
  { name: 'Three of a kind', pays: 3 },
  { name: 'Two pair', pays: 2 },
  { name: 'Jacks or better', pays: 1 },
] as const;

export interface PokerHand {
  bet: number;
  /** 0 to 51: rank card % 13 with the ace 0, suit card / 13, as at blackjack. */
  cards: number[];
  /** What would be drawn in each card's place: not for showing. */
  rest: number[];
  /** Once drawn: the place in POKER_PAYS, or -1 for a hand that pays nothing. */
  came?: number;
}

/** The place in POKER_PAYS of a hand, or -1. */
export function pokerRank(cards: readonly number[]): number {
  const ranks = cards.map((c) => c % 13).sort((a, b) => a - b);
  const flush = new Set(cards.map((c) => Math.floor(c / 13))).size === 1;
  const counts = new Map<number, number>();
  for (const r of ranks) counts.set(r, (counts.get(r) ?? 0) + 1);
  const groups = [...counts.values()].sort((a, b) => b - a);
  const apart = groups.length === 5;
  // The ace, 0, also goes above the king.
  const high = apart && ranks.join() === '0,9,10,11,12';
  const straight = high || (apart && ranks[4]! - ranks[0]! === 4);
  if (flush && high) return 0;
  if (flush && straight) return 1;
  if (groups[0] === 4) return 2;
  if (groups[0] === 3 && groups[1] === 2) return 3;
  if (flush) return 4;
  if (straight) return 5;
  if (groups[0] === 3) return 6;
  if (groups[0] === 2 && groups[1] === 2) return 7;
  return [...counts].some(([rank, many]) => many === 2 && (rank === 0 || rank >= 10)) ? 8 : -1;
}

export function dealPoker(bet: number, random: () => number): PokerHand {
  const deck = shuffled(random);
  return { bet, cards: deck.slice(0, 5), rest: deck.slice(5, 10) };
}

/** Changes every card not held. */
export function drawPoker(hand: PokerHand, held: readonly boolean[]): PokerHand {
  const cards = hand.cards.map((card, i) => (held[i] ? card : hand.rest[i]!));
  return { ...hand, cards, came: pokerRank(cards) };
}
export const pokerWin = (hand: PokerHand): number => (hand.came === undefined || hand.came < 0 ? 0 : hand.bet * POKER_PAYS[hand.came]!.pays);

/** A hand as stored, or null for anything else. */
export function pokerOf(raw: unknown): PokerHand | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;
  const five = (v: unknown): v is number[] => Array.isArray(v) && v.length === 5 && v.every((c) => Number.isInteger(c) && c >= 0 && c < 52);
  if (!Number.isSafeInteger(r.bet) || (r.bet as number) <= 0 || !five(r.cards) || !five(r.rest) || new Set([...r.cards, ...r.rest]).size < (r.came === undefined ? 10 : 5)) return null;
  const hand: PokerHand = { bet: r.bet as number, cards: [...r.cards], rest: [...r.rest] };
  if (r.came !== undefined) hand.came = pokerRank(hand.cards);
  return hand;
}
