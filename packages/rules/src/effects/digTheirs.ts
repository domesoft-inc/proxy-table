// The top cards of another player's library, looked at by you (StepIR digTheirs, CR 608.2c, 701.23f): some are exiled,
// buried or put on the bottom, and the others go where the text says. Only you see them.
import type { Answer } from '../prompts.js';
import { makePrompt } from '../agenda.js';
import type { ObjId } from '../state.js';
import type { Out, Run, StepOf } from './context.js';
import { MANUAL, askFor, chosenOf, moveAll, players, quantity, topOf, whole } from './context.js';
import { showForNow } from './looks.js';
import { moveNoted } from './results.js';
import { randomizeBottom } from '../bottom.js';
import { tuck } from './tuck.js';

export function digTheirs(run: Run, step: StepOf<'digTheirs'>, answers: Answer[] | null): Out {
  const { state, memo } = run;
  const seat = players(run, step.who, step.whoRef)[0];
  const n = whole(quantity(run, step.n));
  if (n === null) return MANUAL('Look at the top cards of that library (the engine could not work out how many).');
  if (seat === undefined) { memo.them = []; return 'next'; }
  const top = topOf(state, seat, n);
  if (top.length === 0) { memo.them = []; return 'next'; }
  const first = memo.scr as ObjId[] | null;
  const ask = (title: string, text: string, from: ObjId[], min: number, max: number, objs: ObjId[]): Out => askFor(run, makePrompt(state, {
    seat: run.you, for: run.obj.id, title, private: true, body: { k: 'chooseObjects', from, min, max, text }, default: { k: 'chooseObjects', objs },
  }));
  if (!answers) {
    memo.scr = null;
    showForNow(run, top, [run.you]);
    const max = step.take === 'any' ? top.length : Math.min(step.take, top.length);
    const min = step.take === 'any' ? 0 : max;
    const goes = step.to === 'exile' ? 'exile' + (step.faceDown ? ' face down' : '') : step.to === 'graveyard' ? "put into that player's graveyard" : 'put on the bottom of that library, the first you choose uppermost';
    return ask("looking at another player's library", 'Choose ' + (step.take === 'any' ? 'any number' : String(max)) + ' of these to ' + goes + '.', top, min, max, top.slice(0, min));
  }
  const chosen = first ?? [...new Set(chosenOf(answers, 0))].filter((id) => top.includes(id));
  let others = top.filter((id) => !chosen.includes(id));
  if (others.length > 1 && (step.rest === 'top' || step.rest === 'bottom')) {
    if (first === null) {
      memo.scr = chosen;
      return ask('putting cards back into a library', 'Choose all of these in the order they go ' + (step.rest === 'top' ? 'back on the library: the first you choose will be the top card.' : 'on the bottom: the last you choose will be the bottom card.'), others, others.length, others.length, others);
    }
    const order = [...new Set(chosenOf(answers, 0))].filter((id) => others.includes(id));
    others = [...order, ...others.filter((id) => !order.includes(id))];
  }
  memo.scr = null;
  const moved = step.to === 'exile' ? moveNoted(run, 'exiled', chosen, 'exile', 'effect', step.faceDown ? { faceDown: true, onlyFor: [run.you] } : {})
    : step.to === 'graveyard' ? moveAll(run, chosen, 'graveyard', 'effect') : tuck(run, chosen, 'bottom');
  if (step.rest === 'graveyard') moveAll(run, others, 'graveyard', 'effect');
  else if (step.rest === 'top') tuck(run, others, 'top');
  else if (step.rest === 'bottom') tuck(run, others, 'bottom');
  else if (step.rest === 'bottomRandom') randomizeBottom(state, seat, moveAll(run, others, 'library', 'effect', { pos: 'bottom' }));
  memo.them = moved;
  return 'next';
}
