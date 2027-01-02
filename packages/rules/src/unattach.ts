// One Equipment, Aura or Fortification coming off what it is attached to (CR 701.3d): by an effect, or as a cost.
import { emit } from './events.js';
import type { CardLibrary } from './library.js';
import { heldOn } from './playerRules.js';
import type { GameObject, GameState, ObjId } from './state.js';
import { findObject } from './state.js';

/** Whether it is attached to a permanent and nothing keeps it there. */
export function canUnattach(state: GameState, lib: CardLibrary, id: ObjId | null): boolean {
  const obj = id === null ? undefined : findObject(state, id);
  return obj?.zone === 'battlefield' && obj.attachedTo !== null && 'obj' in obj.attachedTo && !heldOn(state, lib, obj);
}
export function unattach(state: GameState, obj: GameObject): void {
  const on = obj.attachedTo;
  if (!on || !('obj' in on)) return;
  obj.attachedTo = null;
  emit(state, 'public', { k: 'attach', obj: obj.id, to: null, from: on.obj });
}
