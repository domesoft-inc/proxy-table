// Conditions: an intervening "if" (CR 603.4), "as long as" (CR 611.3a) and "if ..., ..." inside an
// effect (CR 608.2c).
import { thatRef } from './referents.js';
import type { Comparison, ConditionIR, Happening, ObjectFilter, Quantity, Ref } from '../../ir.js';
import type { P } from './kit.js';
import { ahead, alt, lazy, lit, map, number, opt, punct, seq, tok, word } from './kit.js';
import { filterPhrase, sortFilter } from './filter.js';
import { keywordName } from './vocab.js';
import { cardName, namedCondition, ownAllCondition } from './named.js';
import { anyCounterOnIt, lifeVersus } from './conditionMore.js';
import { chanceCondition } from './chanceWords.js';
import { conditionThisWay, heldOrReturned } from './thisWay.js';
import { spentCondition } from './spent.js';
import { kickedCondition } from './keywordsMore.js';
import { escapedCondition } from './casts.js';
import { turnFactCondition } from './turnFacts.js';
import { designationCondition } from './designations.js';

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
  map(word('tapped'), () => ({ tapped: true })),
  map(word('untapped'), () => ({ tapped: false })),
  map(word('attacking'), () => ({ attacking: true })),
  map(word('blocking'), () => ({ blocking: true })),
  map(word('renowned'), () => ({ designation: 'renowned' as const })),   // CR 702.112b
  map(lit('a token'), () => ({ token: true })),
  map(word('legendary'), () => ({ supertypes: ['legendary' as const] })),
  // "if that creature is named Brass Warden" (CR 201.2).
  map(seq(word('named'), cardName), ([, name]) => ({ name })),
  // "if that creature is ~": the card itself (CR 201.5).
  map(lit('~'), () => ({ nameIsSelf: true as const })),
  // "a land card", "an Equipment", "a legendary creature": the zone a noun implies is not part of what it is.
  map(seq(word('a', 'an'), filterPhrase), ([, f]) => {
    if (f.plural) return null;
    const { zone: _z, ...rest } = f.f;
    return sortFilter(rest);
  }),
);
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
const onIt = seq(word('counter', 'counters'), opt(seq(word('on'), alt(word('it'), lit('~')))));

const noCounter = (what: Ref, kind: string): ConditionIR => ({ c: 'not', cond: { c: 'compare', a: { countersOn: what, kind }, cmp: '>=', b: 1 } });
const doesntHave = alt(lit("doesn't have"), lit('does not have'));

/** What the source is attached to (CR 301.5, 303.4): "equipped creature", "enchanted land". */
const attachedWords: P<Ref> = alt<P<Ref>[]>(
  map(lit('enchanted (creature|permanent|land|artifact)'), () => ({ t: 'enchanted' as const })),
  map(lit('equipped creature'), () => ({ t: 'equipped' as const })),
);
const withoutZone = (f: ObjectFilter): ObjectFilter => { const { zone: _z, ...rest } = f; return sortFilter(rest); };

/**
 * "enchanted creature is a Warrior", "equipped creature has flying", "equipped creature didn't
 * attack this turn", and of an Equipment or Aura itself "~ is equipped to a creature" (attached
 * to one, CR 301.5b).
 */
export const aboutAttached: P<ConditionIR> = alt<P<ConditionIR>[]>(
  map(seq(attachedWords, word('is'), isA), ([what, , filter]) => ({ c: 'is' as const, what, filter })),
  map(seq(attachedWords, word('has'), hasA), ([what, , filter]) => ({ c: 'is' as const, what, filter })),
  map(seq(attachedWords, lit('attacked this turn')), ([what]) => ({ c: 'attacked' as const, what })),
  map(seq(attachedWords, alt(lit("didn't attack this turn"), lit('did not attack this turn'))), ([what]) => ({ c: 'not' as const, cond: { c: 'attacked' as const, what } })),
  map(seq(lit('~ is'), word('equipped', 'attached'), word('to'), word('a', 'an'), filterPhrase), ([, how, , , f]) =>
    (f.plural || f.f.controller !== undefined ? null : { c: 'is' as const, what: { t: how === 'equipped' ? 'equipped' as const : 'enchanted' as const }, filter: withoutZone(f.f) })),
);

