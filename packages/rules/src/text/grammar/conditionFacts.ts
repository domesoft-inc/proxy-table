// More of what a condition can ask of the game (CR 603.4, 611.3a): the kinds and mana values of the
// cards in a graveyard (delirium, descend and the like are ability words, CR 207.2c), a card "in your
// graveyard" said by itself, "no opponent controls a creature", hands against hands, a crime committed
// this turn (CR 700.13), what entered this turn; and of the source itself, said as "it": "it's
// attacking", "it's modified", "it hasn't dealt damage yet". condition.ts lists both parsers once.
import type { Comparison, ConditionIR, ObjectFilter, Quantity, Ref } from '../../ir.js';
import type { P } from './kit.js';
import { alt, lit, many, map, number, opt, seq, word } from './kit.js';
import { filterPhrase, sortFilter } from './filter.js';
import { cardName } from './named.js';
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

/** "Hasn't dealt damage yet", of ~. */
const noDamageYet: P<ConditionIR> = map(seq(alt(lit("hasn't dealt"), lit('has not dealt')), opt(word('combat')), lit('damage yet')), ([, combat]): ConditionIR => not({ c: 'turnFact', fact: { k: 'dealtEver', by: SELF, ...(combat !== undefined ? { combat: true as const } : {}) } }));
export const factConditions: P<ConditionIR> = alt<P<ConditionIR>[]>(
  // Delirium: card types are counted once each (CR 205.2a).
  map(seq(lit('there are'), atLeast, lit('basic land types among lands'), alt(map(lit('you control'), () => 'you' as const), map(lit('that player controls'), () => 'thatPlayer' as const))), ([, [cmp, n], , controller]) => compare({ kindsAmong: { types: ['land'], controller, zone: 'battlefield' }, kind: 'basicLandType' }, cmp, n)),
  map(seq(lit('there are'), atLeast, lit('permanent types among cards in your graveyard')), ([, [cmp, n]]) => compare({ cardTypesIn: 'you', permanent: true }, cmp, n)),
  map(seq(lit('there are'), atLeast, lit('card types among cards in your graveyard')), ([, [cmp, n]]) => compare({ cardTypesIn: 'you' }, cmp, n)),
  // Different mana values (CR 202.3).
  map(seq(lit('there are'), atLeast, lit('mana values among cards in your hand')), ([, [cmp, n]]) => compare({ kindsAmong: { zone: 'hand', controller: 'you' }, kind: 'manaValue' }, cmp, n)),
  map(seq(lit('there are'), atLeast, lit('mana values among'), yardCards), ([, [cmp, n], , f]) => compare({ kindsAmong: f, kind: 'manaValue' }, cmp, n)),
  map(seq(alt(word("there's"), lit('there is')), yardCard), ([, f]) => compare({ count: f }, '>=', 1)),
  map(seq(bareCard, many(map(seq(word('and'), bareCard), ([, f]) => f)), lit('(is|are) in your graveyard')), ([first, more]): ConditionIR =>
    (more.length === 0 ? compare({ count: first }, '>=', 1) : { c: 'all', conds: [first, ...more].map((f) => compare({ count: f }, '>=', 1)) })),
  // (Of "it" only where "it" is ~: itselfFacts below, eventConditions.ts.)
  map(lit('~ came under your control this turn'), (): ConditionIR => ({ c: 'where', is: 'cameUnder' })),
  map(lit("~ didn't attack or come under your control this turn"), (): ConditionIR => ({ c: 'all', conds: [not({ c: 'attacked', what: { t: 'self' } }), not({ c: 'where', is: 'cameUnder' })] })),
  map(seq(number, lit('or more creature cards are above'), alt(lit('~'), lit('this card'))), ([n]): ConditionIR => ({ c: 'where', is: 'above', n })),
  map(seq(lit("that player doesn't have any"), counterKind, word('counters')), ([, kind]): ConditionIR => ({ c: 'forPlayer', who: 'thatPlayer', cond: compare({ playerCounters: kind, of: 'thatPlayer' }, '<=', 0) })),
  map(lit('there are no cards in your graveyard'), () => compare({ cards: 'graveyard', of: 'you' }, '<=', 0)),
  map(seq(lit('there are'), atLeast, alt(lit('cards in a single graveyard'), lit('cards in a graveyard'))), ([, [cmp, n]]): ConditionIR | null => (cmp !== '>=' ? null : { c: 'forPlayer', who: 'aPlayer', cond: compare({ cards: 'graveyard', of: 'thatPlayer' }, cmp, n) })),
  // "you control creatures named Mine Ember and Gate Ember": one of each (CR 201.2).
  map(seq(lit('you control creatures named'), cardName, word('and'), cardName), ([, a, , b]): ConditionIR =>
    ({ c: 'all', conds: [a, b].map((name) => ({ c: 'controls' as const, filter: { types: ['creature' as const], controller: 'you' as const, name } })) })),
  map(seq(lit('no opponent controls'), word('a', 'an'), things), ([, , f]) => (f.plural ? null : nobodys(f.f))),
  map(seq(alt(lit('your opponents control no'), lit('no opponent controls any')), things), ([, f]) => (f.plural ? nobodys(f.f) : null)),
  // "a creature has a -1/-1 counter on it": anybody's.
  map(seq(word('a', 'an'), things, word('has'), word('a', 'an'), counterKind, lit('counter on it')), ([, f, , , kind]) => (f.plural || f.f.counters !== undefined ? null : compare({ count: sortFilter({ ...f.f, counters: { kind } }) }, '>=', 1))),
  map(seq(lit('you have more cards in hand than'), alt(map(alt(lit('each opponent'), lit('each other player')), () => 'eachOpponent' as const), map(lit('an opponent'), () => 'anOpponent' as const))), ([, who]): ConditionIR =>
    ({ c: 'forPlayer', who, cond: { c: 'compare', a: { cards: 'hand', of: 'you' }, cmp: '>', b: { cards: 'hand', of: 'thatPlayer' } } })),
  map(seq(youHave, opt(lit('scried or')), word('surveilled'), thisTurn), ([, both]): ConditionIR => ({ c: 'happened', what: both === undefined ? 'surveilled' : 'scriedOrSurveilled', who: 'you' })),
  map(seq(youHave, lit('activated a loyalty ability of a planeswalker'), thisTurn), (): ConditionIR => ({ c: 'happened', what: 'loyaltyActivated', who: 'you' })),
  map(seq(lit("you didn't activate a loyalty ability of a planeswalker"), thisTurn), (): ConditionIR => ({ c: 'not', cond: { c: 'happened', what: 'loyaltyActivated', who: 'you' } })),
  map(seq(youHave, lit('committed a crime'), thisTurn), (): ConditionIR => ({ c: 'happened', what: 'crime', who: 'you' })),
  map(seq(alt(lit("you've discarded a card"), lit('you have discarded a card')), thisTurn), (): ConditionIR => ({ c: 'happened', what: 'cardDiscarded', who: 'you' })),
  // "you had another creature enter the battlefield under your control this turn" (CR 603.6a): as it was as it entered.
  map(seq(lit('you had'), alt(map(word('another'), () => true), map(word('a', 'an'), () => false)), things, word('enter'), opt(lit('the battlefield')), lit('under your control'), thisTurn), ([, other, f]) =>
    (f.plural ? null : compare({ turned: 'entered', filter: other ? sortFilter({ ...f.f, other: true }) : f.f, who: 'you' }, '>=', 1))),
  map(seq(atLeast, lit('cards left your graveyard'), thisTurn), ([n]): ConditionIR | null => (n[0] === '>=' ? { c: 'happened', what: 'cardLeftGraveyard', who: 'you', n } : null)),
  map(alt(lit('there are more cards in your graveyard than your library'), lit('there are more cards in your graveyard than in your library')), (): ConditionIR => ({ c: 'compare', a: { cards: 'graveyard', of: 'you' }, cmp: '>', b: { cards: 'library', of: 'you' } })),
  map(seq(lit('you own'), word('a', 'an'), filterPhrase, lit('in exile')), ([, , f]) => (f.plural || f.f.controller !== undefined || (f.f.zone !== undefined && f.f.zone !== 'battlefield') ? null : compare({ count: sortFilter({ ...f.f, zone: 'exile', controller: 'you' }) }, '>=', 1))),
  // "a card in exile" can read as one description.
  map(seq(lit('you own'), word('a', 'an'), filterPhrase), ([, , f]) => (f.plural || f.f.controller !== undefined || f.f.zone !== 'exile' ? null : compare({ count: sortFilter({ ...f.f, controller: 'you' }) }, '>=', 1))),
  // "there are twenty-five or more loyalty counters among Clerics you control" (CR 122.1).
  map(seq(lit('there are'), atLeast, counterKind, lit('counters among'), filterPhrase), ([, [cmp, n], kind, , f]) => (f.plural && (f.f.zone ?? 'battlefield') === 'battlefield' ? compare({ countersAmong: f.f, kind }, cmp, n) : null)),
  map(seq(lit('you control'), atLeast, lit('differently named'), things), ([, [cmp, n], , f]) => (f.plural ? compare({ distinctNames: sortFilter({ ...f.f, controller: 'you', zone: 'battlefield' }) }, cmp, n) : null)),
  // "a creature is blocking ~", "at least one creature is blocking ~" (CR 509.1g).
  map(seq(alt(map(word('a', 'an'), () => ['>=', 1] as [Comparison, number]), atLeast), things, lit('(is|are) blocking ~')), ([[cmp, n], f]) => compare({ count: sortFilter({ ...f.f, blocking: true, inCombatWith: SELF }) }, cmp, n)),
  // "an opponent was dealt combat damage by a legendary creature this turn" (CR 510.2): of any one of them; what dealt it as it was then.
  map(seq(alt(lit('an opponent was dealt combat damage'), lit('an opponent has been dealt combat damage')), opt(seq(lit('by'), word('a', 'an'), things)), thisTurn), ([, by]): ConditionIR | null =>
    (by?.[2].plural ? null : { c: 'forPlayer', who: 'anOpponent', cond: { c: 'turnFact', fact: { k: 'wasDealtBy', by: [by?.[2].f ?? {}], combat: true } } })),
  // "An opponent has been dealt noncombat damage this turn" (CR 120.2b).
  map(seq(alt(lit('an opponent was dealt noncombat damage'), lit('an opponent has been dealt noncombat damage')), thisTurn), (): ConditionIR => compare({ happened: 'noncombatTaken', who: 'opponents' }, '>=', 1)),
  // "~ or another artifact entered the battlefield under your control this turn" (CR 400.7, 603.6a).
  map(seq(lit('~ or another'), things, word('entered'), opt(lit('the battlefield')), lit('under your control'), thisTurn), ([, f]): ConditionIR | null =>
    (f.plural ? null : { c: 'any', conds: [compare({ turned: 'entered', filter: { nameIsSelf: true }, who: 'you' }, '>=', 1), compare({ turned: 'entered', filter: sortFilter({ ...f.f, other: true }), who: 'you' }, '>=', 1)] })),
  map(seq(lit('creatures you control have total toughness'), number, lit('or greater')), ([, n]) => compare({ total: 'toughness', of: { types: ['creature'], controller: 'you' } }, '>=', n)),
  map(seq(lit('~'), noDamageYet), ([, c]) => c),
);

/** What "it's" says of the source: only what no layer changes after the condition was asked (statics.ts judges it from copiable values). */
const state: P<ObjectFilter> = alt<P<ObjectFilter>[]>(
  map(word('attacking'), () => ({ attacking: true })),
  map(word('blocking'), () => ({ blocking: true })),
  map(word('blocked'), () => ({ blocked: true })),   // CR 509.1h: an attacking creature that is, or was, blocked this combat.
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
  map(seq(word('it', 'he', 'she'), noDamageYet), ([, c]) => c),
);
/** The same in a trigger whose event is about ~, or about no object at all. */
export const sourceAsIt: P<ConditionIR> = alt<P<ConditionIR>[]>(
  map(lit('it came under your control this turn'), (): ConditionIR => ({ c: 'where', is: 'cameUnder' })),
  map(seq(word('it', 'he', 'she'), noDamageYet), ([, c]) => c),
);
/** The same of "~": "as long as ~ is modified". */
export const selfFacts: P<ConditionIR> = map(seq(lit('~ is'), state), ([, f]) => isIt(f));
