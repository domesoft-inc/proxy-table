// Miracle (CR 702.94): a card that is the first its owner draws in a turn may be shown to everyone as it is drawn, and
// its second ability (keywordAbilities.ts, a 'miracle' event) then lets it be cast for its miracle cost.
//
// The question comes at that very draw: what the same effect still draws waits beneath it (zones.ts), so the choice is
// made without having seen the later cards. What the others are told meanwhile speaks only of a card being drawn.
// Only a player who did draw such a card first is stopped. The pause itself may give it away; it is the owners' wish
// that no other draw is held up for that.
// "Reveal the first card you draw each turn" on a permanent works at the same moment, and asks nobody unless it says "may".
// A revealed card stays face up to the table until it leaves the hand or that ability has left the stack (CR 702.94b; hidden.ts).
import { ask, makePrompt, takeAnswers } from './agenda.js';
import { chars } from './characteristics.js';
import { emit, eventsSince } from './events.js';
import { showInHand } from './hidden.js';
import type { CardLibrary } from './library.js';
import { ruleBoard } from './rules.js';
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

/** The seat's permanents that reveal the first card drawn in a turn: those that do in any case, and those of which it is asked. */
function revealers(state: GameState, lib: CardLibrary, seat: Seat): { sure: ObjId[]; may: ObjId[] } {
  const all = ruleBoard(state, lib).mods.flatMap(({ rule, src }) => (rule.k === 'revealsFirstDraw' && src.controller === seat && (!rule.yourTurn || state.turn.active === seat) ? [{ id: src.id, may: rule.may === true }] : []));
  return { sure: all.filter((x) => !x.may).map((x) => x.id), may: all.filter((x) => x.may).map((x) => x.id) };
}

/** Shows a card just drawn to everyone, by what these permanents say. */
function showDrawn(state: GameState, id: ObjId, by: ObjId[]): void {
  showInHand(state, id, 'all');
  emit(state, 'public', { k: 'reveal', to: 'all', objs: [id] });
  emit(state, 'public', { k: 'shownDrawn', obj: id, by });
}

/**
 * Whether a question comes for the card just drawn, the seat's first of the turn: for its miracle, or as a permanent lets
 * it be revealed. What has to be revealed is, here. before: the cards drawn by the same instruction, which no event has told of yet.
 */
export function miracleDrawn(state: GameState, lib: CardLibrary, seat: Seat, id: ObjId, before: number): boolean {
  if (before !== 0 || state.stage !== 'playing' || findObject(state, id)?.kind !== 'card' || drawnSoFar(state, seat) !== 0) return false;
  const { sure, may } = revealers(state, lib, seat);
  if (sure.length > 0) showDrawn(state, id, sure);
  return may.length > 0 || hasMiracle(state, lib, id);
}

/** Has the question asked next; rest: what of the draw is left, beneath it. While other questions are open both wait below the task that takes their answers. */
export function offerMiracle(state: GameState, lib: CardLibrary, seat: Seat, id: ObjId, rest: Task | null): void {
  const { may } = revealers(state, lib, seat);
  const own = (memo: Task['memo']): Task => ({ k: 'custom', module: 'zones', name: MIRACLE, stage: 0, memo: { obj: id, seat, ...memo } });
  const asks = [...(hasMiracle(state, lib, id) ? [own({})] : []), ...(may.length > 0 ? [own({ by: may })] : [])];
  const mine = asks.pop() as Task;
  const under = [...(rest ? [rest] : []), ...asks];
  if (state.pending) state.agenda.splice(Math.max(0, state.agenda.length - 1), 0, ...under, mine);
  else { state.agenda.push(...under); runMiracle(state, lib, mine); }
}

/** Stage 0 asks the player alone; stage 1 shows the card and lets the ability trigger. */
export function runMiracle(state: GameState, lib: CardLibrary, t: Task): void {
  const answer = t.stage >= 1 && state.pending ? takeAnswers(state).answers[0] : undefined;
  const id = typeof t.memo.obj === 'string' ? t.memo.obj : '';
  const by = Array.isArray(t.memo.by) ? (t.memo.by as ObjId[]) : null;
  const obj = findObject(state, id);
  if (!obj || obj.zone !== 'hand') return;
  if (t.stage === 0) {
    const named = 'You drew ' + chars(state, lib, id).name + ' as your first card this turn. Reveal it';
    ask(state, makePrompt(state, {
      seat: Number(t.memo.seat), title: 'drawing a card', private: true,
      body: { k: 'yesNo', text: by ? named + ', as ' + by.flatMap((x) => (findObject(state, x) ? [chars(state, lib, x).name] : [])).join(' and ') + ' lets you?' : named + ', to be able to cast it for its miracle cost?' }, default: { k: 'yesNo', yes: false },
    }), { ...t, stage: 1 });
    return;
  }
  if (answer?.k !== 'yesNo' || !answer.yes) return;
  if (by) { showDrawn(state, id, by); return; }
  obj.revealedTo = 'all';
  obj.shownFor = 'miracle';
  emit(state, 'public', { k: 'reveal', to: 'all', objs: [id] });
  emit(state, 'public', { k: 'miracle', obj: id });
}
