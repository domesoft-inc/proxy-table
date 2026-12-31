// "Exile the top two cards of your library. Until the end of your next turn, you may play those
// cards" (CR 601.3, 611.2a): the cards exiled from the top of one or of several libraries and the
// leave to play or cast them for a while, said in any of the orders cards use. The leave is one
// instruction with the exile (StepIR impulse), so "those cards" can only be the ones it exiled.
import type { ObjectFilter, PlayerRef, Quantity, Ref, StepIR } from '../../ir.js';
import type { P } from './kit.js';
import { alt, lazy, lit, map, not, opt, punct, seq, word } from './kit.js';
import { filterPhrase, sortFilter } from './filter.js';
import { amount, forEach, thatMany, whereX } from './quantity.js';

type Impulse = Extract<StepIR, { op: 'impulse' }>;

const those = alt(lit('those exiled cards'),  lit('the exiled (card|cards)'), lit('those cards'), lit('that card'), lit('(the|those) cards exiled this way'), lit('cards exiled this way'), word('it', 'them'));
const dur: P<Impulse['dur']> = alt<P<Impulse['dur']>[]>(
  map(alt(lit('this turn'), lit('until end of turn')), () => 'untilEOT' as const),
  map(lit('until the end of your next turn'), () => 'untilEndOfYourNextTurn' as const),
  map(lit('until your next turn'), () => 'untilYourNextTurn' as const),
  map(lit('until your next end step'), () => 'untilYourNextEndStep' as const),
  map(lit('for as long as (it|they) (remains|remain) exiled'), () => 'permanent' as const),
  // CR 611.2b: over as the source leaves, or as another player takes it.
  map(lit('for as long as you control ~'), () => 'whileYouControlSource' as const),
  map(lit('for as long as ~ remains on the battlefield'), () => 'whileSource' as const),
);
/** "play those cards", "cast spells from among them", "play lands and cast spells from among those cards". */
/** "Noncreature spells", "an artifact spell": which of them may be cast, and whether it is one alone. */
const spellKind: P<Pick<Impulse, 'only' | 'once'>> = map(seq(opt(word('a', 'an')), filterPhrase), ([one, f]) => {
  const { zone, ...only } = f.f;
  return zone !== 'stack' || only.controller !== undefined || only.onStack !== undefined || f.plural !== (one === undefined) || Object.keys(only).some((k) => !SPELL_WORDS.includes(k)) ? null
    : { ...(Object.keys(only).length > 0 ? { only: sortFilter(only) } : {}), ...(one ? { once: true as const } : {}) };
});
/** What can be asked of a card in exile as of the spell it would be. */
const SPELL_WORDS: readonly string[] = ['types', 'subtypes', 'supertypes', 'colors', 'colorless', 'colorCount', 'not', 'manaValue'];
const verb: P<Pick<Impulse, 'castOnly' | 'only' | 'once'>> = alt<P<Pick<Impulse, 'castOnly' | 'only' | 'once'>>[]>(
  map(seq(word('cast'), lazy(() => spellKind), lit('from among'), those), ([, k]) => ({ castOnly: true as const, ...k })),
  map(seq(lit('play lands and cast spells from among'), those), () => ({})),
  map(seq(lit('cast spells from among'), those), () => ({ castOnly: true as const })),
  map(seq(word('play'), those), () => ({})),
  map(seq(word('cast'), those), () => ({ castOnly: true as const })),
);
const spell = alt(lit('(those|that) (spells|spell)'), lit('spells cast this way'), word('it', 'them'));
/** CR 609.4b. */
const anyMana = map(seq(opt(punct(',')), word('and'), alt(
  map(seq(opt(word('you')), lit('may spend mana as though it were mana of any'), word('color', 'type'), lit('to cast'), spell), ([, , kind]) => (kind === 'color' ? 'color' as const : true as const)),
  map(seq(lit('mana of any type can be spent to cast'), spell), () => true as const),
)), ([, , kind]) => kind);
const leave: P<Pick<Impulse, 'dur' | 'castOnly' | 'anyMana' | 'only' | 'once' | 'free'>> = map(seq(alt(
  map(seq(dur, opt(punct(',')), lit('you may'), verb), ([d, , , v]) => ({ dur: d, ...v })),
  map(seq(lit('you may'), verb, dur), ([, v, d]) => ({ dur: d, ...v })),
), opt(lit('without paying (their|its) mana (costs|cost)')), opt(anyMana)), ([said, free, any]) =>
  // "A spell": good for one, which is kept for a turn only (castWays.ts usePermission). Without paying: only as spells, never "play those cards ..." here.
  ((said.once && said.dur !== 'untilEOT') || (free && !said.castOnly) || (free && any) ? null : { ...said, ...(free ? { free: true as const } : {}), ...(any ? { anyMana: any } : {}) }));

