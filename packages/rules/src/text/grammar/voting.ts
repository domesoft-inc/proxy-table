// Voting as cards write it (CR 701.38): "Starting with you, each player votes for grace or sorrow",
// "each player votes for a creature you don't control", "each player secretly votes for up to one
// creature, then those votes are revealed"; and what the votes decide: "for each grace vote", "if
// sorrow gets more votes or the vote is tied", "each creature with the most votes or tied for most
// votes". settleChance.ts keeps an amount or a result only after the vote it speaks of.
import type { ConditionIR, ObjectFilter, Quantity, Ref, StepIR } from '../../ir.js';
import type { P } from './kit.js';
import { ahead, alt, end, lazy, lit, many, map, opt, punct, seq, tok, word } from './kit.js';
import { filterPhrase, sortFilter } from './filter.js';

/** The names of the numbers a vote leaves (effects/vote.ts). */
export const VOTES = 'votes:';
export const AGAINST = 'against:';
export const VOTES_CAST = 'votesCast';

/** Words that begin something other than the name of an option. */
const NO_OPTION: ReadonlySet<string> = new Set(['a', 'an', 'the', 'up', 'any', 'each', 'all', 'target', 'another', 'or', 'and', 'then', 'one', 'no', 'more', 'most', 'that', 'this', 'your', 'you']);
const option: P<string> = tok((tk) => (tk.k === 'word' && tk.n === undefined && /^[a-z][a-z'-]*$/.test(tk.w) && !NO_OPTION.has(tk.w) ? tk.w : null));
const optionList: P<string[]> = map(many(option, alt(seq(punct(','), word('or')), punct(','), word('or')), 2), (all) => (new Set(all).size === all.length ? all : null));

/** What is voted for: permanents, described the way a target is, without a word of "target". */
const described: P<{ filter: ObjectFilter; upTo?: true }> = map(seq(alt(map(lit('up to one'), () => true), map(word('a', 'an'), () => false)), lazy(() => filterPhrase)), ([upTo, f]) =>
  (f.plural || (f.f.zone !== undefined && f.f.zone !== 'battlefield') ? null : { filter: sortFilter(f.f), ...(upTo ? { upTo: true as const } : {}) }));
const revealed = seq(opt(punct(',')), lit('then those votes are revealed'));
const over = ahead(alt(punct('.'), punct(';'), end));

export const voteClauses: P<StepIR[]>[] = [
  map(seq(opt(seq(lit('starting with you'), punct(','))), lit('each player'), opt(word('secretly')), lit('votes for'), alt(map(seq(optionList, ahead(alt(over, punct(',')))), ([options]) => ({ options })), described), opt(revealed), over),
    ([first, , secret, , what, shown]): StepIR[] | null => {
      // A secret vote is revealed once all are in; an open one is taken in turn order from you (CR 701.38a).
      if ((secret === undefined) === (first === undefined) || (secret === undefined) !== (shown === undefined)) return null;
      return [{ op: 'vote', ...what, ...(secret ? { secret: true as const } : {}) }];
    }),
];

/** "for each grace vote", "for each vote for grace". */
export const forEachVote: P<Quantity> = alt<P<Quantity>[]>(
  map(seq(lit('for each'), option, word('vote')), ([, o]) => ({ bound: VOTES + o })),
);
/** "the number of grace votes". */
export const votesAmount: P<Quantity> = map(seq(lit('the number of'), option, word('votes')), ([, o]) => ({ bound: VOTES + o }));

/** "sorrow gets more votes", "... or the vote is tied", "no creature got votes": inside an effect, after the vote. */
export const voteCondition: P<ConditionIR> = alt<P<ConditionIR>[]>(
  map(seq(option, lit('(gets|got) more votes'), opt(lit('or the vote is tied'))), ([o, , tied]) => ({ c: 'compare' as const, a: { bound: VOTES + o }, cmp: tied ? '>=' as const : '>' as const, b: { bound: AGAINST + o } })),
  // Of one type at most: how many votes went to objects of it is a number the vote leaves too.
  map(seq(word('no'), lazy(() => filterPhrase), lit('(got|gets) votes')), ([, f]): ConditionIR | null => {
    const { types, ...rest } = f.f;
    return f.plural || Object.keys(rest).length > 0 || (types?.length ?? 0) > 1 ? null : { c: 'compare', a: { bound: VOTES_CAST + (types?.[0] === undefined ? '' : ':' + types[0]) }, cmp: '=', b: 0 };
  }),
);

/** "each creature with the most votes or tied for most votes". */
export const votedRef: P<Ref> = map(seq(word('each', 'the'), lazy(() => filterPhrase), lit('with the most votes'), lit('or tied for most votes')), ([, f]) => (f.plural ? null : { t: 'voted' as const, ...(Object.keys(f.f).length > 0 ? { only: sortFilter(f.f) } : {}) }));
