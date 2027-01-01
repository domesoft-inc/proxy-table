// "As ~ enters, you may reveal a Dragon card from your hand. ~ enters tapped unless you revealed a
// Dragon card this way ..." (CR 614.1c, 614.12; ReplacementIR unlessReveal), and "you may pay 2 life.
// If you don't, it enters tapped" (unlessPayLife).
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
import { canPayLife, payLife } from './costs.js';
import { emit } from './events.js';
import { showInHand } from './hidden.js';
import type { ObjectFilter } from './ir.js';
import type { CardLibrary } from './library.js';
import { matchesFilter } from './mana.js';
import type { GameObject, GameState, Json, ObjId, Seat, Task } from './state.js';
import { findObject } from './state.js';
import { SHOW_FOR_COUNTERS_TITLE } from './promptTitles.js';
import { putCounters } from './replaceTasks.js';

export const ENTER_REVEAL = 'enterReveal';

/** What may be done as it enters so that it does not enter tapped: a card revealed, or life paid ("you may pay 2 life. If you don't, it enters tapped"). */
export type EnterAsk = ObjectFilter | { /** "Put n +1/+1 counters on it for each Beast card you reveal in your hand" (CR 702.38a). */ shown: ObjectFilter; kind: string; n: number } | { payLife: number } | { /** "You may have ~ enter with a +1/+1 counter on it" (CR 702.98a): nothing to do with entering tapped. */ counter: string; n: number }
  | { /** One effect has it enter untapped, another tapped (or tapped unless one of others is done): which is applied last (CR 616.1). */ untapped: true; others: EnterAsk[] }
  | { /** "With your choice of a deathtouch counter or a lifelink counter on it": n of these kinds. */ choice: string[]; n: number };
/** The first payment asked for; each is asked on its own, and it stays tapped unless every one of them is made. */
const lifeAsked = (asks: readonly EnterAsk[]): number | null => { for (const a of asks) if ('payLife' in a) return a.payLife; return null; };
const cardsAsked = (asks: readonly EnterAsk[]): ObjectFilter[] => asks.filter((a): a is ObjectFilter => !('payLife' in a) && !('counter' in a) && !('choice' in a) && !('shown' in a) && !('untapped' in a));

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
export function revealAfterEntering(state: GameState, lib: CardLibrary, id: ObjId, asks: readonly EnterAsk[]): void {
  const obj = findObject(state, id);
  for (const a of asks) if ('counter' in a && obj?.zone === 'battlefield') queue(state, { k: 'custom', module: 'zones', name: ENTER_REVEAL, stage: 0, memo: { obj: id, seat: controllerOf(state, lib, obj), counter: a.counter, n: a.n } });
  for (const a of asks) if ('choice' in a && obj?.zone === 'battlefield') queue(state, { k: 'custom', module: 'zones', name: ENTER_REVEAL, stage: 0, memo: { obj: id, seat: controllerOf(state, lib, obj), choice: [...a.choice], n: a.n } });
  for (const a of asks) if ('untapped' in a && obj?.zone === 'battlefield') queue(state, { k: 'custom', module: 'zones', name: ENTER_REVEAL, stage: 0, memo: { obj: id, seat: controllerOf(state, lib, obj), others: clone(a.others) as unknown as Json } });
  // Asked whenever there is a hand to look at, so that being asked says nothing about it.
  for (const a of asks) if ('shown' in a && obj?.zone === 'battlefield' && (state.zones.hand[controllerOf(state, lib, obj)] ?? []).length > 0) queue(state, { k: 'custom', module: 'zones', name: ENTER_REVEAL, stage: 0, memo: { obj: id, seat: controllerOf(state, lib, obj), shown: clone(a.shown) as unknown as Json, kind: a.kind, n: a.n } });
  const filters = asks.filter((a) => !('counter' in a) && !('choice' in a) && !('shown' in a) && !('untapped' in a));
  if (!obj || obj.zone !== 'battlefield' || filters.length === 0 || obj.status.tapped) return;
  obj.status.tapped = true;
  const seat = controllerOf(state, lib, obj);
  const life = lifeAsked(filters);
  // CR 119.4: only a player with that much life can pay it.
  if (life !== null ? !canPayLife(state, lib, seat, life) : (state.zones.hand[seat] ?? []).length === 0) return;
  queue(state, { k: 'custom', module: 'zones', name: ENTER_REVEAL, stage: 0, memo: { obj: id, seat, filters: clone(filters) as unknown as Json } });
}

