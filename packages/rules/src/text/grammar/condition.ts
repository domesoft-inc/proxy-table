// Conditions: an intervening "if" (CR 603.4), "as long as" (CR 611.3a) and "if ..., ..." inside an
// effect (CR 608.2c).
import { countCondition, ofItself } from './countsMore.js';
import { thatRef } from './referents.js';
import type { Comparison, ConditionIR, Happening, ObjectFilter, Quantity, Ref } from '../../ir.js';
import type { P } from './kit.js';
import { ahead, alt, end, lazy, lit, many, map, not, number, opt, punct, seq, tok, word } from './kit.js';
import { thatRefs } from './referents.js';
import { filterPhrase, sortFilter } from './filter.js';
import { colorWord, keywordName } from './vocab.js';
import { counted, moreFewer, others, saidOfPlayer, versus, withoutZone } from './otherPlayers.js';
import { cardName, namedCondition, ownAllCondition } from './named.js';
import { anyCounterOnIt, kindCounterOnIt, lifeVersus } from './conditionMore.js';
import { againstStart } from './startingLife.js';
import { chanceCondition } from './chanceWords.js';
import { voteCondition } from './voting.js';
import { secretCondition } from './secretly.js';
import { conditionThisWay, heldOrReturned } from './thisWay.js';
import { spentCondition } from './spent.js';
import { itsStats } from './itsStats.js';
import { castRecordCondition } from './castRecord.js';
import { boardFacts, heldOrBuried } from './conditionBoard.js';
import { askedConditions, largerThanSource } from './conditionAsked.js';
import { kickedCondition } from './keywordsMore.js';
import { escapedCondition } from './casts.js';
import { sameNameCondition, turnedCondition, xCondition } from './turnObjects.js';
import { turnFactCondition } from './turnFacts.js';
import { designationCondition } from './designations.js';
import { eachColor, rareConditions } from './conditionRare.js';
import { tailHeld } from './tailConditions.js';
import { factConditions, itselfFacts, selfFacts } from './conditionFacts.js';

const atLeast: P<[Comparison, number]> = alt(
  map(seq(number, lit('or more')), ([n]) => ['>=', n] as [Comparison, number]),
  map(seq(lit('at least'), number), ([, n]) => ['>=', n] as [Comparison, number]),
  map(seq(number, lit('or fewer')), ([n]) => ['<=', n] as [Comparison, number]),
);

const cmpWords: P<Comparison> = alt(
  map(alt(lit('or greater'), lit('or more')), () => '>=' as const),
  map(alt(lit('or less'), lit('or fewer')), () => '<=' as const),
);

/** What "is" and "has" say of an object, as the filter it must fit. */
const isA: P<ObjectFilter> = alt<P<ObjectFilter>[]>(
  // "if it's red", "if that creature is white or blue" (CR 105.2).
  map(many(colorWord, alt(word('or'), seq(punct(','), opt(word('or')))), 1), (colors) => ({ colors })),
  map(word('colorless'), () => ({ colorless: true as const })),
  map(word('tapped'), () => ({ tapped: true })),
  map(word('untapped'), () => ({ tapped: false })),
  map(word('attacking'), () => ({ attacking: true })),
  map(word('blocking'), () => ({ blocking: true })),
  map(word('renowned', 'monstrous', 'prepared', 'saddled', 'suspected', 'harnessed'), (w) => ({ designation: w as 'renowned' | 'monstrous' | 'prepared' | 'saddled' | 'suspected' | 'harnessed' })),   // CR 702.112b, 701.37b, 723.3a
  map(lit('a token'), () => ({ token: true })),
  map(word('legendary'), () => ({ supertypes: ['legendary' as const] })),
  map(word('nonbasic'), () => ({ not: { supertypes: ['basic' as const] } })),
  // "if that creature is named Brass Warden" (CR 201.2).
  map(seq(word('named'), cardName), ([, name]) => ({ name })),
  // "if that creature is ~": the card itself (CR 201.5).
  map(lit('~'), () => ({ nameIsSelf: true as const })),
  // "a land card", "an Equipment", "a legendary creature": the zone a noun implies is not part of what it is.
  // "a Human or an Angel".
  map(seq(word('a', 'an'), filterPhrase, word('or'), word('a', 'an'), filterPhrase), ([, a, , , b]) => (a.plural || b.plural ? null : { anyOf: [withoutZone(a.f), withoutZone(b.f)] })),
  map(seq(word('a', 'an'), filterPhrase), ([, f]) => {
    if (f.plural) return null;
    const { zone: _z, ...rest } = f.f;
    return sortFilter(rest);
  }),
);
/** "As long as it's legendary", "... it's a creature", "... it isn't attacking or blocking": asked of each permanent a static ability changes (StaticIR fits). */
export const asLongAsItIs: P<ObjectFilter> = map(seq(lit('as long as'), alt(map(alt(lit("it's not"), lit("it isn't"), lit('it is not')), () => true), map(alt(word("it's"), lit('it is')), () => false)), lazy(() => isA), many(map(seq(word('or'), lazy(() => isA)), ([, f]) => f))), ([, no, first, more]) => {
  const what: ObjectFilter = more.length === 0 ? first : { anyOf: [first, ...more] };
  return JSON.stringify(what).includes('nameIsSelf') ? null : no ? { not: what } : what;
});
const hasA: P<ObjectFilter> = alt<P<ObjectFilter>[]>(
  map(keywordName, (kw) => ({ keyword: kw })),
  map(seq(word('power', 'toughness'), number, cmpWords), ([s, n, c]) => (s === 'power' ? { power: [c, n] } : { toughness: [c, n] }) as ObjectFilter),
  map(seq(lit('mana value'), number, cmpWords), ([, n, c]) => ({ manaValue: [c, n] }) as ObjectFilter),
);

/** Placeholder binding names the reader settles before an ability leaves compile.ts. */
export const THAT_TARGET = 'thatTarget';
export const CAST_NTH = 'castNth';
const ordinal_: P<number> = alt(map(word('first'), () => 1), map(word('second'), () => 2), map(word('third'), () => 3), map(word('fourth'), () => 4), map(word('fifth'), () => 5));

const SELF: Ref = { t: 'self' };
const IT: Ref = { t: 'it' };
const counterKind: P<string> = tok((tk) => (tk.k === 'pt' ? tk.p + '/' + tk.t : tk.k === 'word' && !['counter', 'counters', 'a', 'an'].includes(tk.w) && tk.n === undefined ? tk.w : null));
/** The same, and "exactly four", "fewer than four". */
const soMany: P<[Comparison, number]> = alt(atLeast, map(seq(word('exactly'), number), ([, n]): [Comparison, number] => ['=', n]), map(seq(lit('fewer than'), number), ([, n]): [Comparison, number] => ['<', n]));
const onIt = seq(word('counter', 'counters'), opt(seq(word('on'), alt(word('it'), lit('~')))));

/** Counters of whatever kind (Quantity countersOn '*'): "four or more counters on it". */
const someCounters: P<unknown> = seq(word('counters'), word('on'), alt(word('it'), lit('~')));
const noCounter = (what: Ref, kind: string): ConditionIR => ({ c: 'not', cond: { c: 'compare', a: { countersOn: what, kind }, cmp: '>=', b: 1 } });
const doesntHave = alt(lit("doesn't have"), lit('does not have'));

/** What the source is attached to (CR 301.5, 303.4): "equipped creature", "enchanted land". */
const attachedWords: P<Ref> = alt<P<Ref>[]>(
  map(lit('enchanted (creature|permanent|land|artifact)'), () => ({ t: 'enchanted' as const })),
  map(lit('equipped creature'), () => ({ t: 'equipped' as const })),
);

/**
 * "enchanted creature is a Warrior", "equipped creature has flying", "equipped creature didn't
 * attack this turn", and of an Equipment or Aura itself "~ is equipped to a creature" (attached
 * to one, CR 301.5b).
 */
