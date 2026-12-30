// "When ~ enters, if you cast it, ..." (CR 603.4, 601.2): whether a permanent was cast, and by whom.
// Nothing is kept on the permanent: the events say it. It came from the stack by resolving, and the
// spell it was had been cast (a copy of a spell is not cast, CR 707.10) by that player.
import type { GameState, ObjId, Seat } from './state.js';

/**
 * The player who cast the spell this permanent was; false when it was not cast (put onto the
 * battlefield, or a copy); null when the events that would say are no longer kept.
 */
export function castBy(state: GameState, id: ObjId): Seat | false | null {
  let spell: ObjId | null = null;
  for (let i = state.events.length - 1; i >= 0; i--) {
    const b = state.events[i]?.e;
    if (!b) continue;
    if (spell === null) {
      if (b.k === 'created' && b.obj === id) return false;
      // A spell asking about itself as it resolves (rebound).
      if (b.k === 'cast' && b.obj === id) return b.controller;
      if (b.k !== 'zone' || b.new !== id || b.to !== 'battlefield') continue;
      if (b.from !== 'stack' || b.cause !== 'resolve') return false;
      spell = b.old;
    } else {
      if (b.k === 'cast' && b.obj === spell) return b.controller;
      if (b.k === 'created' && b.obj === spell) return false;
      // Put onto the stack without being cast.
      if (b.k === 'zone' && b.new === spell) return false;
    }
  }
  return null;
}

/** Whether the spell that became this permanent was put on the stack from a hand (CR 601.2a); ask only where castBy names a player. */
export function castFromHand(state: GameState, id: ObjId): boolean {
  let spell: ObjId | null = null;
  for (let i = state.events.length - 1; i >= 0; i--) {
    const b = state.events[i]?.e;
    if (b?.k !== 'zone') continue;
    if (spell === null) { if (b.new === id && b.to === 'stack') return b.from === 'hand'; if (b.new === id && b.to === 'battlefield') spell = b.old; }
    else if (b.new === spell) return b.from === 'hand';
  }
  return false;
}

/** The X announced for the spell this permanent was (CR 107.3m); null when it was not cast with one, or the events no longer say. */
export function castX(state: GameState, id: ObjId): number | null {
  let spell: ObjId | null = null;
  for (let i = state.events.length - 1; i >= 0; i--) {
    const b = state.events[i]?.e;
    if (!b) continue;
    if (spell === null) {
      if (b.k !== 'zone' || b.new !== id || b.to !== 'battlefield') continue;
      if (b.from !== 'stack') return null;
      spell = b.old;
    } else if (b.k === 'cast' && b.obj === spell) return b.x ?? null;
  }
  return null;
}