/** Whose library: yours when of is absent. */
const library: P<{ of?: Ref }> = alt<P<{ of?: Ref }>[]>(
  map(lit('your library'), () => ({})),
  ...(['opponent', 'player'] as const).map((w) => map(lit('target ' + w + "'s library"), (): { of?: Ref } => ({ of: { t: 'target', i: 0, req: { what: 'player', players: w === 'player' ? 'any' : 'opponent', min: 1, max: 1, text: 'target ' + w } } }))),
  map(lit("each of those (opponents'|players') libraries"), () => ({ of: { t: 'player' as const, p: 'thosePlayers' as const } })),
  ...(['eachPlayer', 'eachOpponent', 'thatPlayer'] as PlayerRef[]).map((p) => map(lit(p === 'eachPlayer' ? "each player's library" : p === 'eachOpponent' ? "each opponent's library" : "that player's library"), (): { of?: Ref } => ({ of: { t: 'player', p } }))),
);
const top: P<Quantity> = alt<P<Quantity>[]>(map(lit('the top card'), () => 1), map(seq(lit('the top'), amount, word('cards')), ([, n]) => n));
/** "Exile that many cards from the top of your library." */
const manyHead: P<{ n: Quantity; of?: Ref }> = map(seq(word('exile'), thatMany, lit('cards from the top of'), lazy(() => library)), ([, n, , lib]) => ({ n, ...lib }));
const isX = (n: Quantity): boolean => typeof n === 'object' && 'x' in n;
const head: P<{ n: Quantity; of?: Ref }> = map(seq(word('exile'), top, word('of'), library, opt(lazy(() => forEach)), opt(lazy(() => whereX))), ([, n, , lib, each, x]) => {
  if (x !== undefined && !isX(n)) return null;
  if (each !== undefined && n !== 1) return null;
  return { n: each ?? x ?? n, ...lib };
});
/** "If this spell's additional cost was paid, exile the top three cards instead." yours: "of your library" is said again. */
const paidMore: P<{ n: Quantity; yours: boolean }> = map(seq(punct('.'), alt(lit("if this spell's additional cost was paid"), lit("if ~ 's additional cost was paid")), opt(punct(',')), word('exile'), top, opt(lit('of your library')), word('instead')), ([, , , , n, yours]) => ({ n, yours: yours !== undefined }));
const stop = alt(punct('.'), seq(punct(','), word('then', 'and')), punct(','), word('and', 'then'));

/** "Exile the top card of your library. You may play that card until you exile another card with ~." */
export const playUntilNext: P<StepIR[]> = map(seq(lit('exile the top card of your library . you may'), word('play', 'cast'), alt(lit('that card'), word('it')), lit('until you exile another card with ~')), ([, v]): StepIR[] =>
  [{ op: 'impulse', who: 'you', n: 1, dur: 'permanent', untilNext: true, ...(v === 'cast' ? { castOnly: true as const } : {}) }]);

export const exiledPlay: P<StepIR[]> = map(seq(alt(head, manyHead), opt(paidMore), stop, opt(word('then')), leave, not(lit('without paying'))), ([h, more, , , said]): StepIR[] => {
  const { of, ...top } = h;
  const step = (n: Quantity, yours = false): StepIR => ({ op: 'impulse', who: 'you', ...top, ...(of && !yours ? { of } : {}), n, ...said });
  return more === undefined ? [step(h.n)] : [{ op: 'if', cond: { c: 'extraPaid' }, then: { steps: [step(more.n, more.yours)] }, otherwise: { steps: [step(h.n)] } }];
});
