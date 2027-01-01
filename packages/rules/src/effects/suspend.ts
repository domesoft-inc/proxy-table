// Suspend as instructions (CR 702.62): "exile it with three time counters on it. If it doesn't
// have suspend, it gains suspend", and the cast that suspend's last ability makes. suspend.ts has
// the rest of the mechanic.
import { castNow } from './casts.js';
import { chars } from '../characteristics.js';
import { findObject } from '../state.js';
import type { ObjId } from '../state.js';
import { SUSPEND_TAG, exileWithTime, giveSuspend } from '../suspend.js';
import type { Answer } from '../prompts.js';
import type { Out, Run, StepOf } from './context.js';
import { MANUAL, objectsOf, quantity, whole } from './context.js';

/**
 * The cards named are exiled, each with n time counters (CR 122.1: counters on a card in exile).
 * A token ceases to exist there (CR 111.8) and a commander may go to the command zone instead
 * (CR 903.9b): neither gets counters. gain: a card with no suspend of its own is marked as
 * having it for as long as it stays exiled, so its owner counts down and casts it (CR 702.62a).
 */
export function suspend(run: Run, step: StepOf<'suspend'>): Out {
  const { state, lib, memo } = run;
  const n = whole(quantity(run, step.n));
  if (n === null) return MANUAL('Exile it with time counters (the engine could not work out how many).');
  const out: ObjId[] = [];
  for (const id of objectsOf(run, step.what)) {
    const obj = findObject(state, id);
    if (!obj || (obj.zone === 'exile' && step.what.t !== 'it') || obj.zone === 'stack') continue;
    const now = exileWithTime(state, lib, id, n, run.you);
    if (!now) continue;
    if (step.gain && now.kind === 'card' && !chars(state, lib, now.id).keywords.includes('suspend')) giveSuspend(now);
    out.push(now.id);
  }
  memo.them = out;
  return 'next';
}

const CAST: StepOf<'castNow'> = { op: 'castNow', what: { t: 'self' }, free: true, optional: true };

/**
 * CR 702.62a: its owner may cast it without paying its mana cost, and timing does not matter
 * (CR 608.2g). A card that is not cast (its owner would not, no legal target, a rule that forbids)
 * stays exiled with no counters; of a player who gives no answer it is cast. The spell is marked so that a creature gets haste as it enters.
 */
export function castSuspended(run: Run, _step: StepOf<'castSuspended'>, answers: Answer[] | null): Out {
  const { state, memo } = run;
  if (memo.sub === 1) return castNow(run, CAST, answers, true);
  const card = run.self === null ? undefined : findObject(state, run.self);
  // Only from exile: a card that has left it since is another object (CR 400.7).
  if (!card || card.zone !== 'exile') { memo.them = []; return 'next'; }
  const out = castNow(run, CAST, answers, true);
  const casting = state.casting;
  if (out === 'asked' && casting?.nested) {
    const spell = findObject(state, casting.obj);
    if (spell?.stack?.way) spell.stack.way.tag = SUSPEND_TAG;
  }
  return out;
}
