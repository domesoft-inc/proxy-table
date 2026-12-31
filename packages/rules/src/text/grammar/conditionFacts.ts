// More of what a condition can ask of the game (CR 603.4, 611.3a): the kinds and mana values of the
// cards in a graveyard (delirium, descend and the like are ability words, CR 207.2c), a card "in your
// graveyard" said by itself, "no opponent controls a creature", hands against hands, a crime committed
// this turn (CR 700.13), what entered this turn; and of the source itself, said as "it": "it's
// attacking", "it's modified", "it hasn't dealt damage yet". condition.ts lists both parsers once.
import type { Comparison, ConditionIR, ObjectFilter, Quantity, Ref } from '../../ir.js';
import type { P } from './kit.js';
import { alt, lit, many, map, number, opt, seq, word } from './kit.js';
import { filterPhrase, sortFilter } from './filter.js';
import { counterKind } from './counterWords.js';
import { withoutZone } from './otherPlayers.js';

const SELF: Ref = { t: 'self' };
const compare = (a: Quantity, cmp: Comparison, b: number): ConditionIR => ({ c: 'compare', a, cmp, b });
const not = (cond: ConditionIR): ConditionIR => ({ c: 'not', cond });
const atLeast: P<[Comparison, number]> = alt(
  map(seq(number, lit('or more')), ([n]) => ['>=', n] as [Comparison, number]),
  map(seq(lit('at least'), number), ([, n]) => ['>=', n] as [Comparison, number]),
  map(seq(number, lit('or fewer')), ([n]) => ['<=', n] as [Comparison, number]),
);
const youHave = alt(lit("you've"), lit('you have'), word('you'));
const thisTurn = lit('this turn');
const YARD: ObjectFilter = { controller: 'you', zone: 'graveyard' };

/** "cards in your graveyard", "instant and sorcery cards in your graveyard": a description of cards of that zone. */
const yardCards: P<ObjectFilter> = map(filterPhrase, (f) => (f.plural && f.f.zone === 'graveyard' && f.f.controller === 'you' ? f.f : null));
/** "a Lesson card in your graveyard". */
const yardCard: P<ObjectFilter> = map(seq(word('a', 'an'), filterPhrase), ([, f]) => (!f.plural && f.f.zone === 'graveyard' && f.f.controller === 'you' ? f.f : null));
/** "a Warrior card", before "is in your graveyard". */
const bareCard: P<ObjectFilter> = map(seq(word('a', 'an'), filterPhrase), ([, f]) => (f.plural || f.f.controller !== undefined || (f.f.zone !== undefined && f.f.zone !== 'graveyard') ? null : sortFilter({ ...f.f, ...YARD })));
/** Permanents with no controller said. */
const things: P<{ f: ObjectFilter; plural: boolean }> = map(filterPhrase, (f) => (f.f.controller !== undefined || (f.f.zone !== undefined && f.f.zone !== 'battlefield') ? null : { f: withoutZone(f.f), plural: f.plural }));
const nobodys = (f: ObjectFilter): ConditionIR => not({ c: 'controls', filter: sortFilter({ ...f, controller: 'opponent' }) });

