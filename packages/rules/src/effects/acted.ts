// "Whenever a creature you control explores / connives" (CR 701.44, 701.50): the event those abilities
// watch for, after everything the action does.
import { emit } from '../events.js';
import type { KeywordAct } from '../ir.js';
import type { GameState, ObjId, Seat } from '../state.js';
import { findObject } from '../state.js';
import type { Out, Run, StepOf } from './context.js';
import { derivedOf } from './context.js';

export function noteActed(state: GameState, obj: ObjId, act: Exclude<KeywordAct, 'enlists'>, more: { land?: boolean; given?: ObjId } = {}): void { emit(state, 'public', { k: 'acted', obj, act, ...more }); }

/** CR 701.23f: the player searched their own library, or the part of it an effect leaves them. */
export const noteSearch = (state: GameState, seat: Seat): void => { emit(state, 'public', { k: 'did', act: 'searches', seat }); };

export function acted(run: Run, step: StepOf<'acted'>): Out {
  const it = derivedOf(run, step.what);
  // CR 702.100b, 702.149c: a creature evolves, or trains, when the counter is put on it, so not once it has gone.
  if ((step.act === 'evolves' || step.act === 'trains') && (!it || findObject(run.state, it.id)?.zone !== 'battlefield')) return 'next';
  if (it) noteActed(run.state, it.id, step.act);
  return 'next';
}
