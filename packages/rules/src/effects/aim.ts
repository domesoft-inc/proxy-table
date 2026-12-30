// "Choose target creature." (CR 115.1): nothing happens; what follows speaks of the target.
import type { Out, Run, StepOf } from './context.js';
import { objectsOf } from './context.js';

/** Only targets that are still legal are spoken of from here on (CR 608.2b). */
export function aim(run: Run, step: StepOf<'aim'>): Out {
  run.memo.them = objectsOf(run, step.what);
  return 'next';
}
