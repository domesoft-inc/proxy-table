// Prototype (CR 702.160, 719): one more way to cast the card, with the mana cost, power and toughness of
// its inset frame, and the colors of that cost. The spell and the permanent it becomes have those and not
// the ones above, and so has any copy of them (CR 719.2a, 719.3b-d): library.printedValues gives them, so
// everything built on the copiable values follows. Anywhere else it is the card as printed (CR 719.4).
// Whether and when it may be cast is asked of the spell it would be (CR 719.3a).
import type { WayOption } from './castWays.js';
import { castWays } from './castWays.js';
import { clone } from './clone.js';
import type { AbilityIR, CostIR } from './ir.js';
import type { CardLibrary } from './library.js';
import { colorsOfCost, manaValueOf } from './library.js';
import { costText } from './text/explain.js';
import type { CastWay, CopiableValues, Derived, GameObject, GameState, Seat } from './state.js';

/** The way of a spell cast prototyped (StackData.way), and the mark of the permanent it becomes (GameObject.designations). */
export const PROTOTYPE_TAG = 'prototype';
export const PROTOTYPED = 'prototyped';

/** Whether this object is a spell cast prototyped, or the permanent one became. */
export function isPrototyped(obj: GameObject): boolean {
  if (obj.zone === 'stack') return obj.stack?.kind === 'spell' && obj.stack.way?.tag === PROTOTYPE_TAG;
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

export interface PrototypeCost { cost: CostIR; size: string }
export const prototypeCosts = (abilities: readonly AbilityIR[]): PrototypeCost[] =>
  abilities.flatMap((a) => (a.kind === 'keyword' && a.kw === 'prototype' && a.cost ? [{ cost: a.cost, size: a.arg ?? '' }] : []));

/** The ways to cast it prototyped: every permission that would have its mana cost paid, for the cost in the inset frame. spell is asPrototyped of the card. */
export function prototypeWays(state: GameState, lib: CardLibrary, seat: Seat, obj: GameObject, abilities: readonly AbilityIR[], spell: Derived): WayOption[] {
  const costs = prototypeCosts(abilities);
  if (costs.length === 0) return [];
  return castWays(state, lib, seat, obj, spell, abilities, [], false).flatMap((o) => (o.way !== null && o.way.cost !== 'normal' ? [] : costs.map((c) => prototypeWay(o.way, c))));
}

/** Cast prototyped, in place of a way that pays the mana cost; what else belongs to that way stays. */
export function prototypeWay(instead: CastWay | null, { cost, size }: PrototypeCost): WayOption {
  const way: CastWay = { ...(instead ?? {}), cost: 'alt', alt: clone(cost), tag: PROTOTYPE_TAG, label: 'prototyped, for ' + costText(cost) };
  return { way, text: 'Cast it prototyped, as a ' + size + ', for ' + costText(cost) };
}
