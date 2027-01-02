// What a player can take back ends where somebody learned a hidden card (docs/RULES-ENGINE.md section 5.3). Most of it is
// said by an event (a draw, a reveal: engine.ts isFinal). The rest is a card that is simply seen from then on, because
// who may look at it changed: a face-down permanent under a new controller (CR 708.5), a library whose top card may now
// be looked at (CR 401.5), hands that are now revealed. This compares what each seat knew before and after.
import { whileAsking } from './asking.js';
import type { CardLibrary } from './library.js';
import { HIDDEN_ZONES, type GameState, type ObjId, type Seat } from './state.js';
import { canSeePart, seesHere } from './view.js';

/** Where a card is, and whether it is still hidden there: in a hand or a library, or face down. */
interface Place { id: ObjId; hidden: boolean }

/** The physical cards on the table (a token by its id), and those of them this seat may know. */
function cardsOf(state: GameState, lib: CardLibrary, seat: Seat): { all: Map<string, Place>; known: Set<string> } {
  return whileAsking(state, lib, () => {
    const all = new Map<string, Place>();
    const known = new Set<string>();
    const sees = seesHere(state, lib, seat);
    for (const obj of Object.values(state.objects)) {
      const may = sees(obj);
      const key = obj.card ?? obj.id;
      all.set(key, { id: obj.id, hidden: obj.status.faceDown || HIDDEN_ZONES.includes(obj.zone) });
      if (may) known.add(key);
      for (const part of obj.pile ?? []) {
        if (part.card === null) continue;
        if (part.card !== key) all.set(part.card, { id: obj.id, hidden: part.faceDown === true });
        if (canSeePart(state, obj, part, seat, may)) known.add(part.card);
      }
    }
    return { all, known };
  });
}

/**
 * Whether, between the two states, somebody came to know a hidden card. One that by knew and showed by moving it
 * (as a spell, a land, a discard) does not count: a spell cast by mistake can be taken back. One that stays where it is, hidden from others, does.
 * by null: nobody in particular did it, so every card learned counts.
 */
export function learnedHidden(before: GameState, after: GameState, lib: CardLibrary, by: Seat | null): boolean {
  const had = by === null ? null : cardsOf(before, lib, by);
  for (const { seat } of before.players) {
    const now = cardsOf(after, lib, seat);
    const then = seat === by && had ? had : cardsOf(before, lib, seat);
    for (const key of now.known) {
      const was = then.all.get(key);
      if (!was || then.known.has(key)) continue;
      const is = now.all.get(key) as Place;
      if (!had?.known.has(key) || (is.hidden && is.id === was.id)) return true;
    }
  }
  return false;
}
