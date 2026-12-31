// The copiable values of an object (CR 707.2): what it is by itself (a card's face, a token's
// definition, what a copy was made as), as changed by the copy effects that apply to it (layer 1,
// CR 613.1a), and by nothing else: no counters, no other effects, no status.
import type { CardLibrary } from './library.js';
import { copiedValues, printedValues } from './library.js';
import type { CopiableValues, GameObject, GameState } from './state.js';

/** True while a copy effect gives the object its copiable values (CR 707.2, 613.1a): what it is by itself is then not what it is. */
export function isCopying(state: GameState, obj: GameObject): boolean {
  return ((obj.kind === 'card' || obj.kind === 'token') && obj.copyOf !== null)
    || state.effects.some((e) => e.layer === '1' && e.modify.k === 'copy' && 'locked' in e.affected && e.affected.locked.includes(obj.id)
      // A card that merged with it on top since is no copy (CR 731.2a).
      && !((obj.nth ?? 0) > (obj.copiedAt?.[e.id] ?? Infinity)));
}

/** null for an object that has none (an ability, an emblem) or whose values the engine does not work out (face down, CR 707.2, 708.2). */
export function copiableValuesOf(state: GameState, lib: CardLibrary, obj: GameObject): CopiableValues | null {
  if (obj.status.faceDown) return null;
  // Being flipped is a status: a copy of a flipped permanent is not flipped (CR 707.2, 110.5).
  if (obj.status.flipped) { const { flipped, ...status } = obj.status; obj = { ...obj, status }; }
  let values = printedValues(state, lib, obj);
  if (values === null) return null;
  // Copy effects in timestamp order: the last one is what it is a copy of now (CR 613.7).
  const copies = state.effects
    .filter((e) => e.layer === '1' && e.modify.k === 'copy' && 'locked' in e.affected && e.affected.locked.includes(obj.id))
    .sort((a, b) => a.timestamp - b.timestamp);
  for (const e of copies) if (e.modify.k === 'copy') values = copiedValues(state, lib, obj, e.id, e.modify.values);
  return values;
}
