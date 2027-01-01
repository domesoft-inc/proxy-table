// Explore (CR 701.44a): the permanent's controller reveals the top card of their library. A land
// goes to their hand; with anything else, or no card at all, the permanent gets a +1/+1 counter and
// its controller may put the card into their graveyard. acted tells "whenever ~ explores".
import { makePrompt } from '../agenda.js';
import { chars } from '../characteristics.js';
import type { Answer } from '../prompts.js';
import { chooseNext, exploreEffects, markUsed, orderPrompt } from '../replace.js';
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
  // One effect at a time (CR 616.1): its controller says which where two or more could apply, and whatever exploring comes
  // of it is asked again about the rest (CR 614.5, 616.1f). settled: those that have applied; no more than six double it.
  const used = step.settled ?? [];
  const picked = answers?.[0]?.k === 'replacement' ? answers[0].choice : null;
  if (!answers || picked !== null) {
    const next = chooseNext(used.length < 6 ? exploreEffects(state, lib, it, used) : [], { picks: picked === null ? [] : [picked], used: 0 });
    if (next && 'ask' in next) return askFor(run, orderPrompt(state, { seat, options: next.ask }));
    if (next) {
      markUsed(state, next.one);
      const again = { op: 'explore' as const, what: step.what, settled: [...used, next.one.key] };
      const a = next.one.rep.apply;
      return a.k === 'change' ? Array.from({ length: a.times ?? 1 }, () => again) : [{ op: 'scry' as const, who: seat === run.you ? 'you' as const : 'controllerOfIt' as const, n: 1 }, again];
    }
    answers = null;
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
