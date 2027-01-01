// Conditions and amounts about what happened this turn that the turn's log keeps (turnFacts.ts in
// the engine): cards drawn, permanents sacrificed, damage dealt to players, what dealt damage, what
// blocked or was blocked, what entered, how often an ability has resolved; and a stat of "it"
// against another amount ("if its mana value is less than the toughness of equipped creature").
// condition.ts and quantity.ts each list this file's parser once.
import type { CardType } from '../../state.js';
import type { Comparison, ConditionIR, Happening, ObjectFilter, Quantity, Ref, TurnFactIR } from '../../ir.js';
import { enlistedCondition } from './enlist.js';
import type { P } from './kit.js';
import { alt, lazy, lit, many, map, not, number, opt, punct, seq, word } from './kit.js';
import { filterPhrase } from './filter.js';
import { energySymbol, quantityPhrase } from './quantity.js';
import { withoutZone } from './otherPlayers.js';
import { counterKind } from './counterWords.js';
import { colorWord } from './vocab.js';

const youHave = alt(lit("you've"), lit('you have'), word('you'));
const atLeast: P<[Comparison, number]> = alt(
  map(seq(number, lit('or more')), ([n]) => ['>=', n] as [Comparison, number]),
  map(seq(lit('at least'), number), ([, n]) => ['>=', n] as [Comparison, number]),
);
const ordinal: P<number> = alt(map(word('first'), () => 1), map(word('second'), () => 2), map(word('third'), () => 3), map(word('fourth'), () => 4), map(word('fifth'), () => 5));
const thisTurn = lit('this turn');

type Happened = Extract<ConditionIR, { c: 'happened' }>;
const did = (what: Happening, who: Happened['who'], n?: [Comparison, number], of?: string): Happened =>
  ({ c: 'happened', what, who, ...(n ? { n } : {}), ...(of ? { of } : {}) });

/** The one card type or subtype a sacrifice is counted by ("artifacts", "a Food"); undefined for "permanents"; null for anything the log does not count by. */
function sacrificedKind(f: ObjectFilter): string | undefined | null {
  const { zone: _z, ...rest } = f;
  const keys = Object.keys(rest);
  if (keys.length === 0) return undefined;
  if (keys.length === 1 && rest.token === false) return 'nontoken';
  if (keys.length === 1 && rest.subtypes?.length === 1) return rest.subtypes[0] as string;
  return keys.length === 1 && rest.types?.length === 1 ? rest.types[0] as CardType : null;
}

const spellKind: P<'spell' | 'noncreatureSpell' | 'instantSorcerySpell'> = alt(map(lit('noncreature (spell|spells)'), () => 'noncreatureSpell' as const), map(lit('instant (or|and) sorcery (spell|spells)'), () => 'instantSorcerySpell' as const), map(seq(lit('instant and'), punct('/'), lit('or sorcery (spell|spells)')), () => 'instantSorcerySpell' as const), map(word('spell', 'spells'), () => 'spell' as const));

/**
 * What "you" did this turn, after "you've": the new facts, and the old ones a sentence may join
 * them to with "or" ("you've cast two or more spells this turn or dealt 5 or more damage to
 * opponents this turn"). new: the log of this file is asked.
 */
