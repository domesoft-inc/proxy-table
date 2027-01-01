// "It can't be regenerated" (CR 701.19c), said of the destruction just before, in every form cards use: "that creature",
// "artifacts destroyed this way", and of a destruction that waits for an "if", a payment or a choice.
import type { EffectIR, StepIR } from '../../ir.js';
import type { P } from './kit.js';
import { alt, lit } from './kit.js';

const ONE = '(creature|permanent|artifact|enchantment|land|planeswalker)';
const SOME = '(creatures|permanents|artifacts|enchantments|lands|planeswalkers)';
export const cantRegenerate: P<unknown> = alt<P<unknown>[]>(
  lit("(it|they) can't be regenerated"),
  lit('(that|the) ' + ONE + " can't be regenerated"),
  lit('(those|the) ' + SOME + " can't be regenerated"),
  lit('(a|an) ' + ONE + " destroyed this way can't be regenerated"),
  lit(SOME + " destroyed this way can't be regenerated"),
);

/** The instructions with their last destruction final; null when they do not end in one. */
export function neverRegenerated(steps: readonly StepIR[]): StepIR[] | null {
  const last = steps[steps.length - 1];
  const inner = (e: EffectIR | undefined): EffectIR | null => { const s = e && neverRegenerated(e.steps); return s ? { ...e, steps: s } : null; };
  let out: StepIR | null = null;
  if (last?.op === 'destroy') out = last.noRegenerate ? null : { ...last, noRegenerate: true };
  else if (last?.op === 'if' && !last.otherwise) { const then = inner(last.then); if (then) out = { ...last, then }; }
  // "If ..., instead destroy that creature. It can't be regenerated": of the two only one destroys.
  else if (last?.op === 'if' && last.otherwise && !JSON.stringify(last.otherwise).includes('"op":"destroy"')) { const then = inner(last.then); if (then) out = { ...last, then }; }
  // "At the beginning of the next end step, destroy that creature. It can't be regenerated": of the destruction that waits (CR 603.7).
  else if (last?.op === 'delayed') { const body = inner(last.body); if (body) out = { ...last, body }; }
  else if (last?.op === 'may' && !last.ifYouDont && !last.whenYouDo) {
    if (last.ifYouDo) { const ifYouDo = inner(last.ifYouDo); if (ifYouDo) out = { ...last, ifYouDo }; } else { const body = inner(last.body); if (body) out = { ...last, body }; }
  } else if (last?.op === 'pay' && !(last.then && last.otherwise)) {
    const then = inner(last.then);
    const otherwise = inner(last.otherwise);
    if (then) out = { ...last, then }; else if (otherwise) out = { ...last, otherwise };
  }
  return out ? [...steps.slice(0, -1), out] : null;
}