export const aboutAttached: P<ConditionIR> = alt<P<ConditionIR>[]>(
  map(seq(attachedWords, word('is'), isA), ([what, , filter]) => ({ c: 'is' as const, what, filter })),
  map(seq(attachedWords, alt(lit("isn't"), lit('is not')), isA), ([what, , filter]) => ({ c: 'not' as const, cond: { c: 'is' as const, what, filter } })),
  map(seq(attachedWords, word('has'), word('a', 'an'), counterKind, onIt), ([what, , , kind]) => ({ c: 'compare' as const, a: { countersOn: what, kind }, cmp: '>=' as const, b: 1 })),
  map(seq(attachedWords, word('has'), hasA), ([what, , filter]) => ({ c: 'is' as const, what, filter })),
  map(seq(attachedWords, lit('attacked this turn')), ([what]) => ({ c: 'attacked' as const, what })),
  map(seq(attachedWords, alt(lit("didn't attack this turn"), lit('did not attack this turn'))), ([what]) => ({ c: 'not' as const, cond: { c: 'attacked' as const, what } })),
  map(seq(lit('~ is'), word('equipped', 'attached'), word('to'), word('a', 'an'), filterPhrase), ([, how, , , f]) =>
    (f.plural || (f.f.controller !== undefined && f.f.controller !== 'you') ? null : { c: 'is' as const, what: { t: how === 'equipped' ? 'equipped' as const : 'enchanted' as const }, filter: withoutZone(f.f) })),
  map(seq(lit("~ isn't attached to"), word('a', 'an'), filterPhrase), ([, , f]) =>
    (f.plural || (f.f.controller !== undefined && f.f.controller !== 'you') ? null : { c: 'not' as const, cond: { c: 'is' as const, what: { t: 'enchanted' as const }, filter: withoutZone(f.f) } })),
);

/** "... has an even number of counters on it": zero is even; n is twice its half (CR 107.1a). Of whichever object it is said. */
const evenCounters: P<(of: Ref) => ConditionIR> = map(seq(lit('has an'), word('even', 'odd'), lit('number of counters on it')), ([, is]) => (of: Ref): ConditionIR => {
  const n = { countersOn: of, kind: '*' };
  return { c: 'compare', a: n, cmp: is === 'even' ? '=' : '>', b: { times: 2, of: { half: n } } };
});
/** "... is your Ring-bearer": a Ring-bearer is that of its controller (CR 701.54a). "... is enchanted by two or more Auras" (CR 303.4). 'that': what the instruction speaks of. */
const ringOrAuras: P<(of: 'self' | 'that') => ConditionIR> = alt<P<(of: 'self' | 'that') => ConditionIR>[]>(
  map(lit('is your ring-bearer'), () => (of: 'self' | 'that'): ConditionIR => (of === 'self' ? { c: 'is', what: SELF, filter: { designation: 'ringBearer' } } : { c: 'is', what: IT, filter: { controller: 'you', designation: 'ringBearer' } })),
  map(seq(lit('is enchanted by'), atLeast, word('auras')), ([, n]) => (of: 'self' | 'that'): ConditionIR => ({ c: 'compare', a: { count: { subtypes: ['Aura'], attachedTo: of } }, cmp: n[0], b: n[1] })),
);

/** The same said of "it": of what an instruction or an event spoke of (also eventConditions.ts). */
export const countedOnIt: P<ConditionIR> = alt<P<ConditionIR>[]>(map(seq(word('it'), evenCounters), ([, is]) => is(IT)), map(seq(word('it'), ringOrAuras), ([, is]) => is('that')));

/** "~ is tapped", "~ has flying", "~ has three or more charge counters on it". */
const aboutSelf: P<ConditionIR> = alt<P<ConditionIR>[]>(
  map(lit('you control ~'), () => ({ c: 'controls' as const, filter: { nameIsSelf: true as const } })),
  map(seq(lit('~'), alt(lit("isn't"), lit('is not')), word('attacking')), () => ({ c: 'not' as const, cond: { c: 'is' as const, what: SELF, filter: { attacking: true as const } } })),
  map(seq(lit('~'), doesntHave, word('a', 'an', 'any'), counterKind, onIt), ([, , , kind]) => noCounter(SELF, kind)),
  map(seq(lit('~ has no'), counterKind, onIt), ([, kind]) => noCounter(SELF, kind)),
  map(seq(lit('~ is attacking or'), opt(lit('~ is')), word('blocking')), () => ({ c: 'any' as const, conds: [{ attacking: true as const }, { blocking: true as const }].map((filter) => ({ c: 'is' as const, what: SELF, filter })) })),
  map(seq(lit('~'), doesntHave, keywordName), ([, , kw]) => ({ c: 'not' as const, cond: { c: 'is' as const, what: SELF, filter: { keyword: kw } } })),
  map(seq(lit('~'), word('is'), isA), ([, , filter]) => ({ c: 'is' as const, what: SELF, filter })),
  map(seq(lit('~'), alt(lit("isn't"), lit('is not')), isA), ([, , filter]) => ({ c: 'not' as const, cond: { c: 'is' as const, what: SELF, filter } })),
  map(seq(lit('~ has'), soMany, counterKind, onIt), ([, n, kind]) => ({ c: 'compare' as const, a: { countersOn: SELF, kind }, cmp: n[0], b: n[1] })),
  map(seq(lit('~ has'), atLeast, someCounters), ([, n]) => ({ c: 'compare' as const, a: { countersOn: SELF, kind: '*' }, cmp: n[0], b: n[1] })),
  map(seq(lit('there are no'), counterKind, word('counter', 'counters'), lit('on ~')), ([, kind]) => noCounter(SELF, kind)),
  // "There are four or more page counters on ~" (CR 122.1).
  map(seq(alt(lit('there are'), lit('there is')), soMany, counterKind, word('counter', 'counters'), lit('on ~')), ([, n, kind]) => ({ c: 'compare' as const, a: { countersOn: SELF, kind }, cmp: n[0], b: n[1] })),
  map(seq(lit('~ has fewer than'), number, counterKind, onIt), ([, n, kind]) => ({ c: 'compare' as const, a: { countersOn: SELF, kind }, cmp: '<' as const, b: n })),
  map(seq(lit('~ has'), word('a', 'an'), counterKind, onIt), ([, , kind]) => ({ c: 'compare' as const, a: { countersOn: SELF, kind }, cmp: '>=' as const, b: 1 })),
  map(seq(lit('~ has'), hasA), ([, filter]) => ({ c: 'is' as const, what: SELF, filter })),
);

/** "~ has first strike as long as it has a +1/+1 counter on it": in a static ability "it" is the card. */
const aboutSelfAsIt: P<ConditionIR> = alt<P<ConditionIR>[]>(
  map(seq(word('it'), evenCounters), ([, is]) => is(SELF)),
  map(seq(word('it'), ringOrAuras), ([, is]) => is('self')),
  lazy(() => ofItself), lazy(() => itselfFacts),
  map(seq(word('it'), doesntHave, word('a', 'an', 'any'), counterKind, onIt), ([, , , kind]) => noCounter(SELF, kind)),
  map(alt(lit("it's untapped"), lit('it is untapped')), () => ({ c: 'is' as const, what: SELF, filter: { tapped: false } })),
  map(alt(lit("it's tapped"), lit('it is tapped')), () => ({ c: 'is' as const, what: SELF, filter: { tapped: true } })),
  map(seq(lit('it has no'), counterKind, onIt), ([, kind]) => noCounter(SELF, kind)),
  map(seq(lit('it has'), soMany, counterKind, onIt), ([, n, kind]) => ({ c: 'compare' as const, a: { countersOn: SELF, kind }, cmp: n[0], b: n[1] })),
  map(seq(lit('it has'), word('a', 'an'), counterKind, onIt), ([, , kind]) => ({ c: 'compare' as const, a: { countersOn: SELF, kind }, cmp: '>=' as const, b: 1 })),
  map(seq(lit('it has'), atLeast, someCounters), ([, n]) => ({ c: 'compare' as const, a: { countersOn: SELF, kind: '*' }, cmp: n[0], b: n[1] })),
);

const itWords: P<Ref> = alt<P<Ref>[]>(
  thatRef('creature', 'card', 'permanent', 'spell', 'land', 'artifact', 'token'),
  map(lit('enchanted (creature|permanent|land|artifact)'), () => ({ t: 'enchanted' as const })),
  map(lit('equipped creature'), () => ({ t: 'equipped' as const })),
);

