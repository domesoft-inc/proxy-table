// The bottom of a library, put in a random order (CR 701.20). A file of its own, so that the draw
// replacements (replaceTasks.ts) and the effects can both use it.
import { shuffle } from './rng.js';
import type { GameState, ObjId, Seat } from './state.js';
import { zoneList } from './state.js';

/**
 * Puts the cards just moved to the bottom of a library into a random order there (CR 701.20,
 * "in a random order"): the places they hold are dealt out again with the game's generator. No
 * event says which card went where, so nobody can tell, the seats that saw them move included.
 */
export function randomizeBottom(state: GameState, seat: Seat, ids: readonly ObjId[]): void {
  const library = zoneList(state, 'library', seat);
  const places = ids.map((id) => library.indexOf(id)).filter((i) => i >= 0).sort((a, b) => a - b);
  if (places.length < 2) return;
  const cards = places.map((i) => library[i] as ObjId);
  shuffle(state, cards);
  places.forEach((at, k) => { library[at] = cards[k] as ObjId; });
}
