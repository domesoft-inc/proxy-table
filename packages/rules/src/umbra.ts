// Umbra armor (CR 702.89): if the permanent an Aura with it enchants would be destroyed, instead all
// damage marked on it is removed and that Aura is destroyed. Asked wherever something is destroyed: by
// an effect (effects/zones.ts) and by damage (sba.ts), after regeneration and shield counters, which
// cost the permanent less. Of several such Auras the one there longest goes; the table corrects that
// with a fix where its controller would have picked another (CR 616.1).
import { chars } from './characteristics.js';
import type { CardLibrary } from './library.js';
import { useRegeneration, useShieldCounter } from './replace.js';
import type { GameState, ObjId } from './state.js';
import { findObject, hasKeyword } from './state.js';

/** The Auras with umbra armor on a permanent, the one there longest first. */
const armorOf = (state: GameState, lib: CardLibrary, id: ObjId): ObjId[] => state.zones.battlefield
  .filter((x) => { const on = findObject(state, x)?.attachedTo; return on !== null && on !== undefined && 'obj' in on && on.obj === id && hasKeyword(chars(state, lib, x), 'umbraArmor'); })
  .sort((a, b) => (findObject(state, a)?.timestamp ?? 0) - (findObject(state, b)?.timestamp ?? 0));

/**
 * Of permanents that would be destroyed at one moment, what is destroyed: the Aura in place of the
 * permanent it guards. An Aura something else keeps from being destroyed guards all the same, and stays.
 */
export function withArmor(state: GameState, lib: CardLibrary, ids: readonly ObjId[], noRegenerate = false): ObjId[] {
  const out: ObjId[] = [];
  for (const id of ids) {
    const armor = armorOf(state, lib, id)[0];
    const obj = findObject(state, id);
    if (armor === undefined || !obj) { if (!out.includes(id)) out.push(id); continue; }
    obj.damage = 0;
    obj.deathtouched = false;
    // The Aura is destroyed by the replaced event, unless it goes with the rest anyway (CR 614.6).
    if (ids.includes(armor) || out.includes(armor)) continue;
    if (hasKeyword(chars(state, lib, armor), 'indestructible') || (!noRegenerate && useRegeneration(state, armor)) || useShieldCounter(state, armor)) continue;
    out.push(armor);
  }
  return out;
}
