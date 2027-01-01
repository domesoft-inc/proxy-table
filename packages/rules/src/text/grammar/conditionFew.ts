// Conditions that one to three cards ask (CR 603.4, 608.2h): of the creature given up to an exploit, of what the turn saw leave a graveyard.
import type { ConditionIR, TriggerIR } from '../../ir.js';
import { EXPLOITED_STAT } from '../../ir.js';
import type { P } from './kit.js';
import { alt, lit, map, number, seq, word } from './kit.js';

const turned = (when: TriggerIR, n = 1): ConditionIR => ({ c: 'compare', a: { turnEvents: when }, cmp: '>=', b: n });

export const fewConditions: P<ConditionIR> = alt<P<ConditionIR>[]>(
  map(seq(lit("the exploited creature's"), word('power', 'toughness'), lit('was'), number, lit('or greater')), ([, stat, , n]) => ({ c: 'compare' as const, a: { bound: EXPLOITED_STAT[stat as 'power' | 'toughness'] }, cmp: '>=' as const, b: n })),
  map(lit("you've cast a spell from a graveyard or activated an ability of a card in a graveyard this turn"), () => ({ c: 'any' as const, conds: [
    turned({ ev: 'cast', whose: 'your', from: ['graveyard'] }), turned({ ev: 'activates', whose: 'your', filter: { zone: 'graveyard' } })] })),
  // The land that set it off is one of the two.
  map(seq(lit('that player had'), number, lit('or more lands enter under their control this turn')), ([, n]) => ({ c: 'forPlayer' as const, who: 'thatPlayer' as const, cond: { c: 'compare' as const, a: { turned: 'entered' as const, filter: { types: ['land' as const] }, who: 'thatPlayer' as const }, cmp: '>=' as const, b: n } })),
);
