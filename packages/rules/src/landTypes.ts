// "Up to two basic land cards that share a land type" (CR 205.3i): which cards have one of the land
// types in common. Asked by the search itself (effects/cards.ts) and of the player's answer (answers.ts).
import { chars } from './characteristics.js';
import { creatureTypesOf, everyCreatureType } from './creatureTypes.js';
import type { Alike } from './ir.js';
import { LAND_SUBTYPES } from './ir.js';
import type { CardLibrary } from './library.js';
import type { Derived, GameState, ObjId } from './state.js';

/** Every creature type at once (CR 702.73a): it goes together with whatever has any. */
const EVERY = '*';
/** Of these cards the most that have one land type in common (CR 205.3i): all of them when they do. */
const COMMON: Record<Alike, (d: Derived) => readonly string[]> = { cardType: (d) => d.types, creatureType: (d) => (everyCreatureType(d) ? [EVERY] : creatureTypesOf(d).map((s) => s.toLowerCase())), color: (d) => d.colors, name: (d) => (d.name === '' ? [] : [d.name]), names: (d) => (d.name === '' ? [] : [d.name]), yard: (d) => (d.zone === 'graveyard' ? ['of ' + d.owner] : []) };
/** Whether all of these go together as a cost asks (ir.ts Alike), as they are now. What has no name shares none and is not told apart by it (CR 201.2b, 708.2). */
export function goTogether(state: GameState, lib: CardLibrary, ids: readonly ObjId[], alike: Alike): boolean {
  const all = ids.map((id) => COMMON[alike](chars(state, lib, id)));
  if (alike === 'names') return all.every((x) => x.length > 0) && new Set(all.flat()).size === ids.length;
  const named = all.filter((x) => !x.includes(EVERY));
  if (named.length < all.length) return named.length === 0 || (named[0] as readonly string[]).some((x) => named.every((y) => y.includes(x)));
  return all.length === 0 || (all[0] as readonly string[]).some((x) => all.every((y) => y.includes(x)));
}
/** Of these, each that n of them go together with, and the first such n. */
export function alikeOnes(state: GameState, lib: CardLibrary, from: readonly ObjId[], n: number, alike: Alike): { able: ObjId[]; first: ObjId[] } {
  const groups = new Map<string, ObjId[]>();
  for (const id of from) for (const x of COMMON[alike](chars(state, lib, id))) groups.set(x, [...(groups.get(x) ?? []), id]);
  const wild = groups.get(EVERY) ?? [];
  if (wild.length > 0 && groups.size > 1) { groups.delete(EVERY); for (const [x, g] of groups) groups.set(x, [...g, ...wild]); }
  if (alike === 'names') return groups.size < n ? { able: [], first: [] } : { able: [...groups.values()].flat(), first: [...groups.values()].slice(0, n).map((g) => g[0] as ObjId) };
  const enough = [...groups.values()].filter((g) => g.length >= n);
  return { able: from.filter((id) => enough.some((g) => g.includes(id))), first: (enough[0] ?? []).slice(0, n) };
}

/** What is said when they do not. */
export const UNLIKE: Record<Alike, string> = {
  creatureType: 'Those have no creature type in common: choose creatures that share one.',
  cardType: 'Those have no card type in common: choose cards that share one.', color: 'Those have no color in common: choose cards that share one.',
  name: 'Those have different names: choose cards with the same name.', names: 'Two of those have the same name: choose cards that each have a different name.',
  yard: 'Those are not all in one graveyard: choose cards of a single graveyard.',
};
/** What a question adds about it. */
export const TOGETHER: Record<Alike, string> = { cardType: ' They share a card type.', creatureType: ' They share a creature type.', color: ' They share a color.', name: ' They have the same name.', names: ' Each has a different name.', yard: ' They come from a single graveyard.' };

export function withSharedType(state: GameState, lib: CardLibrary, ids: readonly ObjId[]): ObjId[] {
  const typesOf = (id: ObjId): string[] => chars(state, lib, id).subtypes.map((s) => s.toLowerCase()).filter((s) => LAND_SUBTYPES.has(s));
  let best: ObjId[] = ids.slice(0, 1);
  for (const type of new Set(ids.flatMap(typesOf))) {
    const those = ids.filter((id) => typesOf(id).includes(type));
    if (those.length > best.length) best = those;
  }
  return best;
}
