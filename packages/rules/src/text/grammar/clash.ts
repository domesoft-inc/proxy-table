// Clashing (CR 701.30), "repeat this process" (CR 608.2c) and "choose odd or even" (CR 608.2d): instructions
// whose next sentence speaks of what came of them (effects/clash.ts).
import type { StepIR } from '../../ir.js';
import { CHOSEN_VALUE, CLASH_WON } from './chanceWords.js';
import type { P } from './kit.js';
import { ahead, alt, end, lit, map, opt, punct, seq, word } from './kit.js';

/**
 * "Clash with an opponent", and what follows if you win. "Repeat this process" is everything the effect says:
 * effect.ts wraps it (processOf). clause: how one instruction is read there.
 */
export const clashes = (clause: P<StepIR[]>): P<StepIR[]> => map(
  seq(lit('clash with an opponent'), opt(seq(punct('.'), lit('if you win'), opt(punct(',')), alt(map(lit('repeat this process'), (): StepIR[] => [{ op: 'again' }]), clause), ahead(alt(punct('.'), end))))),
  ([, won]): StepIR[] | null => {
    const then = won?.[3];
    // "That player" there would be the opponent clashed with, or somebody the text named before.
    if (then && JSON.stringify(then).includes('"thatPlayer"')) return null;
    return [{ op: 'choosePlayer', from: 'opponent' }, { op: 'clash', who: 'thatPlayer' },
      ...(then ? [{ op: 'if' as const, cond: { c: 'compare' as const, a: { bound: CLASH_WON }, cmp: '=' as const, b: 1 }, then: { steps: then } }] : [])];
  });

/** An effect with "repeat this process" in it, as the process it is. */
export const processOf = (steps: StepIR[]): StepIR[] => (JSON.stringify(steps).includes('"op":"again"') ? [{ op: 'process', body: { steps } }] : steps);

/** "Choose odd or even. Return each creature with power of the chosen quality ...": the quality is said only there. */
export const oddOrEven = (clause: P<StepIR[]>): P<StepIR[]> => map(seq(opt(seq(word('then'), opt(punct(',')))), lit('choose odd or even'), punct('.'), clause), ([, , , then]): StepIR[] | null =>
  (JSON.stringify(then).includes('"parity"') && !JSON.stringify(then).includes(CHOSEN_VALUE) ? [{ op: 'chooseValue', of: 'word', options: ['odd', 'even'] }, ...then] : null));
