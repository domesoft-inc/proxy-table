// "As ~ enters, you may reveal a Dragon card from your hand. ~ enters tapped unless you revealed a
// Dragon card this way ..." (CR 614.1c, 614.12; ReplacementIR unlessReveal).
//
// As for the other choices made as a permanent enters (enterChoice.ts, keywordEnters.ts), the
// question is the next thing the agenda runs once the permanent is on the battlefield: before
// state-based actions are next checked and before any trigger is put on the stack, so nothing sees
// the permanent in between. Until it is answered the permanent is tapped, which is how it stays
// when no card is revealed. The question is asked whenever its controller has a card in hand,
// whether or not one fits: being asked says nothing about the hand.
import { ask, makePrompt, takeAnswers } from './agenda.js';
import { chars, controllerOf } from './characteristics.js';
import { clone } from './clone.js';
import { emit } from './events.js';
import type { ObjectFilter } from './ir.js';
import type { CardLibrary } from './library.js';
import { matchesFilter } from './mana.js';
import { lifeLocked } from './playerRules.js';
import type { GameState, Json, ObjId, Seat, Task } from './state.js';
import { findObject } from './state.js';

export const ENTER_REVEAL = 'enterReveal';

/** Beneath the task that waits for the open prompts (agenda.ts): that one must stay on top. */
function queue(state: GameState, t: Task): void {
  if (state.pending) state.agenda.splice(Math.max(0, state.agenda.length - 1), 0, t);
  else state.agenda.push(t);
}

/** The cards in a seat's hand that fit one of the descriptions. */
function fitting(state: GameState, lib: CardLibrary, seat: Seat, filters: readonly ObjectFilter[]): ObjId[] {
  return (state.zones.hand[seat] ?? []).filter((id) => { const d = chars(state, lib, id); return filters.some((f) => matchesFilter(f, d)); });
}

/**
 * Called for a permanent that has just entered and whose own text lets a revealed card keep it
 * from entering tapped (replace.ts found no other reason that excuses it). A permanent that
 * something else already has enter tapped stays so, and nothing is asked.
 */
export function revealAfterEntering(state: GameState, lib: CardLibrary, id: ObjId, filters: readonly ObjectFilter[]): void {
  const obj = findObject(state, id);
  if (!obj || obj.zone !== 'battlefield' || filters.length === 0 || obj.status.tapped) return;
  obj.status.tapped = true;
  const seat = controllerOf(state, lib, obj);
  if ((state.zones.hand[seat] ?? []).length === 0) return;
  queue(state, { k: 'custom', module: 'zones', name: ENTER_REVEAL, stage: 0, memo: { obj: id, seat, filters: clone(filters) as unknown as Json } });
}

/** The 'enterReveal' task: stage 0 asks, stage 1 shows the card to everyone and has the permanent be untapped. */
export function runEnterReveal(state: GameState, lib: CardLibrary, t: Task): void {
  const id = typeof t.memo.obj === 'string' ? t.memo.obj : '';
  const seat = typeof t.memo.seat === 'number' ? t.memo.seat : 0;
  const filters = (Array.isArray(t.memo.filters) ? t.memo.filters : []) as ObjectFilter[];
  const obj = findObject(state, id);
  const there = obj !== undefined && obj.zone === 'battlefield';
  if (t.stage >= 1) {
    const answer = state.pending ? takeAnswers(state).answers[0] : undefined;
    if (!there || !obj || !answer || answer.k !== 'chooseObjects') return;
    const card = answer.objs.find((c) => fitting(state, lib, seat, filters).includes(c));
    if (card === undefined) return;
    const shown = findObject(state, card);
    if (shown) shown.revealedTo = 'all';
    emit(state, 'public', { k: 'reveal', to: 'all', objs: [card] });
    obj.status.tapped = false;
    return;
  }
  if (!there || !obj) return;
  const name = chars(state, lib, id).name;
  ask(state, makePrompt(state, {
    seat, for: id, title: 'deciding whether to reveal a card as ' + name + ' enters', private: true,
    body: { k: 'chooseObjects', from: fitting(state, lib, seat, filters), min: 0, max: 1, text: 'As ' + name + ' enters, you may reveal one of these cards from your hand. If you reveal none, it enters tapped.' },
    default: { k: 'chooseObjects', objs: [] },
  }), { ...t, stage: 1 });
}

export const PAY_LIFE = 'payLifeOrTapped';

/**
 * "As ~ enters, you may pay N life. If you don't, it enters tapped" (CR 614.1c, 614.12): as with
 * a revealed card, the permanent is tapped until its controller has paid. Nothing is asked when
 * they have less life than that (CR 119.4b) or something else already has it enter tapped.
 */
export function payLifeAfterEntering(state: GameState, lib: CardLibrary, id: ObjId, n: number): void {
  const obj = findObject(state, id);
  if (!obj || obj.zone !== 'battlefield' || obj.status.tapped) return;
  obj.status.tapped = true;
  const seat = controllerOf(state, lib, obj);
  // CR 119.8: a player who can't lose life can't pay any.
  if ((state.players[seat]?.life ?? 0) < n || lifeLocked(state, lib, seat, 'lose', 'payment')) return;
  queue(state, { k: 'custom', module: 'zones', name: PAY_LIFE, stage: 0, memo: { obj: id, seat, n } });
}

export function runPayLife(state: GameState, lib: CardLibrary, t: Task): void {
  const id = typeof t.memo.obj === 'string' ? t.memo.obj : '';
  const seat = typeof t.memo.seat === 'number' ? t.memo.seat : 0;
  const n = typeof t.memo.n === 'number' ? t.memo.n : 0;
  const obj = findObject(state, id);
  const there = obj !== undefined && obj.zone === 'battlefield';
  const player = state.players[seat];
  if (t.stage >= 1) {
    const answer = state.pending ? takeAnswers(state).answers[0] : undefined;
    if (!there || !obj || !player || !answer || answer.k !== 'yesNo' || !answer.yes || player.life < n) return;
    player.life -= n;
    emit(state, 'public', { k: 'life', seat, delta: -n, cause: 'payment' });
    obj.status.tapped = false;
    return;
  }
  if (!there || !obj) return;
  const name = chars(state, lib, id).name;
  ask(state, makePrompt(state, {
    seat, for: id, title: 'deciding whether to pay life as ' + name + ' enters', private: false,
    body: { k: 'yesNo', text: 'As ' + name + ' enters, you may pay ' + n + ' life. If you don\'t, it enters tapped.' },
    default: { k: 'yesNo', yes: false },
  }), { ...t, stage: 1 });
}
