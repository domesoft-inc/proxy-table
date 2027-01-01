// "~ enters prepared" (CR 723.3a): a permanent with a prepare spell has the designation from the
// moment it is on the battlefield. What the designation lets its controller do is in casting.ts.
import { chars } from './characteristics.js';
import { copiableValuesOf } from './copyValues.js';
import { emit } from './events.js';
import type { CardLibrary } from './library.js';
import type { GameState, ObjId } from './state.js';
import { findObject } from './state.js';

export function preparedAfterEntering(state: GameState, lib: CardLibrary, id: ObjId): void {
  const obj = findObject(state, id);
  if (!obj || obj.zone !== 'battlefield' || !copiableValuesOf(state, lib, obj)?.inset) return;
  const d = chars(state, lib, id);
  if (!d.abilities.some((a) => a.ir.kind === 'replacement' && a.ir.rep.event === 'enter' && a.ir.rep.match.what === 'self' && a.ir.rep.apply.k === 'entersPrepared')) return;
  if ((obj.designations ?? []).includes('prepared')) return;
  obj.designations = [...(obj.designations ?? []), 'prepared'];
  emit(state, 'public', { k: 'note', text: d.name + ' is now prepared.' });
}