const castZone: P<Happening> = alt<P<Happening>[]>(
  map(lit('from your hand'), () => 'spellFromHand' as const),
  map(lit('from exile'), () => 'spellFromExile' as const),
  map(alt(lit('from anywhere other than your hand'), lit('from a zone other than your hand')), () => 'spellFromElsewhere' as const),
);
const fromExile: ConditionIR = { c: 'any', conds: [did('landFromExile', 'you'), did('spellFromExile', 'you')] };
type Deed = { cond: ConditionIR; fresh: boolean; /** It says "this turn" itself, and stands alone. */ whole?: true };
const deed: P<Deed> = alt<P<Deed>[]>(
  map(seq(word('drawn', 'drew'), atLeast, word('cards'), opt(thisTurn)), ([, n]) => ({ cond: did('cardDrawn', 'you', n), fresh: true })),
  map(seq(word('drawn', 'drew'), lit('a card'), opt(thisTurn)), () => ({ cond: did('cardDrawn', 'you'), fresh: true })),
  map(seq(word('sacrificed'), atLeast, filterPhrase, opt(thisTurn)), ([, n, f]) => {
    const of = sacrificedKind(f.f);
    return of === null || !f.plural ? null : { cond: did('sacrificed', 'you', n, of), fresh: true };
  }),
  map(seq(word('sacrificed'), word('a', 'an'), filterPhrase, opt(thisTurn)), ([, , f]) => {
    const of = sacrificedKind(f.f);
    return of === null || f.plural ? null : { cond: did('sacrificed', 'you', undefined, of), fresh: true };
  }),
  map(seq(word('created'), lit('a token'), opt(thisTurn)), () => ({ cond: did('tokenCreated', 'you'), fresh: true })),
  map(seq(word('dealt'), atLeast, lit('damage to'), opt(word('your')), word('opponents'), opt(thisTurn)), ([, n]) => ({ cond: did('damageToOpponents', 'you', n), fresh: true })),
  map(seq(lit('dealt damage to'), alt(lit('an opponent'), seq(opt(word('your')), word('opponents'))), opt(thisTurn)), () => ({ cond: did('damageToOpponents', 'you'), fresh: true })),
  // "You've cast a spell from exile this turn", "two or more spells from anywhere other than your hand" (CR 601.2a).
  map(seq(word('cast'), alt(map(lit('a spell'), () => undefined), map(seq(atLeast, word('spells')), ([n]) => n)), castZone, opt(thisTurn)), ([, n, what]) => ({ cond: did(what, 'you', n), fresh: true })),
  map(seq(lit('cast both a creature spell and a noncreature spell'), opt(thisTurn)), () => ({ cond: { c: 'all' as const, conds: [{ c: 'compare' as const, a: { minus: [{ happened: 'spell' as const, who: 'you' as const }, { happened: 'noncreatureSpell' as const, who: 'you' as const }] as [Quantity, Quantity] }, cmp: '>=' as const, b: 1 }, did('noncreatureSpell', 'you')] }, fresh: true })),
  map(seq(word('cast'), atLeast, spellKind, opt(thisTurn)), ([, n, what]) => ({ cond: did(what, 'you', n), fresh: false })),
  map(seq(word('cast'), word('a', 'an'), spellKind, opt(thisTurn)), ([, , what]) => ({ cond: did(what, 'you'), fresh: false })),
  // "You've played a land or cast a spell this turn from anywhere other than your hand", "played a card from exile" (CR 305.1, 601.2a).
  map(alt(lit('played a land or cast a spell this turn from anywhere other than your hand'), lit('played a land or cast a spell from anywhere other than your hand this turn')), () => ({ cond: { c: 'any' as const, conds: [did('landFromElsewhere', 'you'), did('spellFromElsewhere', 'you')] }, fresh: true, whole: true as const })),
  map(seq(lit('played a card from exile'), opt(thisTurn)), () => ({ cond: fromExile, fresh: true })),
  // "Another": besides the spell that says so, which was cast this turn too (compile.ts keeps it to spells).
  map(seq(lit('cast another spell'), thisTurn), () => ({ cond: did('spell', 'you', ['>=', 2]), fresh: true })),
  map(seq(lit('gained life'), opt(thisTurn)), () => ({ cond: did('lifeGained', 'you'), fresh: false })),
  map(seq(word('gained'), atLeast, word('life'), opt(thisTurn)), ([, n]) => ({ cond: did('lifeGained', 'you', n), fresh: false })),
  map(seq(lit('lost life'), opt(thisTurn)), () => ({ cond: did('lifeLost', 'you'), fresh: false })),
  map(seq(word('attacked'), opt(lit('with a creature')), opt(thisTurn)), () => ({ cond: did('attack', 'you'), fresh: false })),
);

