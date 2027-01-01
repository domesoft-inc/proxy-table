// Two or more cards put on top or on the bottom of a library at the same time (CR 401.4): their owner
// chooses the order in which they will lie and does not reveal it. So the question is private, the cards are
// moved in an order that says nothing, and only then take their places (bottom.ts arrange).
import { makePrompt } from '../agenda.js';
import { arrange } from '../bottom.js';
import type { Answer } from '../prompts.js';
import type { ObjId, Seat } from '../state.js';
import { findObject, getObject, isPlaying } from '../state.js';
import type { Out, Run, StepOf } from './context.js';
import { askFor, chosenOf, moveAll } from './context.js';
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
  memo.tuck = asks.flatMap(([, ids], k) => { const said = [...new Set(chosenOf(answers, k))].filter((id) => ids.includes(id)); return [...said, ...ids.filter((id) => !said.includes(id))]; });
  return 'next';
}

/** Puts these cards into their owners' libraries, the first nearest the top; what is seen of it does not tell the order. noted: counted for "that many" after it (results.ts). Returns them as they lie. */
export function tuck(run: Run, ids: readonly ObjId[], pos: 'top' | 'bottom', noted?: 'tucked'): ObjId[] {
  const { state } = run;
  const keys = ids.map((id) => findObject(state, id)?.card ?? null);
  const first = [...ids].sort();
  const moved = noted ? moveNoted(run, noted, first, 'library', 'effect', { pos }) : moveAll(run, first, 'library', 'effect', { pos });
  const at = (id: ObjId): number => keys.indexOf(getObject(state, id).card);
  const lying = [...moved].sort((a, b) => at(a) - at(b));
  for (const seat of new Set(lying.map((id) => getObject(state, id).owner))) arrange(state, seat, lying.filter((id) => getObject(state, id).owner === seat));
  return lying;
}