/** "it's an Equipment", "that creature has flying", "it has two or more +1/+1 counters on it": only inside an effect. */
const aboutIt: P<ConditionIR> = alt<P<ConditionIR>[]>(
  // "Exile target card from an opponent's graveyard. If no cards are in that graveyard, ...": the card's owner's (CR 404.2).
  map(alt(lit('no cards are in that graveyard'), lit('there are no cards in that graveyard')), (): ConditionIR => ({ c: 'compare', a: { cards: 'graveyard', of: 'ownerOfIt' }, cmp: '<=', b: 0 })),
  // "Return target permanent to its owner's hand. If it was an artifact, ...": as it was before it moved (CR 608.2h).
  (t, i, c) => { const of = c.was; return of === undefined ? null : map(seq(lit('it was'), isA), ([, filter]): ConditionIR => ({ c: 'result', of, filter, was: true }))(t, i, c); },
  // "If its power is 4 or greater", "if its power is greater than each other creature's power" (itsStats.ts).
  itsStats,
  // "If that creature had a counter on it": counters of any kind (conditionMore.ts).
  anyCounterOnIt,
  map(seq(itWords, evenCounters), ([of, is]) => is(of)),
  countedOnIt,
  kindCounterOnIt,
  // "if it had no time counters on it": as it last was on the battlefield (CR 603.10a).
  map(seq(word('it'), word('has', 'had'), word('no'), counterKind, word('counters'), lit('on it')),
    ([, , , kind]): ConditionIR => ({ c: 'compare', a: { countersOn: { t: 'it' }, kind }, cmp: '=', b: 0 })),
  // "Then if there are three or more charge counters on it" (CR 122.1).
  map(seq(alt(lit('there are'), lit('there is')), soMany, counterKind, word('counter', 'counters'), lit('on it')), ([, n, kind]): ConditionIR => ({ c: 'compare', a: { countersOn: { t: 'it' }, kind }, cmp: n[0], b: n[1] })),
  // "If you spent mana from a Treasure to activate this ability" (spent.ts).
  spentCondition,
  // "If the result equals the chosen number", "if the result is 10 or greater": after a roll (chanceWords.ts).
  chanceCondition,
  // "If sorrow gets more votes", "if no creature got votes" (voting.ts).
  lazy(() => voteCondition), lazy(() => secretCondition),
  // "If that target is a creature": the one target of the instruction before. The reader puts that
  // target in (compile.ts settleResults) or, when it cannot tell which, leaves the words by hand.
  // "Draw a card if you control that creature. If you don't control it, ..." (CR 608.2h).
  map(seq(lit('you'), alt(map(word('control'), () => true), map(alt(lit("don't control"), lit('do not control')), () => false)), alt(map(seq(word('it'), ahead(alt(punct(',', '.'), end))), () => IT), itWords)),
    ([, yes, what]): ConditionIR => { const is: ConditionIR = { c: 'is', what, filter: { controller: 'you' } }; return yes ? is : { c: 'not', cond: is }; }),
  map(seq(lit('that target is'), isA), ([, filter]) => ({ c: 'is' as const, what: { t: 'bound' as const, name: THAT_TARGET }, filter })),
  // "If it's the third spell you've cast this turn" in a "whenever you cast" ability: the number the
  // trigger took from its event (triggers.ts castBindings); compile.ts keeps it to such abilities.
  map(seq(alt(word("it's"), lit('it is'), lit('that spell is')), word('the'), ordinal_, word('spell'), alt(lit("you've"), lit('you have'), word('you')), word('cast'), lit('this turn')),
    ([, , n]) => ({ c: 'compare' as const, a: { bound: CAST_NTH }, cmp: '=' as const, b: n })),
  // What the instruction just before did (CR 608.2c): "If you can't, ...", and after "counter ...
  // unless its controller pays", "If they don't, ...". compile.ts checks what they follow.
  // (The comma must follow: "If they don't have flying, ..." is another sentence.)
  map(lit("you can't choose an opponent this way"), () => ({ c: 'nobodyChosen' as const })),
  map(seq(alt(lit("you can't"), lit('you cannot')), ahead(punct(','))), () => ({ c: 'couldNot' as const })),
  // "That player sacrifices a creature of their choice. If the player can't, ...", "... discards a card at random. If the player does, ...".
  map(seq(alt(lit("the player can't"), lit("that player can't"), lit("they can't")), ahead(punct(','))), () => ({ c: 'couldNot' as const, they: true as const })),
  map(seq(alt(lit('the player does'), lit('that player does')), ahead(punct(','))), () => ({ c: 'not' as const, cond: { c: 'couldNot' as const, they: true as const } })),
  map(seq(alt(lit("they don't"), lit('they do not'), lit("that player doesn't"), lit("its controller doesn't")), ahead(punct(','))), () => ({ c: 'unpaid' as const })),
  // "Counter target spell unless its controller pays {2}. If they do, ..." (CR 118.12a, 608.2c): compile.ts checks that such a payment came before.
  map(seq(alt(lit('they do'), lit('that player does'), lit('its controller does')), ahead(punct(','))), () => ({ c: 'not' as const, cond: { c: 'unpaid' as const } })),
  // "it's a commander or legendary creature": a commander (CR 903.3), or else what the rest says.
  map(seq(word("it's", 'its'), lit('a commander or'), opt(word('a', 'an')), filterPhrase), ([, , , f]) => (f.plural ? null : {
    c: 'any' as const,
    conds: [{ c: 'is' as const, what: IT, filter: { commander: true } }, { c: 'is' as const, what: IT, filter: sortFilter((({ zone: _z, ...rest }) => rest)(f.f)) }],
  })),
  // "If a nonland card was discarded this way", "if excess damage was dealt this way": what the instruction before did (thisWay.ts).
  conditionThisWay,
  // "Return target nonland permanent to its owner's hand. If you controlled that permanent, ...": as it last was there (CR 608.2h).
  map(seq(lit('you controlled'), alt(map(word('it'), () => IT), itWords)), ([, what]) => ({ c: 'is' as const, what, filter: { controller: 'you' as const } })),
  map(seq(alt(lit("it isn't"), lit("it's not")), isA), ([, filter]) => ({ c: 'not' as const, cond: { c: 'is' as const, what: IT, filter } })),
  map(seq(word("it's", 'its'), isA), ([, filter]) => ({ c: 'is' as const, what: IT, filter })),
  map(seq(itWords, word("isn't", "wasn't"), isA), ([what, , filter]) => ({ c: 'not' as const, cond: { c: 'is' as const, what, filter } })),
  map(seq(alt(map(lit('it is'), () => IT), map(seq(itWords, word('is', 'was')), ([r]) => r)), isA), ([what, filter]) => ({ c: 'is' as const, what, filter })),
  map(seq(alt(map(lit('it has'), () => IT), map(seq(itWords, word('has', 'had')), ([r]) => r)), soMany, counterKind, onIt),
    ([what, n, kind]) => ({ c: 'compare' as const, a: { countersOn: what, kind }, cmp: n[0], b: n[1] })),
  map(seq(alt(map(lit('it has'), () => IT), map(seq(itWords, word('has')), ([r]) => r)), lit('the chosen name')), ([what]) => ({ c: 'is' as const, what, filter: { chosenName: true as const } })),
  // "If that permanent had mana value 3 or less": as it last was (CR 608.2h).
  map(seq(alt(map(lit('it had'), () => IT), map(seq(itWords, word('had')), ([r]) => r)), alt(map(lit('mana value'), () => 'manaValue' as const), map(word('power', 'toughness'), (w) => w as 'power' | 'toughness')), number, cmpWords), ([what, stat, n, c]) => ({ c: 'is' as const, what, filter: { [stat]: [c, n] } })),
  // "Tap target creature. If an opponent controls that creature, ..." (CR 608.2h).
  map(seq(lit('an opponent controls'), alt(map(seq(word('it'), ahead(alt(punct(',', '.'), end))), () => IT), itWords)), ([, what]): ConditionIR => ({ c: 'is', what, filter: { controller: 'opponent' } })),
  // "If that creature is another Hero": one that is not ~.
  map(seq(alt(map(lit('it is'), () => IT), map(word("it's"), () => IT), map(seq(itWords, word('is')), ([r]) => r)), word('another'), filterPhrase), ([what, , f]) => (f.plural || f.f.zone !== undefined || f.f.controller !== undefined ? null : { c: 'is' as const, what, filter: sortFilter({ ...f.f, other: true }) })),
  map(seq(alt(map(lit('it has'), () => IT), map(seq(itWords, word('has')), ([r]) => r)), hasA), ([what, filter]) => ({ c: 'is' as const, what, filter })),
);

