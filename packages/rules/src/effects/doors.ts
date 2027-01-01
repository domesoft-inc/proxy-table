// Doors of Rooms unlocked, or locked, by an effect rather than by paying for them (CR 709.5).
import { makePrompt } from '../agenda.js';
import type { StepIR } from '../ir.js';
import { chars } from '../characteristics.js';
import { getDef, isRoom } from '../library.js';
import type { Answer } from '../prompts.js';
import type { ObjId } from '../state.js';
import { cardOf, findObject, objectsIn } from '../state.js';
import { emit } from '../events.js';
import type { Out, Run } from './context.js';
import { askFor, objectsOf } from './context.js';

/** "Unlock a locked door of a Room you control", "lock or unlock a door of target Room you control". */
export function unlock(run: Run, step: Extract<StepIR, { op: 'unlock' }>, answers: Answer[] | null): Out {
  const { state, lib } = run;
  const rooms: ObjId[] = (step.of ? objectsOf(run, step.of) : objectsIn(state, 'battlefield').map((o) => o.id)).filter((id) => {
    const o = findObject(state, id);
    const card = o && cardOf(state, o);
    return o?.zone === 'battlefield' && !o.status.faceDown && card !== undefined && card !== null && isRoom(getDef(lib, card.def)) && (step.of !== undefined || chars(state, lib, id).controller === run.you);
  });
  const ways = rooms.flatMap((id) => {
    const o = findObject(state, id);
    const card = o && cardOf(state, o);
    if (!o || !card) return [];
    return ([0, 1] as const).flatMap((door) => {
      const open = (o.unlocked ?? []).includes(door);
      const name = getDef(lib, card.def).faces[door]?.name ?? '';
      return open && !step.lock ? [] : [{ id, door, open, label: (open ? 'lock ' : 'unlock ') + name }];
    });
  }).sort((a, b) => Number(a.open) - Number(b.open));
  // (Two Rooms of one name: told apart by a number.)
  const options = ways.map((w, i) => { const before = ways.slice(0, i).filter((x) => x.label === w.label).length; return w.label + (before > 0 ? ' (' + (before + 1) + ')' : ''); });
  if (ways.length === 0) return 'next';
  if (ways.length > 1 && !answers) {
    return askFor(run, makePrompt(state, {
      seat: run.you, for: run.obj.id, title: 'choosing a door',
      body: { k: 'chooseType', options, free: false, text: step.lock ? 'Choose the door to lock or unlock.' : 'Choose the door to unlock.' }, default: { k: 'chooseType', type: options[0] as string },
    }));
  }
  const a = answers?.[0];
  const way = ways[a?.k === 'chooseType' ? Math.max(0, options.indexOf(a.type)) : 0];
  const room = way && findObject(state, way.id);
  if (!way || !room) return 'next';
  if (way.open) { room.unlocked = (room.unlocked ?? []).filter((d) => d !== way.door); return 'next'; }
  room.unlocked = [...(room.unlocked ?? []), way.door];
  emit(state, 'public', { k: 'unlocked', obj: room.id, door: way.door, ...(room.unlocked.length > 1 ? { full: true as const } : {}) });
  return 'next';
}
