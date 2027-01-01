// "Target player's life total becomes 10", "your life total becomes equal to your starting life total",
// "you may have your life total become 20" (CR 119.5).
import type { PlayerRef, Quantity, StepIR } from '../../ir.js';
import type { P } from './kit.js';
import { ahead, alt, lit, map, opt, punct, seq, word } from './kit.js';
import { amount, equalTo, quantityPhrase } from './quantity.js';

const whose: P<PlayerRef> = alt<P<PlayerRef>[]>(
  map(word('your'), () => 'you' as const), map(lit("target player's"), () => 'targetPlayer' as const), map(lit("target opponent's"), () => 'targetOpponent' as const),
  map(lit("each player's"), () => 'eachPlayer' as const), map(lit("each opponent's"), () => 'eachOpponent' as const), map(lit("that player's"), () => 'thatPlayer' as const),
);
/** "Half your starting life total, rounded up": everybody starts with the same (CR 107.1a). */
const halfStart: P<Quantity> = map(seq(lit('half (your|their) starting life total'), opt(punct(',')), word('rounded'), word('up', 'down')), ([, , , way]) => ({ half: { startingLife: 0 }, ...(way === 'up' ? { up: true as const } : {}) }));
const total: P<Quantity> = alt<P<Quantity>[]>(halfStart, map(lit('equal to your starting life total'), () => ({ startingLife: 0 })), equalTo, amount,
  // "Becomes the lowest life total among all players", "... the number of charge counters on ~": "equal to" left out.
  map(seq(ahead(lit('the (number|total|highest|lowest)')), quantityPhrase), ([, q]) => q));

/** The players named, and the total each comes to: what they gain or lose is the difference. */
export const lifeBecomes: P<StepIR[]> = alt<P<StepIR[]>[]>(
  map(seq(lit("up to one target player's life total becomes"), total), ([, n]): StepIR[] =>
    [{ op: 'setLife', who: 'targetPlayer', n, whoRef: { t: 'target', i: 0, req: { what: 'player', players: 'any', min: 0, max: 1, text: 'up to one target player' } } }]),
  // ("You may have your life total become 20": the "you may have" is read before this, effect.ts chain.)
  map(seq(whose, lit('life total'), word('becomes', 'become'), total), ([who, , , n]): StepIR[] => [{ op: 'setLife', who, n }]),
  map(seq(opt(word('you')), lit('may have'), whose, lit('life total become'), total), ([, , who, , n]): StepIR[] => [{ op: 'may', who: 'you', body: { steps: [{ op: 'setLife', who, n }] } }]),
);
