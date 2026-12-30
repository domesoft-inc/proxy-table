// "... that ~ didn't attack during your last combat" (CR 508.1b): whom each creature attacked in its
// controller's combat phase now being played, or last played, and in the one before. Kept on the
// player, and only in a game one of whose cards asks: no other game carries it.
import type { CardLibrary } from './library.js';
import type { GameState, ObjId, Seat } from './state.js';
import { playerOf } from './state.js';

const ASKS = new WeakMap<CardLibrary, boolean>();
/** Whether a card of this game asks; the library never changes once a game has begun. */
function asked(lib: CardLibrary): boolean {
  let v = ASKS.get(lib);
  if (v === undefined) ASKS.set(lib, v = JSON.stringify(Object.values(lib.defs).map((d) => d.faces.map((f) => f.abilities))).includes('"unattacked":true'));
  return v;
}

/** A combat phase of the active player begins. */
export function combatBegins(state: GameState, lib: CardLibrary): void {
  if (!asked(lib)) return;
  const p = playerOf(state, state.turn.active);
  p.combatHits = { now: [], before: p.combatHits?.now ?? [] };
}

/** The active player declared id as attacking seat. */
export function attackedPlayer(state: GameState, id: ObjId, seat: Seat): void {
  playerOf(state, state.turn.active).combatHits?.now.push({ id, seat });
}

/** The players the creature attacked during the last combat of seat: the one before, while one of theirs is being played. */
export function hitLastCombat(state: GameState, seat: Seat, id: ObjId | null): Seat[] {
  const hits = playerOf(state, seat).combatHits;
  if (!hits || id === null) return [];
  return (state.turn.active === seat && state.turn.combat !== null ? hits.before : hits.now).filter((h) => h.id === id).map((h) => h.seat);
}
