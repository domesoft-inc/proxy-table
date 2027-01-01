// "Look at the top three cards of your library. Put one of them into your hand, put one of them on
// the bottom of your library, and exile one of them" (CR 608.2c-d, 701.20): one card to each place,
// chosen one after the other by the player who looks; what is left goes to the last places without
// asking, and with fewer cards the first places are served first (CR 609.3).
import { makePrompt } from '../agenda.js';
import type { Answer } from '../prompts.js';
import type { ObjId } from '../state.js';
import type { Out, Run, StepOf } from './context.js';
import { askFor, chosenOf, moveAll, showTo, topOf } from './context.js';

const PLACE = { hand: 'into your hand', top: 'on top of your library', bottom: 'on the bottom of your library', graveyard: 'into your graveyard', exile: 'into exile' } as const;

export function dealOut(run: Run, step: StepOf<'dealOut'>, answers: Answer[] | null): Out {
  const { state, memo } = run;
  const seat = run.you;
  // scr: the cards picked so far, in the order of the places.
  const picked: ObjId[] = Array.isArray(memo.scr) ? (memo.scr as ObjId[]) : [];
  const top = topOf(state, seat, step.n).filter((id) => !picked.includes(id));
  if (answers) {
    const one = chosenOf(answers, 0).find((id) => top.includes(id)) ?? top[0];
    if (one !== undefined) picked.push(one);
  } else showTo(state, top, [seat]);
  const left = top.filter((id) => !picked.includes(id));
  if (left.length > 1 && picked.length < step.to.length) {
    memo.scr = picked;
    return askFor(run, makePrompt(state, {
      seat, title: 'looking at the top of their library', private: true,
      body: { k: 'chooseObjects', from: left, min: 1, max: 1, text: 'Choose the card to put ' + PLACE[step.to[picked.length] ?? 'exile'] + '.' },
      default: { k: 'chooseObjects', objs: left.slice(0, 1) },
    }));
  }
  picked.push(...left);
  memo.scr = null;
  memo.them = [];
  step.to.forEach((place, k) => {
    const id = picked[k];
    if (id !== undefined) memo.them = place === 'top' ? [id] : place === 'bottom' ? moveAll(run, [id], 'library', 'effect', { pos: 'bottom' }) : moveAll(run, [id], place, 'effect');
  });
  // "The exiled card" is nothing when there was none for the last place.
  if (picked.length < step.to.length) memo.them = [];
  return 'next';
}