const aOrN = alt(map(seq(atLeast, filterPhrase), ([n, f]) => ({ n, f: f.f })), map(seq(word('a', 'an', 'another'), filterPhrase), ([a, f]) => (f.plural ? null : { n: undefined, f: a === 'another' ? sortFilter({ ...f.f, other: true }) : f.f })));
const controls = (filter: ObjectFilter, n: [Comparison, number] | undefined): ConditionIR => (n ? { c: 'controls', filter, n } : { c: 'controls', filter });
const theirs = (f: ObjectFilter): ObjectFilter => sortFilter({ ...f, controller: 'opponent' });

const ordinal: P<number> = alt(map(word('first'), () => 1), map(word('second'), () => 2), map(word('third'), () => 3), map(word('fourth'), () => 4));
const youHave = alt(lit("you've"), lit('you have'), word('you'));
const spellKind: P<'spell' | 'noncreatureSpell' | 'instantSorcerySpell'> = alt(map(lit('noncreature (spell|spells)'), () => 'noncreatureSpell' as const), map(lit('instant (or|and) sorcery (spell|spells)'), () => 'instantSorcerySpell' as const), map(seq(lit('instant and'), punct('/'), lit('or sorcery (spell|spells)')), () => 'instantSorcerySpell' as const), map(word('spell', 'spells'), () => 'spell' as const));
const once = (what: Happening, who: 'you' | 'opponent' | 'anyone'): Extract<ConditionIR, { c: 'happened' }> => ({ c: 'happened', what, who });

/** What happened earlier this turn (state.ts TurnLog). */
const thisTurn: P<ConditionIR> = alt<P<ConditionIR>[]>(
  map(seq(youHave, word('cast'), word('a', 'an'), spellKind, lit('this turn')), ([, , , what]) => once(what, 'you')),
  map(seq(youHave, word('cast'), atLeast, spellKind, lit('this turn')), ([, , n, what]) => ({ ...once(what, 'you'), n })),
  map(seq(alt(lit("you haven't cast"), lit('you have not cast'), lit("you didn't cast")), lit('a spell from your hand this turn')), () => ({ c: 'not' as const, cond: once('spellFromHand', 'you') })),
  map(seq(alt(lit("you haven't cast"), lit('you have not cast')), word('a', 'an'), spellKind, lit('this turn')), ([, , what]) => ({ c: 'not' as const, cond: once(what, 'you') })),
  map(seq(lit('an opponent cast'), word('a', 'an'), spellKind, lit('this turn')), ([, , what]) => once(what, 'opponent')),
  map(seq(lit('an opponent'), opt(word('has')), lit('lost life this turn')), () => once('lifeLost', 'opponent')),
  map(seq(lit('an opponent'), opt(word('has')), lit('gained life this turn')), () => once('lifeGained', 'opponent')),
  map(seq(youHave, lit('lost life this turn')), () => once('lifeLost', 'you')),
  map(seq(youHave, lit('gained life this turn')), () => once('lifeGained', 'you')),
  map(lit('a nonland permanent left the battlefield this turn or a spell was warped this turn'), () => once('void', 'anyone')),
  map(seq(youHave, lit('played a land this turn')), () => once('landPlayed', 'you')),
  // A full party: one each of the four (CR 700.8a).
  map(lit('you have a full party'), () => ({ c: 'compare' as const, a: { party: 'you' as const }, cmp: '>=' as const, b: 4 })),
  map(seq(lit('you have'), atLeast, lit('cards in your library')), ([, n]) => ({ c: 'compare' as const, a: { cards: 'library' as const, of: 'you' as const }, cmp: n[0], b: n[1] })),
  map(lit("you haven't played a land this turn"), () => ({ c: 'not' as const, cond: once('landPlayed', 'you') })),
  map(seq(youHave, word('gained'), atLeast, lit('life this turn')), ([, , n]) => ({ ...once('lifeGained', 'you'), n })),
  map(seq(alt(youHave, word('you')), lit('discarded a card this turn')), () => once('cardDiscarded', 'you')),
  map(lit('a creature died this turn'), () => once('creatureDied', 'anyone')),
  // Said after "destroy target creature": one more than that one, if it died (CR 700.4).
  map(lit('a creature besides it died this turn'), () => ({ c: 'compare' as const, a: { happened: 'creatureDied' as const, who: 'anyone' as const }, cmp: '>' as const, b: { result: 'died' as const } })),
  map(seq(atLeast, lit('creatures died this turn')), ([n]) => ({ ...once('creatureDied', 'anyone'), n })),
  map(lit('a creature you (control|controlled) died this turn'), () => once('creatureDied', 'you')),
  map(seq(youHave, word('attacked'), opt(lit('with a creature')), lit('this turn')), () => once('attack', 'you')),
  map(seq(youHave, lit('attacked with'), atLeast, lit('creatures this turn')), ([, , n]) => ({ ...once('attack', 'you'), n })),
  map(alt(lit('a card left your graveyard this turn'), lit('one or more cards left your graveyard this turn')), () => once('cardLeftGraveyard', 'you')),
  map(seq(youHave, word('put'), alt(lit('a +1/+1 counter'), lit('one or more +1/+1 counters')), lit('on a creature this turn')), () => once('plusOnCreatures', 'you')),
  map(seq(youHave, word('put'), alt(lit('a counter'), lit('one or more counters')), lit('on a creature this turn')), () => once('counterOnCreature', 'you')),
  map(seq(lit('an opponent has cast'), word('a', 'an'), spellKind, lit('this turn')), ([, , what]) => once(what, 'opponent')),
  map(lit('no creatures attacked this turn'), () => ({ c: 'not' as const, cond: once('attack', 'anyone') })),
  map(lit('~ attacked this turn'), () => ({ c: 'attacked' as const, what: SELF })),
  map(alt(lit("~ didn't attack this turn"), lit('~ did not attack this turn')), () => ({ c: 'not' as const, cond: { c: 'attacked' as const, what: SELF } })),
);
export { ordinal };

const theirZone: P<'graveyard' | 'hand'> = alt(
  map(lit('in (their|his|that) (graveyard|graveyards)'), () => 'graveyard' as const), map(lit("in that player's graveyard"), () => 'graveyard' as const),
  map(lit('in (their|his) (hand|hands)'), () => 'hand' as const), map(lit("in that player's hand"), () => 'hand' as const), map(lit('in hand'), () => 'hand' as const),
);

/** The players a whole sentence is about: only ones a comparison with "you" can be true of. */
const playerSaid: P<ConditionIR> = map(seq(others, saidOfPlayer), ([who, cond]) => (who === 'eachPlayer' ? null : { c: 'forPlayer' as const, who, cond }));

/**
 * Conditions about other players (CR 608.2c): "you control more lands than each opponent",
 * "defending player controls more creatures than you", "an opponent has 10 or less life", "a
 * graveyard has seven or more cards".
 */