/**
 * "you've drawn three or more cards this turn", "you sacrificed two or more artifacts this turn",
 * and several joined by "or". "this turn" must close the list. A sentence of old facts only, with
 * no "or", is condition.ts's to read as before.
 */
const youDid: P<ConditionIR> = (t, i, c) => {
  const r = seq(youHave, many(deed, word('or'), 1))(t, i, c);
  if (!r) return null;
  const deeds = r.v[1];
  if (deeds.length === 1 && !deeds[0]?.fresh) return null;
  if (deeds.some((d) => d.whole)) return deeds.length === 1 ? { v: (deeds[0] as Deed).cond, i: r.i } : null;
  // The last one must have said "this turn": that is what the others borrow.
  const last = t[r.i - 1];
  const before = t[r.i - 2];
  if (!(last && last.k === 'word' && last.w === 'turn' && before && before.k === 'word' && before.w === 'this')) return null;
  const conds = deeds.map((d) => d.cond);
  return { v: conds.length === 1 ? conds[0] as ConditionIR : { c: 'any', conds }, i: r.i };
};

const dealtN: P<[Comparison, number] | undefined> = alt(map(seq(word('dealt'), atLeast, word('damage')), ([, n]) => n), map(lit('dealt damage'), () => undefined));
/** "an opponent was dealt 3 or more damage this turn", "you were dealt damage this turn" (CR 120.3). */
const wasDealt: P<ConditionIR> = alt<P<ConditionIR>[]>(
  map(seq(lit('an opponent was'), dealtN, thisTurn), ([, n]) => did('damageTaken', 'opponent', n)),
  map(seq(alt(lit('you were'), lit("you've been"), lit('you have been')), dealtN, thisTurn), ([, n]) => did('damageTaken', 'you', n)),
);

const SELF: Ref = { t: 'self' };
const IT: Ref = { t: 'it' };
const attached: P<Ref> = alt<P<Ref>[]>(
  map(seq(opt(word('the')), lit('enchanted (creature|permanent)')), () => ({ t: 'enchanted' as const })),
  map(seq(opt(word('the')), lit('equipped creature')), () => ({ t: 'equipped' as const })),
);
const fact = (f: TurnFactIR): ConditionIR => ({ c: 'turnFact', fact: f });

/** What dealt the damage: "~", what the source is attached to, or any permanent of a kind ("an Athlete creature you control"). */
const dealer: P<Ref | { filter: ObjectFilter }> = alt<P<Ref | { filter: ObjectFilter }>[]>(
  map(lit('~'), () => SELF),
  // "When ~ dies, if it dealt combat damage to a player this turn": settleMore.ts keeps it to the source.
  map(word('it'), () => IT),
  attached,
  map(seq(word('a', 'an'), filterPhrase), ([, f]) => (f.plural || (f.f.zone !== undefined && f.f.zone !== 'battlefield') ? null : { filter: f.f })),
);
const dealtTo: P<'player' | 'opponent' | undefined> = opt(alt(map(lit('to a player'), () => 'player' as const), map(lit('to an opponent'), () => 'opponent' as const)));

/** "~ dealt combat damage to a player this turn", "equipped creature dealt combat damage this turn" (CR 120, 510.2). */
const dealtDamage: P<ConditionIR> = map(seq(dealer, word('dealt'), opt(word('combat')), word('damage'), dealtTo, thisTurn), ([by, , combat, , to]) =>
  fact({ k: 'dealtDamage', by, ...(combat ? { combat: true as const } : {}), ...(to ? { to } : {}) }));

/** "a counter was put on ~ this turn" (CR 122.6). */
const gotCounter: P<ConditionIR> = map(seq(alt(lit('a counter was put on ~'), lit('one or more counters were put on ~')), thisTurn), () => fact({ k: 'gotCounter', what: SELF }));

