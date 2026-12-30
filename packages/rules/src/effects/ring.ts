// "The Ring tempts you" as an instruction (CR 701.54a; ring.ts).
import { makePrompt } from '../agenda.js';
import { allChars, controllerOf } from '../characteristics.js';
import type { Answer } from '../prompts.js';
import { bearRing, growRing, ringTempted } from '../ring.js';
import { hasType } from '../state.js';
import type { Out, Run, StepOf } from './context.js';
import { askFor, chosenOf } from './context.js';

export function ringTempts(run: Run, _step: StepOf<'ringTempts'>, answers: Answer[] | null): Out {
  const { state, lib, memo, you } = run;
  if (!answers) growRing(state, you);
  const mine = allChars(state, lib, 'battlefield').filter((d) => d.controller === you && hasType(d, 'creature')).map((d) => d.id);
  if (!answers && mine.length > 1) {
    return askFor(run, makePrompt(state, {
      seat: you, for: run.obj.id, title: 'choosing a Ring-bearer',
      body: { k: 'chooseObjects', from: mine, min: 1, max: 1, text: 'Choose a creature you control to be your Ring-bearer.' }, default: { k: 'chooseObjects', objs: mine.slice(0, 1) },
    }));
  }
  const id = chosenOf(answers, 0).find((x) => mine.includes(x)) ?? mine[0];
  if (id !== undefined) bearRing(state, you, id, (o) => controllerOf(state, lib, o));
  memo.them = id === undefined ? [] : [id];
  ringTempted(state, you, id ?? null);
  return 'next';
}
