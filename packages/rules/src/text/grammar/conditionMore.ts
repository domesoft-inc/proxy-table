// Conditions about counters of any kind (CR 122.1): "if that creature had a counter on it".
// condition.ts lists them among what an effect may ask about "it".
import type { ConditionIR } from '../../ir.js';
import type { P } from './kit.js';
import { alt, lit, map, number, opt, seq, word } from './kit.js';
import { counterKind } from './counterWords.js';
import { filterPhrase } from './filter.js';

/**
 * "you have more life than each opponent", "you have less life than an opponent" (CR 119.1): your
 * life total against theirs, for every one of them or for one (ConditionIR forPlayer).
 */
export const lifeVersus: P<ConditionIR> = alt(map(
  // "an opponent has more life than you": the same said from the other side.
  seq(alt(map(lit('an opponent'), () => 'anOpponent' as const), map(lit('each opponent'), () => 'eachOpponent' as const)), word('has'), alt(map(word('more'), () => '<' as const), map(word('less'), () => '>' as const)), lit('life than you'), opt(word('do'))),
  ([who, , cmp]): ConditionIR => ({ c: 'forPlayer', who, cond: { c: 'compare', a: { lifeOf: 'you' }, cmp, b: { lifeOf: 'thatPlayer' } } }),
), map(
  seq(lit('you have'), alt(map(word('more'), () => '>' as const), map(word('less'), () => '<' as const)), lit('life than'),
    alt(map(alt(lit('each opponent'), lit('each other player')), () => 'eachOpponent' as const), map(alt(lit('an opponent'), lit('any opponent')), () => 'anOpponent' as const))),
  ([, cmp, , who]): ConditionIR => ({ c: 'forPlayer', who, cond: { c: 'compare', a: { lifeOf: 'you' }, cmp, b: { lifeOf: 'thatPlayer' } } }),
), map(
  // "that opponent has more life than another of your opponents", of the player attacked: one of your opponents has less.
  lit('defending player has more life than another of your opponents'),
  (): ConditionIR => ({ c: 'compare', a: { playersWho: { c: 'compare', a: { lifeOf: 'thatPlayer' }, cmp: '<', b: { lifeOf: 'defendingPlayer' } }, among: 'opponents' }, cmp: '>=', b: 1 }),
), map(
  // CR 508.1: the creatures declared as attackers, with the power they had then.
  seq(lit('you attacked with creatures with total power'), number, lit('or (greater|more) this combat')),
  ([, n]): ConditionIR => ({ c: 'compare', a: { yours: 'attackedPower' }, cmp: '>=', b: n }),
), map(lit('you have max speed'), (): ConditionIR => ({ c: 'compare', a: { yours: 'speed' }, cmp: '>=', b: 4 })), map(lit("it isn't your main phase"), (): ConditionIR => ({ c: 'not', cond: { c: 'mainPhase', whose: 'your' } })), map(lit('a player attacked you during their last turn'), (): ConditionIR => ({ c: 'compare', a: { yours: 'attackedYouLast' }, cmp: '>=', b: 1 })));

/** "that creature has a +1/+1 counter on it", "that creature had a +1/+1 counter on it" (CR 122.1, 608.2h). */
export const kindCounterOnIt: P<ConditionIR> = map(
  seq(alt(word('it'), lit('that (creature|permanent|artifact|land)')), word('has', 'had'), word('a', 'an'), counterKind, lit('counter on it')),
  ([, , , kind]): ConditionIR => ({ c: 'compare', a: { countersOn: { t: 'it' }, kind }, cmp: '>=', b: 1 }),
);

/** "it has a counter on it", "that creature had counters on it": one or more counters, whatever their kind. */
export const anyCounterOnIt: P<ConditionIR> = alt(
  // "If that spell targets a creature you control": what the spell just spoken of targets, or targeted as it left the stack (CR 608.2h).
  map(seq(alt(lit('that spell'), word('it')), word('targets', 'targeted'), word('a', 'an'), filterPhrase), ([, , , f]): ConditionIR | null => (f.plural || (f.f.zone !== undefined && f.f.zone !== 'battlefield') ? null : { c: 'spellTargets', what: { t: 'it' }, filter: f.f })),
  // "If it had no counters on it": of any kind.
  map(lit('it (has|had) no counters on it'), (): ConditionIR => ({ c: 'compare', a: { countersOn: { t: 'it' }, kind: '*' }, cmp: '=', b: 0 })),
  map(
  seq(alt(word('it'), lit('that (creature|permanent|artifact|land)')), word('has', 'had'), alt(seq(word('a'), word('counter')), seq(opt(lit('one or more')), word('counters'))), lit('on it')),
  (): ConditionIR => ({ c: 'compare', a: { countersOn: { t: 'it' }, kind: '*' }, cmp: '>=', b: 1 }),
));
