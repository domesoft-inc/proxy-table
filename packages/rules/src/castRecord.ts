// "When ~ enters, if you cast it, ..." (CR 603.4, 601.2): whether a permanent was cast, and by whom.
// Nothing is kept on the permanent: the events say it. It came from the stack by resolving, and the
// spell it was had been cast (a copy of a spell is not cast, CR 707.10) by that player.
import type { GameState, ObjId, Seat, ZoneName } from './state.js';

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

/** The zone this permanent entered from (CR 400.7), the stack for a spell that resolved; null for a token, or when the events that would say are no longer kept. */
export function enteredFrom(state: GameState, id: ObjId): ZoneName | null {
  for (let i = state.events.length - 1; i >= 0; i--) {
    const b = state.events[i]?.e;
    if (b?.k === 'zone' && b.new === id && b.to === 'battlefield') return b.from;
  }
  return null;
}

/** The zone the spell this permanent was had been cast from (CR 601.2a); null when it was not cast, or the events that would say are no longer kept. */
export function castFromZone(state: GameState, id: ObjId): ZoneName | null {
  if (typeof castBy(state, id) !== 'number') return null;
  let spell: ObjId | null = null;
  for (let i = state.events.length - 1; i >= 0; i--) {
    const b = state.events[i]?.e;
    if (b?.k !== 'zone') continue;
    if (spell === null) { if (b.new === id) spell = b.old; } else if (b.new === spell) return b.from;
  }
  return null;
}
