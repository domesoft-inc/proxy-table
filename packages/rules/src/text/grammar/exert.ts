// "You may exert ~ as it attacks. When you do, ..." (CR 701.43d): a static ability that offers it as an
// attack is declared, and the triggered ability linked to it (CR 607.2h). "If you do" in the place of
// "When you do" is no trigger, and the engine has no moment at which it would be done: not read.
import type { ConditionIR } from '../../ir.js';

/** The line taken apart: whether it is offered only once a turn, and the words of the linked trigger ('' for none). */
export function exertLine(text: string): { once: boolean; then: string } | null {
  const m = /^(?:(if ~ hasn't been exerted this turn, )you may exert (?:it|~)|you may exert ~) as (?:it|~) attacks\.(?:\s*when you do, (\S.*))?$/is.exec(text);
  return m ? { once: m[1] !== undefined, then: m[2] ?? '' } : null;
}

export const NOT_EXERTED: ConditionIR = { c: 'not', cond: { c: 'turnFact', fact: { k: 'exerted', what: { t: 'self' } } } };