/** "~", "a Dragon", "~ or a Dragon": what dealt damage, each a description of its own. */
const dealers: P<ObjectFilter[]> = many(alt<P<ObjectFilter>[]>(
  map(lit('~'), () => ({ nameIsSelf: true as const })),
  map(seq(word('a', 'an'), filterPhrase), ([, f]) => (f.plural || (f.f.zone !== undefined && f.f.zone !== 'battlefield') ? null : f.f)),
), word('or'), 1);
/** "(the number of your opponents who) were dealt combat damage by ~ or a Dragon this turn" (CR 510.2), of each of those players. */
export const wereDealtBy: P<ConditionIR> = map(seq(lit('(was|were) dealt'), opt(word('combat')), lit('damage by'), dealers, thisTurn), ([, combat, , by]) =>
  fact({ k: 'wasDealtBy', by, ...(combat !== undefined ? { combat: true as const } : {}) }));

/** "(the number of opponents that) were dealt combat damage this turn", by whatever it was (CR 510.2). */
export const wereDealt: P<ConditionIR> = map(seq(lit('(was|were) dealt combat damage'), thisTurn), () => fact({ k: 'wasDealtBy', by: [{}], combat: true }));

/** "~ was blocking or blocked this turn", "~ blocked this turn", "~ was blocked this turn" (CR 509.1). */
const inCombat: P<ConditionIR> = alt<P<ConditionIR>[]>(
  map(seq(lit('~'), alt(lit('was blocking or blocked'), lit('blocked or was blocked'), lit('was blocking or was blocked')), thisTurn), () => fact({ k: 'inCombat', what: SELF })),
  // "if it was blocking or blocked": on "When ~ dies" the same permanent (settleMore.ts settles who "it" is).
  map(seq(word('it'), alt(lit('was blocking or blocked'), lit('blocked or was blocked'), lit('was blocking or was blocked')), thisTurn), () => fact({ k: 'inCombat', what: IT })),
  map(lit('~ attacked or blocked this combat'), () => fact({ k: 'fought', what: SELF })),
  map(seq(lit('~ was blocked'), thisTurn), () => fact({ k: 'inCombat', what: SELF, as: 'blocked' })),
  map(seq(lit('~ blocked'), thisTurn), () => fact({ k: 'inCombat', what: SELF, as: 'blocker' })),
);

