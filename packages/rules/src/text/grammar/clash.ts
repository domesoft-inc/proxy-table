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
  seq(opt(lit('you may')), lit('clash with an opponent'), opt(seq(punct('.'), lit('if you win'), opt(punct(',')), alt(map(lit('repeat this process'), (): StepIR[] => [{ op: 'again' }]), clause), ahead(alt(punct('.'), end))))),
  ([may, , won]): StepIR[] | null => {
    const then = won?.[3];
    // "That player" there would be the opponent clashed with, or somebody the text named before.
    if (then && JSON.stringify(then).includes('"thatPlayer"')) return null;
    if (may && JSON.stringify(then ?? []).includes('"op":"again"')) return null;
    const all: StepIR[] = [{ op: 'choosePlayer', from: 'opponent' }, { op: 'clash', who: 'thatPlayer' },
      ...(then ? [{ op: 'if' as const, cond: { c: 'compare' as const, a: { bound: CLASH_WON }, cmp: '=' as const, b: 1 }, then: { steps: then } }] : [])];
    return may ? [{ op: 'may', who: 'you', body: { steps: all } }] : all;
  });

const BY_HAND = { op: 'manual' as const, text: 'Repeat the process.' };
/** An effect with "repeat this process" in it, as the process it is. */
export const processOf = (steps: StepIR[]): StepIR[] => {
  // "Repeat the following process X times. ...": all that is said after it (CR 608.2c).
  const at = steps.findIndex((s) => s.op === 'process' && s.times !== undefined && s.body.steps.length === 0);
  const head = steps[at];
  if (head?.op === 'process') {
    // What is said before it may be a process of its own ("Draw a card. Repeat this process two more times."), done by then.
    const before = processOf(steps.slice(0, at));
    const body = steps.slice(at + 1);
    return body.length === 0 || /"op":"(?:again|process)"/.test(JSON.stringify(body)) || before.some((s) => s.op === 'manual' && s.text === BY_HAND.text) ? [BY_HAND] : [...before, { ...head, body: { steps: body } }];
  }
  // "Repeat this process six more times": all that is said before it, once and then that many times; anything after it is not part of it.
  const last = steps.findIndex((s) => s.op === 'again' && s.more !== undefined);
  const more = steps[last];
  if (more?.op === 'again' && more.more !== undefined) {
    const body = steps.slice(0, last);
    return last === 0 || /"op":"(?:again|process)"/.test(JSON.stringify([body, steps.slice(last + 1)])) ? [BY_HAND]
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
const wrapped = (steps: StepIR[]): StepIR[] => (times(steps) === 0 ? steps : runs(steps) ? [{ op: 'process', body: { steps } }] : [BY_HAND]);

const times = (v: unknown): number => JSON.stringify(v).split('"op":"again"').length - 1;
/** Inside which instructions the process may be told to go on, and under which of their parts: none of an ability made on the way. */
const WITHIN: Readonly<Record<string, readonly string[]>> = { if: ['then', 'otherwise'], may: ['body', 'ifYouDo', 'ifYouDont'], pay: ['then', 'otherwise'], flip: ['win', 'lose'] };
function found(s: StepIR): Extract<StepIR, { op: 'again' }> | null {
  if (s.op === 'again') return s;
  for (const k of WITHIN[s.op] ?? []) for (const x of (s as unknown as Record<string, { steps?: StepIR[] } | undefined>)[k]?.steps ?? []) { const f = found(x); if (f) return f; }
  return null;
}
/**
 * Whether "repeat this process" is said so that the engine can do it: once, with a process before it, with something that
 * ends it, and with nothing after it that speaks of what all the rounds did.
 */
function runs(steps: readonly StepIR[]): boolean {
  const at = steps.findIndex((s) => times(s) > 0);
  const own = steps[at];
  const it = own && times(steps) === 1 && !steps.some((s) => s.op === 'modal') ? found(own) : null;
  if (!own || !it || (it.once ? at === 0 : own.op === 'again')) return false;
  return !/"t":"(?:it|result|aside)"|"result"|"bound"/.test(JSON.stringify(steps.slice(at + 1)));
}

/** "Choose odd or even. Return each creature with power of the chosen quality ...": the quality is said only there. */
export const oddOrEven = (clause: P<StepIR[]>): P<StepIR[]> => map(seq(opt(seq(word('then'), opt(punct(',')))), lit('choose odd or even'), punct('.'), clause), ([, , , then]): StepIR[] | null =>
  (JSON.stringify(then).includes('"parity"') && !JSON.stringify(then).includes(CHOSEN_VALUE) ? [{ op: 'chooseValue', of: 'word', options: ['odd', 'even'] }, ...then] : null));
