// The ways to cast a card prototyped (CR 702.160a, 719.3); what it is then, prototype.ts says.
import type { WayOption } from './castWays.js';
import { castWays } from './castWays.js';
import { clone } from './clone.js';
import type { AbilityIR, CostIR } from './ir.js';
import type { CardLibrary } from './library.js';
import { PROTOTYPE_TAG } from './prototype.js';
import { costText } from './text/explain.js';
import type { CastWay, Derived, GameObject, GameState, Seat } from './state.js';

export interface PrototypeCost { cost: CostIR; size: string }
export const prototypeCosts = (abilities: readonly AbilityIR[]): PrototypeCost[] =>
  abilities.flatMap((a) => (a.kind === 'keyword' && a.kw === 'prototype' && a.cost ? [{ cost: a.cost, size: a.arg ?? '' }] : []));

/** The ways to cast it prototyped: every permission that would have its mana cost paid, for the cost in the inset frame. spell is asPrototyped of the card. */
export function prototypeWays(state: GameState, lib: CardLibrary, seat: Seat, obj: GameObject, abilities: readonly AbilityIR[], spell: Derived): WayOption[] {
  const costs = prototypeCosts(abilities);
  if (costs.length === 0) return [];
  return castWays(state, lib, seat, obj, spell, abilities, [], false).flatMap((o) => (
    // For nothing or for another cost, prototyped all the same: that is no alternative cost itself (CR 118.9, 719.3).
    o.way !== null && o.way.cost !== 'normal' ? costs.map((c) => alsoPrototype(o.way as CastWay, c)) : costs.map((c) => prototypeWay(o.way, c))));
}

/** Cast prototyped, in place of a way that pays the mana cost; what else belongs to that way stays. */
export function prototypeWay(instead: CastWay | null, { cost, size }: PrototypeCost): WayOption {
  const way: CastWay = { ...(instead ?? {}), cost: 'alt', alt: clone(cost), tag: PROTOTYPE_TAG, label: 'prototyped, for ' + costText(cost) };
  return { way, text: 'Cast it prototyped, as a ' + size + ', for ' + costText(cost) };
}

/** Cast prototyped by a way that does not pay the mana cost at all: only what the spell is differs (CR 719.3b). */
export const alsoPrototype = (by: CastWay, { size }: PrototypeCost): WayOption =>
  ({ way: { ...clone(by), prototyped: true, label: by.label === '' ? 'prototyped' : 'prototyped, ' + by.label }, text: 'Cast it prototyped, as a ' + size + (by.label === '' ? '' : ', ' + by.label) });
