// Choices made in secret and shown together, and what they decide: "each player secretly chooses a number 0 or greater,
// then ...", "each opponent secretly chooses silence or snitch", "for each vote an opponent received" (CR 101.4a, 701.38).
// settleChance.ts keeps what speaks of such a choice only after one.
import type { ConditionIR, Quantity, StepIR } from '../../ir.js';
import type { P } from './kit.js';
import { alt, lit, many, map, number, opt, punct, seq, tok, word } from './kit.js';

type Steps = StepIR[];
type Said = Extract<Quantity, { said: unknown }>;
const said = (who: Said['said']): Said => ({ said: who });
const is = (a: Quantity, cmp: '=' | '!=' | '>=', b: Quantity): ConditionIR => (cmp === '!=' ? { c: 'not', cond: { c: 'compare', a, cmp: '=', b } } : { c: 'compare', a, cmp, b });

const votes = (who: Said['said']): Said => ({ said: who, votes: true });
const name: P<string> = tok((tk) => (tk.k === 'word' && tk.n === undefined && /^[a-z]+$/.test(tk.w) && !['a', 'an', 'the', 'or', 'number', 'one', 'another'].includes(tk.w) ? tk.w : null));
const shown = alt(
  seq(opt(punct(',')), lit('then'), alt(lit('the'), lit('those')), word('choices', 'numbers'), lit('are revealed')),
  seq(punct('.'), lit('then'), alt(lit('the'), lit('those')), word('choices', 'numbers'), lit('are revealed')),
  lit(', then all players reveal those numbers simultaneously and determine the highest and lowest numbers revealed this way'),
);
const group = alt(map(lit('each player'), () => 'eachPlayer' as const), map(lit('each opponent'), () => 'eachOpponent' as const));
const what: P<{ number: { min: number } } | { options: string[] }> = alt<P<{ number: { min: number } } | { options: string[] }>[]>(
  map(seq(lit('a number'), opt(lit('0 or greater'))), () => ({ number: { min: 0 } })),
  map(seq(many(number, punct(','), 2), punct(','), word('or'), number), ([ns, , , last]) => ({ options: [...ns, last].map(String) })),
  map(seq(name, word('or'), name), ([a, , b]) => (a === b ? null : { options: [a, b] })),
);
const chosen: P<Steps> = map(seq(group, lit('secretly chooses'), what, shown), ([who, , w]) => [{ op: 'secretly', who, ...w }]);
/** "You and target opponent each secretly choose 1, 2, or 3." */
const bothChoose: P<Steps> = map(seq(lit('you and target opponent each secretly choose'), what, shown), ([, w]) =>
  [{ op: 'secretly', who: 'you', whoRef: { t: 'target', i: 0, req: { what: 'player', players: 'opponent', min: 1, max: 1, text: 'target opponent' } }, ...w }]);

/** "~ deals damage equal to the highest number to each player who chose that number." */
const highestHurts: P<Steps> = map(lit('~ deals damage equal to the highest number to each player who chose that number'), () =>
  [{ op: 'eachDoes', who: 'eachPlayer', cond: is(said('thatPlayer'), '=', said('most')), body: { steps: [{ op: 'damage', to: { t: 'player', p: 'thatPlayer' }, n: said('most') }] } }]);
const highestLoses: P<Steps> = map(lit('each player with the highest number loses that much life'), () =>
  [{ op: 'eachDoes', who: 'eachPlayer', cond: is(said('thatPlayer'), '=', said('most')), body: { steps: [{ op: 'loseLife', who: 'thatPlayer', n: said('most') }] } }]);

/** One thing if all chose the first word, another if all chose the second, otherwise a third to those who chose the first. */
const dilemma: P<Steps> = map(seq(lit('each opponent secretly chooses'), name, word('or'), name, shown, punct('.'), lit('if each opponent chose'), name, punct(','), lit('~ deals'), number, lit('damage to each of them'), punct('.'),
  lit('if each opponent chose'), name, punct(','), lit('~ deals'), number, lit('damage to each of them'), punct('.'), lit('otherwise'), punct(','), lit('~ deals'), number, lit('damage to each opponent who chose'), name),
([, a, , b, , , , a2, , , n, , , , b2, , , m, , , , , , k, , a3]): Steps | null => {
  if (a === b || a2 !== a || b2 !== b || a3 !== a) return null;
  const all = (x: number): Steps => [{ op: 'damage', to: { t: 'player', p: 'eachOpponent' }, n: x }];
  return [{ op: 'secretly', who: 'eachOpponent', options: [a, b] }, { op: 'if', cond: is(said('most'), '=', 0), then: { steps: all(n) }, otherwise: { steps: [
    { op: 'if', cond: is(said('least'), '=', 1), then: { steps: all(m) }, otherwise: { steps: [
      { op: 'eachDoes', who: 'eachOpponent', cond: is(said('thatPlayer'), '=', 0), body: { steps: [{ op: 'damage', to: { t: 'player', p: 'thatPlayer' }, n: k }] } }] } }] } }];
});

