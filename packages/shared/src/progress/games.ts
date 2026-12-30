// The casino's smaller games (Plinko is in plinko.ts, scratch cards in scratch.ts): higher or lower and the Wheel of Fortune.
// Pure: each takes its own random numbers; profile.ts takes the bet and pays.

/** Higher or lower. Ace is low (1), king is high (13); every draw is from a full deck. */
export interface HiLo {
  bet: number;
  /** The card showing, 0 to 51: rank card % 13, suit card / 13, as at blackjack. */
  card: number;
  /** What would be paid for stopping now. */
  pot: number;
  /** Right guesses so far. */
  step: number;
  /** Absent while the run goes on. */
  outcome?: 'cashed' | 'lost';
}

export type Guess = 'higher' | 'lower';

/** How many of the thirteen ranks would make the guess right. An equal card is a wrong guess. */
export const winningRanks = (card: number, guess: Guess): number => (guess === 'higher' ? 12 - (card % 13) : card % 13);

/** What a right guess multiplies the pot by: the fair odds less a twentieth. */
export const hiloPays = (card: number, guess: Guess): number => {
  const ranks = winningRanks(card, guess);
  return ranks === 0 ? 0 : (0.95 * 13) / ranks;
};

const anyCard = (random: () => number): number => Math.floor(random() * 52);

export const startHiLo = (bet: number, random: () => number): HiLo => ({ bet, card: anyCard(random), pot: bet, step: 0 });

export function guessHiLo(run: HiLo, guess: Guess, random: () => number): HiLo {
  const next = anyCard(random);
  const right = guess === 'higher' ? next % 13 > run.card % 13 : next % 13 < run.card % 13;
  if (!right) return { ...run, card: next, pot: 0, outcome: 'lost' };
  // In whole numbers: the multiplier as a fraction would pay a roll short now and then.
  const pot = Number((BigInt(run.pot) * 95n * 13n) / (BigInt(winningRanks(run.card, guess)) * 100n));
  return { ...run, card: next, pot, step: run.step + 1 };
}

/** A run as stored, or null for anything else. */
export function hiloOf(raw: unknown): HiLo | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;
  const whole = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0;
  if (!whole(r.bet) || !whole(r.card) || r.card > 51 || !whole(r.pot) || !whole(r.step)) return null;
  const out: HiLo = { bet: r.bet, card: r.card, pot: r.pot, step: r.step };
  if (r.outcome === 'cashed' || r.outcome === 'lost') out.outcome = r.outcome;
  return out;
}

/** The Wheel of Fortune's places, in order round the wheel: times the bet, or a chest. Over many spins
 * it pays back about 85% in rolls, with a chest about once in twenty-four on top. */
export const WHEEL_PRIZES = [0, 1, 0.5, 2, 0, 1, 0, 0.5, 5, 0, 1, 0.5, 0, 2, 0, 1, 0.5, 'chest', 0, 2, 0.5, 1, 0, 2, 'featured'] as const;
export const WHEEL_BETS = [50, 100, 250, 500] as const;

/** The last place, the featured item's, is left out: only its own luck stops the wheel there. */
export const turnWheel = (random: () => number): number => Math.floor(random() * (WHEEL_PRIZES.length - 1));
