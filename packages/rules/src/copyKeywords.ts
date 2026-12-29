// The abilities storm and cascade stand for (CR 702.40a, 702.85a), as ability IR: each is a
// triggered ability of the spell itself, "when you cast this spell". keywordAbilities.ts hands
// them out with the other keyword abilities, so a keyword an effect grants counts too; the
// instructions are carried out by effects/copies.ts. Several instances each trigger (CR 702.40b, 702.85c).
import type { AbilityIR, AbilityOf } from './ir.js';
import { dataSpan } from './ir.js';

type Triggered = Omit<AbilityOf<'triggered'>, 'conf' | 'span'>;

function freeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const key of Object.keys(value)) freeze((value as Record<string, unknown>)[key]);
  }
  return value;
}
const made = (text: string, body: Triggered): AbilityIR[] => [freeze({ ...body, conf: 'understood' as const, span: dataSpan(text) })];

/** The name of the binding a cast trigger gets for "each spell cast before it this turn" (triggers.ts castBindings). */
export const CAST_BEFORE = 'castBefore';

/** CR 702.40a: a copy for each spell cast before it this turn, by anyone; new targets may be chosen for each copy. */
export const STORM: readonly AbilityIR[] = made('Storm (when you cast this spell, copy it for each spell cast before it this turn; you may choose new targets for the copies)', {
  kind: 'triggered', when: { ev: 'cast', filter: { nameIsSelf: true }, whose: 'your' }, optional: false,
  effect: { steps: [{ op: 'copySpell', what: { t: 'self' }, n: { bound: CAST_BEFORE }, newTargets: true }] },
});

/** The binding for how often squad or replicate was paid, fixed as the ability triggers (triggers.ts). */
export const TIMES_PAID = 'timesPaid';

/** CR 702.56a: a copy for each time the replicate cost was paid. */
export const REPLICATE: readonly AbilityIR[] = made('Replicate (when you cast this spell, copy it for each time you paid its replicate cost; you may choose new targets for the copies)', {
  kind: 'triggered', when: { ev: 'cast', filter: { nameIsSelf: true }, whose: 'your' }, optional: false,
  effect: { steps: [{ op: 'copySpell', what: { t: 'self' }, n: { bound: TIMES_PAID }, newTargets: true }] },
});

/** CR 702.157a: a token copy for each time the squad cost was paid. */
export const SQUAD: readonly AbilityIR[] = made('Squad (when this enters, create a token that is a copy of it for each time you paid its squad cost)', {
  kind: 'triggered', when: { ev: 'enters', filter: { nameIsSelf: true } }, optional: false,
  effect: { steps: [{ op: 'token', n: { bound: TIMES_PAID }, spec: { colors: [], supertypes: [], types: [], subtypes: [], abilities: [], copyOf: { t: 'self' } } }] },
});

/** CR 702.85a. */
export const CASCADE: readonly AbilityIR[] = made('Cascade (when you cast this spell, exile cards from the top of your library until you exile a nonland card with lesser mana value; you may cast it without paying its mana cost; put the rest on the bottom in a random order)', {
  kind: 'triggered', when: { ev: 'cast', filter: { nameIsSelf: true }, whose: 'your' }, optional: false,
  effect: { steps: [{ op: 'cascade' }] },
});
