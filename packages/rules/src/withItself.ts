// "As ~ enters or is turned face up, sacrifice a creature" (ir.ts asEnters besides): the permanent is not among the creatures
// as it enters, for it is not there yet (CR 614.12, 614.13a), but it is one of them as it is turned face up.
import type { EffectIR } from './ir.js';

/** The instructions without the "other" that was added to them for what is entering. */
export function withItself(effect: EffectIR): EffectIR {
  const strip = (x: unknown): unknown => (Array.isArray(x) ? x.map(strip) : typeof x !== 'object' || x === null ? x
    : Object.fromEntries(Object.entries(x).flatMap(([k, v]): [string, unknown][] => (k === 'other' && v === true ? [] : [[k, k === 'abilities' ? v : strip(v)]]))));
  return strip(effect) as EffectIR;
}