const aboutOthers: P<ConditionIR> = alt<P<ConditionIR>[]>(
  map(seq(lit('you control'), moreFewer, counted, word('than'), others), ([, cmp, f, , who]) => (who === 'eachPlayer' || who === 'aPlayer' ? null : versus(who, f, cmp))),
  map(seq(others, word('controls', 'control'), moreFewer, counted, lit('than you'), opt(word('do'))), ([who, , cmp, f]) => (who === 'eachPlayer' || who === 'aPlayer' ? null : versus(who, f, cmp === '>' ? '<' : '>'))),
  // "An opponent controls at least four more creatures than you": one of them by so many (CR 608.2c).
  map(seq(others, word('controls', 'control'), lit('at least'), number, word('more'), counted, lit('than you'), opt(word('do'))), ([who, , , n, , f]): ConditionIR | null => (who === 'eachPlayer' || who === 'aPlayer' ? null
    : { c: 'forPlayer', who, cond: { c: 'compare', a: { count: sortFilter({ ...f, controller: 'thatPlayer' }) }, cmp: '>=', b: { minus: [{ count: sortFilter({ ...f, controller: 'you' }) }, 0 - n] } } })),
  map(seq(others, word('has', 'have'), number, alt(map(lit('or less life'), () => '<=' as const), map(lit('or more life'), () => '>=' as const))), ([who, , n, cmp]) =>
    ({ c: 'forPlayer' as const, who, cond: { c: 'compare' as const, a: { lifeOf: 'thatPlayer' as const }, cmp, b: n } })),
  map(seq(others, word('has', 'have'), atLeast, word('cards'), theirZone), ([who, , n, , zone]) =>
    ({ c: 'forPlayer' as const, who, cond: { c: 'compare' as const, a: { cards: zone, of: 'thatPlayer' as const }, cmp: n[0], b: n[1] } })),
  // "an opponent controls no basic lands": one of them controls none (CR 608.2c).
  map(seq(others, word('controls', 'control'), word('no'), filterPhrase), ([who, , , f]) => (!f.plural || f.f.controller !== undefined || (f.f.zone !== undefined && f.f.zone !== 'battlefield') ? null
    : { c: 'forPlayer' as const, who, cond: { c: 'compare' as const, a: { count: sortFilter({ ...f.f, controller: 'thatPlayer' as const }) }, cmp: '=' as const, b: 0 } })),
  // "an opponent has drawn four or more cards this turn", "an opponent cast two or more spells this turn": one of them did all of it.
  map(seq(others, opt(word('has', 'have')), alt(map(seq(word('drawn', 'drew'), atLeast, word('cards')), ([, n]) => ({ n, what: 'cardDrawn' as const })), map(seq(word('cast'), atLeast, word('spells')), ([, n]) => ({ n, what: 'spell' as const }))), lit('this turn')), ([who, , { n, what }]) =>
    ({ c: 'forPlayer' as const, who, cond: { c: 'happened' as const, what, who: 'thatPlayer' as const, n } })),
  // Corrupted (an ability word, CR 207.2c): "an opponent has three or more poison counters" (CR 122.1f).
  map(seq(others, word('has', 'have'), atLeast, lit('poison counters')), ([who, , n]) => ({ c: 'forPlayer' as const, who, cond: { c: 'compare' as const, a: { poison: 'thatPlayer' as const }, cmp: n[0], b: n[1] } })),
  map(seq(lit('a graveyard has'), alt(map(seq(atLeast, word('cards')), ([n]) => n), map(seq(number, word('cards'), lit('or more')), ([n]) => ['>=', n] as [Comparison, number])), opt(lit('in it'))), ([, n]) =>
    ({ c: 'forPlayer' as const, who: 'aPlayer' as const, cond: { c: 'compare' as const, a: { cards: 'graveyard' as const, of: 'thatPlayer' as const }, cmp: n[0], b: n[1] } })),
);

const greatestStat: P<'power' | 'toughness' | 'manaValue'> = alt(map(word('power'), () => 'power' as const), map(word('toughness'), () => 'toughness' as const), map(lit('mana value'), () => 'manaValue' as const));
/** "you control the artifact with the greatest mana value or tied for the greatest mana value": one of yours has as much as any there is. */
const hasGreatest: P<ConditionIR> = map(
  seq(lit('you control the'), filterPhrase, lit('with the greatest'), greatestStat, lit('or tied for the greatest'), greatestStat),
  ([, f, , a, , b]) => {
    if (a !== b || f.plural || f.f.controller !== undefined || (f.f.zone !== undefined && f.f.zone !== 'battlefield')) return null;
    const all = withoutZone(f.f);
    const yours = sortFilter({ ...all, controller: 'you' });
    return { c: 'all' as const, conds: [{ c: 'controls' as const, filter: all }, { c: 'compare' as const, a: { total: a, of: yours, greatest: true as const }, cmp: '>=' as const, b: { total: a, of: all, greatest: true as const } }] };
  },
);