// ---------------------------------------------------------------------------------------------
// Votes for players and things, counted for each of them (CR 701.38)
// ---------------------------------------------------------------------------------------------
const votesRevealed = seq(opt(punct(',')), lit('then those votes are revealed'));
const forPlayers: P<Steps> = map(seq(lit('each player secretly votes for'), alt(map(lit('another player'), () => 'another' as const), map(lit('a player'), () => 'any' as const)), votesRevealed), ([, players]) => [{ op: 'vote', players, secret: true }]);
const hurtPerVote: P<Steps> = map(seq(lit('for each vote an opponent received'), punct(','), lit('~ deals'), number, lit('damage to that player and each creature that player controls')), ([, , , n]) => {
  const much: Quantity = { times: n, of: votes('thatPlayer') };
  return [{ op: 'eachDoes', who: 'eachOpponent', cond: is(votes('thatPlayer'), '>=', 1), body: { steps: [{ op: 'damage', to: { t: 'player', p: 'thatPlayer' }, n: much, withNext: true }, { op: 'damage', to: { t: 'each', filter: { types: ['creature'], controller: 'thatPlayer' } }, n: much }] } }];
});
const drawPerVote: P<Steps> = map(lit('each player draws a card for each vote they received'), () => [{ op: 'eachDoes', who: 'eachPlayer', cond: is(votes('thatPlayer'), '>=', 1), body: { steps: [{ op: 'draw', who: 'thatPlayer', n: votes('thatPlayer') }] } }]);
const stunPerVote: P<Steps> = map(seq(lit('for each creature with one or more votes'), punct(','), lit('put that many stun counters on it'), punct(','), lit('then tap it')), () =>
  [{ op: 'eachOne', what: { t: 'voted', any: true, only: { types: ['creature'] } }, body: { steps: [{ op: 'counters', kind: 'stun', n: votes('it'), on: { t: 'it' } }, { op: 'tap', what: { t: 'it' } }] } }]);
/** "For each money vote, choose a permanent owned by the voter and gain control of it" (CR 701.38a). */
const takePerVote: P<Steps> = map(seq(lit('for each'), name, word('vote'), punct(','), lit('choose a permanent owned by the voter and gain control of it')), ([, option]) =>
  [{ op: 'eachDoes', who: 'eachPlayer', cond: is({ said: 'thatPlayer', option }, '>=', 1), body: { steps: [{ op: 'process', times: { said: 'thatPlayer', option }, body: { steps: [
    { op: 'chooses', who: 'you', filter: { owner: 'thatPlayer' }, n: 1, any: true }, { op: 'control', what: { t: 'it' }, dur: 'permanent' }] } }] } }]);
const turnPerVote: P<Steps> = map(seq(lit('for each'), name, word('vote'), punct(','), lit('take an extra turn after this one')), ([, option]) => [{ op: 'extraTurn', who: 'you', n: { bound: 'votes:' + option } }]);

export const secretClauses: P<Steps>[] = [chosen, bothChoose, highestHurts, highestLoses, forPlayers, hurtPerVote, drawPerVote, takePerVote, turnPerVote];
/** "for each vote you received". */
export const forVotesReceived: P<Quantity> = map(lit('for each vote you received'), () => votes('you'));
/** "they match", "you are one of those players": of what was chosen in secret. */
export const secretCondition: P<ConditionIR> = alt<P<ConditionIR>[]>(
  map(lit('they match'), () => is(said('most'), '=', said('least'))),
  map(lit('you are one of those players'), () => is(said('you'), '=', said('most'))),
);
/** "who didn't choose the lowest number", "who received no votes": said of a player. */
export const saidInSecret: P<ConditionIR> = alt<P<ConditionIR>[]>(
  map(lit("didn't choose the lowest number"), () => is(said('thatPlayer'), '!=', said('least'))),
  map(lit('received no votes'), () => is(votes('thatPlayer'), '=', 0)),
);
/** Those to be read before the clauses that would take a part of their words. */
export const secretFirst: P<Steps> = alt(dilemma, stunPerVote);
