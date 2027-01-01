// "As ~ enters, you may reveal a Dragon card from your hand. ~ enters tapped unless you revealed a
// Dragon card this way or you control a Dragon." and "As ~ enters, you may reveal an Elf card from
// your hand. If you don't, ~ enters tapped." (CR 614.1c, 614.12): one replacement of the
// permanent's own entering, read whole (ReplacementIR unlessReveal).
import type { ConditionIR, ObjectFilter, ReplacementIR } from '../../ir.js';
import type { P } from './kit.js';
import { alt, lit, map, number, opt, punct, seq, word } from './kit.js';
import { condition } from './condition.js';
import { filterPhrase } from './filter.js';

/** The card to reveal: a description of the card alone, said of the controller's own hand. */
const fromHand: P<ObjectFilter> = map(seq(word('a', 'an'), filterPhrase), ([, f]) => {
  const { zone, controller, ...card } = f.f;
  return !f.plural && zone === 'hand' && controller === 'you' && Object.keys(card).length > 0 ? card : null;
});
const same = (a: ObjectFilter, b: ObjectFilter): boolean => JSON.stringify(a) === JSON.stringify(b);

const enterTapped = (unlessReveal: ObjectFilter, unless?: ConditionIR): ReplacementIR[] =>
  [{ event: 'enter', match: { what: 'self' }, apply: { k: 'entersTapped' }, unlessReveal, ...(unless ? { unless } : {}) }];

export const revealOrTapped: P<ReplacementIR[]> = alt<P<ReplacementIR[]>[]>(
  map(seq(lit('as ~ enters'), punct(','), lit('you may pay'), number, lit('life'), punct('.'), alt(lit("if you don't"), lit('if you do not')), punct(','), alt(lit('~ enters tapped'), lit('it enters tapped'))),
    ([, , , n]): ReplacementIR[] => [{ event: 'enter', match: { what: 'self' }, apply: { k: 'entersTapped' }, unlessPayLife: n }]),
  map(seq(lit('as ~ enters'), punct(','), lit('you may reveal'), fromHand, punct('.'), lit('~ enters tapped unless you revealed'), word('a', 'an'), filterPhrase, lit('this way'),
    opt(seq(word('or'), condition))), ([, , , card, , , , again, , or]) => (!again.plural && same(card, again.f) ? enterTapped(card, or?.[1]) : null)),
  map(seq(lit('as ~ enters'), punct(','), lit('you may reveal'), fromHand, punct('.'), alt(lit("if you don't"), lit('if you do not')), punct(','), lit('~ enters tapped')),
    ([, , , card]) => enterTapped(card)),
  // "As ~ enters, you may pay 2 life. If you don't, it enters tapped" (CR 119.4).
  map(seq(lit('as ~ enters'), punct(','), lit('you may pay'), number, word('life'), punct('.'), alt(lit("if you don't"), lit('if you do not')), punct(','), alt(lit('it'), lit('~')), lit('enters tapped')),
    ([, , , n]): ReplacementIR[] => [{ event: 'enter', match: { what: 'self' }, apply: { k: 'entersTapped' }, unlessPayLife: n }]),
);