/** The condition itself, after "if" or "as long as". */
export const condition: P<ConditionIR> = alt<P<ConditionIR>[]>(
  lazy(() => tailHeld), lazy(() => largerThanSource), lazy(() => eachColor), lazy(() => heldOrReturned), lazy(() => heldOrBuried),
  // What the turn's log keeps besides (turnFacts.ts), and several such facts joined by "or".
  lazy(() => turnFactCondition), lazy(() => countCondition),
  lazy(() => turnedCondition), lazy(() => xCondition), lazy(() => sameNameCondition),
  // "There are twenty or more counters on ~ or you have twenty or more cards in hand": counters of every kind (CR 122.1).
  map(seq(lit('there are'), atLeast, lit('counters on ~'), opt(map(seq(word('or'), lazy(() => condition)), ([, other]) => other))), ([, n, , other]) => {
    const c = { c: 'compare' as const, a: { countersOn: SELF, kind: '*' }, cmp: n[0], b: n[1] };
    return other ? { c: 'any' as const, conds: [c, other] } : c;
  }),
  aboutOthers,
  lifeVersus,
  map(seq(word('you'), alt(map(word('were'), () => true), map(word("weren't"), () => false)), lit('the starting player')), ([, yes]) => (yes ? { c: 'startingPlayer' as const } : { c: 'not' as const, cond: { c: 'startingPlayer' as const } })),
  aboutAttached,
  hasGreatest,
  // "you control Brass Warden", "you control both Brass Warden and Tin Sentry": cards of the pool by name (named.ts).
  namedCondition,
  ownAllCondition,
  // Of a trigger on an attack only (compile.ts settleTargeter).
  // "If they didn't attack you that turn", as that turn ends: whoever's turn it is.
  map(alt(lit("they didn't attack you that turn"), lit("that player didn't attack you this turn")), () => ({ c: 'forPlayer' as const, who: 'thatPlayer' as const, cond: { c: 'not' as const, cond: { c: 'attackedYou' as const } } })),
  // "If it has the greatest power or is tied for greatest power among creatures on the battlefield": of what was spoken of last.
  map(seq(lit('it has the greatest power'), opt(alt(lit('or is tied for greatest power'), lit('or is tied for the greatest power'))), lit('among creatures on the battlefield')), ([, tied]) => (!tied ? null
    : { c: 'compare' as const, a: { stat: 'power' as const, of: { t: 'it' as const } }, cmp: '>=' as const, b: { total: 'power' as const, of: { types: ['creature' as const] }, greatest: true as const } })),
  map(lit('none of those creatures attacked you'), () => ({ c: 'sparedYou' as const })),
  // "you don't control another Dinosaur": other than the one that says so.
  map(seq(lit("you don't control another"), filterPhrase), ([, f]) => (f.plural || f.f.controller !== undefined || (f.f.zone !== undefined && f.f.zone !== 'battlefield') ? null : { c: 'not' as const, cond: { c: 'controls' as const, filter: { ...f.f, other: true as const } } })),
  // "a creature is attacking you" (CR 506.2, 508.1b).
  map(seq(word('a', 'an'), filterPhrase, lit('is attacking you')), ([, f]) => (f.plural || (f.f.zone !== undefined && f.f.zone !== 'battlefield') ? null : { c: 'compare' as const, a: { count: { ...f.f, attackingYou: true as const } }, cmp: '>=' as const, b: 1 })),
  // "three or more cards have been exiled with ~", "there are four or more creature cards exiled with ~" (CR 607.2a): those still in exile.
  map(alt(map(seq(atLeast, filterPhrase, lit('have been exiled with ~')), ([n, f]) => ({ n, f, said: false })), map(seq(lit('there are'), atLeast, filterPhrase), ([, n, f]) => ({ n, f, said: true }))), ({ n, f, said }) =>
    (!f.plural || f.f.controller !== undefined || (said ? f.f.linkedTo !== 'exiled' : f.f.zone !== undefined) ? null
      : { c: 'compare' as const, a: { count: sortFilter({ ...f.f, zone: 'exile' as const, linkedTo: 'exiled' as const }) }, cmp: n[0], b: n[1] })),
  // "a card exiled with ~ is a creature card" (CR 607.2a).
  map(seq(lit('a card exiled with ~ is'), word('a', 'an'), filterPhrase), ([, , f]) =>
    (f.plural || f.f.controller !== undefined || f.f.zone !== undefined ? null : { c: 'compare' as const, a: { count: sortFilter({ ...f.f, zone: 'exile' as const, linkedTo: 'exiled' as const }) }, cmp: '>=' as const, b: 1 })),
  // "you control a commander": any player's (CR 903.3d).
  map(seq(lit('you control'), atLeast, filterPhrase, lit('with different names')), ([, n, f]) => ({ c: 'compare' as const, a: { distinctNames: { ...f.f, controller: 'you' as const, zone: 'battlefield' as const } }, cmp: n[0], b: n[1] })),
  map(lit("you control a commander that's a creature or planeswalker"), () => ({ c: 'controls' as const, filter: { commander: true, types: ['creature' as const, 'planeswalker' as const] } })),
  map(lit('you control a commander'), () => ({ c: 'controls' as const, filter: { commander: true } })),
  // "Lieutenant": a commander that is yours (CR 903.3d).
  map(lit('you control a creature with the greatest power among creatures on the battlefield'), () => ({ c: 'all' as const, conds: [
    { c: 'controls' as const, filter: { types: ['creature' as const] } },
    { c: 'compare' as const, a: { total: 'power' as const, of: { types: ['creature' as const], controller: 'you' as const }, greatest: true as const }, cmp: '>=' as const, b: { total: 'power' as const, of: { types: ['creature' as const] }, greatest: true as const } },
  ] })),
  map(lit('you control your commander'), () => ({ c: 'controls' as const, filter: { commander: true, owner: 'you' as const } })),
  // "you control both a legendary Elf and a legendary Druid": one of each (one permanent may be both).
  map(seq(lit('you control both'), aOrN, word('and'), aOrN), ([, a, , b]) => ({ c: 'all' as const, conds: [controls(a.f, a.n), controls(b.f, b.n)] })),
  // "you control an artifact and an enchantment", "a Human creature and a non-Human creature": one of each, likewise.
  map(seq(lit('you control'), word('a', 'an'), filterPhrase, word('and'), word('a', 'an'), filterPhrase), ([, , a, , , b]) => (a.plural || b.plural || a.f.controller !== undefined ? null : { c: 'all' as const, conds: [controls(a.f, undefined), controls(b.f, undefined)] })),
  // "you control a Forest or an Island": either (CR 608.2c reads "or" as it is written).
  map(seq(lit('you control'), aOrN, punct(','), aOrN, punct(','), word('or'), aOrN), ([, a, , b, , , d]) => ({ c: 'any' as const, conds: [a, b, d].map((x) => controls(x.f, x.n)) })),
  map(seq(lit('you control'), aOrN, word('or'), aOrN), ([, a, , b]) => ({ c: 'any' as const, conds: [controls(a.f, a.n), controls(b.f, b.n)] })),
  // Coven (an ability word, CR 207.2c).
  map(seq(lit('you control a prime number of'), filterPhrase), ([, f]) => (!f.plural || f.f.controller !== undefined || (f.f.zone !== undefined && f.f.zone !== 'battlefield') ? null : { c: 'prime' as const, of: { count: sortFilter({ ...f.f, controller: 'you' as const }) } })),
  map(seq(lit('you control'), atLeast, filterPhrase, lit('with different powers')), ([, n, f]) => ({ c: 'controls' as const, filter: f.f, n, powers: true as const })),
  map(seq(lit('you control'), atLeast, filterPhrase), ([, n, f]) => ({ c: 'controls' as const, filter: f.f, n })),
  // "You have no land cards in hand", "you have seven or more land cards in hand": cards of your hand of one kind (CR 402.1).
  map(seq(lit('you have'), alt(map(word('no'), (): [Comparison, number] => ['<=', 0]), atLeast), filterPhrase, alt(lit('in hand'), lit('in your hand'))), ([, n, f]) => (!f.plural || f.f.zone !== undefined || f.f.controller !== undefined || Object.keys(f.f).length === 0 ? null
    : { c: 'compare' as const, a: { count: { ...f.f, zone: 'hand' as const, controller: 'you' as const } }, cmp: n[0], b: n[1] })),
  // "you have five or more creatures": permanents, never cards in a zone.
  map(seq(lit('you have'), atLeast, filterPhrase), ([, n, f]) => (f.f.types && f.f.zone === undefined && f.f.controller === undefined ? { c: 'controls' as const, filter: f.f, n } : null)),
  map(seq(lit('you control no'), filterPhrase), ([, f]) => ({ c: 'not' as const, cond: { c: 'controls' as const, filter: f.f } })),
  map(seq(alt(lit("you don't control"), lit('you do not control')), word('a', 'an', 'any'), filterPhrase), ([, , f]) => ({ c: 'not' as const, cond: { c: 'controls' as const, filter: f.f } })),
  map(seq(lit('you control'), word('a', 'an'), filterPhrase, lit('other than that (creature|permanent) or ~')), ([, , f]) => (f.plural || f.f.notRef || (f.f.zone ?? 'battlefield') !== 'battlefield' ? null : { c: 'controls' as const, filter: sortFilter({ ...f.f, other: true, notRef: { t: 'it' } }) })),
  map(seq(lit('you control'), word('a', 'an'), filterPhrase), ([, , f]) => ({ c: 'controls' as const, filter: f.f })),
  map(seq(lit('you control another'), filterPhrase), ([, f]) => ({ c: 'controls' as const, filter: sortFilter({ ...f.f, other: true }) })),
  map(seq(lit('you control'), filterPhrase), ([, f]) => (f.plural ? null : { c: 'controls' as const, filter: f.f })),
  // Your opponents together ("your opponents control eight or more lands"); "an opponent controls two or more" is one of them by themselves.
  map(seq(lit('your opponents control'), atLeast, filterPhrase), ([, n, f]) => (f.f.controller !== undefined ? null : { c: 'controls' as const, filter: theirs(f.f), n })),
  map(seq(lit('an opponent controls'), atLeast, filterPhrase), ([, n, f]) => ({ c: 'forPlayer' as const, who: 'anOpponent' as const, cond: { c: 'controls' as const, filter: sortFilter({ ...f.f, controller: 'thatPlayer' }), n } })),
  map(seq(lit('an opponent controls'), word('a', 'an'), filterPhrase), ([, , f]) => (f.plural ? null : { c: 'controls' as const, filter: theirs(f.f) })),
  // One's own turns are counted, extra ones among them (state.ts countTurn).
  map(seq(lit("it's your first"), punct(','), word('second'), punct(','), lit('or third turn of the game')), () => ({ c: 'all' as const, conds: [{ c: 'yourTurn' as const }, { c: 'compare' as const, a: { yours: 'turnsTaken' as const }, cmp: '<=' as const, b: 3 }] })),
  map(lit("it's your turn"), () => ({ c: 'yourTurn' as const })),
  // "there are thirty or more counters among artifacts and creatures you control" (CR 122.1).
  map(seq(lit('there are'), atLeast, lit('counters among'), filterPhrase), ([, n, , f]) => (f.plural ? { c: 'compare' as const, a: { total: 'counters' as const, of: f.f }, cmp: n[0], b: n[1] } : null)),
  // "if that spell's power is 4 or greater", "if that creature's toughness is 3 or less" (CR 208).
  map(seq(thatRefs('spell', 'creature', 'card', 'permanent'), alt(map(word('power'), () => 'power' as const), map(word('toughness'), () => 'toughness' as const), map(lit('mana value'), () => 'manaValue' as const)), word('is'), number, alt(map(alt(lit('or greater'), lit('or more')), () => '>=' as const), map(alt(lit('or less'), lit('or fewer')), () => '<=' as const))),
    ([of, stat, , b, cmp]) => ({ c: 'compare' as const, a: { stat, of }, cmp, b })),
  // "If ~'s power is 7 or greater": what it is as the effect asks. No static ability asks it (staticMore.ts): its own power would depend on it.
  map(seq(lit("~ 's power is"), number, alt(map(alt(lit('or greater'), lit('or more')), () => '>=' as const), map(alt(lit('or less'), lit('or fewer')), () => '<=' as const))), ([, b, cmp]) => ({ c: 'compare' as const, a: { stat: 'power' as const, of: SELF }, cmp, b })),
  // "If the player is your opponent and has four or more cards in hand".
  map(seq(lit('the player is your opponent and'), saidOfPlayer), ([, cond]) => ({ c: 'forPlayer' as const, who: 'thatPlayer' as const, cond: { c: 'all' as const, conds: [{ c: 'opponentOfYou' as const }, cond] } })),
  map(lit("it's a combat phase"), () => ({ c: 'combatPhase' as const })),
  // "It's the first instant spell, the first sorcery spell, or the first Otter spell other than ~ you've cast this turn": of the spell that was cast.
  map(seq(word("it's"), many(map(seq(lit('the first'), filterPhrase), ([, f]) => (f.plural || f.f.zone !== 'stack' || f.f.controller !== undefined ? null : f.f)), alt(seq(punct(','), word('or')), punct(','), word('or')), 1), lit("you've cast this turn")), ([, kinds]) => {
    const each = kinds.map((f): ConditionIR => {
      const { zone: _stack, other, ...kind } = f;
      return { c: 'all', conds: [{ c: 'is', what: IT, filter: kind }, { c: 'compare', a: { turned: 'cast', filter: { ...kind, ...(other ? { other } : {}) }, who: 'you', butIt: 'before' }, cmp: '=', b: 0 }] };
    });
    return each.length === 1 ? each[0] as ConditionIR : { c: 'any', conds: each };
  }),
  map(lit("it's the first end step of the turn"), () => ({ c: 'firstEndStep' as const })),
  map(lit("it's the first combat phase of the turn"), () => ({ c: 'combatPhase' as const, first: true as const })),
  map(lit("it's the first combat phase of your turn"), () => ({ c: 'combatPhase' as const, first: true as const, whose: 'your' as const })),
  map(lit("it's your combat phase"), () => ({ c: 'combatPhase' as const, whose: 'your' as const })),
  map(lit("it's your main phase"), () => ({ c: 'mainPhase' as const, whose: 'your' as const })),
  map(lit('it is your turn'), () => ({ c: 'yourTurn' as const })),
  map(lit("it's not your turn"), () => ({ c: 'not' as const, cond: { c: 'yourTurn' as const } })),
  map(lit('it is not your turn'), () => ({ c: 'not' as const, cond: { c: 'yourTurn' as const } })),
  // "unless you have two or more opponents" (CR 102.2).
  // "you have four or more creature cards in your graveyard": counted in the zone.
  map(seq(lit('you have'), number, lit('or more'), filterPhrase), ([, n, , f]) => (f.f.zone === 'graveyard' && f.f.controller === 'you' && f.plural ? { c: 'compare' as const, a: { count: f.f }, cmp: '>=' as const, b: n } : null)),
  // "seven or more land cards are in your graveyard".
  map(seq(number, lit('or more'), filterPhrase, lit('are in your graveyard')), ([n, , f]) => (f.plural && f.f.controller === undefined && (f.f.zone === undefined || f.f.zone === 'graveyard') ? { c: 'compare' as const, a: { count: { ...f.f, controller: 'you' as const, zone: 'graveyard' as const } }, cmp: '>=' as const, b: n } : null)),
  map(seq(lit('~'), evenCounters), ([, is]) => is(SELF)),
  // "There are seven or more cards in exile" (CR 406.1): everyone's.
  map(seq(lit('there are'), number, lit('or more cards in exile')), ([, n]) => ({ c: 'compare' as const, a: { count: { zone: 'exile' as const } }, cmp: '>=' as const, b: n })),
  map(seq(lit('you have'), number, lit('or more opponents')), ([, n]) => ({ c: 'compare' as const, a: { players: 'opponents' as const }, cmp: '>=' as const, b: n })),
  map(seq(lit('you have'), number, lit('or more life')), ([, n]) => ({ c: 'compare' as const, a: { lifeOf: 'you' as const }, cmp: '>=' as const, b: n })),
  map(seq(lit('you have'), number, lit('or less life')), ([, n]) => ({ c: 'compare' as const, a: { lifeOf: 'you' as const }, cmp: '<=' as const, b: n })),
  map(seq(lit('your life total is'), number, lit('or greater')), ([, n]) => ({ c: 'compare' as const, a: { lifeOf: 'you' as const }, cmp: '>=' as const, b: n })),
  map(seq(lit('your life total is less than'), number), ([, n]) => ({ c: 'compare' as const, a: { lifeOf: 'you' as const }, cmp: '<' as const, b: n })),
  map(seq(lit('your life total is'), number, lit('or less')), ([, n]) => ({ c: 'compare' as const, a: { lifeOf: 'you' as const }, cmp: '<=' as const, b: n })),
  // "if that player has one or fewer cards in hand": the player the ability is about.
  map(seq(lit('that player has'), atLeast, alt(lit('cards in hand'), lit('cards in their hand'))), ([, n]) => ({ c: 'compare' as const, a: { cards: 'hand' as const, of: 'thatPlayer' as const }, cmp: n[0], b: n[1] })),
  map(alt(lit('your library has no cards in it'), lit('there are no cards in your library')), () => ({ c: 'compare' as const, a: { cards: 'library' as const, of: 'you' as const }, cmp: '<=' as const, b: 0 })),
  map(lit('you have no cards in hand'), () => ({ c: 'compare' as const, a: { cards: 'hand' as const, of: 'you' as const }, cmp: '<=' as const, b: 0 })),
  map(seq(lit('you have fewer than'), number, alt(lit('cards in hand'), lit('cards in your hand'))), ([, n]) => ({ c: 'compare' as const, a: { cards: 'hand' as const, of: 'you' as const }, cmp: '<' as const, b: n })),
  map(seq(lit('you have'), atLeast, alt(lit('cards in hand'), lit('cards in your hand'))), ([, n]) => ({ c: 'compare' as const, a: { cards: 'hand' as const, of: 'you' as const }, cmp: n[0], b: n[1] })),
  // The conditions hideaway lands are printed with.
  map(seq(lit('creatures you control have total power'), number, lit('or greater')), ([, n]) =>
    ({ c: 'compare' as const, a: { total: 'power' as const, of: { types: ['creature' as const], controller: 'you' as const } }, cmp: '>=' as const, b: n })),
  map(alt(lit('each player has no cards in hand'), lit('no player has cards in hand')), () =>
    ({ c: 'forPlayer' as const, who: 'eachPlayer' as const, cond: { c: 'compare' as const, a: { cards: 'hand' as const, of: 'thatPlayer' as const }, cmp: '<=' as const, b: 0 } })),
  map(seq(lit('a library has'), atLeast, lit('cards in it')), ([, n]) =>
    ({ c: 'forPlayer' as const, who: 'aPlayer' as const, cond: { c: 'compare' as const, a: { cards: 'library' as const, of: 'thatPlayer' as const }, cmp: n[0], b: n[1] } })),
  // (A stray second "are" before "in" is a slip the group makes.)
  map(seq(lit('there are'), atLeast, word('cards'), opt(word('are')), lit('in your graveyard')), ([, n]) => ({ c: 'compare' as const, a: { cards: 'graveyard' as const, of: 'you' as const }, cmp: n[0], b: n[1] })),
  map(seq(lit('there are fewer than'), number, lit('cards in your graveyard')), ([, n]) => ({ c: 'compare' as const, a: { cards: 'graveyard' as const, of: 'you' as const }, cmp: '<' as const, b: n })),
  // "there are three or more artifact and/or creature cards in your graveyard".
  map(seq(lit('there are'), atLeast, filterPhrase), ([, n, f]) => (f.plural && f.f.zone === 'graveyard' && f.f.controller === 'you' ? { c: 'compare' as const, a: { count: f.f }, cmp: n[0], b: n[1] } : null)),
  // "the number of attacking creatures is greater than the number of quest counters on ~" (CR 107.1).
  map(seq(lit('the number of'), filterPhrase, lit('is'), alt(map(lit('greater than'), () => '>' as const), map(lit('less than'), () => '<' as const), map(lit('equal to'), () => '=' as const)), lit('the number of'), counterKind, word('counters'), lit('on ~')),
    ([, f, , cmp, , kind]) => (f.plural ? { c: 'compare' as const, a: { count: f.f }, cmp, b: { countersOn: SELF, kind } } : null)),
  aboutSelf,
  lazy(() => askedConditions),
  thisTurn,
  lazy(() => kickedCondition),
  lazy(() => castRecordCondition),
  map(seq(lit('a player has'), number, lit('or fewer cards in hand')), ([, n]) => ({ c: 'somePlayerHand' as const, atMost: n })),
  map(seq(lit('your opponents control'), number, lit('or more lands')), ([, n]) => ({ c: 'compare' as const, a: { count: { types: ['land' as const], controller: 'opponent' as const, zone: 'battlefield' as const } }, cmp: '>=' as const, b: n })),
  map(seq(lit('an opponent has'), number, lit('or more poison counters')), ([, n]) => ({ c: 'opponentPoisoned' as const, poison: n })),
  lazy(() => rareConditions),
  lazy(() => escapedCondition),
  // "draw a card if it was attacking": of a creature that left, as it last was (CR 608.2h). Right after an
  // instruction that moved one permanent it is that one; otherwise what the event was about.
  (t, i, c) => map(alt<P<ObjectFilter>[]>(
    map(seq(lit('it was a creature'), not(word('card'))), () => ({ types: ['creature'] })),
    map(lit('it was attacking'), () => ({ attacking: true })),
    map(lit('it was blocking'), () => ({ blocking: true })),
  ), (filter): ConditionIR => (c.was === undefined ? { c: 'is', what: { t: 'bound', name: 'itLki' }, filter } : { c: 'result', of: c.was, filter, was: true }))(t, i, c),
  (t, i, c) => map(lit("it wasn't blocking"), (): ConditionIR | null => (c.was === undefined ? { c: 'not', cond: { c: 'is', what: { t: 'bound', name: 'itLki' }, filter: { blocking: true } } } : null))(t, i, c),
  // "When ~ enters, if you cast it" (settleCast.ts keeps it to that).
  map(lit('you cast it from your hand'), () => ({ c: 'youCast' as const, fromHand: true as const })),
  map(lit('you cast it'), () => ({ c: 'youCast' as const })),
  map(lit('the number of other caves you control plus the number of cave cards in your graveyard is three or greater'), () =>
    ({ c: 'compare' as const, a: { minus: [{ count: { subtypes: ['Cave'], controller: 'you' as const, other: true as const } }, { times: -1, of: { count: { subtypes: ['Cave'], controller: 'you' as const, zone: 'graveyard' as const } } }] as [Quantity, Quantity] }, cmp: '>=' as const, b: 3 })),
  map(lit('you control the artifact with the greatest mana value or tied for the greatest mana value'), () =>
    ({ c: 'all' as const, conds: [{ c: 'compare' as const, a: { count: { types: ['artifact' as const], controller: 'you' as const } }, cmp: '>=' as const, b: 1 }, { c: 'compare' as const, a: { total: 'manaValue' as const, of: { types: ['artifact' as const], controller: 'you' as const }, greatest: true as const }, cmp: '>=' as const, b: { total: 'manaValue' as const, of: { types: ['artifact' as const] }, greatest: true as const } }] })),
  // "you're the monarch", "you have the city's blessing" (designations.ts).
  lazy(() => designationCondition),
  lazy(() => againstStart),
  map(lit('your life total is less than or equal to half your starting life total'), () => ({ c: 'compare' as const, a: { lifeOf: 'you' as const }, cmp: '<=' as const, b: { half: { startingLife: 0 } } })),
  // "As long as you control exactly one creature".
  map(seq(lit('you control exactly'), number, filterPhrase), ([, n, f]) => (f.plural === (n !== 1) && f.f.controller === undefined ? { c: 'controls' as const, filter: f.f, n: ['=', n] as [Comparison, number] } : null)),
  // "There are three or more cards exiled with ~" (CR 607.2a).
  // "A card exiled with it has flying".
  map(seq(alt(lit('a card exiled with ~ has'), lit('a card exiled with it has')), keywordName), ([, kw]) => ({ c: 'compare' as const, a: { count: { keyword: kw, linkedTo: 'exiled' as const, zone: 'exile' as const } }, cmp: '>=' as const, b: 1 })),
  map(seq(lit('there are'), atLeast, lit('cards exiled with ~')), ([, n]) => ({ c: 'compare' as const, a: { count: { linkedTo: 'exiled' as const, zone: 'exile' as const } }, cmp: n[0], b: n[1] })),
  map(alt(lit('a card is exiled with ~'), lit('there is a card exiled with ~')), () => ({ c: 'compare' as const, a: { count: { linkedTo: 'exiled' as const, zone: 'exile' as const } }, cmp: '>=' as const, b: 1 })),
  map(seq(lit('~'), ringOrAuras), ([, is]) => is('self')),
  // "~ has a counter on it": of whatever kind.
  map(lit('~ has a counter on it'), () => ({ c: 'compare' as const, a: { countersOn: SELF, kind: '*' }, cmp: '>=' as const, b: 1 })),
  map(lit("a player's life total is less than or equal to half their starting life total"), () => ({ c: 'halfLife' as const })),
  // The graveyard's card types and mana values, a crime committed, "no opponent controls ..." (conditionFacts.ts).
  lazy(() => factConditions), lazy(() => selfFacts),
  // "a player lost 4 or more life this turn", "that player has more cards in hand than you": last, so that what the lines above read stays as it is.
  playerSaid,
  lazy(() => boardFacts),
);

