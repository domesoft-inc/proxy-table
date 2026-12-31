// Miracle (CR 702.94): a card that is the first its owner draws in a turn may be shown to everyone as it is drawn, and
// its second ability (keywordAbilities.ts, a 'miracle' event) then lets it be cast for its miracle cost.
//
// The question comes at that very draw: what the same effect still draws waits beneath it (zones.ts), so the choice is
// made without having seen the later cards. What the others are told meanwhile speaks only of a card being drawn.
// That a question came would tell them that the card has miracle (CR 400.2, hidden.ts). So a player whose deck has such
// a card is stopped at the first card of every turn, whatever it is; that says something of the deck, never of the hand.
// A revealed card stays face up to the table until it leaves the hand or that ability has left the stack (CR 702.94b; hidden.ts).
import { ask, makePrompt, takeAnswers } from './agenda.js';
import { chars } from './characteristics.js';
import { emit, eventsSince } from './events.js';
import type { CardLibrary } from './library.js';
import type { GameState, ObjId, Seat, Task } from './state.js';
import { findObject, readTurnLog } from './state.js';

export const MIRACLE = 'miracle';

/** The cards the seat has drawn this turn, as far as events tell: those the turn's log has counted, and those since (triggers.syncTurnLog). */
function drawnSoFar(state: GameState, seat: Seat): number {
  const log = readTurnLog(state);
  const since = eventsSince(state, Math.max(state.triggerCursor, log?.noted ?? 0));
  return since.reduce((n, e) => n + (e.e.k === 'draw' && e.e.seat === seat ? e.e.n : 0), log?.cardsDrawn?.[seat] ?? 0);
}

const hasMiracle = (state: GameState, lib: CardLibrary, id: ObjId): boolean => chars(state, lib, id).keywords.includes('miracle');

/** Whether a card of this player's deck, wherever it is, has miracle: a deck does not change during a game. */
const deckMiracles = (lib: CardLibrary, seat: Seat): boolean => Object.values(lib.defs).some((def) => def.owner === seat && def.faces.some((f) => f.abilities.some((a) => a.kind === 'keyword' && a.kw === 'miracle')));

/** Whether the card just drawn is the seat's first of the turn and may have miracle, as far as the others know; before: the cards drawn by the same instruction, which no event has told of yet. */
export function miracleDrawn(state: GameState, lib: CardLibrary, seat: Seat, id: ObjId, before: number): boolean {
  return before === 0 && state.stage === 'playing' && findObject(state, id)?.kind === 'card' && drawnSoFar(state, seat) === 0 && (hasMiracle(state, lib, id) || deckMiracles(lib, seat));
}

/** Has the question asked next; rest: what of the draw is left, beneath it. While other questions are open both wait below the task that takes their answers. */
export function offerMiracle(state: GameState, lib: CardLibrary, seat: Seat, id: ObjId, rest: Task | null): void {
  const mine: Task = { k: 'custom', module: 'zones', name: MIRACLE, stage: 0, memo: { obj: id, seat } };
  const under = rest ? [rest] : [];
  if (state.pending) state.agenda.splice(Math.max(0, state.agenda.length - 1), 0, ...under, mine);
  else { state.agenda.push(...under); runMiracle(state, lib, mine); }
}

/** Stage 0 asks the player alone; stage 1 shows the card and lets the ability trigger. */
export function runMiracle(state: GameState, lib: CardLibrary, t: Task): void {
  const answer = t.stage >= 1 && state.pending ? takeAnswers(state).answers[0] : undefined;
  const id = typeof t.memo.obj === 'string' ? t.memo.obj : '';
  const obj = findObject(state, id);
  if (!obj || obj.zone !== 'hand') return;
  if (t.stage === 0) {
    ask(state, makePrompt(state, {
      seat: Number(t.memo.seat), title: 'drawing a card', private: true,
      ...(hasMiracle(state, lib, id)
        ? { body: { k: 'yesNo' as const, text: 'You drew ' + chars(state, lib, id).name + ' as your first card this turn. Reveal it, to be able to cast it for its miracle cost?' }, default: { k: 'yesNo' as const, yes: false } }
        : { body: { k: 'chooseObjects' as const, from: [], min: 0, max: 0, text: 'You drew ' + chars(state, lib, id).name + ' as your first card this turn. It has no miracle: go on.' }, default: { k: 'chooseObjects' as const, objs: [] } }),
    }), { ...t, stage: 1 });
    return;
  }
  if (answer?.k !== 'yesNo' || !answer.yes) return;
  obj.revealedTo = 'all';
  obj.shownFor = 'miracle';
  emit(state, 'public', { k: 'reveal', to: 'all', objs: [id] });
  emit(state, 'public', { k: 'miracle', obj: id });
}