const itself: P<Ref> = alt(map(lit('~'), () => SELF), map(alt(word('it'), lit('that creature')), () => IT));
/** "~ attacked or blocked this turn", "4 or more damage was dealt to it this turn", "~ dealt damage to another creature this turn" (CR 120.3, 508.1, 509.1). */
const ofOneThing: P<ConditionIR> = alt<P<ConditionIR>[]>(
  map(seq(itself, lit('attacked or blocked'), thisTurn), ([what]) => fact({ k: 'attackedOrBlocked', what })),
  map(seq(itself, lit('was dealt damage'), thisTurn), ([what]) => fact({ k: 'wasHurt', what })),
  map(seq(itself, alt(lit("wasn't dealt damage"), lit('was not dealt damage')), thisTurn), ([what]) => ({ c: 'not' as const, cond: fact({ k: 'wasHurt', what }) })),
  map(seq(number, lit('or more damage was dealt to'), alt(map(lit('~'), () => SELF), map(word('it'), () => IT)), thisTurn), ([n, , what]) => ({ c: 'compare' as const, a: { damageOn: what }, cmp: '>=' as const, b: n })),
  map(seq(colorWord, lit('sources you controlled dealt'), number, lit('or more noncombat damage'), thisTurn), ([color, , n]) => fact({ k: 'colorDealt', color, n })),
  map(seq(lit("you haven't added mana with this ability"), thisTurn), () => ({ c: 'not' as const, cond: fact({ k: 'addedMana', by: SELF }) })),
  map(seq(lit('a source you controlled dealt'), number, lit('or more damage'), thisTurn), ([, n]) => fact({ k: 'sourceDealt', n })),
  map(seq(lit('~ dealt damage to another creature'), thisTurn), () => fact({ k: 'hitCreature', by: SELF })),
  map(seq(alt(map(lit('~'), () => SELF), attached), lit("didn't deal combat damage to a creature"), thisTurn), ([by]) => ({ c: 'not' as const, cond: fact({ k: 'hitCreature', by, combat: true }) })),
  // How the turn began (CR 500.1), and what happened since a turn of yours before this one.
  map(lit('you had no cards in hand at the beginning of this turn'), () => fact({ k: 'began', was: 'emptyHand' })),
  map(lit('you had a card in hand at the beginning of this turn'), () => ({ c: 'not' as const, cond: fact({ k: 'began', was: 'emptyHand' }) })),
  map(lit('you were the monarch as the turn began'), () => fact({ k: 'began', was: 'monarch' })),
  map(lit('~ started the turn untapped'), () => fact({ k: 'began', was: 'untapped', what: SELF })),
  map(seq(alt(map(lit('~'), () => SELF), map(word('it'), () => IT)), alt(map(alt(lit('has blocked or been blocked'), lit('blocked or was blocked')), () => 'block' as const), map(lit('attacked or blocked'), () => 'any' as const)), lit('since your last upkeep')), ([what, as]) => fact({ k: 'foughtSince', what, as })),
  map(alt(lit("you haven't been dealt combat damage since your last turn"), lit("you weren't dealt combat damage since your last turn")), () => ({ c: 'not' as const, cond: fact({ k: 'hurtSince' }) })),
  map(seq(lit('~'), alt(lit("didn't enter"), lit('did not enter')), opt(lit('the battlefield')), thisTurn), () => ({ c: 'not' as const, cond: { c: 'is' as const, what: SELF, filter: { enteredThisTurn: true as const } } })),
);

/** "this is the second time this ability has resolved this turn" (CR 608.2h). Without "this turn" the words are left unread: over which time is the card's author's to say. */
const resolved: P<ConditionIR> = map(seq(lit('this is the'), ordinal, opt(seq(word('or'), ordinal)), lit('time this ability'), alt(lit('has resolved'), word('resolved', 'resolves')), thisTurn), ([, nth, second]) => fact({ k: 'resolved', nth, ...(second ? { also: second[1] } : {}) }));
/** "If it's the third time", after a sentence that asked it with all the words. */
const activatedOften: P<ConditionIR> = map(seq(lit('this ability has been activated'), number, lit('or more times'), thisTurn), ([, n]) => fact({ k: 'activated', n }));
const timesAgain: P<ConditionIR> = map(seq(lit("it's the"), ordinal, word('time')), ([, nth]) => fact({ k: 'resolved', nth }));
const resolvedAgain: P<ConditionIR> = (t, i, c) => (c.times ? timesAgain(t, i, c) : null);

/** "it entered the battlefield this turn", "~ entered this turn" (CR 400.7). */
const entered: P<ConditionIR> = map(
  seq(alt(map(lit('~'), () => SELF), map(alt(word('it'), lit('that (creature|permanent|artifact|land|token)')), () => IT)), word('entered'), opt(lit('the battlefield')), thisTurn),
  ([what]) => ({ c: 'is' as const, what, filter: { enteredThisTurn: true as const } }));

