// "Excess damage is dealt to that creature's controller instead" (CR 120.4a), said of the damage in the
// sentence before.
import type { StepIR } from '../../ir.js';
import type { P } from './kit.js';
import { alt, lit, map, opt, punct, seq } from './kit.js';

/** What the sentence asks of the source: trample, or nothing. */
export const excessSentence: P<'trample' | 'always'> = map(
  seq(opt(seq(lit('if the creature you control has trample'), opt(punct(',')))), lit('excess damage is dealt to'), alt(lit("that creature's controller"), lit("its controller")), lit('instead')),
  ([lead]) => (lead === undefined ? 'always' : 'trample'));

/** Marks the damage just before; null when it is not one amount to one creature, or its source is not the creature the sentence names. */
export function spillsOver(steps: readonly StepIR[], when: 'trample' | 'always'): StepIR[] | null {
  const last = steps[steps.length - 1];
  if (last?.op !== 'damage' || last.divide || last.random || last.spill || last.to.t !== 'target' || last.to.req.what !== 'object' || last.to.req.max !== 1) return null;
  if (when === 'trample' && !(last.from?.t === 'target' && last.from.req.max === 1 && last.from.req.filter?.controller === 'you' && last.to.req.filter?.controller !== 'you')) return null;
  return [...steps.slice(0, -1), { ...last, spill: when }];
}
