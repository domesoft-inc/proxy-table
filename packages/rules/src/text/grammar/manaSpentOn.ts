// "When that mana is spent to cast a creature spell that shares a creature type with your
// commander, ..." after an Add (CR 106.6a, 603.7): what the spell must be. effect.ts reads the
// instructions after the comma and hangs both on the addMana step (StepIR addMana whenSpent).
import type { ObjectFilter } from '../../ir.js';
import type { P } from './kit.js';
import { ahead, alt, lit, map, opt, punct, seq, word } from './kit.js';
import { filterPhrase } from './filter.js';

/**
 * What can be told of the spell from its own values as it is cast (spentRiders.ts). Anything else,
 * "of the chosen type" among it, is not read here.
 */
const TOLD = new Set(['types', 'subtypes', 'allTypes', 'allSubtypes', 'supertypes', 'colors', 'colorless', 'colorCount', 'not', 'commander', 'keyword', 'plain', 'power', 'toughness', 'manaValue', 'name']);
const told = (f: ObjectFilter): boolean => Object.entries(f).every(([key, value]) => value === undefined || TOLD.has(key)) && (f.not === undefined || told(f.not));

/** "Spend this mana only to cast a legendary spell, and that spell can't be countered": what follows the restriction (CR 101.2, 106.6). */
export const andUncounterable = seq(opt(punct(',')), lit("and that spell can't be countered"));

export interface WhenSpentRead { on?: ObjectFilter; sharesCommanderType?: true; yours?: true; now?: true }

const trigger = alt(lit('when that mana is spent to cast'), lit('when you spend this mana to cast'));
/** No trigger: what is said of the spell applies as it is cast (CR 106.6). */
const applies = alt(lit('if you spend this mana to cast'), lit('if that mana is spent on'), lit('if this mana is spent on'), lit('if this mana is spent to cast'), lit('if that mana is spent to cast'), lit('if any of that mana is spent on'));
export const whenManaSpent: P<WhenSpentRead> = (t, i, c) => alt<P<WhenSpentRead>[]>(
  // "When you spend this mana to cast your commander" (CR 903.3).
  map(seq(alt(map(trigger, () => false), map(applies, () => true)), lit('your commander'), punct(',')), ([now]) => ({ on: { commander: true }, yours: true as const, ...(now ? { now: true as const } : {}) })),
  map(seq(applies, ahead(word('a', 'an')), (t2, i2, c2) => said(t2, i2, c2)), ([, , r]) => ({ ...r, now: true as const })),
  map(seq(trigger, (t2, i2, c2) => said(t2, i2, c2)), ([, r]) => r),
)(t, i, c);
const said: P<WhenSpentRead> = map(
  seq(word('a', 'an'), filterPhrase, opt(lit('that shares a creature type with your commander')), punct(',')),
  ([, f, shares]): WhenSpentRead | null => {
    if (f.plural) return null;
    const { zone, ...on } = f.f;
    // "a creature spell": the noun must be a spell, and nothing about where it is or whose.
    if (zone !== 'stack' || !told(on)) return null;
    return { ...(Object.keys(on).length > 0 ? { on } : {}), ...(shares !== undefined ? { sharesCommanderType: true as const } : {}) };
  },
);