/** "~ is tapped", "~ has flying", "~ has three or more charge counters on it". */
const aboutSelf: P<ConditionIR> = alt<P<ConditionIR>[]>(
  map(lit('you control ~'), () => ({ c: 'controls' as const, filter: { nameIsSelf: true as const } })),
  map(seq(lit('~'), alt(lit("isn't"), lit('is not')), word('attacking')), () => ({ c: 'not' as const, cond: { c: 'is' as const, what: SELF, filter: { attacking: true as const } } })),
  map(seq(lit('~'), doesntHave, word('a', 'an', 'any'), counterKind, onIt), ([, , , kind]) => noCounter(SELF, kind)),
  map(seq(lit('~ has no'), counterKind, onIt), ([, kind]) => noCounter(SELF, kind)),
  map(seq(lit('~'), word('is'), isA), ([, , filter]) => ({ c: 'is' as const, what: SELF, filter })),
  map(seq(lit('~ has'), atLeast, counterKind, onIt), ([, n, kind]) => ({ c: 'compare' as const, a: { countersOn: SELF, kind }, cmp: n[0], b: n[1] })),
  map(seq(lit('~ has'), word('a', 'an'), counterKind, onIt), ([, , kind]) => ({ c: 'compare' as const, a: { countersOn: SELF, kind }, cmp: '>=' as const, b: 1 })),
  map(seq(lit('~ has'), hasA), ([, filter]) => ({ c: 'is' as const, what: SELF, filter })),
);

/** "~ has first strike as long as it has a +1/+1 counter on it": in a static ability "it" is the card. */
const aboutSelfAsIt: P<ConditionIR> = alt<P<ConditionIR>[]>(
  map(seq(word('it'), doesntHave, word('a', 'an', 'any'), counterKind, onIt), ([, , , kind]) => noCounter(SELF, kind)),
  map(seq(lit('it has no'), counterKind, onIt), ([, kind]) => noCounter(SELF, kind)),
  map(seq(lit('it has'), atLeast, counterKind, onIt), ([, n, kind]) => ({ c: 'compare' as const, a: { countersOn: SELF, kind }, cmp: n[0], b: n[1] })),
  map(seq(lit('it has'), word('a', 'an'), counterKind, onIt), ([, , kind]) => ({ c: 'compare' as const, a: { countersOn: SELF, kind }, cmp: '>=' as const, b: 1 })),
);

const itWords: P<Ref> = alt<P<Ref>[]>(
  thatRef('creature', 'card', 'permanent', 'spell', 'land', 'artifact', 'token'),
  map(lit('enchanted (creature|permanent|land|artifact)'), () => ({ t: 'enchanted' as const })),
  map(lit('equipped creature'), () => ({ t: 'equipped' as const })),
);

