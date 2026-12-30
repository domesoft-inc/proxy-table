// The targets the instructions read so far have named, for words that speak of one again by its description.
import type { Ref, StepIR } from '../../ir.js';

type Target = Extract<Ref, { t: 'target' }>;

/** Every object target in the steps, as read (their numbers come later, compile.ts). */
export function targetsIn(steps: readonly StepIR[]): Target[] {
  const out: Target[] = [];
  const visit = (x: unknown): void => {
    if (typeof x !== 'object' || x === null) return;
    if (Array.isArray(x)) { x.forEach(visit); return; }
    const r = x as Target;
    if (r.t === 'target' && r.req?.what === 'object') { out.push(r); return; }
    for (const [k, v] of Object.entries(x)) if (k !== 'abilities') visit(v);
  };
  visit(steps);
  return out;
}
