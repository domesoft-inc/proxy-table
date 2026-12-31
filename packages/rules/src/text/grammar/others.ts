// Clauses about "the others" and about amounts worked out from two objects (CR 608.2c, 608.2h):
//  - "~ deals 5 damage to target creature and 2 damage to each other creature";
//  - "put a number of +1/+1 counters on ~ equal to the difference";
//  - "~ gains flying and gets +X/+0 until end of turn" (the ability said first).
// effect.ts lists them among its clauses.
import type { Quantity, Ref, StepIR } from '../../ir.js';
import type { P } from './kit.js';
import { lit, map, opt, seq, tok, word } from './kit.js';
import { counterKind } from './counterWords.js';
import { duration } from './duration.js';
import { granted } from './effect.js';
import { filterPhrase, sortFilter } from './filter.js';
import { amount, equalTo } from './quantity.js';
import { objectRef, target } from './target.js';

type Steps = StepIR[];

/**
 * The target takes the first amount, every other object of the kind the second. "Other" is other
 * than the target, which the damage before made "it" (effects/damage.ts): only a target that is
 * an object, never "any target".
 */
const damageAndOthers: P<Steps> = map(
  seq(opt(lit('~')), word('deal', 'deals'), amount, word('damage'), word('to'), target, word('and'), amount, lit('damage to each other'), filterPhrase, opt(lit('with the same controller'))),
  ([, , n, , , to, , m, , f, same]): Steps | null => {
    if (to.t !== 'target' || to.req.what !== 'object' || to.req.max !== 1 || to.req.min !== 1) return null;
    if (same && f.f.controller !== undefined) return null;
    return [{ op: 'damage', n, to, withNext: true }, { op: 'damage', n: m, to: { t: 'each', filter: sortFilter({ ...f.f, ...(same ? { controller: 'controllerOfIt' as const } : {}), notRef: { t: 'it' } }) } }];
  },
);

/** "put a number of +1/+1 counters on ~ equal to the difference": the amount said last. */
const countersEqualTo: P<Steps> = map(
  seq(word('put'), lit('a number of'), counterKind, word('counters'), word('on'), objectRef, equalTo),
  // "on each creature ... equal to that creature's toughness" is a different number for each: not one amount.
  ([, , kind, , , on, n]): Steps | null => (on.t === 'each' && aboutIt(n) ? null : [{ op: 'counters', kind, n, on }]),
);

/** Whether an amount speaks of "it" ("that creature's power"). */
const aboutIt = (q: Quantity): boolean => JSON.stringify(q).includes('"t":"it"');

/** "+X/+0", "+2/+2": a change with an X in it or not. */
const ptChange: P<[Quantity, Quantity]> = tok((tk) => {
  if (tk.k !== 'pt' || !/^[+-]/.test(tk.p) || !/^[+-]/.test(tk.t)) return null;
  const q = (s: string): Quantity | null => {
    const body = s.slice(1);
    if (body === 'X') return s.startsWith('+') ? { x: true } : { times: -1, of: { x: true } };
    return /^\d+$/.test(body) ? (s.startsWith('-') ? 0 - Number(body) : Number(body)) : null;
  };
  const p = q(tk.p);
  const t = q(tk.t);
  return p === null || t === null ? null : [p, t];
});

/**
 * "~ gains flying and gets +X/+0 until end of turn". The ability is given first: the creature is
 * then "it", so that an X about "that creature" is worked out from it (CR 608.2h).
 */
const gainsAndGets: P<Steps> = (t, i, c) => map(
  seq(objectRef, word('gain', 'gains'), granted, word('and'), word('get', 'gets'), ptChange, duration),
  ([what, , abilities, , , [p, tg], dur]): Steps => {
    const again: Ref = what.t === 'target' || what.t === 'each' || what.t === 'oneOf' ? { t: 'it' } : what;
    return [{ op: 'grant', what, abilities, dur }, { op: 'pump', what: again, p, t: tg, dur }];
  },
)(t, i, c);

export const moreClauses: P<Steps>[] = [damageAndOthers, countersEqualTo, gainsAndGets];
