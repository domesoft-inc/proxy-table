// Emblems (CR 114): an object in the command zone that has abilities and nothing else. It is no
// card and no permanent (114.5), has no types, name or colours (114.3), is owned and controlled by
// the player who got it (114.2), and nothing in the game removes it. Its abilities work from the
// command zone (114.4): statics.ts and rules.ts read its static abilities with those of
// permanents, triggers.ts its triggered ones. The abilities are kept as the object's copiable
// values, so characteristics.chars() reads an emblem like anything else.
import { ownWords } from './ownWords.js';
import { chars } from './characteristics.js';
import { clone } from './clone.js';
import { emit } from './events.js';
import type { GameEvent } from './events.js';
import type { AbilityIR } from './ir.js';
import type { CardLibrary } from './library.js';
import { newObjId } from './rng.js';
import type { Derived, GameObject, GameState, ObjId, Seat } from './state.js';
import { makeObject, objectsIn, stamp } from './state.js';

/** What an emblem is called where something must be said; it has no name by the rules (CR 114.3). */
export const EMBLEM_NAME = 'Emblem';

/** The emblems in the command zone, oldest first; of one player when seat is given. */
export function emblemsOf(state: GameState, seat?: Seat): GameObject[] {
  if (state.zones.command.length === 0) return [];
  return objectsIn(state, 'command').filter((o) => o.kind === 'emblem' && (seat === undefined || o.owner === seat));
}

/** The ids of every emblem (statics.ts adds them to the sources of static abilities). */
export function emblemIds(state: GameState): ObjId[] {
  return emblemsOf(state).map((o) => o.id);
}

/** Every emblem with its abilities worked out (rules.ts, stateTriggers.ts). */
export function emblemChars(state: GameState, lib: CardLibrary): Derived[] {
  return emblemsOf(state).map((o) => chars(state, lib, o.id));
}

/** The words of an emblem's abilities, for the view. */
export function emblemText(obj: GameObject): string[] {
  return (obj.copyOf?.abilities ?? []).map((a) => ownWords(a.span.text, { kind: 'emblem', types: [] }));
}

/** CR 114.1, 114.2: the player puts an emblem with these abilities into the command zone. */
export function createEmblem(state: GameState, seat: Seat, abilities: readonly AbilityIR[]): ObjId {
  const obj = makeObject({ id: newObjId(state), kind: 'emblem', owner: seat, controller: seat, zone: 'command', timestamp: stamp(state), controlSinceTurn: state.turn.number });
  obj.copyOf = {
    name: EMBLEM_NAME, manaCost: [], colors: [], supertypes: [], types: [], subtypes: [], power: null, toughness: null, loyalty: null,
    abilities: clone(abilities) as AbilityIR[],
  };
  obj.revealedTo = 'all';
  state.objects[obj.id] = obj;
  state.zones.command.push(obj.id);
  emit(state, 'public', { k: 'created', obj: obj.id, zone: 'command', controller: seat });
  return obj.id;
}

/** A fix takes an emblem away: it stops existing. Returns false when the id names none. */
export function removeEmblem(state: GameState, id: ObjId): boolean {
  const obj = state.objects[id];
  if (!obj || obj.kind !== 'emblem') return false;
  state.zones.command = state.zones.command.filter((x) => x !== id);
  delete state.objects[id];
  stamp(state);
  emit(state, 'public', { k: 'note', text: 'An emblem of Seat ' + (obj.owner + 1) + ' is removed.' });
  return true;
}

/**
 * The emblems as sources that may have seen a batch of events (triggers.ts candidates): entered is
 * the event that made the emblem in this batch, or -1 for one that was there before.
 */
export function emblemCandidates(state: GameState, lib: CardLibrary, events: readonly GameEvent[]): { d: Derived; entered: number; left: null }[] {
  const emblems = emblemsOf(state);
  if (emblems.length === 0) return [];
  const made = new Map<ObjId, number>();
  for (const e of events) if (e.e.k === 'created' && e.e.zone === 'command') made.set(e.e.obj, e.seq);
  return emblems.map((o) => ({ d: chars(state, lib, o.id), entered: made.get(o.id) ?? -1, left: null }));
}
