// Mana spent on a spell or an ability (CR 106.4, 601.2h, 602.2b), for "the amount of mana spent to
// cast it" and "if you spent mana from a Treasure to activate this ability".
//
// A stack object keeps its payment (StackData.paid). A permanent keeps the mana its spell was cast
// with (GameObject.castMana) only when one of its own abilities asks about it, so that nothing
// else carries the list around; a permanent that was put onto the battlefield without being cast
// had no mana spent on it.
import { chars } from './characteristics.js';
import { clone } from './clone.js';
import type { ObjectFilter } from './ir.js';
import { matchBody } from './layers.js';
import { libraryFacts, type CardLibrary } from './library.js';
import type { Derived, GameObject, GameState, ManaUnit, ObjId, StackData } from './state.js';
import { findObject } from './state.js';

/** Whether an object's own text asks about the mana spent to cast it. */
function asksAboutCastMana(d: Derived): boolean {
  return d.abilities.some((a) => JSON.stringify(a.ir).includes('"of":"source"'));
}

/**
 * Called as a spell becomes a permanent (CR 608.3): the permanent remembers the mana its spell
 * was paid with, when its own text speaks of it.
 */
export function rememberCastMana(state: GameState, lib: CardLibrary, spell: StackData | null, permanent: ObjId | null): void {
  if (!spell || spell.kind !== 'spell' || permanent === null || spell.paid.mana.length === 0) return;
  const obj = findObject(state, permanent);
  if (!obj || obj.zone !== 'battlefield' || (!asksAboutCastMana(chars(state, lib, permanent)) && !libraryFacts(lib).unpaid)) return;
  obj.castMana = clone(spell.paid.mana);
}

/**
 * The mana a resolving spell or ability speaks of. 'this': what it was itself paid with. 'source':
 * what the spell was cast with, for a spell itself or for the permanent an ability comes from;
 * null when the permanent is gone and nobody can say any more.
 */
export function manaSpent(state: GameState, obj: GameObject, of: 'this' | 'source' | 'spell'): ManaUnit[] | null {
  const st = obj.stack;
  if (!st) return null;
  if (of === 'spell') { const it = st.bindings.it; return (it && 'obj' in it ? findObject(state, it.obj)?.stack?.paid.mana : undefined) ?? null; }
  if (of === 'this' || st.kind === 'spell') return st.paid.mana;
  const source = st.source === null ? undefined : findObject(state, st.source);
  if (!source) return null;
  return source.castMana ?? [];
}

/** The permanent that produced a unit of mana, as it is or as it last was (CR 608.2h); null when it is not known. */
function producerOf(state: GameState, lib: CardLibrary, unit: ManaUnit): Derived | null {
  if (unit.source === null) return null;
  if (findObject(state, unit.source)) return chars(state, lib, unit.source);
  for (let i = state.events.length - 1; i >= 0; i--) {
    const b = state.events[i]?.e;
    if (b && b.k === 'zone' && b.old === unit.source) return b.lki;
  }
  return null;
}

/** How much of the mana came from a permanent that fits; null when the source of some is no longer known. */
export function countFrom(state: GameState, lib: CardLibrary, units: readonly ManaUnit[], filter: ObjectFilter, controller: number): number | null {
  const each = units.map((u) => (u.source === null ? false : spentFrom(state, lib, [u], filter, controller)));
  return each.includes(null) ? null : each.filter((x) => x === true).length;
}

/**
 * Whether any of the mana came from a permanent that fits ("mana from a Treasure"). null when a
 * unit's source is no longer known and none of the known ones fits.
 */
export function spentFrom(state: GameState, lib: CardLibrary, units: readonly ManaUnit[], filter: ObjectFilter, controller: number): boolean | null {
  let unknown = false;
  const { zone: _z, controller: _c, ...f } = filter;
  const ofTreasure = JSON.stringify(f) === '{"subtypes":["Treasure"]}';
  for (const u of units) {
    // That a Treasure made it is remembered with the mana, also where its source is known no more.
    if (ofTreasure && u.treasure) return true;
    const d = producerOf(state, lib, u);
    if (d === null) { if (u.source !== null) unknown = true; continue; }
    if (matchBody(state, f, d, controller, null)) return true;
  }
  return unknown ? null : false;
}
