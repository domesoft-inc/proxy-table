// Miracle (CR 702.94): a card that is the first its owner draws in a turn may be shown to everyone as it is drawn, and
// its second ability (keywordAbilities.ts, a 'miracle' event) then lets it be cast for its miracle cost.
//
// The question comes at that very draw: what the same effect still draws waits beneath it (zones.ts), so the choice is
// made without having seen the later cards. What the others are told meanwhile speaks only of a card being drawn.
// A revealed card stays face up to the table until it leaves the hand or that ability has left the stack (CR 702.94b).
import { ask, makePrompt, takeAnswers } from './agenda.js';
import { chars } from './characteristics.js';
import { emit, eventsSince } from './events.js';
import type { AbilityIR } from './ir.js';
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

/** Whether the card just drawn is the seat's first of the turn and has miracle; before: the cards drawn by the same instruction, which no event has told of yet. */
export function miracleDrawn(state: GameState, lib: CardLibrary, seat: Seat, id: ObjId, before: number): boolean {
  return before === 0 && state.stage === 'playing' && findObject(state, id)?.kind === 'card' && chars(state, lib, id).keywords.includes('miracle') && drawnSoFar(state, seat) === 0;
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
      body: { k: 'yesNo', text: 'You drew ' + chars(state, lib, id).name + ' as your first card this turn. Reveal it, to be able to cast it for its miracle cost?' },
      default: { k: 'yesNo', yes: false },
    }), { ...t, stage: 1 });
    return;
  }
  if (answer?.k !== 'yesNo' || !answer.yes) return;
  obj.revealedTo = 'all';
  obj.miracleShown = true;
  emit(state, 'public', { k: 'reveal', to: 'all', objs: [id] });
  emit(state, 'public', { k: 'miracle', obj: id });
}

/** Turns the cards shown for their miracle back to their owners, once that ability is neither waiting nor on the stack (CR 702.94b). Asked before a player gets priority, when all that happened has triggered. */
export function hideMiracles(state: GameState): void {
  for (const hand of Object.values(state.zones.hand)) {
    for (const id of hand) {
      const obj = findObject(state, id);
      if (!obj?.miracleShown) continue;
      const its = (x: { source: ObjId | null; ability: AbilityIR | null } | null | undefined): boolean => x?.source === id && x.ability?.kind === 'triggered' && x.ability.when.ev === 'miracle';
      if (state.pendingTriggers.some(its) || state.zones.stack.some((s) => its(findObject(state, s)?.stack))) continue;
      delete obj.miracleShown;
      obj.revealedTo = [];
    }
  }
}
