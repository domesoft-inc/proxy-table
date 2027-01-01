// Enlist (CR 702.154a): the static ability that offers its cost as an attack is declared, and the
// triggered ability linked to it (CR 607.2h). The engine offers one enlist for each attacker: no card and no
// effect it reads gives a creature a second one (CR 702.154d).
import type { ConditionIR, Ref, StaticIR, TriggerIR, EffectIR } from '../../ir.js';
import type { P } from './kit.js';
import { alt, lit, map, seq, word } from './kit.js';

export const enlistLine = (text: string): boolean => /^enlist\.?$/i.test(text.trim());

export const ENLIST: { may: StaticIR; when: TriggerIR; effect: EffectIR } = {
  may: { rule: { k: 'mayEnlist', affected: { t: 'self' } } },
  when: { ev: 'enlists', filter: { nameIsSelf: true } },
  effect: { steps: [{ op: 'pump', what: { t: 'self' }, p: { stat: 'power', of: { t: 'bound', name: 'enlisted' } }, t: 0, dur: 'untilEOT' }] },
};

/** "It enlisted a creature this combat". */
export const enlistedCondition: P<ConditionIR> = map(
  seq(alt(map(word('it'), (): Ref => ({ t: 'it' })), map(lit('~'), (): Ref => ({ t: 'self' }))), lit('enlisted a creature this combat')),
  ([what]) => ({ c: 'turnFact', fact: { k: 'enlisted', what } }));
