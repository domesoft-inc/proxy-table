// Two or more cards put on top or on the bottom of a library at the same time (CR 401.4): their owner
// chooses the order in which they will lie and does not reveal it. So the question is private, the cards are
// moved in an order that says nothing, and only then take their places (bottom.ts arrange).
import { makePrompt } from '../agenda.js';
import { arrangeCards, arrangeLater } from '../bottom.js';
import type { Answer } from '../prompts.js';
import type { CardKey, MoveRequest, ObjId, Seat } from '../state.js';
import { findObject, getObject, isPlaying } from '../state.js';
import type { Out, Run, StepOf } from './context.js';
import { askFor, chosenBy, moveAll } from './context.js';
import { moveNoted } from './results.js';

/** The cards of these for whose order somebody has to be asked: two or more of one owner (a token goes nowhere). */
export function ordersOf(run: Run, ids: readonly ObjId[]): [Seat, ObjId[]][] {
  const by = new Map<Seat, ObjId[]>();
  for (const id of ids) {
    const o = findObject(run.state, id);
    if (o && o.kind === 'card' && isPlaying(run.state, o.owner)) by.set(o.owner, [...(by.get(o.owner) ?? []), id]);
  }
  return [...by].filter(([, list]) => list.length > 1).sort(([a], [b]) => a - b);
}

/** The question about the order; the choices are hidden from each other, so all are asked at once (CR 101.4a). */
export function order(run: Run, step: StepOf<'_order'>, answers: Answer[] | null): Out {
  const { state, memo } = run;
  const asks = ordersOf(run, step.ids);
  if (!answers) {
    if (asks.length === 0) return 'next';
    return askFor(run, asks.map(([seat, ids]) => makePrompt(state, {
      seat, for: run.obj.id, title: 'putting cards ' + (step.pos === 'top' ? 'on top' : 'on the bottom') + ' of their library', private: true,
      body: { k: 'chooseObjects', from: [...ids], min: 0, max: ids.length, text: 'These cards go ' + (step.pos === 'top' ? 'on top' : 'on the bottom') + ' of your library. Choose them in the order they will lie there: the first is the highest, and those you do not choose go under the others as they are.' },
      default: { k: 'chooseObjects', objs: [] },
    })), 'parallel');
  }
  memo.tuck = asks.flatMap(([seat, ids]) => { const said = [...new Set(chosenBy(run, answers, seat) ?? [])].filter((id) => ids.includes(id)); return [...said, ...ids.filter((id) => !said.includes(id))]; });
  return 'next';
}

/** Puts these cards into their owners' libraries, the first nearest the top; what is seen of it does not tell the order. noted: counted for "that many" after it (results.ts). Returns them as they lie. */
export function tuck(run: Run, ids: readonly ObjId[], pos: 'top' | 'bottom', noted?: 'tucked'): ObjId[] {
  return tuckBoth(run, pos === 'top' ? { top: ids, bottom: [] } : { top: [], bottom: ids }, noted);
}

/** The same of some that go on top and others that go on the bottom: all of them at once (CR 608.2f). */
export function tuckBoth(run: Run, to: { top: readonly ObjId[]; bottom: readonly ObjId[] }, noted?: 'tucked'): ObjId[] {
  const { state } = run;
  const cardsOf = (ids: readonly ObjId[]): CardKey[] => ids.flatMap((id) => findObject(state, id)?.card ?? []);
  const groups = [cardsOf(to.top), cardsOf(to.bottom)];
  const keys = groups.flat();
  const first = [...to.top, ...to.bottom].sort();
  const own = (id: ObjId): Partial<MoveRequest> => ({ pos: to.top.includes(id) ? 'top' : 'bottom' });
  // Beneath what the moves ask, and beneath the task that waits for a question already open (agenda.ts).
  const below = state.agenda.length - (state.pending ? 1 : 0);
  const moved = noted ? moveNoted(run, noted, first, 'library', 'effect', {}, own) : moveAll(run, first, 'library', 'effect', {}, own);
  // A commander whose owner is asked where it goes (CR 903.9b) takes its place among the others once that is said.
  const went = new Set(moved.map((id) => getObject(state, id).card));
  if (state.pending && groups.some((g) => g.length > 1 && g.some((k) => !went.has(k)))) arrangeLater(state, below, groups);
  const at = (id: ObjId): number => keys.indexOf(getObject(state, id).card as CardKey);
  for (const g of groups) arrangeCards(state, g);
  return [...moved].sort((a, b) => at(a) - at(b));
}
