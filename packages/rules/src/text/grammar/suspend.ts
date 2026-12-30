// Suspend and time counters as cards write them (CR 702.62):
//  - the keyword line "Suspend 3—{R}" (keyword.ts lists suspendKeywordReads);
//  - the same line written without its number, where the reminder text beside it says how many
//    time counters ("Suspend- {2} (... pay {2} and exile it with two time counters on it. ...)"):
//    the number is the card's own word, read only when the reminder says it once and names the
//    same cost; without that the line stays by hand (readSuspend, called by compile.ts);
//  - "exile target creature with three time counters on it. If it doesn't have suspend, it gains
//    suspend." as an instruction (suspendClauses, listed by effect.ts);
//  - one whole ability whose words only make sense together: "Whenever ~ becomes blocked by one
//    or more creatures, exile those creatures with three time counters on them. If they don't have
//    suspend, they gain suspend." "Those creatures" are the ones blocking it, which no other
//    reader of the trigger knows, so it is read whole or not at all.
import type { AbilityOf, CostIR, ObjectFilter, StepIR } from '../../ir.js';
import { lex } from '../lexer.js';
import type { P, ParseCtx } from './kit.js';
import { alt, lit, map, number, opt, punct, seq, whole, word } from './kit.js';
import { cost } from './cost.js';
import type { KeywordRead } from './keyword.js';
import { objectRef } from './target.js';

type Steps = StepIR[];
const dash = opt(alt(punct('—'), punct('-'), punct(':')));
const atLeastOne: P<number> = map(number, (n) => (Number.isInteger(n) && n >= 1 ? n : null));

/** "Suspend 3—{R}", "Suspend 2 {1}{U}". */
export const suspendKeywordReads: P<KeywordRead>[] = [
  map(seq(word('suspend'), atLeastOne, dash, cost), ([, n, , c]) => ({ kw: 'suspend' as const, n, cost: c })),
];

const sameCost = (a: CostIR, b: CostIR): boolean => JSON.stringify(a) === JSON.stringify(b);

/** "with three time counters on it", anywhere in a reminder: every number said so. */
function countersSaid(reminder: string): number[] {
  const toks = lex(reminder);
  const found: number[] = [];
  const p = seq(word('with'), alt(atLeastOne, map(word('a'), () => 1)), word('time'), word('counter', 'counters'));
  for (let i = 0; i < toks.length; i++) {
    const r = p(toks, i, { ownSubtypes: [], compileQuoted: () => [] });
    if (r) found.push(r.v[1]);
  }
  return found;
}

/** "pay {2}" in a reminder: the costs it names. */
function costsSaid(reminder: string, c: ParseCtx): CostIR[] {
  const toks = lex(reminder);
  const found: CostIR[] = [];
  const p = seq(word('pay'), cost);
  for (let i = 0; i < toks.length; i++) {
    const r = p(toks, i, c);
    if (r) found.push(r.v[1]);
  }
  return found;
}

const BLOCKERS: ObjectFilter = { types: ['creature'], blocking: true, inCombatWith: { t: 'self' } };
const BLOCKED_BY_SOME = /^Whenever ~ becomes blocked by one or more creatures, exile (?:those creatures with (\w+) time counters? on them|each creature blocking ~ with (\w+) time counters? on it)\. (?:If they (?:don['’]t|do not) have suspend, they|Those cards) gain suspend\.?$/i;

export type SuspendRead = { keyword: KeywordRead } | { triggered: Omit<AbilityOf<'triggered'>, 'conf' | 'span'> };

/**
 * A line only this file reads: the suspend keyword without its number (from the reminder), or the
 * "becomes blocked by one or more creatures" ability. null for anything else, and for either of
 * them when a part does not read.
 */
export function readSuspend(text: string, reminders: readonly string[], c: ParseCtx): SuspendRead | null {
  const line = text.trim();
  if (/^suspend\b/i.test(line)) {
    const read = whole(seq(word('suspend'), dash, cost))(lex(line.replace(/\.$/, '')), 0, c)?.v;
    if (!read || reminders.length === 0) return null;
    const price = read[2];
    const said = reminders.join(' ');
    const counts = countersSaid(said);
    // The reminder must say the number once, and the cost it names must be the one on the line.
    if (counts.length !== 1) return null;
    const prices = costsSaid(said, c);
    if (prices.length !== 1 || !sameCost(prices[0] as CostIR, price)) return null;
    return { keyword: { kw: 'suspend', n: counts[0] as number, cost: price } };
  }
  const m = BLOCKED_BY_SOME.exec(line);
  if (m) {
    const n = whole(atLeastOne)(lex((m[1] ?? m[2]) as string), 0, c)?.v;
    if (n === undefined) return null;
    return { triggered: {
      kind: 'triggered', when: { ev: 'becomesBlocked', filter: { nameIsSelf: true } }, optional: false,
      effect: { steps: [{ op: 'suspend', what: { t: 'each', filter: BLOCKERS }, n, gain: true }] },
    } };
  }
  return null;
}

const gains = alt(
  seq(alt(lit("if it doesn't have suspend"), lit('if it does not have suspend')), opt(punct(',')), lit('it gains suspend')),
  seq(alt(lit("if they don't have suspend"), lit('if they do not have suspend')), opt(punct(',')), lit('they gain suspend')),
);
const timeCounters: P<number> = map(seq(word('with'), alt(atLeastOne, map(word('a'), () => 1)), word('time'), word('counter', 'counters'), word('on'), word('it', 'them')), ([, n]) => n);

/**
 * "Exile target creature with three time counters on it[. If it doesn't have suspend, it gains
 * suspend]". Without the second sentence the card is exiled with the counters and nothing counts
 * them down, as the words say.
 */
const exiled: P<Extract<StepIR, { op: 'suspend' }>> = map(seq(word('exile'), objectRef, timeCounters), ([, what, n]) =>
  (what.t === 'target' && what.req.what !== 'object' ? null : { op: 'suspend' as const, what, n }));

export const suspendClauses: P<Steps>[] = [map(exiled, (s): Steps => [s])];

/**
 * The same with the words cut where the counters begin: "target creature with a time counter on
 * it" is also a description of the creature, and the sentence about suspend that follows says
 * which of the two is meant.
 */
const exiledCut: P<Extract<StepIR, { op: 'suspend' }>> = (toks, i, c) => {
  if (!word('exile')(toks, i, c)) return null;
  for (let j = i + 2; j < toks.length; j++) {
    const tk = toks[j];
    if (tk?.k === 'punct' && tk.p === '.') return null;
    const n = timeCounters(toks, j, c);
    if (!n) continue;
    const what = whole(objectRef)(toks.slice(i + 1, j), 0, c)?.v;
    if (!what || (what.t === 'target' && what.req.what !== 'object')) return null;
    return { v: { op: 'suspend', what, n: n.v }, i: n.i };
  }
  return null;
};

/** The two sentences together, which run over a full stop (effect.ts acrossSentences). */
export const suspendSentences: P<Steps> = map(seq(exiledCut, punct('.'), gains), ([s]): Steps => [{ ...s, gain: true }]);

/** "Put two time counters on that card. If it doesn't have suspend, it gains suspend.", of a card exiled just before (aside.ts asks for it only then). */
export const suspendsThat: P<Steps> = map(seq(word('put'), atLeastOne, lit('time (counter|counters) on'), alt(lit('that card'), word('it')), punct('.'), gains), ([, n]): Steps => [{ op: 'suspend', what: { t: 'it' }, n, gain: true }]);
