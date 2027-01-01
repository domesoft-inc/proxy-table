// "Whenever a creature you control explores / connives" (CR 701.44, 701.50): the event those abilities
// watch for, after everything the action does.
import { emit } from '../events.js';
import type { KeywordAct } from '../ir.js';
import type { GameState, ObjId } from '../state.js';
import type { Out, Run, StepOf } from './context.js';
import { derivedOf } from './context.js';

export function noteActed(state: GameState, obj: ObjId, act: Exclude<KeywordAct, 'enlists'>): void { emit(state, 'public', { k: 'acted', obj, act }); }

export function acted(run: Run, step: StepOf<'acted'>): Out {
  const it = derivedOf(run, step.what);
  if (it) noteActed(run.state, it.id, step.act);
  return 'next';
}
