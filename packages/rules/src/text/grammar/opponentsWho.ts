// Amounts and conditions that measure players: "for each opponent who controls fewer creatures than
// you" (CR 608.2h), and a life total against the starting life total (CR 103.4, 119.1).
import type { Comparison, ConditionIR, Quantity } from '../../ir.js';
import type { P } from './kit.js';
import { alt, lit, map, number, opt, seq, word } from './kit.js';
import { filterPhrase, sortFilter } from './filter.js';
import { LATER } from './filterMore.js';

const more: P<Comparison> = alt<P<Comparison>[]>(map(word('more'), () => '>' as const), map(word('fewer', 'less'), () => '<' as const));
const orBeyond: P<Comparison> = alt<P<Comparison>[]>(map(lit('or more'), () => '>=' as const), map(alt(lit('or fewer'), lit('or less')), () => '<=' as const));
const compare = (a: Quantity, cmp: Comparison, b: Quantity): ConditionIR => ({ c: 'compare', a, cmp, b });

/** What is said of one opponent, "that player" of the condition: compared with you, or on its own. */
const said: P<ConditionIR> = alt<P<ConditionIR>[]>(
  map(seq(word('controls'), more, filterPhrase, lit('than you'), opt(word('do'))), ([, cmp, f]) => {
    if (!f.plural || f.f.controller !== undefined || (f.f.zone !== undefined && f.f.zone !== 'battlefield')) return null;
    const { zone: _z, ...what } = f.f;
    return compare({ count: sortFilter({ ...what, controller: 'thatPlayer' }) }, cmp, { count: sortFilter({ ...what, controller: 'you' }) });
  }),
  map(seq(word('has'), more, lit('cards in hand than you'), opt(word('do'))), ([, cmp]) => compare({ cards: 'hand', of: 'thatPlayer' }, cmp, { cards: 'hand', of: 'you' })),
  map(seq(word('has'), more, lit('life than you'), opt(word('do'))), ([, cmp]) => compare({ lifeOf: 'thatPlayer' }, cmp, { lifeOf: 'you' })),
  map(seq(word('has'), number, orBeyond, lit('cards in hand')), ([, n, cmp]) => compare({ cards: 'hand', of: 'thatPlayer' }, cmp, n)),
  map(seq(word('has'), number, orBeyond, word('life')), ([, n, cmp]) => compare({ lifeOf: 'thatPlayer' }, cmp, n)),
  map(lit('has no cards in hand'), () => compare({ cards: 'hand', of: 'thatPlayer' }, '=', 0)),
);

LATER.forEachOpponentWho = map(seq(lit('for each opponent who'), said), ([, opponentsWho]): Quantity => ({ opponentsWho }));

/** "You have at least 7 life more than your starting life total", "your life total is greater than your starting life total". */
export const againstStart: P<ConditionIR> = alt<P<ConditionIR>[]>(
  map(seq(lit('you have at least'), number, lit('life more than your starting life total')), ([, n]) => compare({ lifeOf: 'you' }, '>=', { startingLife: n })),
  map(seq(lit('your life total is'), alt<P<Comparison>[]>(
    map(lit('greater than or equal to'), () => '>=' as const), map(lit('less than or equal to'), () => '<=' as const),
    map(lit('greater than'), () => '>' as const), map(lit('less than'), () => '<' as const),
  ), lit('your starting life total')), ([, cmp]) => compare({ lifeOf: 'you' }, cmp, { startingLife: 0 })),
);
