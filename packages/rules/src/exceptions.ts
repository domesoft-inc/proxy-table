// The exceptions of a copy effect (CR 707.9). In a file of its own: library.ts applies them again
// to a copied Room, and copies.ts depends on far more than that.
import { clone } from './clone.js';
import type { AbilityIR } from './ir.js';
import { OTHER_SUBTYPES, subtypeStays } from './ir.js';
import type { CopiableValues, Modification } from './state.js';

/** A static ability that defines its own object's power and toughness (CR 604.3), which a copy given other numbers does not get (CR 707.9d). */
const definesPT = (a: AbilityIR): boolean =>
  a.kind === 'static' && a.mods.some((m) => !('rule' in m) && m.layer === '7a' && m.modify.k === 'setPT' && 't' in m.affected && m.affected.t === 'self');

/**
 * Copiable values with the exceptions of a copy effect applied in order (CR 707.9a-b): the result
 * is what the copy is. null when an exception is one this cannot apply without working something
 * out (an amount that is not a plain number): the caller leaves the copy to the players.
 */
export function withExceptions(values: CopiableValues, mods: readonly Modification[]): CopiableValues | null {
  const v = clone(values) as CopiableValues;
  const lower = (s: string): string => s.toLowerCase();
  const add = <T extends string>(list: T[], more: readonly T[], eq: (a: string) => string = (a) => a): T[] => [...list, ...more.filter((m) => !list.some((x) => eq(x) === eq(m)))];
  for (const m of mods) {
    switch (m.k) {
      case 'removeTypes':
        v.supertypes = v.supertypes.filter((s) => !m.supertypes.includes(s));
        v.types = v.types.filter((s) => !m.types.includes(s));
        v.subtypes = v.subtypes.filter((s) => !m.subtypes.map(lower).includes(lower(s)));
        break;
      case 'addTypes':
        v.supertypes = add(v.supertypes, m.supertypes);
        v.types = add(v.types, m.types);
        v.subtypes = add(v.subtypes, m.subtypes, lower);
        break;
      case 'setTypes':
        if (m.supertypes !== null) v.supertypes = [...m.supertypes];
        if (m.types !== null) v.types = [...m.types];
        // CR 205.1a: a creature type takes the place of the creature types only.
        if (m.subtypes !== null) v.subtypes = m.creatureTypes ? [...v.subtypes.filter((s) => OTHER_SUBTYPES.has(s.toLowerCase())), ...m.subtypes] : [...m.subtypes];
        else if (m.types !== null) v.subtypes = v.subtypes.filter((s) => subtypeStays(s.toLowerCase(), v.types));
        break;
      case 'setPT':
        if ((m.power !== null && typeof m.power !== 'number') || (m.toughness !== null && typeof m.toughness !== 'number')) return null;
        if (m.power !== null) v.power = { n: m.power, star: false };
        if (m.toughness !== null) v.toughness = { n: m.toughness, star: false };
        v.abilities = v.abilities.filter((a) => !definesPT(a));
        break;
      case 'setColors': v.colors = [...m.colors]; break;
      case 'noManaCost': v.manaCost = []; delete v.zeroCost; break;
      case 'addColors': v.colors = add(v.colors, m.colors); break;
      case 'addAbilities': if (m.ifType && !v.types.includes(m.ifType)) break; if (m.unlessHas && v.abilities.some((a) => a.kind === 'keyword' && a.kw === m.unlessHas)) break; v.abilities = [...v.abilities, ...(clone(m.abilities) as AbilityIR[])]; break;
      default: return null;
    }
  }
  // A Room's doors are read again when they open: what was excepted is kept to be applied then (CR 707.9).
  // So is what was excepted of a flip card, for when it flips (CR 710.2).
  if ((v.room !== undefined || v.lower) && mods.length > 0) v.except = [...(v.except ?? []), ...(clone(mods) as Modification[])];
  return v;
}