/** "it's an Equipment", "that creature has flying", "it has two or more +1/+1 counters on it": only inside an effect. */
const aboutIt: P<ConditionIR> = alt<P<ConditionIR>[]>(
  // "If that creature had a counter on it": counters of any kind (conditionMore.ts).
  anyCounterOnIt,
  // "if it had no time counters on it": as it last was on the battlefield (CR 603.10a).
  map(seq(word('it'), word('has', 'had'), word('no'), counterKind, word('counters'), lit('on it')),
    ([, , , kind]): ConditionIR => ({ c: 'compare', a: { countersOn: { t: 'it' }, kind }, cmp: '=', b: 0 })),
  // "If you spent mana from a Treasure to activate this ability" (spent.ts).
  spentCondition,
  // "If the result equals the chosen number", "if the result is 10 or greater": after a roll (chanceWords.ts).
  chanceCondition,
  // "If that target is a creature": the one target of the instruction before. The reader puts that
  // target in (compile.ts settleResults) or, when it cannot tell which, leaves the words by hand.
  map(seq(lit('that target is'), isA), ([, filter]) => ({ c: 'is' as const, what: { t: 'bound' as const, name: THAT_TARGET }, filter })),
  // "If it's the third spell you've cast this turn" in a "whenever you cast" ability: the number the
  // trigger took from its event (triggers.ts castBindings); compile.ts keeps it to such abilities.
  map(seq(alt(word("it's"), lit('it is'), lit('that spell is')), word('the'), ordinal_, word('spell'), alt(lit("you've"), lit('you have'), word('you')), word('cast'), lit('this turn')),
    ([, , n]) => ({ c: 'compare' as const, a: { bound: CAST_NTH }, cmp: '=' as const, b: n })),
  // What the instruction just before did (CR 608.2c): "If you can't, ...", and after "counter ...
  // unless its controller pays", "If they don't, ...". compile.ts checks what they follow.
  // (The comma must follow: "If they don't have flying, ..." is another sentence.)
  map(seq(alt(lit("you can't"), lit('you cannot')), ahead(punct(','))), () => ({ c: 'couldNot' as const })),
  map(seq(alt(lit("they don't"), lit('they do not'), lit("that player doesn't"), lit("its controller doesn't")), ahead(punct(','))), () => ({ c: 'unpaid' as const })),
  // "it's a commander or legendary creature": a commander (CR 903.3), or else what the rest says.
  map(seq(word("it's", 'its'), lit('a commander or'), opt(word('a', 'an')), filterPhrase), ([, , , f]) => (f.plural ? null : {
    c: 'any' as const,
    conds: [{ c: 'is' as const, what: IT, filter: { commander: true } }, { c: 'is' as const, what: IT, filter: sortFilter((({ zone: _z, ...rest }) => rest)(f.f)) }],
  })),
  // "If a nonland card was discarded this way", "if excess damage was dealt this way": what the instruction before did (thisWay.ts).
  conditionThisWay,
  map(seq(word("it's", 'its'), isA), ([, filter]) => ({ c: 'is' as const, what: IT, filter })),
  map(seq(alt(map(lit('it is'), () => IT), map(seq(itWords, word('is', 'was')), ([r]) => r)), isA), ([what, filter]) => ({ c: 'is' as const, what, filter })),
  map(seq(alt(map(lit('it has'), () => IT), map(seq(itWords, word('has', 'had')), ([r]) => r)), atLeast, counterKind, onIt),
    ([what, n, kind]) => ({ c: 'compare' as const, a: { countersOn: what, kind }, cmp: n[0], b: n[1] })),
  map(seq(alt(map(lit('it has'), () => IT), map(seq(itWords, word('has')), ([r]) => r)), hasA), ([what, filter]) => ({ c: 'is' as const, what, filter })),
);

const aOrN = alt(map(seq(atLeast, filterPhrase), ([n, f]) => ({ n, f: f.f })), map(seq(word('a', 'an', 'another'), filterPhrase), ([a, f]) => (f.plural ? null : { n: undefined, f: a === 'another' ? sortFilter({ ...f.f, other: true }) : f.f })));
const controls = (filter: ObjectFilter, n: [Comparison, number] | undefined): ConditionIR => (n ? { c: 'controls', filter, n } : { c: 'controls', filter });
const theirs = (f: ObjectFilter): ObjectFilter => sortFilter({ ...f, controller: 'opponent' });

const ordinal: P<number> = alt(map(word('first'), () => 1), map(word('second'), () => 2), map(word('third'), () => 3), map(word('fourth'), () => 4));
const youHave = alt(lit("you've"), lit('you have'), word('you'));
const spellKind: P<'spell' | 'noncreatureSpell'> = alt(map(lit('noncreature (spell|spells)'), () => 'noncreatureSpell' as const), map(word('spell', 'spells'), () => 'spell' as const));
const once = (what: Happening, who: 'you' | 'opponent' | 'anyone'): ConditionIR => ({ c: 'happened', what, who });

