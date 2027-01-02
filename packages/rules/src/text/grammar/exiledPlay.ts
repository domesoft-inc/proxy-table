// "Exile the top two cards of your library. Until the end of your next turn, you may play those
// cards" (CR 601.3, 611.2a): the cards exiled from the top of one or of several libraries and the
// leave to play or cast them for a while, said in any of the orders cards use. The leave is one
// instruction with the exile (StepIR impulse), so "those cards" can only be the ones it exiled.
import type { ObjectFilter, PlayerRef, Quantity, Ref, StepIR } from '../../ir.js';
import type { P } from './kit.js';
import { alt, lazy, lit, map, not, opt, punct, seq, word } from './kit.js';
import type { Narrow } from './leaveForKind.js';
import { castAmong, soMany } from './leaveForKind.js';
import { filterPhrase } from './filter.js';
import { amount, forEach, thatMany, whereX } from './quantity.js';

type Impulse = Extract<StepIR, { op: 'impulse' }>;

const those = alt(lit('those exiled cards'),  lit('the exiled (card|cards)'), lit('those cards'), lit('that card'), lit('(the|those) cards exiled this way'), lit('cards exiled this way'), word('it', 'them'));
/** How long what was exiled may be played. */
export const exiledFor: P<Impulse['dur']> = alt<P<Impulse['dur']>[]>(
  map(alt(lit('this turn'), lit('until end of turn')), () => 'untilEOT' as const),
  map(lit('until the end of your next turn'), () => 'untilEndOfYourNextTurn' as const),
  map(lit('until your next turn'), () => 'untilYourNextTurn' as const),
  map(lit('until your next end step'), () => 'untilYourNextEndStep' as const),
  map(alt(lit('until the beginning of your next upkeep'), lit('until your next upkeep')), () => 'untilYourNextUpkeep' as const),
  map(lit('for as long as (it|they) (remains|remain) exiled'), () => 'permanent' as const),
  // CR 611.2b: over as the source leaves, or as another player takes it.
  map(lit('for as long as you control ~'), () => 'whileYouControlSource' as const),
  map(lit('for as long as ~ remains on the battlefield'), () => 'whileSource' as const),
);
/** "play those cards", "cast spells from among them", "play lands and cast spells from among those cards". */
const verb: P<{ castOnly?: true } & Narrow> = map(seq(opt(lit('look at and')), lazy(() => toPlay)), ([, v]) => v);
const toPlay: P<{ castOnly?: true } & Narrow> = alt<P<{ castOnly?: true } & Narrow>[]>(
  map(seq(lit('play lands and cast spells from among'), those), () => ({})),
  map(seq(lit('cast spells from among'), those), () => ({ castOnly: true as const })),
  map(seq(word('play'), those), () => ({})),
  map(seq(word('cast'), those), () => ({ castOnly: true as const })),
  // "Cast red spells from among them", "play one of those cards", "cast up to two of them".
  map(seq(castAmong, those), ([k]) => ({ castOnly: true as const, ...k })),
  map(seq(word('play', 'cast'), soMany, those), ([v, k]) => ({ ...(v === 'cast' ? { castOnly: true as const } : {}), ...k })),
);
const spell = alt(lit('(those|that) (spells|spell)'), lit('spells cast this way'), word('it', 'them'));
/** CR 609.4b. */
const anyMana = map(alt(seq(punct('.'), lit('if you cast a spell this way'), punct(','), lazy(() => anyKind)), seq(opt(punct(',')), word('and'), lazy(() => anyKind))), (x) => x[x.length - 1] as true | 'color');
const anyKind: P<true | 'color'> = alt<P<true | 'color'>[]>(
  map(seq(opt(word('you')), lit('may spend mana as though it were mana of any'), word('color', 'type'), lit('to cast'), spell), ([, , kind]) => (kind === 'color' ? 'color' as const : true as const)),
  map(seq(lit('mana of any type can be spent to cast'), spell), () => true as const),
);
/** "During any turn you attacked with a token (with three or more creatures, with ~)". */
const attackTurns: P<NonNullable<Impulse['attackTurns']>> = map(seq(lit('during any turn you attacked with'), alt<P<NonNullable<Impulse['attackTurns']>>[]>(
  map(lit('~'), () => ({ with: { nameIsSelf: true as const }, n: 1 })),
  map(seq(word('a', 'an'), filterPhrase), ([, f]) => (f.plural ? null : { with: f.f, n: 1 })),
  map(seq(amount, lit('or more'), filterPhrase), ([n, , f]) => (typeof n === 'number' ? { with: f.f, n } : null)),
)), ([, k]) => k);
const leave: P<Pick<Impulse, 'nextTurn' | 'attackTurns' | 'dur' | 'castOnly' | 'anyMana' | 'only' | 'uses' | 'free'>> = map(seq(alt(
  map(seq(exiledFor, opt(punct(',')), lit('you may'), verb), ([d, , , v]) => ({ dur: d, ...v })),
  map(seq(lit('you may'), verb, exiledFor), ([, v, d]) => ({ dur: d, ...v })),
  map(seq(lit('during your next turn'), punct(','), lit('you may'), verb), ([, , , v]) => ({ dur: 'untilEndOfYourNextTurn' as const, nextTurn: true as const, ...v })),
  map(seq(attackTurns, punct(','), lit('you may'), verb), ([k, , , v]) => ({ dur: 'permanent' as const, attackTurns: k, ...v })),
), opt(lit('without paying (their|its) mana (costs|cost)')), opt(anyMana)), ([said, free, any]) =>
  // (Without paying: only as spells of a kind or so many. Of the very cards that is read as they are exiled, by casts.ts.)
  ((free && !said.castOnly && said.uses === undefined) || (free && any) || (free && said.uses === undefined && said.only === undefined) ? null : { ...said, ...(free ? { free: true as const } : {}), ...(any ? { anyMana: any } : {}) }));

