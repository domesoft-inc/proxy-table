// "For each of those cards that are still exiled" (Quantity stillExiled) has cards to count only in
// the body of a delayed trigger that an effect makes straight after exiling cards to be played
// (effects/flow.ts hands it their ids). Anywhere else the words are not read.
import type { EffectIR, StepIR } from '../ir.js';
import { ownWords } from './settleCast.js';
import type { AbilityBody } from './templates/table.js';

const SAID = '"stillExiled"';
const INNER = ['body', 'ifYouDo', 'whenYouDo', 'ifYouDont', 'win', 'lose', 'then', 'otherwise'] as const;

function ok(steps: readonly StepIR[]): boolean {
  return steps.every((s, i) => {
    if (!ownWords(s).includes(SAID)) return true;
    const before = steps[i - 1];
    if (s.op === 'delayed' && before?.op === 'impulse' && !s.watch && !ownWords({ ...s, body: null }).includes(SAID)) return true;
    // Deeper down the same holds, among the instructions of that branch.
    const rec = s as unknown as Record<string, unknown>;
    if (s.op === 'delayed' || ownWords(Object.fromEntries(Object.entries(rec).filter(([k]) => !(INNER as readonly string[]).includes(k) && k !== 'modes'))).includes(SAID)) return false;
    return INNER.every((key) => { const inner = rec[key] as EffectIR | undefined; return !inner || ok(inner.steps); }) && (s.op !== 'modal' || s.modes.every((m) => ok(m.steps)));
  });
}

/** null when the words are said where the engine has no such cards. */
export function settleExiled(body: AbilityBody): AbilityBody | null {
  if (!ownWords(body).includes(SAID)) return body;
  if (body.kind !== 'spell' && body.kind !== 'activated' && body.kind !== 'triggered') return null;
  return ok(body.effect.steps) ? body : null;
}