/** What happened earlier this turn (state.ts TurnLog). */
const thisTurn: P<ConditionIR> = alt<P<ConditionIR>[]>(
  map(seq(youHave, word('cast'), word('a', 'an'), spellKind, lit('this turn')), ([, , , what]) => once(what, 'you')),
  map(seq(youHave, word('cast'), atLeast, spellKind, lit('this turn')), ([, , n, what]) => ({ ...once(what, 'you'), n })),
  map(seq(alt(lit("you haven't cast"), lit('you have not cast')), word('a', 'an'), spellKind, lit('this turn')), ([, , what]) => ({ c: 'not' as const, cond: once(what, 'you') })),
  map(seq(lit('an opponent cast'), word('a', 'an'), spellKind, lit('this turn')), ([, , what]) => once(what, 'opponent')),
  map(seq(lit('an opponent'), opt(word('has')), lit('lost life this turn')), () => once('lifeLost', 'opponent')),
  map(seq(youHave, lit('lost life this turn')), () => once('lifeLost', 'you')),
  map(seq(youHave, lit('gained life this turn')), () => once('lifeGained', 'you')),
  map(seq(youHave, lit('played a land this turn')), () => once('landPlayed', 'you')),
  map(lit("you haven't played a land this turn"), () => ({ c: 'not' as const, cond: once('landPlayed', 'you') })),
  map(seq(youHave, word('gained'), atLeast, lit('life this turn')), ([, , n]) => ({ ...once('lifeGained', 'you'), n })),
  map(lit('a creature died this turn'), () => once('creatureDied', 'anyone')),
  map(seq(atLeast, lit('creatures died this turn')), ([n]) => ({ ...once('creatureDied', 'anyone'), n })),
  map(lit('a creature you (control|controlled) died this turn'), () => once('creatureDied', 'you')),
  map(seq(youHave, word('attacked'), opt(lit('with a creature')), lit('this turn')), () => once('attack', 'you')),
  map(seq(youHave, lit('attacked with'), atLeast, lit('creatures this turn')), ([, , n]) => ({ ...once('attack', 'you'), n })),
  map(lit('no creatures attacked this turn'), () => ({ c: 'not' as const, cond: once('attack', 'anyone') })),
  map(lit('~ attacked this turn'), () => ({ c: 'attacked' as const, what: SELF })),
  map(alt(lit("~ didn't attack this turn"), lit('~ did not attack this turn')), () => ({ c: 'not' as const, cond: { c: 'attacked' as const, what: SELF } })),
);
export { ordinal };

type Others = Extract<ConditionIR, { c: 'forPlayer' }>['who'];
/** The player or players a condition compares with or looks at. */
const others: P<Others> = alt<P<Others>[]>(
  map(alt(lit('each opponent'), lit('each other player')), () => 'eachOpponent' as const),
  map(alt(lit('an opponent'), lit('any opponent')), () => 'anOpponent' as const),
  map(seq(opt(word('the')), lit('defending player')), () => 'defendingPlayer' as const),
  map(lit('each player'), () => 'eachPlayer' as const),
  map(alt(lit('a player'), lit('any player')), () => 'aPlayer' as const),
);
const moreFewer: P<'>' | '<'> = alt(map(word('more'), () => '>' as const), map(word('fewer', 'less'), () => '<' as const));
/** The permanents both sides are counted by: no controller of their own, on the battlefield. */
const counted: P<ObjectFilter> = map(filterPhrase, (f) => (!f.plural || f.f.controller !== undefined || (f.f.zone !== undefined && f.f.zone !== 'battlefield') ? null : withoutZone(f.f)));
const versus = (who: Others, f: ObjectFilter, cmp: '>' | '<'): ConditionIR => ({
  c: 'forPlayer', who,
  cond: { c: 'compare', a: { count: sortFilter({ ...f, controller: 'you' }) }, cmp, b: { count: sortFilter({ ...f, controller: 'thatPlayer' }) } },
});
const theirZone: P<'graveyard' | 'hand'> = alt(
  map(lit('in (their|his|that) (graveyard|graveyards)'), () => 'graveyard' as const), map(lit("in that player's graveyard"), () => 'graveyard' as const),
  map(lit('in (their|his) (hand|hands)'), () => 'hand' as const), map(lit("in that player's hand"), () => 'hand' as const),
);

/**
 * Conditions about other players (CR 608.2c): "you control more lands than each opponent",
 * "defending player controls more creatures than you", "an opponent has 10 or less life", "a
 * graveyard has seven or more cards".
 */
