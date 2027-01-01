// Conditions that measure a life total against the starting life total (CR 103.4, 119.1).
import type { Comparison, ConditionIR, Quantity } from '../../ir.js';
import type { P } from './kit.js';
import { alt, lit, map, number, seq } from './kit.js';

const compare = (a: Quantity, cmp: Comparison, b: Quantity): ConditionIR => ({ c: 'compare', a, cmp, b });

/** "You have at least 7 life more than your starting life total", "your life total is greater than your starting life total". */
export const againstStart: P<ConditionIR> = alt<P<ConditionIR>[]>(
  map(seq(lit('you have at least'), number, lit('life more than your starting life total')), ([, n]) => compare({ lifeOf: 'you' }, '>=', { startingLife: n })),
  map(seq(lit('you have'), number, lit('or more life more than your starting life total')), ([, n]) => compare({ lifeOf: 'you' }, '>=', { startingLife: n })),
  map(seq(lit('your life total is'), alt<P<Comparison>[]>(
    map(lit('greater than or equal to'), () => '>=' as const), map(lit('less than or equal to'), () => '<=' as const),
    map(lit('greater than'), () => '>' as const), map(lit('less than'), () => '<' as const),
  ), lit('your starting life total')), ([, cmp]) => compare({ lifeOf: 'you' }, cmp, { startingLife: 0 })),
);
