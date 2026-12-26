// "The owner of target permanent shuffles it into their library" (CR 701.24, 400.3).
import type { StepIR } from '../ir.js';
import type { Seat } from '../state.js';
import { chars } from '../characteristics.js';
import * as zones from '../zones.js';
import type { Out, Run } from './context.js';
import { IT_OWNER, moveAll, objectsOf } from './context.js';

export function shuffleInto(run: Run, step: Extract<StepIR, { op: 'shuffleInto' }>): Out {
  const { state, lib, memo } = run;
  const ids = objectsOf(run, step.what);
  if (ids.length === 0) return 'next';
  const owners: Seat[] = [];
  for (const id of ids) {
    const was = chars(state, lib, id);
    if (!owners.includes(was.owner)) owners.push(was.owner);
    // "Its owner" from here on is this permanent's, whatever becomes of it: a shuffled card is a new
    // object (CR 400.7) and a token is gone (CR 111.7).
    run.st.bindings[IT_OWNER] = { player: was.owner };
  }
  moveAll(run, ids, 'library', 'effect');
  // CR 701.24c: the library is shuffled even if nothing reached it.
  for (const seat of owners) zones.shuffleLibrary(state, lib, seat);
  memo.them = [];
  return 'next';
}