const aboutOthers: P<ConditionIR> = alt<P<ConditionIR>[]>(
  map(seq(lit('you control'), moreFewer, counted, word('than'), others), ([, cmp, f, , who]) => (who === 'eachPlayer' || who === 'aPlayer' ? null : versus(who, f, cmp))),
  map(seq(others, word('controls', 'control'), moreFewer, counted, lit('than you'), opt(word('do'))), ([who, , cmp, f]) => (who === 'eachPlayer' || who === 'aPlayer' ? null : versus(who, f, cmp === '>' ? '<' : '>'))),
  map(seq(others, word('has', 'have'), number, alt(map(lit('or less life'), () => '<=' as const), map(lit('or more life'), () => '>=' as const))), ([who, , n, cmp]) =>
    ({ c: 'forPlayer' as const, who, cond: { c: 'compare' as const, a: { lifeOf: 'thatPlayer' as const }, cmp, b: n } })),
  map(seq(others, word('has', 'have'), atLeast, word('cards'), theirZone), ([who, , n, , zone]) =>
    ({ c: 'forPlayer' as const, who, cond: { c: 'compare' as const, a: { cards: zone, of: 'thatPlayer' as const }, cmp: n[0], b: n[1] } })),
  map(seq(lit('a graveyard has'), alt(map(seq(atLeast, word('cards')), ([n]) => n), map(seq(number, word('cards'), lit('or more')), ([n]) => ['>=', n] as [Comparison, number]))), ([, n]) =>
    ({ c: 'forPlayer' as const, who: 'aPlayer' as const, cond: { c: 'compare' as const, a: { cards: 'graveyard' as const, of: 'thatPlayer' as const }, cmp: n[0], b: n[1] } })),
);

