// "also" in front of "deals": a wording, not an instruction. effect.ts lists it among its clauses.
import type { ConditionIR, EffectIR, StepIR } from '../../ir.js';
import type { Token } from '../lexer.js';
import type { P } from './kit.js';
import { clause } from './effect.js';

type Steps = StepIR[];

/**
 * "If this spell was kicked, that creature also deals damage ... to any target": "also" between
 * who deals the damage and "deals" adds nothing to the instruction (CR 608.2c), so the clause is
 * read without it.
 */
export const alsoDeals: P<Steps> = (t, i, c) => {
  for (let k = i + 1; k < Math.min(t.length - 1, i + 6); k++) {
    const tk = t[k];
    const verb = t[k + 1];
    if (!tk || tk.k !== 'word' || tk.w !== 'also' || !verb || verb.k !== 'word' || (verb.w !== 'deals' && verb.w !== 'deal')) continue;
    const r = clause([...t.slice(0, k), ...t.slice(k + 1)], i, c);
    return r && r.i > k && r.v.length === 1 && r.v[0]?.op === 'damage' ? { v: r.v, i: r.i + 1 } : null;
  }
  return null;
};


/** Conditions that say something of the spell itself: how it was cast or what was paid for it (CR 702.33d, 702.194b). */
const OF_THE_SPELL: readonly ConditionIR['c'][] = ['kicked', 'extraPaid', 'castFromZone', 'castHow'];

/**
 * "If this spell was kicked, it [also] deals ...": "it" is the spell the condition spoke of, not
 * what an earlier instruction did something to, so the damage has the spell as its source.
 */
export function spellDeals(cond: ConditionIR, t: readonly Token[], i: number, then: EffectIR): EffectIR {
  const it = t[i];
  const next = t[i + 1];
  const verb = next?.k === 'word' && next.w === 'also' ? t[i + 2] : next;
  const first = then.steps[0];
  if (!OF_THE_SPELL.includes(cond.c) || it?.k !== 'word' || it.w !== 'it' || verb?.k !== 'word' || verb.w !== 'deals') return then;
  if (first?.op !== 'damage' || first.from?.t !== 'it') return then;
  const { from: _from, ...rest } = first;
  return { steps: [rest, ...then.steps.slice(1)] };
}