export const factConditions: P<ConditionIR> = alt<P<ConditionIR>[]>(
  // Delirium: card types are counted once each (CR 205.2a).
  map(seq(lit('there are'), atLeast, lit('card types among cards in your graveyard')), ([, [cmp, n]]) => compare({ cardTypesIn: 'you' }, cmp, n)),
  // Different mana values (CR 202.3).
  map(seq(lit('there are'), atLeast, lit('mana values among'), yardCards), ([, [cmp, n], , f]) => compare({ kindsAmong: f, kind: 'manaValue' }, cmp, n)),
  map(seq(alt(word("there's"), lit('there is')), yardCard), ([, f]) => compare({ count: f }, '>=', 1)),
  map(seq(bareCard, many(map(seq(word('and'), bareCard), ([, f]) => f)), lit('(is|are) in your graveyard')), ([first, more]): ConditionIR =>
    (more.length === 0 ? compare({ count: first }, '>=', 1) : { c: 'all', conds: [first, ...more].map((f) => compare({ count: f }, '>=', 1)) })),
  map(lit('there are no cards in your graveyard'), () => compare({ cards: 'graveyard', of: 'you' }, '<=', 0)),
  map(seq(lit('there are'), atLeast, lit('cards in a single graveyard')), ([, [cmp, n]]): ConditionIR | null => (cmp !== '>=' ? null : { c: 'forPlayer', who: 'aPlayer', cond: compare({ cards: 'graveyard', of: 'thatPlayer' }, cmp, n) })),
  map(seq(lit('no opponent controls'), word('a', 'an'), things), ([, , f]) => (f.plural ? null : nobodys(f.f))),
  map(seq(alt(lit('your opponents control no'), lit('no opponent controls any')), things), ([, f]) => (f.plural ? nobodys(f.f) : null)),
  // "a creature has a -1/-1 counter on it": anybody's.
  map(seq(word('a', 'an'), things, word('has'), word('a', 'an'), counterKind, lit('counter on it')), ([, f, , , kind]) => (f.plural || f.f.counters !== undefined ? null : compare({ count: sortFilter({ ...f.f, counters: { kind } }) }, '>=', 1))),
  map(seq(lit('you have more cards in hand than'), alt(map(alt(lit('each opponent'), lit('each other player')), () => 'eachOpponent' as const), map(lit('an opponent'), () => 'anOpponent' as const))), ([, who]): ConditionIR =>
    ({ c: 'forPlayer', who, cond: { c: 'compare', a: { cards: 'hand', of: 'you' }, cmp: '>', b: { cards: 'hand', of: 'thatPlayer' } } })),
  map(seq(youHave, lit('committed a crime'), thisTurn), (): ConditionIR => ({ c: 'happened', what: 'crime', who: 'you' })),
  map(seq(alt(lit("you've discarded a card"), lit('you have discarded a card')), thisTurn), (): ConditionIR => ({ c: 'happened', what: 'cardDiscarded', who: 'you' })),
  // "you had another creature enter the battlefield under your control this turn" (CR 603.6a): as it was as it entered.
  map(seq(lit('you had'), alt(map(word('another'), () => true), map(word('a', 'an'), () => false)), things, word('enter'), opt(lit('the battlefield')), lit('under your control'), thisTurn), ([, other, f]) =>
    (f.plural ? null : compare({ turned: 'entered', filter: other ? sortFilter({ ...f.f, other: true }) : f.f, who: 'you' }, '>=', 1))),
  map(seq(lit('creatures you control have total toughness'), number, lit('or greater')), ([, n]) => compare({ total: 'toughness', of: { types: ['creature'], controller: 'you' } }, '>=', n)),
  map(seq(alt(lit('~'), word('it', 'he', 'she')), alt(lit("hasn't dealt"), lit('has not dealt')), opt(word('combat')), lit('damage yet')), ([, , combat]): ConditionIR => not({ c: 'turnFact', fact: { k: 'dealtEver', by: SELF, ...(combat !== undefined ? { combat: true as const } : {}) } })),
);

/** What "it's" says of the source: only what no layer changes after the condition was asked (statics.ts judges it from copiable values). */
const state: P<ObjectFilter> = alt<P<ObjectFilter>[]>(
  map(word('attacking'), () => ({ attacking: true })),
  map(word('blocking'), () => ({ blocking: true })),
  map(alt(lit('enchanted or equipped'), lit('equipped or enchanted')), () => ({ anyOf: [{ attached: 'enchanted' as const }, { attached: 'equipped' as const }] })),
  map(word('equipped'), () => ({ attached: 'equipped' as const })),
  map(word('enchanted'), () => ({ attached: 'enchanted' as const })),
  map(word('renowned', 'monstrous', 'saddled', 'suspected'), (w) => ({ designation: w as 'renowned' | 'monstrous' | 'saddled' | 'suspected' })),
  // CR 700.9.
  map(word('modified'), () => ({ anyOf: [{ counters: { kind: '*' } }, { attached: 'equipped' as const }, { attached: 'enchanted' as const, attachedBy: 'itsController' as const }] })),
);
const isIt = (filter: ObjectFilter): ConditionIR => ({ c: 'is', what: SELF, filter });

/** Of the source as "it", in its own static ability: "~ has first strike as long as it's attacking". */
export const itselfFacts: P<ConditionIR> = alt<P<ConditionIR>[]>(
  map(seq(alt(word("it's"), lit('it is')), state), ([, f]) => isIt(f)),
  map(seq(alt(lit("it isn't"), lit("it's not"), lit('it is not')), state, many(map(seq(word('or'), state), ([, f]) => f))), ([, first, more]) => not(more.length === 0 ? isIt(first) : { c: 'any', conds: [first, ...more].map(isIt) })),
  map(seq(word('it'), lit('attacked'), thisTurn), (): ConditionIR => ({ c: 'attacked', what: SELF })),
);
/** The same of "~": "as long as ~ is modified". */
export const selfFacts: P<ConditionIR> = map(seq(lit('~ is'), state), ([, f]) => isIt(f));
