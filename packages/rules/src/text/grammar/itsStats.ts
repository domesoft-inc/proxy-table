// "If its power is 4 or greater", "if its power is greater than each other creature's power" (CR 208,
// 608.2c): of the object an effect speaks of, as it is or last was.
import type { Comparison, ConditionIR, Ref } from '../../ir.js';
import type { P } from './kit.js';
import { alt, lit, map, number, seq, word } from './kit.js';
import { thatRef } from './referents.js';

type Stat = 'power' | 'toughness' | 'manaValue';
const IT: Ref = { t: 'it' };
const stat: P<Stat> = alt<P<Stat>[]>(map(word('power'), () => 'power' as const), map(word('toughness'), () => 'toughness' as const), map(lit('mana value'), () => 'manaValue' as const));

export const itsStats: P<ConditionIR> = alt<P<ConditionIR>[]>(
  map(seq(word('its'), stat, word('is'), number, alt(map(lit('or greater'), (): Comparison => '>='), map(lit('or less'), (): Comparison => '<='))), ([, s, , b, cmp]) =>
    ({ c: 'compare', a: { stat: s, of: IT }, cmp, b })),
  map(seq(word('its'), stat, lit('is exactly'), number), ([, s, , b]) => ({ c: 'compare', a: { stat: s, of: IT }, cmp: '=', b })),
  // "If that creature has greater power than ~": both as they are now.
  map(seq(thatRef('creature'), word('has'), alt(map(word('greater'), (): Comparison => '>'), map(word('less', 'lesser'), (): Comparison => '<')), stat, lit('than ~')), ([of, , cmp, s]) =>
    ({ c: 'compare', a: { stat: s, of }, cmp, b: { stat: s, of: { t: 'self' } } })),
  map(seq(word('its'), word('power'), lit("is greater than each other creature's power")), () => {
    const others = { types: ['creature' as const], notRef: IT };
    // With no other creature at all it is greater than each of them, whatever it is.
    return { c: 'any', conds: [{ c: 'compare', a: { stat: 'power', of: IT }, cmp: '>', b: { total: 'power', of: others, greatest: true } }, { c: 'compare', a: { count: others }, cmp: '=', b: 0 }] };
  }),
);
