// "Exile the top two cards of your library. Until the end of your next turn, you may play those
// cards" (CR 601.3, 611.2a): the cards exiled from the top of one or of several libraries and the
// leave to play or cast them for a while, said in any of the orders cards use. The leave is one
// instruction with the exile (StepIR impulse), so "those cards" can only be the ones it exiled.
import type { PlayerRef, Quantity, Ref, StepIR } from '../../ir.js';
import type { P } from './kit.js';
import { ahead, alt, lazy, lit, map, opt, punct, seq, word } from './kit.js';
import { amount, forEach, whereX } from './quantity.js';

type Impulse = Extract<StepIR, { op: 'impulse' }>;

const those = alt(lit('those exiled cards'), lit('the exiled (card|cards)'), lit('those cards'), lit('that card'), lit('(the|those) cards exiled this way'), lit('cards exiled this way'), word('it', 'them'));
const dur: P<Impulse['dur']> = alt<P<Impulse['dur']>[]>(
  map(alt(lit('this turn'), lit('until end of turn')), () => 'untilEOT' as const),
  map(lit('until the end of your next turn'), () => 'untilEndOfYourNextTurn' as const),
  map(lit('until your next turn'), () => 'untilYourNextTurn' as const),
  map(lit('until your next end step'), () => 'untilYourNextEndStep' as const),
  map(lit('for as long as (it|they) (remains|remain) exiled'), () => 'permanent' as const),
);
/** "play those cards", "cast spells from among them", "play lands and cast spells from among those cards". */
const verb: P<{ castOnly?: true }> = alt<P<{ castOnly?: true }>[]>(
  map(seq(lit('play lands and cast spells from among'), those), () => ({})),
  map(seq(lit('cast spells from among'), those), () => ({ castOnly: true as const })),
  map(seq(word('play'), those), () => ({})),
  map(seq(word('cast'), those), () => ({ castOnly: true as const })),
);
const spell = alt(lit('(those|that) (spells|spell)'), lit('spells cast this way'), lit('that card'), lit('those cards'), word('it', 'them'));
/** CR 609.4b. */
const anyMana = map(seq(opt(punct(',')), word('and'), alt(
  map(seq(opt(word('you')), lit('may spend mana as though it were mana of any'), word('color', 'type'), lit('to cast'), spell), ([, , kind]) => (kind === 'color' ? 'color' as const : true as const)),
  map(seq(lit('mana of any type can be spent to cast'), spell), () => true as const),
)), ([, , kind]) => kind);
/** CR 118.9. */
const unpaid = map(alt(lit('without paying its mana cost'), lit('without paying their mana costs'), lit('without paying their mana cost')), () => true);
type Leave = Pick<Impulse, 'dur' | 'castOnly' | 'anyMana' | 'free'>;
export const leave: P<Leave> = map(seq(alt(
  map(seq(dur, opt(punct(',')), lit('you may'), verb), ([d, , , v]) => ({ dur: d, ...v })),
  map(seq(lit('you may'), verb, dur), ([, v, d]) => ({ dur: d, ...v })),
), opt(unpaid), opt(anyMana)), ([said, free, any]) => (free && any ? null : { ...said, ...(any ? { anyMana: any } : {}), ...(free ? { free: true as const } : {}) }));

const aimedAt = (players: 'opponent' | 'any'): Ref => ({ t: 'target', i: 0, req: { what: 'player', players, min: 1, max: 1, text: players === 'opponent' ? 'target opponent' : 'target player' } });
/** "Each opponent exiles the top two cards of their library": who exiles is whose library it is. */
const exiler: P<Ref> = alt<P<Ref>[]>(
  map(lit('each player exiles'), (): Ref => ({ t: 'player', p: 'eachPlayer' })), map(lit('each opponent exiles'), (): Ref => ({ t: 'player', p: 'eachOpponent' })),
  map(lit('that player exiles'), (): Ref => ({ t: 'player', p: 'thatPlayer' })),
  map(lit('target opponent exiles'), () => aimedAt('opponent')), map(lit('target player exiles'), () => aimedAt('any')),
);
/** Whose library: yours when of is absent. */
const library: P<{ of?: Ref }> = alt<P<{ of?: Ref }>[]>(
  map(lit('your library'), () => ({})),
  ...(['eachPlayer', 'eachOpponent', 'thatPlayer'] as PlayerRef[]).map((p) => map(lit(p === 'eachPlayer' ? "each player's library" : p === 'eachOpponent' ? "each opponent's library" : "that player's library"), (): { of?: Ref } => ({ of: { t: 'player', p } }))),
  map(alt(map(lit("target opponent's library"), () => 'opponent' as const), map(lit("target player's library"), () => 'any' as const)), (players): { of?: Ref } => ({ of: aimedAt(players) })),
);
const top: P<Quantity> = alt<P<Quantity>[]>(map(lit('the top card'), () => 1), map(seq(lit('the top'), amount, word('cards')), ([, n]) => n));
const taken: P<Quantity> = alt<P<Quantity>[]>(top, map(lit('that many cards from the top'), (): Quantity => ({ bound: 'amount' })));
const isX = (n: Quantity): boolean => typeof n === 'object' && 'x' in n;
const whose: P<{ n: Quantity; of?: Ref }> = alt<P<{ n: Quantity; of?: Ref }>[]>(
  map(seq(word('exile'), top, word('of'), library), ([, n, , lib]) => ({ n, ...lib })),
  map(seq(exiler, taken, lit('of their library')), ([of, n]) => ({ n, of })),
);
const head: P<{ n: Quantity; of?: Ref }> = map(seq(whose, opt(lazy(() => forEach)), opt(lazy(() => whereX))), ([{ n, ...lib }, each, x]) => {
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

export const exiledPlay: P<StepIR[]> = map(seq(head, opt(paidMore), stop, opt(word('then')), leave), ([h, more, , , said]): StepIR[] | null => {
  const { of, ...top } = h;
  if (said.free && of === undefined) return null;
  const step = (n: Quantity, yours = false): StepIR => ({ op: 'impulse', who: 'you', ...top, ...(of && !yours ? { of } : {}), n, ...said });
  return more === undefined ? [step(h.n)] : [{ op: 'if', cond: { c: 'extraPaid' }, then: { steps: [step(more.n, more.yours)] }, otherwise: { steps: [step(h.n)] } }];
});

/** What is exiled off another player's library, with nothing on playing it yet: later sentences speak of those cards. */
export const exiledTop: P<{ n: Quantity; of: Ref }> = map(head, (h) => (h.of === undefined ? null : { n: h.n, of: h.of }));
/** "Exile the top card of that player's library." alone. "You gain life equal to that card's mana value. Until end of turn, you may cast that card ..." follow. */
export const exiledAlone: P<StepIR[]> = map(seq(exiledTop, ahead(punct('.'))), ([h]): StepIR[] => [{ op: 'impulse', who: 'you', ...h, dur: 'untilEOT', now: true }]);
/** The leave by itself, for cards an earlier instruction exiled (CR 611.2a). */
export const leaveAlone: P<StepIR[]> = map(leave, (said): StepIR[] | null => (said.dur === 'untilYourNextEndStep' ? null
  : [{ op: 'mayCast', what: { t: 'it' }, dur: said.dur, ...(said.castOnly ? {} : { play: true as const }), ...(said.free ? { free: true as const } : {}), ...(said.anyMana ? { anyMana: said.anyMana } : {}) }]));