export const statWord: P<'power' | 'toughness' | 'manaValue'> = alt(map(word('power'), () => 'power' as const), map(word('toughness'), () => 'toughness' as const), map(lit('mana value'), () => 'manaValue' as const));
const than: P<Comparison> = alt<P<Comparison>[]>(
  map(lit('is less than or equal to'), () => '<=' as const),
  map(lit('is greater than or equal to'), () => '>=' as const),
  map(lit('is less than'), () => '<' as const),
  map(lit('is greater than'), () => '>' as const),
);
/** "the toughness of the equipped creature": the same as "equipped creature's toughness". */
const statOf: P<Quantity> = map(seq(word('the'), statWord, word('of'), alt(attached, map(lit('~'), () => SELF))), ([, s, , of]) => ({ stat: s, of }));
/** "its mana value is less than the toughness of the equipped creature": a stat of what the event or the instruction before was about. */
const itsStat: P<ConditionIR> = map(seq(alt<P<unknown>[]>(word('its'), lit("that card's")), statWord, than, alt(statOf, lazy(() => quantityPhrase))), ([, s, cmp, b]) => ({ c: 'compare' as const, a: { stat: s, of: IT }, cmp, b }));

/** "Its mana value is X", "its power is 3": exactly that. */
const itsStatIs: P<ConditionIR> = map(seq(word('its'), statWord, word('is'), alt<P<Quantity>[]>(number, map(word('x'), () => ({ x: true as const }))), not(word('or', 'plus', 'minus'))), ([, s, , b]) => ({ c: 'compare' as const, a: { stat: s, of: IT }, cmp: '=' as const, b }));

/**
 * "a creature or planeswalker an opponent controlled was dealt excess damage this turn" (CR 120.10):
 * only card types and who controlled it then are said; anything more about it is not read.
 */
const excess: P<ConditionIR> = map(
  seq(word('a', 'an'), filterPhrase, opt(alt(map(lit('an opponent controlled'), () => 'opponent' as const), map(lit('you controlled'), () => 'you' as const))), lit('was dealt excess damage'), thisTurn),
  ([, f, who]) => {
    const { types, ...rest } = f.f;
    if (f.plural || Object.keys(rest).length > 0) return null;
    return fact({ k: 'excessDamage', ...(types ? { types } : {}), ...(who ? { controller: who } : {}) });
  });

/** "it has mana value less than the sacrificed permanent's mana value": against what was given up to cast (CR 608.2h). */
const cheaperThanSacrificed: P<ConditionIR> = map(
  alt(lit("it has mana value less than the sacrificed permanent's mana value"), lit("its mana value is less than the sacrificed permanent's mana value")),
  () => ({ c: 'compare' as const, a: { stat: 'manaValue' as const, of: { t: 'it' as const } }, cmp: '<' as const, b: { stat: 'manaValue' as const, of: { t: 'bound' as const, name: 'sacrificed' } } }));

/** Of the turn before this one: "no spells were cast last turn", "a player cast two or more spells last turn", "you lost life last turn". */
const lastTurn: P<ConditionIR> = alt<P<ConditionIR>[]>(
  map(lit('no spells were cast last turn'), () => ({ c: 'not' as const, cond: { c: 'lastTurn' as const, what: 'spell' as const, who: 'aPlayer' as const } })),
  map(seq(lit('you had another creature enter'), opt(lit('the battlefield')), lit('under your control last turn')), () => ({ c: 'lastTurn' as const, what: 'creatureEntered' as const, who: 'you' as const })),
  map(seq(alt(map(word('you'), () => 'you' as const), map(lit('an opponent'), () => 'opponent' as const), map(lit('a player'), () => 'aPlayer' as const)),
    alt(
      map(seq(word('cast'), atLeast, word('spells')), ([, n]) => ({ what: 'spell' as const, n: n[1] })),
      map(lit('cast a spell'), () => ({ what: 'spell' as const })),
      map(seq(word('lost'), atLeast, word('life')), ([, n]) => ({ what: 'lifeLost' as const, n: n[1] })),
      map(lit('lost life'), () => ({ what: 'lifeLost' as const })),
      map(lit('drew a card'), () => ({ what: 'cardDrawn' as const })),
    ), lit('last turn')), ([who, did]) => ({ c: 'lastTurn' as const, who, ...did })),
);