/** Whose library: yours when of is absent. */
const library: P<{ of?: Ref }> = alt<P<{ of?: Ref }>[]>(
  map(lit('your library'), () => ({})),
  ...(['opponent', 'player'] as const).map((w) => map(lit('target ' + w + "'s library"), (): { of?: Ref } => ({ of: { t: 'target', i: 0, req: { what: 'player', players: w === 'player' ? 'any' : 'opponent', min: 1, max: 1, text: 'target ' + w } } }))),
  map(lit("each of those (opponents'|players') libraries"), () => ({ of: { t: 'player' as const, p: 'thosePlayers' as const } })),
  map(lit("defending player's library"), () => ({ of: { t: 'player' as const, p: 'defendingPlayer' as const } })),
  ...(['eachPlayer', 'eachOpponent', 'thatPlayer'] as PlayerRef[]).map((p) => map(lit(p === 'eachPlayer' ? "each player's library" : p === 'eachOpponent' ? "each opponent's library" : "that player's library"), (): { of?: Ref } => ({ of: { t: 'player', p } }))),
);
const top: P<Quantity> = alt<P<Quantity>[]>(map(lit('the top card'), () => 1), map(seq(lit('the top'), amount, word('cards')), ([, n]) => n));
/** "Exile that many cards from the top of your library." */
const manyHead: P<{ n: Quantity; of?: Ref }> = map(seq(word('exile'), thatMany, lit('cards from the top of'), lazy(() => library)), ([, n, , lib]) => ({ n, ...lib }));
const isX = (n: Quantity): boolean => typeof n === 'object' && 'x' in n;
const head: P<{ n: Quantity; of?: Ref; faceDown?: true }> = map(seq(word('exile'), top, word('of'), library, opt(lit('face down')), opt(lazy(() => forEach)), opt(lazy(() => whereX))), ([, n, , lib, down, each, x]) => {
  if (x !== undefined && !isX(n)) return null;
  if (each !== undefined && n !== 1) return null;
  return { n: each ?? x ?? n, ...lib, ...(down ? { faceDown: true as const } : {}) };
});
/** "Target opponent exiles the top X cards of their library face down": the same, done by that player. */
const theyExile: P<{ n: Quantity; of?: Ref; faceDown?: true }> = map(seq(lit('target opponent exiles'), top, lit('of their library'), opt(lit('face down'))), ([, n, , down]) =>
  ({ n, of: { t: 'target', i: 0, req: { what: 'player', players: 'opponent', min: 1, max: 1, text: 'target opponent' } }, ...(down ? { faceDown: true as const } : {}) }));
/** "If this spell's additional cost was paid, exile the top three cards instead." yours: "of your library" is said again. */
const paidMore: P<{ n: Quantity; yours: boolean }> = map(seq(punct('.'), alt(lit("if this spell's additional cost was paid"), lit("if ~ 's additional cost was paid")), opt(punct(',')), word('exile'), top, opt(lit('of your library')), word('instead')), ([, , , , n, yours]) => ({ n, yours: yours !== undefined }));
const stop = alt(punct('.'), seq(punct(','), word('then', 'and')), punct(','), word('and', 'then'));

/** "Exile the top card of your library. You may play that card until you exile another card with ~." */
export const playUntilNext: P<StepIR[]> = map(seq(lit('exile the top card of your library . you may'), word('play', 'cast'), alt(lit('that card'), word('it')), lit('until you exile another card with ~')), ([, v]): StepIR[] =>
  [{ op: 'impulse', who: 'you', n: 1, dur: 'permanent', untilNext: true, ...(v === 'cast' ? { castOnly: true as const } : {}) }]);

export const exiledPlay: P<StepIR[]> = map(seq(alt(head, theyExile, manyHead), opt(paidMore), stop, opt(word('then')), leave, not(lit('without paying'))), ([h, more, , , said]): StepIR[] | null => {
  // "One of those cards", of a single card exiled here: another instruction exiled the rest, which this leave would not know.
  if (said.uses !== undefined && h.n === 1 && h.of === undefined) return null;
  const { of, ...top } = h;
  const step = (n: Quantity, yours = false): StepIR => ({ op: 'impulse', who: 'you', ...top, ...(of && !yours ? { of } : {}), n, ...said });
  return more === undefined ? [step(h.n)] : [{ op: 'if', cond: { c: 'extraPaid' }, then: { steps: [step(more.n, more.yours)] }, otherwise: { steps: [step(h.n)] } }];
});