/** A condition inside an effect, which may also speak of "it" (CR 608.2c). */
export const effectCondition: P<ConditionIR> = alt(
  // "If this ability has been activated four or more times this turn" (CR 602.2).
  map(seq(lit('this ability has been activated'), number, lit('or more times this turn')), ([, n]): ConditionIR => ({ c: 'activatedTimes', n })),
  // "If the gift was promised and that creature isn't legendary" (CR 702.174b).
  map(seq(lit('the gift was promised and'), alt(condition, aboutIt)), ([, c]): ConditionIR => ({ c: 'all', conds: [{ c: 'gifted' }, c] })),
  // "If it's a creature or if {G}{W} was spent to cast this spell": either.
  map(seq(alt(condition, aboutIt), word('or'), opt(word('if')), alt(condition, spentCondition)), ([a, , , b]): ConditionIR => ({ c: 'any', conds: [a, b] })),
  condition, aboutIt);

/** "if <condition>" or "as long as <condition>". */
/** "Another creature you control", "a creature card in your graveyard": other than the object itself, which the engine leaves out. */
const described: P<ObjectFilter> = map(alt(map(seq(ahead(word('another')), filterPhrase), ([, f]) => f), map(seq(word('a', 'an'), filterPhrase), ([, f]) => f)), ({ f, plural }) => {
  const { other: _other, ...rest } = f;
  return plural || rest.controller !== 'you' ? null : rest;
});
/** "If it doesn't have the same name as another creature you control or a creature card in your graveyard": of the one object the event was about (CR 201.2a). */
const sameNamed: P<ConditionIR> = map(seq(lit("if it doesn't have the same name as"), described, many(map(seq(word('or'), described), ([, f]) => f))), ([, first, more]) => ({ c: 'not', cond: { c: 'sameNamed', among: [first, ...more] } }));
export const ifCond: P<ConditionIR> = alt(sameNamed, map(seq(word('if'), condition, many(map(seq(word('and'), condition), ([, c]) => c))), ([, c, more]): ConditionIR => (more.length === 0 ? c : { c: 'all', conds: [c, ...more] })));
/** "If this spell was cast from your hand and you control a Forest": both, each read whole (CR 608.2c). */
export const effectIf: P<ConditionIR> = map(seq(word('if'), effectCondition, many(map(seq(word('and'), condition, ahead(punct(','))), ([, c]) => c))), ([, c, more]) => (more.length === 0 ? c : { c: 'all', conds: [c, ...more] }));
/** "As long as you control a Desert or there is a Desert card in your graveyard", "as long as it's your turn and you control an Army". */
const joined: P<ConditionIR> = (t, i, c) => {
  const first = alt(condition, aboutSelfAsIt)(t, i, c);
  if (!first) return null;
  for (const [w, k] of [['and', 'all'], ['or', 'any']] as const) {
    const more = seq(word(w), condition)(t, first.i, c);
    if (more) return { v: { c: k, conds: [first.v, more.v[1]] }, i: more.i };
  }
  return first;
};
export const asLongAs: P<ConditionIR> = map(seq(lit('as long as'), joined), ([, c]) => c);
/** "as long as it's untapped" alone: "it" is whatever the change is about, written here as the source. */
export const asLongAsIt: P<ConditionIR> = map(seq(lit('as long as'), aboutSelfAsIt), ([, c]) => c);
/** The same said first, with its comma: "as long as <condition>, ...", and "during your turn, ...", which is "as long as it's your turn, ...". */
export const whileFirst: P<ConditionIR> = map(seq(alt(asLongAs, map(lit('during your turn'), (): ConditionIR => ({ c: 'yourTurn' })), map(lit('during your end step'), (): ConditionIR => ({ c: 'endStep', whose: 'your' })), map(lit("during each opponent's end step"), (): ConditionIR => ({ c: 'endStep', whose: 'opponent' })), map(lit('during turns other than yours'), (): ConditionIR => ({ c: 'not', cond: { c: 'yourTurn' } }))), punct(',')), ([c]) => c);
/** "... unless <condition>" after a restriction ("~ can't block unless you control three or more artifacts"): it applies while the condition does not hold. */
export const unless: P<ConditionIR> = map(seq(opt(punct(',')), word('unless'), alt(condition, aboutSelfAsIt)), ([, , c]) => ({ c: 'not' as const, cond: c }));
/** "If enchanted creature is a Warrior, it ...": the condition of a static ability written first (CR 611.3a). */
export const ifAttached: P<{ cond: ConditionIR; what: Ref }> = map(seq(word('if'), attachedWords, word('is'), isA, punct(','), word('it')), ([, what, , filter]) => ({ cond: { c: 'is' as const, what, filter }, what }));
