// The abilities crew and suspend stand for (CR 702.122, 702.62), written as ability IR like those
// of keywordAbilities.ts, which hands them out. Only data is built here: paying crew's cost is
// crew.ts and costs.ts, the special action and the cast of suspend are suspend.ts.
import type { AbilityIR, AbilityOf, CostPart } from './ir.js';
import { dataSpan } from './ir.js';

function freeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const key of Object.keys(value)) freeze((value as Record<string, unknown>)[key]);
  }
  return value;
}

const ME = { t: 'self' as const };
const NONE: readonly AbilityIR[] = [];
const known = new Map<string, readonly AbilityIR[]>();
const whole = (n: number | undefined): n is number => n !== undefined && Number.isInteger(n) && n >= 0;

/**
 * CR 702.122a: the cost of crew N. Any number of untapped creatures the player controls, whose
 * power adds up to N or more; a creature that came this turn may be tapped for it, because this
 * is not the {T} of that creature (CR 302.6).
 */
export function crewCost(n: number): CostPart {
  return { k: 'tapOther', what: { t: 'choose', filter: { types: ['creature'], tapped: false } }, n: 0, totalPower: n };
}

/**
 * CR 702.122a: "Tap any number of untapped creatures you control with total power N or more:
 * This permanent becomes an artifact creature until end of turn." No timing restriction and no
 * limit: it may be activated in any step and again while it is a creature already (CR 702.122c
 * is about what "crews" means, not a limit). CR 301.7: its printed power and toughness count
 * while it is a creature.
 */
export function crewAbilities(a: AbilityOf<'keyword'>): readonly AbilityIR[] {
  // A number that was not read makes nothing rather than a guess.
  if (!whole(a.n)) return NONE;
  const key = 'crew' + a.n + (a.limit ?? '');
  let made = known.get(key);
  if (!made) {
    const n = a.n;
    const text = 'Crew ' + n;
    made = freeze<AbilityIR[]>([{
      kind: 'activated', conf: 'understood', span: dataSpan(text), cost: { parts: [crewCost(n)] }, mana: false, timing: 'instant', ...(a.limit ? { limit: a.limit } : {}),
      effect: { steps: [{ op: 'become', what: ME, mods: [{ layer: '4', modify: { k: 'addTypes', supertypes: [], types: ['artifact', 'creature'], subtypes: [] } }], dur: 'untilEOT', crew: true }] },
    }]);
    known.set(key, made);
  }
  return made;
}

/** CR 702.171a: "Tap any number of other untapped creatures you control with total power N or greater: This permanent becomes saddled until end of turn. Activate only as a sorcery." */
export function saddleAbilities(a: AbilityOf<'keyword'>): readonly AbilityIR[] {
  if (!whole(a.n)) return NONE;
  const key = 'saddle' + a.n;
  let made = known.get(key);
  if (!made) {
    const cost: CostPart = { k: 'tapOther', what: { t: 'choose', filter: { types: ['creature'], tapped: false, other: true } }, n: 0, totalPower: a.n, saddle: true };
    made = freeze<AbilityIR[]>([{ kind: 'activated', conf: 'understood', span: dataSpan('Saddle ' + a.n), cost: { parts: [cost] }, mana: false, timing: 'sorcery', effect: { steps: [{ op: 'designate', what: ME, as: 'saddled' }] } }]);
    known.set(key, made);
  }
  return made;
}

/**
 * CR 702.62a, second and third ability: they work while the card is suspended, that is in exile
 * with a time counter on it (CR 702.62b). "Your upkeep" is its owner's.
 */
export const SUSPENDED: readonly AbilityIR[] = freeze<AbilityIR[]>([
  {
    kind: 'triggered', conf: 'understood', span: dataSpan('Suspend (a time counter comes off at your upkeep)'),
    zone: 'exile', when: { ev: 'step', step: 'upkeep', whose: 'your' }, optional: false,
    ifCond: { c: 'compare', a: { countersOn: ME, kind: 'time' }, cmp: '>=', b: 1 },
    effect: { steps: [{ op: 'counters', kind: 'time', n: 1, on: ME, remove: true }] },
  },
  {
    kind: 'triggered', conf: 'understood', span: dataSpan('Suspend (you may cast it when the last time counter comes off)'),
    zone: 'exile', when: { ev: 'counterRemoved', counter: 'time', filter: { nameIsSelf: true, zone: 'exile' }, last: true }, optional: false,
    effect: { steps: [{ op: 'castSuspended' }] },
  },
]);

/**
 * The three abilities of "Suspend N—cost" (CR 702.62a). The first is a special action from the
 * hand (CR 116.2f), written as an activated ability that never uses the stack (AbilityIR special);
 * without a number and a cost that read (a card that was given suspend in exile) only the other two.
 */
export function suspendAbilities(a: AbilityOf<'keyword'>): readonly AbilityIR[] {
  // "Suspend X—{X}{2}{U}. X can't be 0.": the X announced as the cost is paid (CR 107.3).
  const byX = a.x !== undefined;
  if ((!byX && (!whole(a.n) || a.n < 1)) || !a.cost) return SUSPENDED;
  const key = 'suspend' + (byX ? 'X' : a.n) + JSON.stringify(a.cost);
  let made = known.get(key);
  if (!made) {
    const n = byX ? 'x' as const : a.n as number;
    const text = byX ? 'Suspend X (exile it from your hand with X time counters)' : 'Suspend ' + n + ' (exile it from your hand with ' + n + ' time counter' + (n === 1 ? '' : 's') + ')';
    made = freeze<AbilityIR[]>([
      { kind: 'activated', conf: 'understood', span: dataSpan(text), cost: JSON.parse(JSON.stringify(a.cost)) as typeof a.cost, effect: { steps: [] }, mana: false, timing: 'instant', zone: 'hand', special: { k: 'suspend', n }, ...(byX ? { xMin: 1 } : {}) },
      ...SUSPENDED,
    ]);
    known.set(key, made);
  }
  return made;
}
