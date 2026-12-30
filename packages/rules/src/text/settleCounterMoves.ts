// Where "those counters" and "that had a counter put on them this way" (grammar/counterMoves.ts) mean something.
import type { EffectIR, StepIR, TriggerIR } from '../ir.js';

const GONE: readonly string[] = ['dies', 'leaves'];

/**
 * Whether the words stand where the engine knows what they speak of: "its counters" of the one
 * permanent the ability saw leave (CR 122.8, 603.10a), "this way" right after counters were put.
 */
export function counterMovesFit(body: object): boolean {
  const words = JSON.stringify(body);
  if (words.includes('"like":{')) {
    const when = 'when' in body ? body.when as TriggerIR : null;
    if (!when || ![when, ...(when.or ?? [])].every((w) => GONE.includes(w.ev) && !w.oneOrMore)) return false;
  }
  if (!words.includes('"among":true')) return true;
  const fits = (steps: readonly StepIR[]): boolean => steps.every((s, i) => {
    if (s.op === 'chooses' && s.among && s.filter.controller === 'you') return steps[i - 1]?.op === 'proliferate' || steps[i - 1]?.op === 'counters';
    return Object.values(s).every((v) => typeof v !== 'object' || v === null || !Array.isArray((v as { steps?: unknown }).steps) || fits((v as EffectIR).steps));
  });
  return !('effect' in body) || fits((body.effect as EffectIR).steps);
}