/** "You may have ~ enter with a +1/+1 counter on it": stage 0 asks, stage 1 puts it (a counter it enters with is put on it, CR 122.6). */
function offerCounter(state: GameState, lib: CardLibrary, t: Task, obj: GameObject | null, seat: Seat, kind: string, n: number): void {
  if (t.stage >= 1) {
    const answer = state.pending ? takeAnswers(state).answers[0] : undefined;
    if (obj && answer?.k === 'yesNo' && answer.yes) putCounters(state, lib, obj.id, kind, n, seat, 0, undefined, false, true);
    return;
  }
  if (!obj) return;
  const name = chars(state, lib, obj.id).name;
  const what = n === 1 ? 'a ' + kind + ' counter' : n + ' ' + kind + ' counters';
  ask(state, makePrompt(state, {
    seat, for: obj.id, title: 'deciding whether ' + name + ' enters with ' + what,
    body: { k: 'yesNo', text: 'Does ' + name + ' enter with ' + what + ' on it?' },
    default: { k: 'yesNo', yes: true },
  }), { ...t, stage: 1 });
}

/** Entering untapped or tapped, where one effect says each (CR 616.1): stage 0 asks, stage 1 has it be tapped, or tapped unless what the other effect offers is done. */
function chooseUntapped(state: GameState, lib: CardLibrary, t: Task, obj: GameObject | null, seat: Seat): void {
  if (t.stage >= 1) {
    const answer = state.pending ? takeAnswers(state).answers[0] : undefined;
    if (!obj || answer?.k !== 'yesNo' || answer.yes) return;
    const others = t.memo.others as unknown as EnterAsk[];
    if (others.length > 0) revealAfterEntering(state, lib, obj.id, others); else obj.status.tapped = true;
    return;
  }
  if (!obj) return;
  const name = chars(state, lib, obj.id).name;
  ask(state, makePrompt(state, {
    seat, for: obj.id, title: 'deciding whether ' + name + ' enters untapped',
    body: { k: 'yesNo', text: 'One effect has ' + name + ' enter untapped, another has it enter tapped, and the one you apply last counts. Does it enter untapped?' },
    default: { k: 'yesNo', yes: true },
  }), { ...t, stage: 1 });
}

/** "Your choice of ...": stage 0 asks which kinds, stage 1 puts one counter of each. */
function chooseCounters(state: GameState, lib: CardLibrary, t: Task, obj: GameObject | null, seat: Seat, kinds: readonly string[], n: number): void {
  if (t.stage >= 1) {
    const answer = state.pending ? takeAnswers(state).answers[0] : undefined;
    if (obj && answer?.k === 'modes') for (const i of new Set(answer.modes)) if (kinds[i] !== undefined) putCounters(state, lib, obj.id, kinds[i] as string, 1, seat, 0, undefined, false, true);
    return;
  }
  if (!obj) return;
  ask(state, makePrompt(state, {
    seat, for: obj.id, title: 'choosing ' + (n === 1 ? 'a counter' : n + ' counters') + ' for ' + chars(state, lib, obj.id).name + ' to enter with',
    body: { k: 'modes', min: n, max: n, texts: kinds.map((kind) => (/^[aeiou]/i.test(kind) ? 'An ' : 'A ') + kind + ' counter') },
    default: { k: 'modes', modes: Array.from({ length: n }, (_x, i) => i) },
  }), { ...t, stage: 1 });
}

/** Amplify (CR 702.38a): stage 0 asks which cards, stage 1 shows them to everyone and puts the counters. */
function countersForShown(state: GameState, lib: CardLibrary, t: Task, obj: GameObject | null, seat: Seat): void {
  if (!obj) { if (t.stage >= 1 && state.pending) takeAnswers(state); return; }
  const from = fitting(state, lib, seat, [t.memo.shown as unknown as ObjectFilter]);
  const kind = String(t.memo.kind);
  const n = typeof t.memo.n === 'number' ? t.memo.n : 1;
  if (t.stage >= 1) {
    const answer = state.pending ? takeAnswers(state).answers[0] : undefined;
    const objs = answer?.k === 'chooseObjects' ? answer.objs.filter((c) => from.includes(c)) : [];
    if (objs.length === 0) return;
    for (const c of objs) showInHand(state, c, 'all');
    emit(state, 'public', { k: 'reveal', to: 'all', objs });
    putCounters(state, lib, obj.id, kind, n * objs.length, seat, 0, undefined, false, true);
    return;
  }
  const name = chars(state, lib, obj.id).name;
  ask(state, makePrompt(state, {
    seat, for: obj.id, title: SHOW_FOR_COUNTERS_TITLE, private: true,
    body: { k: 'chooseObjects', from, min: 0, max: from.length, text: 'As ' + name + ' enters, reveal any number of these cards from your hand: it enters with ' + (n === 1 ? 'a ' + kind + ' counter' : n + ' ' + kind + ' counters') + ' for each.' },
    default: { k: 'chooseObjects', objs: [] },
  }), { ...t, stage: 1 });
}

