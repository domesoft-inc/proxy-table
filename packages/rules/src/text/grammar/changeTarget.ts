// "Change the target of ..." (CR 115.7): what of, and to what.
import type { ObjectFilter, StepIR } from '../../ir.js';
import { alt, lit, map, opt, punct, seq, word, type P } from './kit.js';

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

/** "Change the target of target spell that targets only ~. The new target must be a creature", "If target spell has only one target and that target is ~, change that spell's target to another creature", "... with a single target if that target is you. The new target must be a player" (CR 115.7). */
const must: P<ObjectFilter | 'player'> = map(seq(punct('.'), lit('the new target must be a'), alt(map(word('player'), () => 'player' as const), map(word('creature'), (): ObjectFilter => ({ types: ['creature'] })))), ([, , m]) => m);
type OnStack = { filter: ObjectFilter; orAbility?: true; text: string };
const changes = (on: OnStack, at: ObjectFilter, more: ObjectFilter | 'player' | undefined, words: string): StepIR[] =>
  [{ op: 'changeTarget', what: { t: 'target', i: 0, req: { what: 'object', ...on, filter: { ...on.filter, ...at }, min: 1, max: 1, singleTargetSpell: true, text: on.text + words } }, ...(more === undefined ? {} : { must: more }) }];
export const changesAimed: P<StepIR[]> = alt<P<StepIR[]>[]>(
  map(seq(lit('change the target of'), ON_STACK, lit('that targets only ~'), opt(must)), ([, on, , m]) => changes(on, { targets: { nameIsSelf: true } }, m, ' that targets only ~')),
  map(seq(word('if'), ON_STACK, lit('has only one target and that target is ~'), punct(','), lit("change that spell's target to another creature")), ([, on]) => changes(on, { targets: { nameIsSelf: true } }, { types: ['creature'] }, ' that targets only ~')),
  map(seq(lit('change the target of'), ON_STACK, lit('with a single target if that target is you'), opt(must)), ([, on, , m]) => changes(on, { targetsYou: true }, m, ' that targets only you')),
);
