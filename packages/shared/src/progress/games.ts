// The casino's smaller games: Plinko, scratch cards, higher or lower and the Wheel of Fortune.
// Pure: each takes its own random numbers; profile.ts takes the bet and pays.

/** Plinko: a pizza roll bounces left or right off each row of pegs and lands in a slot. */
export const PLINKO_ROWS = 8;
/** Times the bet, for each slot from left to right. Pays back about 99% over many drops. */
export const PLINKO_PAYS = [13, 3, 1.3, 0.7, 0.4, 0.7, 1.3, 3, 13] as const;

export interface Drop {
  /** Which way it bounced at each row: true is right. */
  path: boolean[];
  /** The slot it landed in: how many times it went right. */
  slot: number;
  win: number;
}

export function dropBall(bet: number, random: () => number): Drop {
  const path = Array.from({ length: PLINKO_ROWS }, () => random() >= 0.5);
  const slot = path.filter(Boolean).length;
  return { path, slot, win: Math.floor(bet * PLINKO_PAYS[slot]!) };
}

/** What a scratch card can show. `chance`: in a thousand tickets; `pays`: times the price, for three. */
export const SCRATCH_PRIZES = [
  { name: 'Pizza roll', icon: '🍕', chance: 2, pays: 100 },
  { name: 'Crown', icon: '👑', chance: 8, pays: 20 },
  { name: 'Flame', icon: '🔥', chance: 40, pays: 5 },
  { name: 'Cheese', icon: '🧀', chance: 130, pays: 2 },
  { name: 'Pepper', icon: '🌶️', chance: 150, pays: 1 },
] as const;
/** The symbols on a card: the prizes, then one that only fills space. */
export const SCRATCH_ICONS = [...SCRATCH_PRIZES.map((p) => p.icon), '🃏'] as const;

export interface Ticket {
  /** Nine places, each an index of SCRATCH_ICONS. A win is three of its symbol; no other has three. */
  cells: number[];
  /** The index of SCRATCH_PRIZES won, or -1. */
  prize: number;
  win: number;
}

function shuffle<T>(list: T[], random: () => number): T[] {
  for (let i = list.length - 1; i > 0; i--) {
    const at = Math.floor(random() * (i + 1));
    [list[i], list[at]] = [list[at]!, list[i]!];
  }
  return list;
}

export function buyTicket(price: number, random: () => number): Ticket {
  let at = random() * 1000;
  const prize = SCRATCH_PRIZES.findIndex((p) => (at -= p.chance) < 0);
  const winning = prize < 0 ? [] : [prize, prize, prize];
  // The rest: at most two of any symbol, and none of the winning one.
  const rest = shuffle(SCRATCH_ICONS.flatMap((_, i) => (i === prize ? [] : [i, i])), random).slice(0, 9 - winning.length);
  return { cells: shuffle([...winning, ...rest], random), prize, win: prize < 0 ? 0 : price * SCRATCH_PRIZES[prize]!.pays };
}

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
  return { ...run, card: next, pot: Math.floor(run.pot * hiloPays(run.card, guess)), step: run.step + 1 };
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

/** The Wheel of Fortune's places, in order round the wheel: rolls, or a chest. One free spin a day. */
export const WHEEL_PRIZES = [25, 50, 100, 10, 250, 25, 'chest', 50, 10, 100, 25, 500] as const;

export const turnWheel = (random: () => number): number => Math.floor(random() * WHEEL_PRIZES.length);
