// "Put up to X +1/+0 counters on ~. This ability can't cause the total ... to be greater than four" (CR 122.1, 608.2d).
import { makePrompt } from '../agenda.js';
import type { Answer } from '../prompts.js';
import { putCounters } from '../replaceTasks.js';
import { findObject } from '../state.js';
import { MANUAL, askFor, quantity, whole, type Out, type Run, type StepOf } from './context.js';

export function windUp(run: Run, step: StepOf<'windUp'>, answers: Answer[] | null): Out {
  const { state, lib } = run;
  const me = run.self === null ? undefined : findObject(state, run.self);
  if (me?.zone !== 'battlefield') return 'next';
  const n = whole(quantity(run, step.n));
  if (n === null) return MANUAL('Put the counters on it (the engine could not work out how many).');
  const max = Math.min(n, step.total - (me.counters[step.kind] ?? 0));
  if (max <= 0) return 'next';
  const a = answers?.[0];
  if (!a) {
    return askFor(run, makePrompt(state, {
      seat: run.you, for: run.obj.id, title: 'choosing how many counters',
      body: { k: 'chooseNumber', min: 0, max, text: 'Put how many ' + step.kind + ' counters, up to ' + max + '?' }, default: { k: 'chooseNumber', n: max },
    }));
  }
  const many = a.k === 'chooseNumber' ? Math.max(0, Math.min(max, a.n)) : max;
  if (many > 0) putCounters(state, lib, me.id, step.kind, many, run.you, 0, undefined, false, false, step.total);
  run.memo.them = [me.id];
  return 'next';
}
