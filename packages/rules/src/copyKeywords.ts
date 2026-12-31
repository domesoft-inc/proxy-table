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

/** CR 702.153a, 702.78a: a copy when the casualty or conspire cost was paid. */
const copyIfPaid = (name: string): readonly AbilityIR[] => made(name + ' (when you cast this spell, if its ' + name.toLowerCase() + ' cost was paid, copy it; you may choose new targets for the copy)', {
  kind: 'triggered', when: { ev: 'cast', filter: { nameIsSelf: true }, whose: 'your' }, optional: false,
  effect: { steps: [{ op: 'copySpell', what: { t: 'self' }, newTargets: true }] },
});
export const CASUALTY = copyIfPaid('Casualty');
/** "Casualty X. The copy isn't legendary and has starting loyalty X." */
export const CASUALTY_X: readonly AbilityIR[] = made("Casualty X (when you cast this spell, if its casualty cost was paid, copy it; the copy isn't legendary and has starting loyalty X)", {
  kind: 'triggered', when: { ev: 'cast', filter: { nameIsSelf: true }, whose: 'your' }, optional: false,
  effect: { steps: [{ op: 'copySpell', what: { t: 'self' }, newTargets: true, except: [{ k: 'removeTypes', supertypes: ['legendary'], types: [], subtypes: [] }], loyaltyX: true }] },
});
export const CONSPIRE = copyIfPaid('Conspire');

/** CR 702.157a: a token copy for each time the squad cost was paid. */
export const SQUAD: readonly AbilityIR[] = made('Squad (when this enters, create a token that is a copy of it for each time you paid its squad cost)', {
  kind: 'triggered', when: { ev: 'enters', filter: { nameIsSelf: true } }, optional: false,
  effect: { steps: [{ op: 'token', n: { bound: TIMES_PAID }, spec: { colors: [], supertypes: [], types: [], subtypes: [], abilities: [], copyOf: { t: 'self' } } }] },
});

/** Abilities with "if its squad cost was paid", "if a replicate cost was paid for it" (CR 603.4): with none paid they do not trigger. */
export const onlyIfPaid = (ir: AbilityIR): boolean => paidKeyword(ir) !== null;
export type PaidKeyword = 'squad' | 'replicate' | 'casualty' | 'conspire';
/** Whose cost such an ability asks about; null for any other. */
export const paidKeyword = (ir: AbilityIR): PaidKeyword | null => (ir === SQUAD[0] ? 'squad' : ir === REPLICATE[0] ? 'replicate' : ir === CASUALTY[0] || ir === CASUALTY_X[0] ? 'casualty' : ir === CONSPIRE[0] ? 'conspire' : null);

/** CR 702.69a: a copy for each permanent put into a graveyard from the battlefield this turn, counted as it resolves. */
export const GRAVESTORM: readonly AbilityIR[] = made('Gravestorm (when you cast this spell, copy it for each permanent put into a graveyard from the battlefield this turn; you may choose new targets for the copies)', {
  kind: 'triggered', when: { ev: 'cast', filter: { nameIsSelf: true }, whose: 'your' }, optional: false,
  effect: { steps: [{ op: 'copySpell', what: { t: 'self' }, n: { happened: 'permanentDied', who: 'anyone' }, newTargets: true }] },
});

/** CR 702.144a: a copy if its caster wants one; an opponent of their choice then copies it too. */
export const DEMONSTRATE: readonly AbilityIR[] = made('Demonstrate (when you cast this spell, you may copy it; if you do, an opponent you choose copies it too; each may choose new targets for their copy)', {
  kind: 'triggered', when: { ev: 'cast', filter: { nameIsSelf: true }, whose: 'your' }, optional: false,
  effect: { steps: [{
    op: 'may', who: 'you', body: { steps: [{ op: 'copySpell', what: { t: 'self' }, newTargets: true }] },
    ifYouDo: { steps: [{ op: 'choosePlayer', from: 'opponent' }, { op: 'copySpell', what: { t: 'self' }, newTargets: true, by: 'thatPlayer' }] },
  }] },
});

/** CR 702.60a: "this spell" is named as it was, also when it has left the stack. Each instance triggers by itself (CR 702.60b). */
export const ripple = (n: number): readonly AbilityIR[] => made('Ripple ' + n + ' (when you cast this spell, you may reveal the top ' + n + ' cards of your library; you may cast any with the same name without paying their mana costs, then put the rest on the bottom)', {
  kind: 'triggered', when: { ev: 'cast', filter: { nameIsSelf: true }, whose: 'your' }, optional: false,
  effect: { steps: [{ op: 'may', who: 'you', body: { steps: [
    { op: 'look', who: 'you', zone: 'library', n, reveal: true }, { op: 'castNow', what: { t: 'aside' }, free: true, optional: true, any: true, only: { namedAsSelf: true } }, { op: 'putRest', to: 'bottom' },
  ] } }] },
});

/** CR 702.85a. */
export const CASCADE: readonly AbilityIR[] = made('Cascade (when you cast this spell, exile cards from the top of your library until you exile a nonland card with lesser mana value; you may cast it without paying its mana cost; put the rest on the bottom in a random order)', {
  kind: 'triggered', when: { ev: 'cast', filter: { nameIsSelf: true }, whose: 'your' }, optional: false,
  effect: { steps: [{ op: 'cascade' }] },
});