/** "You attacked with three or more Merfolk this turn", "... with a legendary creature this turn": each as it was declared (CR 508.1). */
const attackedWithThose: P<ConditionIR> = map(seq(alt(lit('you attacked with'), lit("you've attacked with")), alt<P<[Comparison, number] | 'one'>[]>(atLeast, map(word('a', 'an'), () => 'one' as const)), filterPhrase, thisTurn), ([, n, f]) =>
  ((n === 'one' && f.plural) || f.f.controller !== undefined || (f.f.zone ?? 'battlefield') !== 'battlefield' ? null
    : { c: 'compare' as const, a: { turned: 'attacked' as const, filter: withoutZone(f.f), who: 'you' as const }, cmp: n === 'one' ? '>=' as const : n[0], b: n === 'one' ? 1 : n[1] }));
/** Every condition of this file; condition.ts tries it before its own "this turn" conditions. */
const ofTheTurn: P<ConditionIR> = alt<P<ConditionIR>[]>(
  map(seq(lit('a permanent was'), alt(lit('put into'), lit('returned to')), lit('your hand from the battlefield'), thisTurn), () => ({ c: 'compare' as const, a: { turned: 'bounced' as const, filter: { owner: 'you' as const }, who: 'anyone' as const }, cmp: '>=' as const, b: 1 })),
  map(seq(lit('no permanents left the battlefield'), thisTurn), () => ({ c: 'not' as const, cond: did('leftBattlefield', 'anyone') })),
  map(seq(word('a'), counterKind, lit('counter was put on a permanent under your control'), thisTurn), ([, kind]) => (kind === '+1/+1' ? did('plusOnYours', 'you') : null)),
  map(seq(lit('a player other than you lost life'), thisTurn), () => did('lifeLost', 'opponent')),
  map(seq(alt(lit("you didn't play"), lit("you haven't played")), lit('a card from exile'), thisTurn), () => ({ c: 'not' as const, cond: fromExile })),
  map(seq(lit('you had'), atLeast, filterPhrase, word('enter'), opt(lit('the battlefield')), lit('under your control'), thisTurn), ([, n, f]) => (!f.plural || f.f.controller !== undefined || (f.f.zone !== undefined && f.f.zone !== 'battlefield') ? null
    : { c: 'compare' as const, a: { turned: 'entered' as const, filter: withoutZone(f.f), who: 'you' as const }, cmp: n[0], b: n[1] })),
  map(seq(alt(map(lit('a player'), () => 'aPlayer' as const), map(lit('an opponent'), () => 'anOpponent' as const), map(lit('that player'), () => 'thatPlayer' as const)), wereDealtBy), ([who, cond]) => ({ c: 'forPlayer' as const, who, cond })),
  map(seq(attackedWithThose, opt(seq(word('or', 'and'), word('a', 'an'), filterPhrase, word('entered'), opt(lit('the battlefield')), lit('under your control'), thisTurn))), ([a, more]): ConditionIR | null => (!more ? a : more[2].plural || more[2].f.controller !== undefined || (more[2].f.zone ?? 'battlefield') !== 'battlefield' ? null
    : { c: more[0] === 'or' ? 'any' : 'all', conds: [a, { c: 'compare', a: { turned: 'entered', filter: withoutZone(more[2].f), who: 'you' }, cmp: '>=', b: 1 }] })),
  map(seq(atLeast, lit('creatures attacked'), thisTurn), ([n]) => did('creatureAttacked', 'anyone', n)),
  map(seq(lit('one or more cards were put into exile'), thisTurn), () => did('cardExiled', 'anyone')),
  map(seq(lit('an opponent had'), atLeast, lit('cards put into their graveyard from anywhere'), thisTurn), ([, n]) => did('cardBuried', 'opponent', n)),
  map(seq(alt(lit("you've been"), lit('you have been'), lit('you were')), lit('dealt damage by'), atLeast, word('creatures'), thisTurn), ([, , n]) => did('hurtByCreatures', 'you', n)),
  map(seq(atLeast, lit('creature cards were put into graveyards from anywhere'), thisTurn), ([n]) => did('creatureCardBuried', 'anyone', n)),
  map(seq(lit('a creature card was put into'), alt(map(lit('your graveyard'), () => 'you' as const), map(lit('a graveyard'), () => 'anyone' as const)), lit('from anywhere'), thisTurn), ([, who]) => did('creatureCardBuried', who)),
  map(seq(atLeast, lit('creature cards were put into your graveyard from anywhere'), thisTurn), ([n]) => did('creatureCardBuried', 'you', n)),
);
/** "You've rolled three or more dice this turn", "you've rolled a 6 this turn" (CR 706), "you've put one or more +1/+1 counters on ~ this turn" (CR 122.6). */
const rolledOrGrew: P<ConditionIR> = map(seq(youHave, alt<P<ConditionIR>[]>(
  map(lit('rolled a die'), () => did('dieRolled', 'you')),
  map(seq(word('rolled'), atLeast, word('dice')), ([, n]) => did('dieRolled', 'you', n)),
  map(seq(lit('rolled a'), number), ([, n]) => (n === 6 ? did('sixRolled', 'you') : null)),
  map(seq(lit('paid or lost'), atLeast, lazy(() => energySymbol)), ([, n]) => did('energySpent', 'you', n)),
  map(lit('put one or more +1/+1 counters on ~'), () => fact({ k: 'gotCounter', what: SELF, plusByYou: true })),
), thisTurn), ([, c]) => c);

