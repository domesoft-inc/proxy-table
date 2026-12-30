// Phasing (CR 702.26): a phased-out permanent is treated as though it does not exist, without changing
// zones for the rules. Here it waits in a zone of its own, so that nothing that reads the battlefield
// finds it, and no event of leaving or entering is made.
import { controllerOf } from './characteristics.js';
import { removeFromCombat } from './combat.js';
import type { CardLibrary } from './library.js';
import { emit } from './events.js';
import { getObject, type GameState, type ObjId, type Seat } from './state.js';

/** Phases out these permanents, and whatever is attached to them along with them (CR 702.26g). */
export function phaseOut(state: GameState, lib: CardLibrary, ids: readonly ObjId[]): ObjId[] {
  const out = new Set(ids.filter((id) => state.zones.battlefield.includes(id)));
  for (let grew = true; grew;) {
    grew = false;
    for (const id of state.zones.battlefield) {
      const on = getObject(state, id).attachedTo;
      if (!out.has(id) && on && 'obj' in on && out.has(on.obj)) { out.add(id); grew = true; }
    }
  }
  if (out.size === 0) return [];
  // CR 702.26b: it is removed from combat. Those attached keep their controller's untap step to come back in.
  for (const id of out) {
    removeFromCombat(state, id);
    const obj = getObject(state, id);
    let host = obj;
    const seen = new Set([id]);   // a table fix can tie attachments into a loop
    for (let on = host.attachedTo; on && 'obj' in on && out.has(on.obj) && !seen.has(on.obj); on = host.attachedTo) { seen.add(on.obj); host = getObject(state, on.obj); }
    obj.phasedBy = controllerOf(state, lib, host);
  }
  state.zones.battlefield = state.zones.battlefield.filter((id) => !out.has(id));
  for (const id of out) {
    getObject(state, id).zone = 'phased';
    state.zones.phased.push(id);
    emit(state, 'public', { k: 'phased', obj: id, out: true });
  }
  return [...out];
}

/** Those that a permanent held phased out come back as it leaves (CR 610.3); tapped where it says so. */
export function phaseBack(state: GameState, held: readonly { id: ObjId; tapped?: true }[]): void {
  const back = held.filter((h) => state.zones.phased.includes(h.id));
  state.zones.phased = state.zones.phased.filter((id) => !back.some((h) => h.id === id));
  for (const { id, tapped } of back) {
    const obj = getObject(state, id);
    obj.zone = 'battlefield';
    if (tapped) obj.status.tapped = true;
    state.zones.battlefield.push(id);
    emit(state, 'public', { k: 'phased', obj: id, out: false });
  }
}

/** CR 502.1: what a player's phased-out permanents do before that player untaps. */
export function phaseIn(state: GameState, seat: Seat): void {
  const back = state.zones.phased.filter((id) => getObject(state, id).phasedBy === seat);
  if (back.length === 0) return;
  state.zones.phased = state.zones.phased.filter((id) => !back.includes(id));
  for (const id of back) {
    const obj = getObject(state, id);
    obj.zone = 'battlefield';
    delete obj.phasedBy;
    state.zones.battlefield.push(id);
    emit(state, 'public', { k: 'phased', obj: id, out: false });
  }
}
