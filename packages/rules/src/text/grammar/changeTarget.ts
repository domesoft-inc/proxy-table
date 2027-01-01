// "Change the target of ..." (CR 115.7): what of, and to what.
import type { StepIR } from '../../ir.js';
import { alt, lit, map, opt, seq, word, type P } from './kit.js';

/** "Change the target of target spell with a single target", "change a target of target spell or ability to ~" (CR 115.7). */
const ON_STACK = alt(
  map(lit('target spell or ability'), () => ({ filter: { zone: 'stack' as const }, orAbility: true as const, text: 'target spell or ability' })),
  map(lit('target spell'), () => ({ filter: { zone: 'stack' as const }, text: 'target spell' })),
  map(lit('target instant or sorcery spell'), () => ({ filter: { types: ['instant' as const, 'sorcery' as const], zone: 'stack' as const }, text: 'target instant or sorcery spell' })),
  map(lit('target activated ability'), () => ({ filter: { zone: 'stack' as const, onStack: ['activated' as const] }, text: 'target activated ability' })),
);
export const changesTarget: P<StepIR[]> = map(seq(word('change'), word('a', 'the'), lit('target of'), ON_STACK, opt(lit('with a single target')), opt(seq(word('to'), lit('~')))), ([, a, , on, single, self]): StepIR[] | null =>
  // "The target" is of one that has only one; "a target" is said only where the new one is named.
  ((a === 'the') !== (single !== undefined) || (a === 'a' && !self) ? null
    : [{ op: 'changeTarget', what: { t: 'target', i: 0, req: { what: 'object', ...on, min: 1, max: 1, ...(single ? { singleTargetSpell: true as const } : {}), text: on.text + (single ? ' with a single target' : '') } }, ...(self ? { to: { t: 'self' as const } } : {}) }]));