export const turnFactCondition: P<ConditionIR> = alt<P<ConditionIR>[]>(rolledOrGrew, lastTurn, ofTheTurn, youDid, wasDealt, gotCounter, dealtDamage, inCombat, resolved, activatedOften, resolvedAgain, entered, itsStat, itsStatIs, excess, ofOneThing, enlistedCondition, cheaperThanSacrificed,
  map(lit('this did not put it there'), () => ({ c: 'is' as const, what: { t: 'it' as const }, filter: { notPutByMe: true as const } })));

/** "the number of cards you drew this turn", "the number of cards you've drawn this turn". */
/** "the amount of damage dealt to it this turn", "+1/+1 counters you've put on creatures under your control this turn". */
const moreAmounts: P<Quantity> = alt<P<Quantity>[]>(
  // (CR 404.1, 111.7: no tokens.)
  map(seq(lit('the number of cards put into'), alt(map(lit('your'), () => 'you' as const), map(lit("that player's"), () => 'thatPlayer' as const), map(lit("enchanted player's"), () => 'enchantedPlayer' as const)), lit('graveyard from anywhere'), thisTurn), ([, who]) => ({ happened: 'cardBuried' as const, who })),
  map(seq(lit('the amount of damage dealt to'), alt(map(lit('~'), () => SELF), map(word('it'), () => IT)), thisTurn), ([, damageOn]) => ({ damageOn })),
  map(seq(lit('the number of'), counterKind, lit("counters you've put on creatures under your control"), thisTurn), ([, kind]) => (kind === '+1/+1' ? { happened: 'plusYouPut' as const, who: 'you' as const } : null)),
);
export const turnFactAmount: P<Quantity> = alt(moreAmounts, map(seq(lit('the number of cards'), youHave, word('drew', 'drawn'), thisTurn), () => ({ happened: 'cardDrawn' as const, who: 'you' as const })));
/** "for each +1/+1 counter you've put on creatures under your control this turn" (CR 122.6). */
export const forEachTurnFact: P<Quantity> = alt<P<Quantity>[]>(map(seq(lit('for each'), counterKind, lit("counter you've put on creatures under your control"), thisTurn), ([, kind]) => (kind === '+1/+1' ? { happened: 'plusYouPut' as const, who: 'you' as const } : null)),
  map(seq(lit('for each'), lazy(() => energySymbol), lit("you've paid or lost"), thisTurn), () => ({ happened: 'energySpent' as const, who: 'you' as const })));
