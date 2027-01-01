// Prototype (CR 702.160, 719): one more way to cast the card (castPrototyped.ts), with the mana cost, power and toughness of
// its inset frame, and the colors of that cost. The spell and the permanent it becomes have those and not
// the ones above, and so has any copy of them (CR 719.2a, 719.3b-d): library.printedValues gives them, so
// everything built on the copiable values follows. Anywhere else it is the card as printed (CR 719.4).
// Whether and when it may be cast is asked of the spell it would be (CR 719.3a).
import { clone } from './clone.js';
import type { AbilityIR } from './ir.js';
import { colorsOfCost, manaValueOf } from './library.js';
import type { CastWay, CopiableValues, Derived, GameObject } from './state.js';

/** The way of a spell cast prototyped (StackData.way), and the mark of the permanent it becomes (GameObject.designations). */
export const PROTOTYPE_TAG = 'prototype';
export const PROTOTYPED = 'prototyped';

/** Whether this way casts the card prototyped (CR 719.3). */
export const byPrototype = (way: CastWay | null | undefined): boolean => way?.tag === PROTOTYPE_TAG || way?.prototyped === true;

/** Whether this object is a spell cast prototyped, or the permanent one became. */
export function isPrototyped(obj: GameObject): boolean {
  if (obj.zone === 'stack') return obj.stack?.kind === 'spell' && byPrototype(obj.stack.way);
  return (obj.zone === 'battlefield' || obj.zone === 'phased') && (obj.designations ?? []).includes(PROTOTYPED);
}

type Inset = Pick<CopiableValues, 'manaCost' | 'colors'> & { power: number; toughness: number };
/** What the inset frame says, or null for a card without one. */
function insetOf(abilities: readonly AbilityIR[]): Inset | null {
  for (const a of abilities) {
    if (a.kind !== 'keyword' || a.kw !== 'prototype' || !a.cost?.mana) continue;
    const [power, toughness] = (a.arg ?? '').split('/').map(Number);
    if (power === undefined || toughness === undefined || Number.isNaN(power + toughness)) continue;
    return { manaCost: a.cost.mana, colors: colorsOfCost(a.cost.mana), power, toughness };
  }
  return null;
}

/** The copiable values of the card as the prototyped object it is (CR 719.2a). */
export function prototypeValues(values: CopiableValues): CopiableValues {
  const inset = insetOf(values.abilities);
  return inset ? { ...values, ...inset, power: { n: inset.power, star: false }, toughness: { n: inset.toughness, star: false } } : values;
}

/** The card as the prototyped spell it would be. */
export function asPrototyped(d: Derived): Derived {
  const inset = insetOf(d.abilities.map((a) => a.ir));
  if (!inset) return d;
  return { ...clone(d), ...clone(inset), manaValue: manaValueOf(inset.manaCost), basePower: inset.power, baseToughness: inset.toughness };
}
