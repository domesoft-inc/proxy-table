// Regeneration (CR 701.19): a shield against the next destruction of a permanent this turn.
import { removeFromCombat } from './combat.js';
import { emit } from './events.js';
import type { GameState, ObjId } from './state.js';
import { findObject } from './state.js';

/** Uses up one shield of the permanent, if it has one this turn: tapped, out of combat and healed instead of destroyed (CR 701.19a). */
export function useRegeneration(state: GameState, id: ObjId): boolean {
  const obj = findObject(state, id);
  const shield = obj?.regeneration;
  if (!obj || !shield || shield.turn !== state.turn.number || shield.n < 1) return false;
  if (shield.n === 1) delete obj.regeneration;
  else shield.n -= 1;
  if (!obj.status.tapped) {
    obj.status.tapped = true;
    emit(state, 'public', { k: 'tap', obj: id });
  }
  obj.damage = 0;
  obj.deathtouched = false;
  removeFromCombat(state, id);
  return true;
}
