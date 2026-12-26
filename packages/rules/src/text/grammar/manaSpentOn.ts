// "When that mana is spent to cast a creature spell that shares a creature type with your
// commander, ..." after an Add (CR 106.6a, 603.7): what the spell must be. effect.ts reads the
// instructions after the comma and hangs both on the addMana step (StepIR addMana whenSpent).
import type { ObjectFilter } from '../../ir.js';
import type { P } from './kit.js';
import { lit, map, opt, punct, seq, word } from './kit.js';
import { filterPhrase } from './filter.js';

export interface WhenSpentRead { on?: ObjectFilter; sharesCommanderType?: true }

export const whenManaSpent: P<WhenSpentRead> = map(
  seq(lit('when that mana is spent to cast'), word('a', 'an'), filterPhrase, opt(lit('that shares a creature type with your commander')), punct(',')),
  ([, , f, shares]): WhenSpentRead | null => {
    if (f.plural) return null;
    const { zone, ...on } = f.f;
    // "a creature spell": the noun must be a spell, and nothing about where it is or whose.
    if (zone !== 'stack') return null;
    return { ...(Object.keys(on).length > 0 ? { on } : {}), ...(shares !== undefined ? { sharesCommanderType: true as const } : {}) };
  },
);