/** The 'enterReveal' task: stage 0 asks, stage 1 shows the card to everyone and has the permanent be untapped. */
export function runEnterReveal(state: GameState, lib: CardLibrary, t: Task): void {
  const id = typeof t.memo.obj === 'string' ? t.memo.obj : '';
  const seat = typeof t.memo.seat === 'number' ? t.memo.seat : 0;
  const asks = (Array.isArray(t.memo.filters) ? t.memo.filters : []) as EnterAsk[];
  const filters = cardsAsked(asks);
  const life = lifeAsked(asks);
  const obj = findObject(state, id);
  const there = obj !== undefined && obj.zone === 'battlefield';
  if (typeof t.memo.counter === 'string') return offerCounter(state, lib, t, there ? obj : null, seat, t.memo.counter, typeof t.memo.n === 'number' ? t.memo.n : 1);
  if (Array.isArray(t.memo.others)) return chooseUntapped(state, lib, t, there ? obj : null, seat);
  if (t.memo.shown !== undefined) return countersForShown(state, lib, t, there ? obj : null, seat);
  if (Array.isArray(t.memo.choice)) return chooseCounters(state, lib, t, there ? obj : null, seat, t.memo.choice as string[], typeof t.memo.n === 'number' ? t.memo.n : 1);
  if (t.stage >= 1) {
    const answer = state.pending ? takeAnswers(state).answers[0] : undefined;
    if (life !== null) {
      if (!there || !obj || answer?.k !== 'yesNo' || !answer.yes || !canPayLife(state, lib, seat, life)) return;
      payLife(state, seat, life);
      // It was not there yet as the life was paid: its own abilities do not see it (triggers.ts).
      const paid = state.events[state.events.length - 1]?.e;
      if (paid?.k === 'life') paid.asEnters = id;
      const rest = asks.filter((_a, i) => i !== asks.findIndex((a) => 'payLife' in a));
      if (rest.length === 0) obj.status.tapped = false;
      else queue(state, { ...t, stage: 0, memo: { ...t.memo, filters: clone(rest) as unknown as Json } });
      return;
    }
    if (!there || !obj || !answer || answer.k !== 'chooseObjects') return;
    const card = answer.objs.find((c) => fitting(state, lib, seat, filters).includes(c));
    if (card === undefined) return;
    showInHand(state, card, 'all');
    emit(state, 'public', { k: 'reveal', to: 'all', objs: [card] });
    obj.status.tapped = false;
    return;
  }
  if (!there || !obj) return;
  // CR 119.4: a further payment too can only be made with that much life.
  if (life !== null ? !canPayLife(state, lib, seat, life) : (state.zones.hand[seat] ?? []).length === 0) return;
  const name = chars(state, lib, id).name;
  if (life !== null) {
    ask(state, makePrompt(state, {
      seat, for: id, title: 'deciding whether to pay life as ' + name + ' enters',
      body: { k: 'yesNo', text: 'As ' + name + ' enters, pay ' + life + ' life? If you don\'t, it enters tapped.' },
      default: { k: 'yesNo', yes: false },
    }), { ...t, stage: 1 });
    return;
  }
  ask(state, makePrompt(state, {
    seat, for: id, title: 'deciding whether to reveal a card as ' + name + ' enters', private: true,
    body: { k: 'chooseObjects', from: fitting(state, lib, seat, filters), min: 0, max: 1, text: 'As ' + name + ' enters, you may reveal one of these cards from your hand. If you reveal none, it enters tapped.' },
    default: { k: 'chooseObjects', objs: [] },
  }), { ...t, stage: 1 });
}
