// Ids for new objects: never one that anything on the table still speaks of.
import { newId } from './rng.js';
import type { GameState, ObjId } from './state.js';

/**
 * Ids still known to anyone: the live objects and the ids the event ring remembers. A new id
 * avoids all of them, so an id seen once never comes back for another object (a card leaving a
 * hidden zone and one entering it can never be confused, CR 400.7).
 */
export function idTaken(state: GameState): (id: string) => boolean {
  let recent: Set<string> | null = null;
  return (id) => {
    if (Object.hasOwn(state.objects, id)) return true;
    if (recent === null) {
      recent = new Set<string>();
      for (const ev of state.events) {
        const e = ev.e;
        if (e.k === 'zone') {
          recent.add(e.old);
          if (e.new !== null) recent.add(e.new);
        } else if ('obj' in e && typeof e.obj === 'string') recent.add(e.obj);
      }
    }
    return recent.has(id);
  };
}

export function freshId(state: GameState, taken: (id: string) => boolean = idTaken(state)): ObjId {
  return newId(state, 'o', taken);
}
