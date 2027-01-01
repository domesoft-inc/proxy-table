// Words about dice, coins and values chosen on resolution that other sub-grammars need: amounts
// ("the result", "the chosen number", "for each flip you won") and conditions about them
// (CR 705, 706, 608.2d). The instructions themselves are in chance.ts; the executors bind the
// numbers (effects/chance.ts, effects/flow.ts) and text/settleChance.ts checks that an amount is
// only spoken of after the instruction that makes it.
import type { Comparison, ConditionIR, Quantity } from '../../ir.js';
import type { P } from './kit.js';
import { alt, lit, map, number, opt, seq, word } from './kit.js';

/** The names the executors bind on the stack object. */
export const ROLLED = 'rolled';
export const CHOSEN_VALUE = 'chosenValue';
export const FLIPS_WON = 'flipsWon';
/** The coins that came up heads, where nobody wins or loses the flips (CR 705.2). */
export const HEADS_UP = 'heads';
/** 1 when the controller won the last clash of the effect, 0 when not (effects/clash.ts). */
export const CLASH_WON = 'clashWon';

/** "The other result", of two dice of which one was chosen (CR 706.2). */
export const ROLLED_OTHER = 'rolledOther';
const other: P<Quantity> = map(lit('the other result'), () => ({ bound: ROLLED_OTHER }));
const result: P<Quantity> = map(alt(lit('that result'), lit('the result'), lit('the number rolled'), lit('the roll')), () => ({ bound: ROLLED }));
const chosen: P<Quantity> = map(alt(lit('the chosen number'), lit('the number you chose'), lit('the number chosen')), () => ({ bound: CHOSEN_VALUE }));

/** "the result", "the chosen number", "the number of flips you won": numbers an earlier instruction of the effect made. */
export const chanceAmount: P<Quantity> = alt<P<Quantity>[]>(
  other, result, chosen,
  map(alt(lit('the number of flips you won'), lit('the number of coin flips you won'), lit('the number of flips won')), () => ({ bound: FLIPS_WON })),
  map(lit('the number of coins that came up heads'), () => ({ bound: HEADS_UP })),
);

/** "for each flip you won", "for each even result". */
export const forEachFlip: P<Quantity> = alt<P<Quantity>[]>(map(seq(lit('for each'), word('even', 'odd', 'different'), word('result')), ([, w]) => ({ bound: w === 'even' ? 'rolledEven' : w === 'odd' ? 'rolledOdd' : 'rolledKinds' })), map(alt(lit('for each flip you won'), lit('for each coin flip you won'), lit('for each flip won'), lit('for each flip you win')), () => ({ bound: FLIPS_WON })),
  map(alt(lit('for each flip you lost'), lit('for each flip you lose')), () => ({ bound: 'flipsLost' })));

const cmpAfter: P<Comparison> = alt(
  map(alt(lit('or greater'), lit('or more'), lit('or higher')), () => '>=' as const),
  map(alt(lit('or less'), lit('or fewer'), lit('or lower')), () => '<=' as const),
);
const equals = alt(word('equals', 'matches'), lit('is equal to'), lit('is the same as'), word('is'));

/** "the result equals the chosen number", "the result is 10 or greater", "you rolled a 6": inside an effect, after the roll. */
export const chanceCondition: P<ConditionIR> = alt<P<ConditionIR>[]>(
  // "If no coins come up heads": "if both coins come up tails" (sameWordsFew.ts).
  map(lit('no coins come up heads'), () => ({ c: 'compare' as const, a: { bound: HEADS_UP }, cmp: '=' as const, b: 0 })),
  map(seq(number, lit('or more coins come up heads')), ([n]) => ({ c: 'compare' as const, a: { bound: HEADS_UP }, cmp: '>=' as const, b: n })),
  map(seq(word('you'), word('win', 'won'), lit('no flips')), () => ({ c: 'compare' as const, a: { bound: FLIPS_WON }, cmp: '=' as const, b: 0 })),
  // "If you win two or more flips": of several coins (CR 705.2).
  map(seq(word('you'), word('win', 'won'), number, lit('or more flips')), ([, , n]) => ({ c: 'compare' as const, a: { bound: FLIPS_WON }, cmp: '>=' as const, b: n })),
  // After "discover N" (CR 701.57a).
  map(seq(lit("the discovered card's mana value is less than"), number), ([, n]) => ({ c: 'compare' as const, a: { bound: 'discovered' }, cmp: '<' as const, b: n })),
  map(seq(result, equals, chosen), ([a, , b]) => ({ c: 'compare' as const, a, cmp: '=' as const, b })),
  map(seq(chosen, equals, result), ([b, , a]) => ({ c: 'compare' as const, a, cmp: '=' as const, b })),
  map(seq(result, word('is'), number, word('or'), number), ([a, , n, , m]): ConditionIR => ({ c: 'any', conds: [n, m].map((b): ConditionIR => ({ c: 'compare', a, cmp: '=', b })) })),
  map(seq(result, word('is'), number, opt(cmpAfter)), ([a, , n, cmp]) => ({ c: 'compare' as const, a, cmp: cmp ?? ('=' as const), b: n })),
  map(seq(result, word('is'), word('greater', 'less'), word('than'), number), ([a, , how, , n]) => ({ c: 'compare' as const, a, cmp: how === 'greater' ? '>' as const : '<' as const, b: n })),
  // "The result is greater than the damage dealt or the result is 12": of the event that made it roll (CR 120.3).
  map(seq(result, lit('is greater than the damage dealt'), opt(seq(word('or'), result, word('is'), number))), ([a, , or]): ConditionIR => {
    const more: ConditionIR = { c: 'compare', a, cmp: '>', b: { bound: 'beforeRoll' } };
    return or === undefined ? more : { c: 'any', conds: [more, { c: 'compare', a: or[1], cmp: '=', b: or[3] }] };
  }),
  // "You rolled 6 exactly seven times": of several dice.
  map(seq(lit('you rolled'), opt(word('a', 'an')), number, opt(word('exactly')), number, word('times'), opt(word('or')), opt(word('more'))), ([, , face, exactly, n, , or, more]): ConditionIR | null =>
    ((or === undefined) !== (more === undefined) || (exactly !== undefined && or !== undefined) || (exactly === undefined && or === undefined) || face > 20 ? null : { c: 'compare', a: { bound: 'rolled:' + face }, cmp: exactly !== undefined ? '=' : '>=', b: n })),
  map(seq(lit('you rolled'), opt(word('a', 'an')), number, opt(cmpAfter)), ([, , n, cmp]) => ({ c: 'compare' as const, a: { bound: ROLLED }, cmp: cmp ?? ('=' as const), b: n })),
);