/** The condition itself, after "if" or "as long as". */
export const condition: P<ConditionIR> = alt<P<ConditionIR>[]>(
  lazy(() => heldOrReturned),
  // What the turn's log keeps besides (turnFacts.ts), and several such facts joined by "or".
  lazy(() => turnFactCondition),
  aboutOthers,
  lifeVersus,
  aboutAttached,
  // "you control Brass Warden", "you control both Brass Warden and Tin Sentry": cards of the pool by name (named.ts).
  namedCondition,
  ownAllCondition,
  // "you control a commander": any player's (CR 903.3d).
  map(seq(lit('you control'), atLeast, filterPhrase, lit('with different names')), ([, n, f]) => ({ c: 'compare' as const, a: { distinctNames: { ...f.f, controller: 'you' as const, zone: 'battlefield' as const } }, cmp: n[0], b: n[1] })),
  map(lit('you control a commander'), () => ({ c: 'controls' as const, filter: { commander: true } })),
  // "Lieutenant": a commander that is yours (CR 903.3d).
  map(lit('you control a creature with the greatest power among creatures on the battlefield'), () => ({ c: 'all' as const, conds: [
    { c: 'controls' as const, filter: { types: ['creature' as const] } },
    { c: 'compare' as const, a: { total: 'power' as const, of: { types: ['creature' as const], controller: 'you' as const }, greatest: true as const }, cmp: '>=' as const, b: { total: 'power' as const, of: { types: ['creature' as const] }, greatest: true as const } },
  ] })),
  map(lit('you control your commander'), () => ({ c: 'controls' as const, filter: { commander: true, owner: 'you' as const } })),
  // "you control both a legendary Elf and a legendary Druid": one of each (one permanent may be both).
  map(seq(lit('you control both'), aOrN, word('and'), aOrN), ([, a, , b]) => ({ c: 'all' as const, conds: [controls(a.f, a.n), controls(b.f, b.n)] })),
  // "you control a Forest or an Island": either (CR 608.2c reads "or" as it is written).
  map(seq(lit('you control'), aOrN, word('or'), aOrN), ([, a, , b]) => ({ c: 'any' as const, conds: [controls(a.f, a.n), controls(b.f, b.n)] })),
  map(seq(lit('you control'), atLeast, filterPhrase, lit('with the same name as one another')), ([, n, f]) => ({ c: 'compare' as const, a: { sameName: { ...f.f, controller: 'you' as const, zone: 'battlefield' as const } }, cmp: n[0], b: n[1] })),
  map(seq(lit('you control'), atLeast, filterPhrase), ([, n, f]) => ({ c: 'controls' as const, filter: f.f, n })),
  // "you have five or more creatures": permanents, never cards in a zone.
  map(seq(lit('you have'), atLeast, filterPhrase), ([, n, f]) => (f.f.types && f.f.zone === undefined && f.f.controller === undefined ? { c: 'controls' as const, filter: f.f, n } : null)),
  map(seq(lit('you control no'), filterPhrase), ([, f]) => ({ c: 'not' as const, cond: { c: 'controls' as const, filter: f.f } })),
  map(seq(alt(lit("you don't control"), lit('you do not control')), word('a', 'an', 'any'), filterPhrase), ([, , f]) => ({ c: 'not' as const, cond: { c: 'controls' as const, filter: f.f } })),
  map(seq(lit('you control'), word('a', 'an'), filterPhrase), ([, , f]) => ({ c: 'controls' as const, filter: f.f })),
  map(seq(lit('you control another'), filterPhrase), ([, f]) => ({ c: 'controls' as const, filter: sortFilter({ ...f.f, other: true }) })),
  map(seq(lit('you control'), filterPhrase), ([, f]) => (f.plural ? null : { c: 'controls' as const, filter: f.f })),
  map(seq(lit('an opponent controls'), atLeast, filterPhrase), ([, n, f]) => ({ c: 'controls' as const, filter: theirs(f.f), n })),
  map(seq(lit('an opponent controls'), word('a', 'an'), filterPhrase), ([, , f]) => (f.plural ? null : { c: 'controls' as const, filter: theirs(f.f) })),
  map(lit("it's your turn"), () => ({ c: 'yourTurn' as const })),
  map(lit("it's your main phase"), () => ({ c: 'mainPhase' as const, whose: 'your' as const })),
  map(lit('it is your turn'), () => ({ c: 'yourTurn' as const })),
  map(lit("it's not your turn"), () => ({ c: 'not' as const, cond: { c: 'yourTurn' as const } })),
  map(lit('it is not your turn'), () => ({ c: 'not' as const, cond: { c: 'yourTurn' as const } })),
  // "unless you have two or more opponents" (CR 102.2).
  // "you have four or more creature cards in your graveyard": counted in the zone.
  map(seq(lit('you have'), number, lit('or more'), filterPhrase), ([, n, , f]) => (f.f.zone === 'graveyard' && f.f.controller === 'you' && f.plural ? { c: 'compare' as const, a: { count: f.f }, cmp: '>=' as const, b: n } : null)),
  map(seq(lit('you have'), number, lit('or more opponents')), ([, n]) => ({ c: 'compare' as const, a: { players: 'opponents' as const }, cmp: '>=' as const, b: n })),
  map(seq(lit('you have'), number, lit('or more life')), ([, n]) => ({ c: 'compare' as const, a: { lifeOf: 'you' as const }, cmp: '>=' as const, b: n })),
  map(seq(lit('you have'), number, lit('or less life')), ([, n]) => ({ c: 'compare' as const, a: { lifeOf: 'you' as const }, cmp: '<=' as const, b: n })),
  map(seq(lit('your life total is'), number, lit('or greater')), ([, n]) => ({ c: 'compare' as const, a: { lifeOf: 'you' as const }, cmp: '>=' as const, b: n })),
  map(seq(lit('your life total is'), number, lit('or less')), ([, n]) => ({ c: 'compare' as const, a: { lifeOf: 'you' as const }, cmp: '<=' as const, b: n })),
  // "if that player has one or fewer cards in hand": the player the ability is about.
  map(seq(lit('that player has'), atLeast, alt(lit('cards in hand'), lit('cards in their hand'))), ([, n]) => ({ c: 'compare' as const, a: { cards: 'hand' as const, of: 'thatPlayer' as const }, cmp: n[0], b: n[1] })),
  map(lit('you have no cards in hand'), () => ({ c: 'compare' as const, a: { cards: 'hand' as const, of: 'you' as const }, cmp: '<=' as const, b: 0 })),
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
  // "there are fifteen or more artifact cards in your graveyard": only those the description fits.
  map(seq(lit('there are'), atLeast, filterPhrase), ([, n, f]) => (f.f.zone === 'graveyard' && f.f.controller === 'you' ? { c: 'compare' as const, a: { count: f.f }, cmp: n[0], b: n[1] } : null)),
  aboutSelf,
  thisTurn,
  kickedCondition,
  map(seq(lit('a player has'), number, lit('or fewer cards in hand')), ([, n]) => ({ c: 'somePlayerHand' as const, atMost: n })),
  map(seq(lit('your opponents control'), number, lit('or more lands')), ([, n]) => ({ c: 'compare' as const, a: { count: { types: ['land' as const], controller: 'opponent' as const, zone: 'battlefield' as const } }, cmp: '>=' as const, b: n })),
  map(seq(lit('an opponent has'), number, lit('or more poison counters')), ([, n]) => ({ c: 'opponentPoisoned' as const, poison: n })),
  lazy(() => escapedCondition),
  // "draw a card if it was attacking": of a creature that left, as it last was (CR 608.2h).
  map(lit('it was a creature'), (): ConditionIR => ({ c: 'is', what: { t: 'bound', name: 'itLki' }, filter: { types: ['creature'] } })),
  map(lit('it was attacking'), (): ConditionIR => ({ c: 'is', what: { t: 'bound', name: 'itLki' }, filter: { attacking: true } })),
  // "When ~ enters, if you cast it" (settleCast.ts keeps it to that).
  map(lit('you cast it from your hand'), () => ({ c: 'youCast' as const, fromHand: true as const })),
  map(lit('you cast it'), () => ({ c: 'youCast' as const })),
  map(lit('the number of other caves you control plus the number of cave cards in your graveyard is three or greater'), () =>
    ({ c: 'compare' as const, a: { minus: [{ count: { subtypes: ['Cave'], controller: 'you' as const, other: true as const } }, { times: -1, of: { count: { subtypes: ['Cave'], controller: 'you' as const, zone: 'graveyard' as const } } }] as [Quantity, Quantity] }, cmp: '>=' as const, b: 3 })),
  map(lit('you control the artifact with the greatest mana value or tied for the greatest mana value'), () =>
    ({ c: 'all' as const, conds: [{ c: 'compare' as const, a: { count: { types: ['artifact' as const], controller: 'you' as const } }, cmp: '>=' as const, b: 1 }, { c: 'compare' as const, a: { total: 'manaValue' as const, of: { types: ['artifact' as const], controller: 'you' as const }, greatest: true as const }, cmp: '>=' as const, b: { total: 'manaValue' as const, of: { types: ['artifact' as const] }, greatest: true as const } }] })),
  // "you're the monarch", "you have the city's blessing" (designations.ts).
  lazy(() => designationCondition),
  map(lit("a player's life total is less than or equal to half their starting life total"), () => ({ c: 'halfLife' as const })),
);

