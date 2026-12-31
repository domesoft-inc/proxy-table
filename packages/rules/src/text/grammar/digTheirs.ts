// Another player's top cards, looked at by you and sorted (StepIR digTheirs):
//   "Look at the top four cards of target opponent's library, exile one of them face down, then put the rest on the
//    bottom of that library in a random order."
//   "Look at the top three cards of target player's library. Exile any number of those cards, then put the rest back in any order."
//   "Look at the top five cards of target player's library. Put any number of them on the bottom of that library in any
//    order and the rest on top of the library in any order."
// Nothing is read unless every card looked at is accounted for, or the text says no more of the others than that one is exiled.
import type { PlayerRef, StepIR } from '../../ir.js';
import type { P } from './kit.js';
import { alt, lit, map, number, opt, punct, seq, word } from './kit.js';
import { amount } from './quantity.js';

type Dig = Extract<StepIR, { op: 'digTheirs' }>;

const whose: P<PlayerRef> = alt<P<PlayerRef>[]>(
  map(lit("target player's"), () => 'targetPlayer' as const),
  map(lit("target opponent's"), () => 'targetOpponent' as const),
  map(lit("that player's"), () => 'thatPlayer' as const),
);
const next = alt(punct('.'), seq(opt(punct(',')), word('then', 'and')), punct(','));
const them = alt(word('them'), lit('those cards'));
const take: P<Dig['take']> = alt<P<Dig['take']>[]>(map(lit('any number of'), () => 'any' as const), map(seq(number, word('of')), ([n]) => (n > 0 ? n : null)));
const their = alt(lit('that library'), lit('the library'), lit('their library'), lit("that player's library"));
const yard = alt(lit("into that player's graveyard"), lit('into their graveyard'));
const rest: P<Dig['rest']> = map(seq(next, opt(word('put')), lit('the (rest|other|others)'), alt<P<Dig['rest']>[]>(
  map(yard, () => 'graveyard' as const),
  map(seq(opt(word('back')), lit('on top of'), their, lit('in any order')), () => 'top' as const),
  map(lit('back in any order'), () => 'top' as const),
  map(seq(lit('on the bottom of'), their, lit('in any order')), () => 'bottom' as const),
  map(seq(lit('on the bottom of'), their, lit('in a random order')), () => 'bottomRandom' as const),
)), ([, , , where]) => where);
/** The one other card needs no order. */
const single: P<Dig['rest']> = map(seq(next, opt(word('put')), lit('the other'), alt<P<Dig['rest']>[]>(
  map(yard, () => 'graveyard' as const), map(seq(opt(word('back')), lit('on top of'), their), () => 'top' as const), map(seq(lit('on the bottom of'), their), () => 'bottom' as const),
)), ([, , , where]) => where);

export const digTheirs: P<StepIR[]> = map(seq(lit('look at the top'), amount, lit('cards of'), whose, word('library'), next, alt<P<Pick<Dig, 'take' | 'to' | 'faceDown' | 'rest'>>[]>(
  map(seq(word('exile'), take, them, opt(lit('face down')), opt(alt(rest, single))), ([, n, , down, others]) => ({ take: n, to: 'exile' as const, ...(down ? { faceDown: true as const } : {}), rest: others ?? 'stay' as const })),
  map(seq(word('put'), take, them, yard, alt(rest, single)), ([, n, , , others]) => (others === 'graveyard' ? null : { take: n, to: 'graveyard' as const, rest: others })),
  map(seq(word('put'), take, them, lit('on the bottom of'), their, opt(lit('in any order')), rest), ([, n, , , , , others]) => (others === 'top' ? { take: n, to: 'bottom' as const, rest: others } : null)),
)), ([, n, , who, , , how]): StepIR[] => [{ op: 'digTheirs', who, n, ...how }]);
