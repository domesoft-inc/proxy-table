// Clashing (CR 701.30), "repeat this process" (CR 608.2c) and "choose odd or even" (CR 608.2d): instructions
// whose next sentence speaks of what came of them (effects/clash.ts).
import type { StepIR } from '../../ir.js';
import { CHOSEN_VALUE, CLASH_WON } from './chanceWords.js';
import type { P } from './kit.js';
import { ahead, alt, end, lit, map, number, opt, punct, seq, word } from './kit.js';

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
export const processOf = (steps: StepIR[]): StepIR[] => {
  // "Repeat the following process X times. ...": all that is said after it (CR 608.2c).
  const at = steps.findIndex((s) => s.op === 'process' && s.times !== undefined && s.body.steps.length === 0);
  const head = steps[at];
  if (head?.op === 'process') return at === steps.length - 1 || /"op":"(?:again|process)"/.test(JSON.stringify(steps.slice(at + 1))) ? [{ op: 'manual', text: 'Repeat the process.' }] : [...steps.slice(0, at), { ...head, body: { steps: steps.slice(at + 1) } }];
  // "Repeat this process six more times": all that is said before it, once and then that many times; anything after it is not part of it.
  const last = steps.findIndex((s) => s.op === 'again' && s.more !== undefined);
  const more = steps[last];
  if (more?.op === 'again' && more.more !== undefined) {
    const body = steps.slice(0, last);
    return last === 0 || /"op":"(?:again|process)"/.test(JSON.stringify([body, steps.slice(last + 1)])) ? [{ op: 'manual', text: 'Repeat the process.' }]
      : [{ op: 'process', body: { steps: body }, times: typeof more.more === 'number' ? more.more + 1 : { minus: [more.more, -1] } }, ...steps.slice(last + 1)];
  }
  return wrapped(steps);
};
const REPEATS = alt(map(seq(lit('repeat the following process'), number, word('times')), ([, n]): StepIR => ({ op: 'process', body: { steps: [] }, times: n })),
  map(lit('repeat the following process x times'), (): StepIR => ({ op: 'process', body: { steps: [] }, times: { x: true } })),
  map(seq(opt(word('then')), lit('repeat this process'), number, lit('more times')), ([, , n]): StepIR => ({ op: 'again', more: n })),
  map(seq(opt(word('then')), lit('repeat this process x more times')), (): StepIR => ({ op: 'again', more: { x: true } })),
  // Whether to go on is asked each time round (CR 608.2d).
  map(lit('you may repeat this process any number of times'), (): StepIR => ({ op: 'may', who: 'you', body: { steps: [{ op: 'again' }] } })));
/** A sentence that says how often the process is carried out. */
export const repeats: P<StepIR> = REPEATS;
/** "If you do, draw a card and repeat this process": only under an "if", and as the last thing said; anything else stays by hand. */
export const repeatIt: P<StepIR[]> = map(seq(lit('repeat this process'), ahead(alt(punct('.'), end))), () => [{ op: 'again' }]);
const again = (s: StepIR | undefined): boolean => JSON.stringify(s ?? null).includes('"op":"again"');
const wrapped = (steps: StepIR[]): StepIR[] => (!steps.some(again) ? steps
  : steps.some((s) => s.op === 'again') || steps.slice(0, -1).some(again) ? [{ op: 'manual', text: 'Repeat the process.' }] : [{ op: 'process', body: { steps } }]);

/** "Choose odd or even. Return each creature with power of the chosen quality ...": the quality is said only there. */
export const oddOrEven = (clause: P<StepIR[]>): P<StepIR[]> => map(seq(opt(seq(word('then'), opt(punct(',')))), lit('choose odd or even'), punct('.'), clause), ([, , , then]): StepIR[] | null =>
  (JSON.stringify(then).includes('"parity"') && !JSON.stringify(then).includes(CHOSEN_VALUE) ? [{ op: 'chooseValue', of: 'word', options: ['odd', 'even'] }, ...then] : null));
