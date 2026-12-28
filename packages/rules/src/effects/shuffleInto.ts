// "The owner of target permanent shuffles it into their library" (CR 701.24, 400.3).
import type { StepIR } from '../ir.js';
import type { Seat } from '../state.js';
import { chars } from '../characteristics.js';
import * as zones from '../zones.js';
import type { Out, Run, StepOf } from './context.js';
import { IT_OWNER, moveAll, objectsOf } from './context.js';

export function shuffleInto(run: Run, step: Extract<StepIR, { op: 'shuffleInto' }>): Out {
  const { state, lib, memo } = run;
  const ids = objectsOf(run, step.what);
  // A graveyard shuffled into its library: the shuffle happens even when nothing was there (CR 701.24c).
  if (ids.length === 0) return step.what.t === 'each' && step.what.filter.zone === 'graveyard' && step.what.filter.controller === 'you' ? shuffleLibraries(run, { op: '_shuffleLibraries', seats: [run.you] }) : 'next';
  const owners: Seat[] = [];
  for (const id of ids) {
    const was = chars(state, lib, id);
    if (!owners.includes(was.owner)) owners.push(was.owner);
    // "Its owner" from here on is this permanent's, whatever becomes of it: a shuffled card is a new
    // object (CR 400.7) and a token is gone (CR 111.7).
    run.st.bindings[IT_OWNER] = { player: was.owner };
  }
  moveAll(run, ids, 'library', 'effect');
  memo.them = [];
  // A move that waits on a choice (a commander's owner saying whether it goes to the command zone
  // instead, CR 903.9b): the library is shuffled once that is settled, so that a card which does go
  // there is shuffled in with the rest. The instructions after this one wait with it.
  if (state.pending) return [{ op: '_shuffleLibraries', seats: owners }];
  return shuffleLibraries(run, { op: '_shuffleLibraries', seats: owners });
}

/** CR 701.24c: each library is shuffled even if nothing reached it. */
export function shuffleLibraries(run: Run, step: StepOf<'_shuffleLibraries'>): Out {
  for (const seat of step.seats) zones.shuffleLibrary(run.state, run.lib, seat);
  return 'next';
}
