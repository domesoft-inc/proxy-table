// "Target player's life total becomes 10", "your life total becomes equal to your starting life total",
// "you may have your life total become 20" (CR 119.5).
import type { PlayerRef, Quantity, StepIR } from '../../ir.js';
import type { P } from './kit.js';
import { alt, lit, map, opt, seq, word } from './kit.js';
import { amount, equalTo } from './quantity.js';

const whose: P<PlayerRef> = alt<P<PlayerRef>[]>(
  map(word('your'), () => 'you' as const), map(lit("target player's"), () => 'targetPlayer' as const), map(lit("target opponent's"), () => 'targetOpponent' as const),
  map(lit("each player's"), () => 'eachPlayer' as const), map(lit("each opponent's"), () => 'eachOpponent' as const), map(lit("that player's"), () => 'thatPlayer' as const),
);
const total: P<Quantity> = alt<P<Quantity>[]>(map(lit('equal to your starting life total'), () => ({ startingLife: 0 })), equalTo, amount);

/** The players named, and the total each comes to: what they gain or lose is the difference. */
export const lifeBecomes: P<StepIR[]> = alt<P<StepIR[]>[]>(
  map(seq(whose, lit('life total becomes'), total), ([who, , n]): StepIR[] => [{ op: 'lifeBecomes', who, n }]),
  map(seq(opt(word('you')), lit('may have'), whose, lit('life total become'), total), ([, , who, , n]): StepIR[] => [{ op: 'may', who: 'you', body: { steps: [{ op: 'lifeBecomes', who, n }] } }]),
);
