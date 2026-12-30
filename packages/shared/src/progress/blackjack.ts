// Blackjack played with Pizza Rolls, a fresh deck each hand. Pure; profile.ts makes the moves.
// A card is 0 to 51: its rank is card % 13 (0 an ace, 10 to 12 the faces), its suit card / 13.

export type Outcome = 'blackjack' | 'win' | 'push' | 'lose' | 'bust';

export interface Hand {
  player: number[];
  dealer: number[];
  /** The cards still to come, next first. */
  deck: number[];
  bet: number;
  /** Absent while the hand is being played. */
  outcome?: Outcome;
  /** What the outcome paid, the bet included. */
  paid?: number;
}

export function handValue(cards: readonly number[]): { total: number; soft: boolean } {
  let total = 0;
  let aces = 0;
  for (const c of cards) {
    const rank = c % 13;
    if (rank === 0) aces++;
    total += Math.min(rank + 1, 10);
  }
  // One ace at most can be eleven.
  const soft = aces > 0 && total + 10 <= 21;
  return { total: soft ? total + 10 : total, soft };
}

export function shuffled(random: () => number): number[] {
  const deck = Array.from({ length: 52 }, (_, i) => i);
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.min(i, Math.floor(random() * (i + 1)));
    [deck[i], deck[j]] = [deck[j]!, deck[i]!];
  }
  return deck;
}

/** Twenty-one with the first two cards. */
export const isNatural = (cards: readonly number[]): boolean => cards.length === 2 && handValue(cards).total === 21;

/** What an outcome pays, the bet included. */
export const handPays = (outcome: Outcome, bet: number): number =>
  ({ blackjack: bet + Math.floor(bet * 1.5), win: bet * 2, push: bet, lose: 0, bust: 0 })[outcome];

function settle(hand: Hand, outcome: Outcome): void {
  hand.outcome = outcome;
  hand.paid = handPays(outcome, hand.bet);
}

/** Two cards each; a blackjack on either side ends it at once. */
export function deal(bet: number, random: () => number): Hand {
  const deck = shuffled(random);
  const hand: Hand = { player: [deck[0]!, deck[2]!], dealer: [deck[1]!, deck[3]!], deck: deck.slice(4), bet };
  const yours = isNatural(hand.player);
  const theirs = isNatural(hand.dealer);
  if (yours || theirs) settle(hand, yours && theirs ? 'push' : yours ? 'blackjack' : 'lose');
  return hand;
}

/** The dealer draws to seventeen, stands on any seventeen, and the hands are compared. */
export function stand(hand: Hand): void {
  while (handValue(hand.dealer).total < 17 && hand.deck.length) hand.dealer.push(hand.deck.shift()!);
  const mine = handValue(hand.player).total;
  const theirs = handValue(hand.dealer).total;
  settle(hand, theirs > 21 || mine > theirs ? 'win' : mine === theirs ? 'push' : 'lose');
}

/** One more card. Over 21 loses; exactly 21 has nothing left to choose. */
export function hit(hand: Hand): void {
  const next = hand.deck.shift();
  if (next !== undefined) hand.player.push(next);
  const { total } = handValue(hand.player);
  if (total > 21) settle(hand, 'bust');
  else if (total === 21 || next === undefined) stand(hand);
}

const cards = (v: unknown): number[] | null => (Array.isArray(v) && v.every((c) => Number.isInteger(c) && c >= 0 && c < 52) ? [...(v as number[])] : null);

/** A saved hand, or nothing if it is not one. */
export function handOf(v: unknown): Hand | undefined {
  if (typeof v !== 'object' || v === null) return undefined;
  const h = v as Record<string, unknown>;
  const player = cards(h.player);
  const dealer = cards(h.dealer);
  const deck = cards(h.deck);
  if (!player?.length || !dealer?.length || !deck || typeof h.bet !== 'number' || !(h.bet > 0)) return undefined;
  const hand: Hand = { player, dealer, deck, bet: Math.floor(h.bet) };
  if (['blackjack', 'win', 'push', 'lose', 'bust'].includes(h.outcome as string)) settle(hand, h.outcome as Outcome);
  return hand;
}
