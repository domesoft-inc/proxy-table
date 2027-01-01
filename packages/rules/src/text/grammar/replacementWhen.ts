// A replacement effect that applies only while something is so (CR 614.1, 611.3a): the condition said
// first ("If an opponent was dealt damage this turn, ~ enters with two +1/+1 counters on it", "during
// your turn, prevent all damage that would be dealt to ~") or last ("~ enters with a +1/+1 counter on
// it if you attacked this turn", "... if you cast it from your hand"). And "you may have ~ enter with a
// +1/+1 counter on it" (CR 702.98a). ReplacementIR.unless holds the condition turned round.
import type { ConditionIR, ReplacementIR } from '../../ir.js';
import type { P } from './kit.js';
import { alt, lit, map, opt, punct, seq, word } from './kit.js';
import { condition, whileFirst } from './condition.js';
import { counterKind } from './counterWords.js';
import { count } from './quantity.js';
import { spentCondition } from './spent.js';

/** "Mana ... was spent to cast it" is a condition of the spell that is entering (replace.ts); condition.ts keeps it to effects. */
const asked: P<ConditionIR> = alt(condition, spentCondition);
const first: P<ConditionIR> = alt(whileFirst, map(seq(word('if'), asked, punct(',')), ([, c]) => c));
const last: P<ConditionIR> = alt<P<ConditionIR>[]>(map(seq(opt(punct(',')), alt(word('if'), lit('as long as')), asked), ([, , c]) => c), map(lit('during your turn'), () => ({ c: 'yourTurn' as const })));

/**
 * With the condition put on it. What a permanent does as it enters is asked before it is there, so
 * nothing about itself can be asked then, but for how the spell it is was cast (replace.ts).
 */
const when = (reps: readonly ReplacementIR[], cond: ConditionIR): ReplacementIR[] | null => {
  const asks = cond.c === 'not' ? cond.cond : cond;
  // (Only what replace.ts asks of the spell: whether its caster is the one it enters under, and from the hand.)
  const cast = asks.c === 'youCast' && !asks.ofIt && (cond.c !== 'not' || (!asks.anyone && asks.from === undefined));
  const words = JSON.stringify(cond);
  if (reps.length === 0 || (!cast && (words.includes('youCast') || words.includes('"c":"manual"')))) return null;
  // What the mana came from is not asked of an entering spell.
  if (words.includes('"spentFrom"')) return null;
  const spent = words.includes('"spent"');
  const fits = reps.every((r) => r.unless === undefined && r.unlessReveal === undefined && r.unlessPayLife === undefined && !r.escaped && !r.optional && r.apply.k !== 'chooseAsEnters' && r.apply.k !== 'entersPrepared' && r.apply.k !== 'entersUnder'
    && (r.event !== 'enter' ? !cast && !spent : r.match.what === 'self' ? !words.includes('"t":"self"') : (!cast || (typeof r.match.what === 'object' && r.match.what.controller === 'you')) && !spent));
  return fits ? reps.map((r) => ({ ...r, unless: cond.c === 'not' ? cond.cond : { c: 'not', cond } })) : null;
};

/** Built from the plain replacement abilities (static.ts entersReplacement), which it wraps. */
export const replacementWhen = (plain: P<ReplacementIR[]>): P<ReplacementIR[]> => alt<P<ReplacementIR[]>[]>(
  map(seq(first, plain), ([cond, reps]) => when(reps, cond)),
  map(seq(plain, last), ([reps, cond]) => when(reps, cond)),
  // "... unless two or more colors of mana were spent to cast it".
  map(seq(plain, opt(punct(',')), word('unless'), asked), ([reps, , , cond]) => when(reps, cond.c === 'not' ? cond.cond : { c: 'not', cond })),
  map(seq(plain, lit("if you didn't cast it from your hand")), ([reps]) => when(reps, { c: 'not', cond: { c: 'youCast', fromHand: true } })),
  // What was not cast had no mana spent on it either (CR 601.2h).
  map(seq(plain, lit("if it wasn't cast or no mana was spent to cast it")), ([reps]) => when(reps, { c: 'compare', a: { spent: 'any', of: 'source' }, cmp: '<=', b: 0 })),
);

export const mayEnterWith: P<ReplacementIR> = map(seq(lit('you may have ~ enter with'), count, opt(word('additional')), counterKind, word('counter', 'counters'), lit('on it')), ([, n, , kind]) =>
  (typeof n !== 'number' ? null : { event: 'enter', match: { what: 'self' }, apply: { k: 'entersWithCounters', kind, n }, optional: true }));
