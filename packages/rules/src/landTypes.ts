// "Up to two basic land cards that share a land type" (CR 205.3i): which cards have one of the land
// types in common. Asked by the search itself (effects/cards.ts) and of the player's answer (answers.ts).
import { chars } from './characteristics.js';
import { LAND_SUBTYPES } from './ir.js';
import type { CardLibrary } from './library.js';
import type { GameState, ObjId } from './state.js';

/** Of these cards the most that have one land type in common (CR 205.3i): all of them when they do. */
export function withSharedType(state: GameState, lib: CardLibrary, ids: readonly ObjId[]): ObjId[] {
  const typesOf = (id: ObjId): string[] => chars(state, lib, id).subtypes.map((s) => s.toLowerCase()).filter((s) => LAND_SUBTYPES.has(s));
  let best: ObjId[] = ids.slice(0, 1);
  for (const type of new Set(ids.flatMap(typesOf))) {
    const those = ids.filter((id) => typesOf(id).includes(type));
    if (those.length > best.length) best = those;
  }
  return best;
}
