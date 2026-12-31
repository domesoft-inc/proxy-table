// Explore (CR 701.44a): the permanent's controller reveals the top card of their library. A land
// goes to their hand; with anything else, or no card at all, the permanent gets a +1/+1 counter and
// its controller may put the card into their graveyard. acted tells "whenever ~ explores".
import { makePrompt } from '../agenda.js';
import { chars } from '../characteristics.js';
import type { Answer } from '../prompts.js';
import { explorations } from '../replace.js';
import { putCounters } from '../replaceTasks.js';
import { findObject, hasType } from '../state.js';
import type { Out, Run, StepOf } from './context.js';
import { MANUAL, askFor, derivedOf, moveAll, objectsOf, quantity, showTo, topOf, whole } from './context.js';
import { noteActed } from './acted.js';

export function explore(run: Run, step: StepOf<'explore'>, answers: Answer[] | null): Out {
  const { state, lib, memo } = run;
  // Its controller now, or as it last was on the battlefield when it has gone (CR 701.44c).
  const it = derivedOf(run, step.what);
  if (!it) return 'next';
  const seat = it.controller;
  const id = objectsOf(run, step.what)[0];
  const here = id !== undefined && findObject(state, id)?.zone === 'battlefield' ? id : null;
  if (step.times !== undefined) {
    const { times, ...once } = step;
    const n = whole(quantity(run, times));
    if (n === null) return MANUAL('It explores (the engine could not work out how many times).');
    return Array.from({ length: Math.min(n, 99) }, () => ({ ...once }));
  }
  if (!answers && !step.settled) {
    const { times, scries } = explorations(state, lib, it);
    if (times > 1 || scries > 0) {
      const first = Array.from({ length: scries }, () => ({ op: 'scry' as const, who: seat === run.you ? 'you' as const : 'controllerOfIt' as const, n: 1 }));
      return Array.from({ length: times }, () => [...first, { op: 'explore' as const, what: step.what, settled: true as const }]).flat();
    }
  }
  if (!answers) {
    const card = topOf(state, seat, 1)[0];
    const land = card !== undefined && hasType(chars(state, lib, card), 'land');
    if (card !== undefined) showTo(state, [card], 'all');
    if (card !== undefined) memo.saw = land;
    if (land) moveAll(run, [card], 'hand', 'effect');
    else if (here !== null) putCounters(state, lib, here, '+1/+1', 1, seat);
    if (card !== undefined && !land) {
      memo.scr = card;
      return askFor(run, makePrompt(state, {
        seat, for: run.obj.id, title: 'exploring',
        body: { k: 'yesNo', text: 'Put ' + chars(state, lib, card).name + ' into your graveyard? No: it stays on top of your library.' }, default: { k: 'yesNo', yes: false },
      }));
    }
  } else if (answers[0]?.k === 'yesNo' && answers[0].yes && typeof memo.scr === 'string' && topOf(state, seat, 1)[0] === memo.scr) {
    moveAll(run, [memo.scr], 'graveyard', 'effect');
  }
  noteActed(state, here ?? it.id, 'explores', typeof memo.saw === 'boolean' ? { land: memo.saw } : {});
  if (here !== null) memo.them = [here];
  return 'next';
}
