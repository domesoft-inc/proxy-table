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
import type { AbilityOf, CostIR, ObjectFilter, Ref, StepIR } from '../../ir.js';
import { lex } from '../lexer.js';
import type { P, ParseCtx, Steps } from './kit.js';
import { alt, dash, lit, map, number, opt, punct, seq, whole, word } from './kit.js';
import { cost } from './cost.js';
import type { KeywordRead } from './keyword.js';
import { filterPhrase } from './filter.js';
import { amount } from './quantity.js';
import { objectRef } from './target.js';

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
/** Read whole by its words: the event grammar leaves "by one or more creatures" unread where "those creatures" are spoken of after it, and no rule reads "those cards gain suspend". */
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
    // "Suspend X—{X}{2}{U}. X can't be 0."
    const byX = /^suspend x\s*(.+?)\.\s*x can't be 0\.?$/i.exec(line);
    if (byX) {
      const price = whole(seq(dash, cost))(lex(byX[1] as string), 0, c)?.v[1];
      return price && price.parts.length === 0 && (price.mana ?? []).filter((s) => s.kind === 'x').length === 1 ? { keyword: { kw: 'suspend', x: { x: true }, cost: price } } : null;
    }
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
const exiled: P<Extract<StepIR, { op: 'suspend' }>> = map(seq(word('exile'), alt(objectRef, map(lit('the spell you cast'), (): Ref => ({ t: 'bound', name: 'it' }))), timeCounters), ([, what, n]) =>
  (what.t === 'target' && what.req.what !== 'object' ? null : { op: 'suspend' as const, what, n }));

/** "Exile a nonland card from your hand with a number of time counters on it equal to its mana value" (or X, "where X is its mana value"). */
const byItsValue: P<true> = map(alt(lit('with a number of time counters on it equal to its mana value'), seq(lit('with X time counters on it'), punct(','), lit('where X is its mana value'))), () => true as const);
const fromHand: P<Steps> = map(seq(word('exile'), word('a', 'an'), filterPhrase, byItsValue), ([, , f]) =>
  (f.plural || f.f.zone !== 'hand' || f.f.controller !== 'you' ? null : [{ op: 'chooses', who: 'you', filter: withoutOwner(f.f), n: 1 }, { op: 'suspend', what: { t: 'it' }, n: 'itsManaValue' }]));
const withoutOwner = ({ controller: _c, ...f }: ObjectFilter): ObjectFilter => f;

/** "It gains suspend", "If the exiled card doesn't have suspend, it gains suspend", a sentence of its own: only of a card exiled just before (settleCounterMoves.ts). */
const gainsIt: P<Steps> = map(alt(gains, seq(lit("if the exiled card doesn't have suspend"), opt(punct(',')), lit('it gains suspend')), lit('it gains suspend')), (): Steps => [{ op: 'gainSuspend', what: { t: 'it' } }]);

const travels: P<Steps> = alt(
  map(seq(lit('time travel'), amount, word('times')), ([, n]): Steps => [{ op: 'timeTravel', n }]),
  map(lit('time travel twice'), (): Steps => [{ op: 'timeTravel' }, { op: 'timeTravel' }]),
  map(lit('time travel'), (): Steps => [{ op: 'timeTravel' }]),
);

/** "Remove two time counters from each permanent and each suspended card", "put ... on each permanent with a time counter on it and each suspended card". */
const everywhere: P<Steps> = map(seq(word('put', 'remove'), atLeastOne, lit('time (counter|counters) (on|from) each'), filterPhrase, lit('and each'), filterPhrase), ([verb, n, , a, , b]) =>
  (a.plural || b.plural || (a.f.zone ?? 'battlefield') !== 'battlefield' || b.f.keyword !== 'suspend' ? null
    : [a.f, b.f].map((filter) => ({ op: 'counters' as const, kind: 'time', n, on: { t: 'each' as const, filter }, ...(verb === 'remove' ? { remove: true as const } : {}) }))));

/** "Choose a suspended card you own and remove that many time counters from it": no target. */
const hastens: P<Steps> = map(seq(lit('choose a'), filterPhrase, lit('and remove'), amount, lit('time (counter|counters) from it')), ([, f, , n]) =>
  (f.plural || f.f.keyword !== 'suspend' ? null : [{ op: 'chooses', who: 'you', filter: f.f, n: 1, any: true }, { op: 'counters', kind: 'time', n, on: { t: 'it' }, remove: true }]));

export const suspendClauses: P<Steps>[] = [map(exiled, (s): Steps => [s]), fromHand, gainsIt, travels, everywhere, hastens];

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
export const suspendSentences: P<Steps> = alt(
  map(seq(exiledCut, punct('.'), gains), ([s]): Steps => [{ ...s, gain: true }]),
  // The card exiled to pay for the ability ("{2}, Exile a nonland card from your hand: ..."; settleCounterMoves.ts looks at the cost).
  map(seq(word('put'), atLeastOne, lit('time counters on the exiled card'), punct('.'), gains), ([, n]): Steps => [{ op: 'suspend', what: { t: 'it' }, n, gain: true, paid: true }]),
);

/** "Put two time counters on that card. If it doesn't have suspend, it gains suspend.", of a card exiled just before (aside.ts asks for it only then). */
export const suspendsThat: P<Steps> = map(seq(word('put'), atLeastOne, lit('time (counter|counters) on'), alt(lit('that card'), word('it')), punct('.'), gains), ([, n]): Steps => [{ op: 'suspend', what: { t: 'it' }, n, gain: true }]);
