// Cards put on top or on the bottom of a library together: in a random order (CR 701.20), or in the order their
// owner chose, which nobody else is told (CR 401.4). A file of its own, so that the draw
// replacements (replaceTasks.ts) and the effects can both use it.
import { shuffle } from './rng.js';
import type { CardKey, GameState, ObjId, Seat, Task } from './state.js';
import { zoneList } from './state.js';

/** The cards just put into a library together, in the order chosen (the first is nearest the top): their places are dealt out again, and no event tells the order (CR 401.4). */
export function arrange(state: GameState, seat: Seat, ids: readonly ObjId[]): void {
  const library = zoneList(state, 'library', seat);
  const there = ids.filter((id) => library.includes(id));
  const places = there.map((id) => library.indexOf(id)).sort((a, b) => b - a);
  places.forEach((at, k) => { library[at] = there[k] as ObjId; });
}

/** The same by their cards, the first of them nearest the top, in the library of each owner. */
export function arrangeCards(state: GameState, cards: readonly CardKey[]): void {
  const by = new Map<Seat, ObjId[]>();
  for (const key of cards) {
    const card = state.cards[key];
    if (card?.obj) by.set(card.owner, [...(by.get(card.owner) ?? []), card.obj]);
  }
  for (const [seat, ids] of by) arrange(state, seat, ids);
}

/** The custom task of zones.ts that arranges these groups of cards once the moves that waited for an answer are done. */
export const ARRANGE = 'arrange';
export function arrangeLater(state: GameState, at: number, groups: readonly (readonly CardKey[])[]): void {
  state.agenda.splice(Math.max(0, at), 0, { k: 'custom', module: 'zones', name: ARRANGE, stage: 0, memo: { groups: groups.map((g) => [...g]) } });
}
export function runArrange(state: GameState, t: Task): void {
  if (Array.isArray(t.memo.groups)) for (const g of t.memo.groups as CardKey[][]) arrangeCards(state, g);
}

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
