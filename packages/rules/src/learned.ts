// What a player can take back ends where somebody learned a hidden card (docs/RULES-ENGINE.md section 5.3). Most of it is
// said by an event (a draw, a reveal: engine.ts isFinal). The rest is a card that is simply seen from then on, because
// who may look at it changed: a face-down permanent under a new controller (CR 708.5), a library whose top card may now
// be looked at (CR 401.5), hands that are now revealed. This compares what each seat knew before and after.
import { whileAsking } from './asking.js';
import type { CardLibrary } from './library.js';
import { HIDDEN_ZONES, type GameState, type Seat } from './state.js';
import { canSeePart, seesHere } from './view.js';

/** What is known of the cards of one state. */
interface Cards {
  /** The physical cards on the table (a token by the id it has or had by itself), each with whether it is hidden where it is (in a hand or a library, or face down). */
  all: Map<string, boolean>;
  /** Those of them each seat asked about may know. */
  known: Map<Seat, Set<string>>;
}

/** All seats are asked about in one question (asking.ts), so the board of the state is worked out once for all of them. */
function cardsOf(state: GameState, lib: CardLibrary, seats: readonly Seat[]): Cards {
  return whileAsking(state, lib, () => {
    const all = new Map<string, boolean>();
    const viewers = seats.map((seat) => ({ seat, sees: seesHere(state, lib, seat), known: new Set<string>() }));
    for (const obj of Object.values(state.objects)) {
      const key = obj.card ?? obj.topToken ?? obj.id;
      all.set(key, obj.status.faceDown || HIDDEN_ZONES.includes(obj.zone));
      // (A token under it has no card to go by: it is known by the id it had before it came there.)
      const parts = (obj.pile ?? []).map((part) => ({ part, under: part.card ?? part.token ?? obj.id + '/' + part.nth }));
      for (const { part, under } of parts) if (under !== key) all.set(under, part.faceDown === true);
      for (const { seat, sees, known } of viewers) {
        const may = sees(obj);
        if (may) known.add(key);
        for (const { part, under } of parts) if (canSeePart(state, obj, part, seat, may)) known.add(under);
      }
    }
    return { all, known: new Map(viewers.map(({ seat, known }) => [seat, known])) };
  });
}

/**
 * Whether, between the two states, somebody came to know a hidden card. One that by knew and showed by moving it
 * to where all see it (as a spell, a land, a discard) does not count: a spell cast by mistake can be taken back. One that is still hidden there does, for who may look at it all the same.
 * by null: nobody in particular did it, so every card learned counts.
 */
export function learnedHidden(before: GameState, after: GameState, lib: CardLibrary, by: Seat | null): boolean {
  const seats = before.players.map((p) => p.seat);
  const then = cardsOf(before, lib, seats);
  const now = cardsOf(after, lib, seats);
  const had = by === null ? undefined : then.known.get(by);
  for (const seat of seats) {
    for (const key of now.known.get(seat) ?? []) {
      if (!then.all.has(key) || then.known.get(seat)?.has(key)) continue;
      if (!had?.has(key) || now.all.get(key)) return true;
    }
  }
  return false;
}
