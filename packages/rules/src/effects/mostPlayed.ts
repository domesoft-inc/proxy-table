// What the most played cards do that no other instruction does (text/grammar/mostPlayed.ts reads them).
import { makePrompt } from '../agenda.js';
import { chars } from '../characteristics.js';
import { clone } from '../clone.js';
import { pay } from '../costs.js';
import { lifeLocked } from '../playerRules.js';
import type { Answer } from '../prompts.js';
import type { ObjId } from '../state.js';
import { findObject, playerOf } from '../state.js';
import { HELD } from '../text/grammar/mostPlayed.js';
import type { Out, Run, StepOf } from './context.js';
import { askFor, chosenOf, derivedOf, moveAll, objectsOf, topOf } from './context.js';
import { began, moveNoted } from './results.js';

/** Keeps what "it" is, as it is or last was, for a description further on. */
export function hold(run: Run, step: StepOf<'hold'>): Out {
  const d = derivedOf(run, step.what);
  if (d) run.st.bindings[HELD] = { lki: clone(d) };
  else delete run.st.bindings[HELD];
  return 'next';
}

/** Cards exiled from the top one after the other, until one is taken or two have the same name (CR 201.2a, 608.2c). */
export function exileUntilAlike(run: Run, _step: StepOf<'exileUntilAlike'>, answers: Answer[] | null): Out {
  const { state, lib, memo } = run;
  const seen: ObjId[] = Array.isArray(memo.scr) ? [...(memo.scr as ObjId[])] : [];
  const nameOf = (id: ObjId): string | null => (findObject(state, id)?.zone === 'exile' ? chars(state, lib, id).name : null);
  if (answers) {
    const last = seen.at(-1);
    if (last !== undefined && answers[0]?.k === 'yesNo' && answers[0].yes) {
      if (findObject(state, last)?.zone === 'exile') memo.them = moveAll(run, [last], 'hand', 'effect');
      return 'next';
    }
  } else began(run, 'exiled');
  for (;;) {
    const top = topOf(state, run.you, 1);
    const [now] = top.length === 0 ? [] : moveNoted(run, 'exiled', top, 'exile', 'effect');
    if (now === undefined) return 'next';
    const name = nameOf(now);
    // It went somewhere else, or it has no name to compare: there is nothing here to put into the hand, or nothing alike.
    if (name === null) continue;
    if (name !== '' && seen.some((id) => nameOf(id) === name)) return 'next';
    seen.push(now);
    memo.scr = seen;
    return askFor(run, makePrompt(state, {
      seat: run.you, for: run.obj.id, title: 'exiling cards one after another',
      body: { k: 'yesNo', text: 'You exiled ' + name + '. Put it into your hand? If not, the next card is exiled.' }, default: { k: 'yesNo', yes: true },
    }));
  }
}

/** For each of the cards: so much life, or it goes on top of its owner's library (CR 119.4); all is said at once, and the cards are never shown. */
export function keptForLife(run: Run, step: StepOf<'keptForLife'>, answers: Answer[] | null): Out {
  const { state, lib } = run;
  const ids = objectsOf(run, step.what).filter((id) => findObject(state, id)?.zone === 'hand');
  if (ids.length === 0) return 'next';
  const most = step.life === 0 ? ids.length : lifeLocked(state, lib, run.you, 'lose', 'payment') ? 0 : Math.min(ids.length, Math.floor(Math.max(0, playerOf(state, run.you).life) / step.life));
  if (!answers) {
    return askFor(run, makePrompt(state, {
      seat: run.you, for: run.obj.id, title: 'choosing which cards to keep', private: true,
      body: { k: 'chooseObjects', from: ids, min: ids.length - most, max: ids.length, text: 'Choose the cards that go on top of your library, the top one last. You pay ' + step.life + ' life for each card you do not choose.' },
      default: { k: 'chooseObjects', objs: ids },
    }));
  }
  const back = [...new Set(chosenOf(answers, 0))].filter((id) => ids.includes(id));
  const kept = Math.min(most, ids.length - back.length);
  for (let i = 0; i < kept; i++) pay(state, run.you, step.life);
  for (const id of back) moveAll(run, [id], 'library', 'effect', { pos: 'top' });
  return 'next';
}