/** A condition inside an effect, which may also speak of "it" (CR 608.2c). */
export const effectCondition: P<ConditionIR> = alt(condition, aboutIt);

/** "if <condition>" or "as long as <condition>". */
export const ifCond: P<ConditionIR> = map(seq(word('if'), condition), ([, c]) => c);
export const effectIf: P<ConditionIR> = map(seq(word('if'), effectCondition), ([, c]) => c);
export const asLongAs: P<ConditionIR> = map(seq(lit('as long as'), alt(condition, aboutSelfAsIt)), ([, c]) => c);
/** The same said first, with its comma: "as long as <condition>, ...", and "during your turn, ...", which is "as long as it's your turn, ...". */
export const whileFirst: P<ConditionIR> = map(seq(alt(asLongAs, map(lit('during your turn'), (): ConditionIR => ({ c: 'yourTurn' }))), punct(',')), ([c]) => c);
/** "... unless <condition>" after a restriction ("~ can't block unless you control three or more artifacts"): it applies while the condition does not hold. */
export const unless: P<ConditionIR> = map(seq(opt(punct(',')), word('unless'), alt(condition, aboutSelfAsIt)), ([, , c]) => ({ c: 'not' as const, cond: c }));
/** "If enchanted creature is a Warrior, it ...": the condition of a static ability written first (CR 611.3a). */
export const ifAttached: P<{ cond: ConditionIR; what: Ref }> = map(seq(word('if'), attachedWords, word('is'), isA, punct(','), word('it')), ([, what, , filter]) => ({ cond: { c: 'is' as const, what, filter }, what }));
