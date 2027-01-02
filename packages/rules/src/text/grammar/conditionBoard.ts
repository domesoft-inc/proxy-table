// More things a condition asks (CR 603.4, 608.2c). boardFacts stand anywhere: how many permanents
// of a kind are on the battlefield, what lies in your graveyard, exact numbers, what did not happen
// this turn. eventFacts are the intervening "if" of a trigger about what its event was about: how a
// permanent was cast or where it entered from, the mana spent on a spell, what a creature that left was.
import type { Comparison, ConditionIR, Happening, ObjectFilter, Quantity, Ref, TriggerIR } from '../../ir.js';
import type { P } from './kit.js';
import { alt, lazy, lit, map, number, opt, seq, word } from './kit.js';
import { filterPhrase, sortFilter } from './filter.js';
import { HISTORIC } from './filterMore.js';
import { spentCondition } from './spent.js';
import { keywordName } from './vocab.js';

const IT: Ref = { t: 'it' };
const SELF: Ref = { t: 'self' };
const not = (cond: ConditionIR): ConditionIR => ({ c: 'not', cond });
const any = (...conds: ConditionIR[]): ConditionIR => ({ c: 'any', conds });
const versus = (a: Quantity, cmp: Comparison, b: Quantity): ConditionIR => ({ c: 'compare', a, cmp, b });

/** Permanents of anybody's: "creatures on the battlefield". */
const onBattlefield = (f: ObjectFilter): ObjectFilter | null => (f.zone !== undefined && f.zone !== 'battlefield' ? null : sortFilter({ ...f, zone: 'battlefield' }));
const inYard = (f: ObjectFilter): boolean => f.zone === 'graveyard' && f.controller === 'you';
const thereIs = alt(lit("there's"), lit('there is'));
const thereAre = lit('there are');
const nOrMore: P<number> = alt(map(seq(number, lit('or more')), ([n]) => n), map(seq(lit('at least'), number), ([, n]) => n));

/** "there's a Lesson card in your graveyard". */
const yardHasOne: P<ConditionIR> = map(seq(thereIs, word('a', 'an'), filterPhrase), ([, , f]) => (f.plural || !inYard(f.f) ? null : versus({ count: f.f }, '>=', 1)));

/** The words "on the battlefield" of a kind of permanents, which a description takes in as its zone. */
const kindThere: P<ObjectFilter> = map(seq(filterPhrase, opt(lit('on the battlefield'))), ([f, there]) => (f.plural && (there !== undefined || f.f.zone === 'battlefield') ? onBattlefield(f.f) : null));

/** "you control a Desert or there is a Desert card in your graveyard": before condition.ts reads "you control a Desert" alone. */
export const heldOrBuried: P<ConditionIR> = map(seq(lit('you control'), word('a', 'an'), filterPhrase, word('or'), yardHasOne), ([, , f, , yard]) => (f.plural || f.f.controller !== undefined || (f.f.zone !== undefined && f.f.zone !== 'battlefield') ? null : any({ c: 'controls', filter: f.f }, yard)));

const counted: P<ConditionIR> = alt<P<ConditionIR>[]>(
  map(seq(thereAre, nOrMore, kindThere), ([, n, of]) => versus({ count: of }, '>=', n)),
  map(seq(nOrMore, filterPhrase, lit('are on the battlefield')), ([n, f]) => { const of = f.plural ? onBattlefield(f.f) : null; return of && versus({ count: of }, '>=', n); }),
  map(seq(thereAre, word('no'), kindThere), ([, , of]) => versus({ count: of }, '=', 0)),
  map(seq(word('no'), filterPhrase, lit('are on the battlefield')), ([, f]) => { const of = f.plural ? onBattlefield(f.f) : null; return of && versus({ count: of }, '=', 0); }),
  map(seq(thereAre, word('no'), filterPhrase), ([, , f]) => (f.plural && inYard(f.f) ? versus({ count: f.f }, '=', 0) : null)),
  map(seq(thereAre, lit('fewer than'), number, filterPhrase), ([, , n, f]) => (f.plural && inYard(f.f) ? versus({ count: f.f }, '<', n) : null)),
  map(seq(lit('you control exactly'), number, filterPhrase), ([, n, f]) => (f.f.controller !== undefined || (f.f.zone !== undefined && f.f.zone !== 'battlefield') ? null : { c: 'controls' as const, filter: f.f, n: ['=', n] as [Comparison, number] })),
  map(seq(lit('you have exactly'), number, word('life')), ([, n]) => versus({ lifeOf: 'you' }, '=', n)),
  map(seq(lit('you have exactly'), number, lit('(card|cards) in'), opt(word('your')), word('hand')), ([, n]) => versus({ cards: 'hand', of: 'you' }, '=', n)),
  // "There are five colors among permanents you control" (CR 105.2): as many, or more where the words say so.
  map(seq(lit('there are'), number, lit('colors among'), filterPhrase), ([, n, , f]) => (f.plural && n <= 5 ? versus({ colorsAmong: f.f }, n === 5 ? '>=' : '=', n) : null)),
  map(lit('you have a card in hand'), () => versus({ cards: 'hand', of: 'you' }, '>=', 1)),
);

/** What the source is not: "~ isn't prepared", "~ isn't a token". */
const selfIsNot: P<ConditionIR> = map(seq(lit('~'), alt(lit("isn't"), lit('is not')), alt<P<ObjectFilter>[]>(map(word('prepared', 'monstrous', 'renowned', 'suspected', 'solved'), (w) => ({ designation: w as 'prepared' })), map(lit('a token'), () => ({ token: true })))), ([, , filter]) => not({ c: 'is', what: SELF, filter }));

const did = (what: Happening, who: 'you' | 'anyone' | 'thatPlayer'): ConditionIR => ({ c: 'happened', what, who });
const didnt = alt(lit("didn't"), lit('did not'));
const thisTurn = lit('this turn');
const deed: P<Happening> = alt<P<Happening>[]>(
  map(lit('cast a spell'), () => 'spell'), map(lit('cast a noncreature spell'), () => 'noncreatureSpell'), map(lit('cast an instant or sorcery spell'), () => 'instantSorcerySpell'),
  map(seq(word('attack'), opt(lit('with a creature'))), () => 'attack'), map(lit('lose life'), () => 'lifeLost'), map(lit('gain life'), () => 'lifeGained'), map(lit('play a land'), () => 'landPlayed'),
);
const inTheTurn: P<ConditionIR> = alt<P<ConditionIR>[]>(
  map(seq(number, lit('or more players have lost the game')), ([n]) => ({ c: 'haveLost' as const, n })),
  map(seq(word('you'), didnt, deed, thisTurn), ([, , what]) => not(did(what, 'you'))),
  map(seq(lit('no creatures died'), thisTurn), () => not(did('creatureDied', 'anyone'))),
  map(seq(lit('you gained and lost life'), thisTurn), () => ({ c: 'all' as const, conds: [did('lifeGained', 'you'), did('lifeLost', 'you')] })),
  map(seq(lit('you gained or lost life'), thisTurn), () => any(did('lifeGained', 'you'), did('lifeLost', 'you'))),
  map(seq(lit('a player discarded a card'), thisTurn), () => did('cardDiscarded', 'anyone')),
  // CR 700.11: a permanent card was put into your graveyard from anywhere.
  map(seq(lit('you descended'), thisTurn), () => did('descended', 'you')),
  // "A creature you controlled left the battlefield this turn": by what it was as it left (turnFacts.ts).
  map(seq(word('a', 'an'), filterPhrase, alt(lit('you controlled left the battlefield'), lit('left the battlefield under your control')), thisTurn), ([, f]): ConditionIR | null => {
    const { zone, controller, ...filter } = f.f;
    return f.plural || Object.keys(filter).length === 0 || (zone ?? 'battlefield') !== 'battlefield' || controller !== undefined ? null : { c: 'compare', a: { turned: 'left', filter, who: 'you' }, cmp: '>=', b: 1 };
  }),
  map(seq(alt(lit('a permanent you controlled left the battlefield'), lit('a permanent left the battlefield under your control')), thisTurn), () => did('leftBattlefield', 'you')),
);

/** Every condition of this file that stands anywhere; condition.ts lists it. */
export const boardFacts: P<ConditionIR> = alt<P<ConditionIR>[]>(counted, selfIsNot, inTheTurn, lazy(() => spentOnThatSpell));

const itOrThat = alt(word('it'), lit('that (creature|permanent|artifact|land)'));
const toCastIt = alt(lit('to cast it'), lit('to cast that spell'));
/** The mana a spell was cast with (CR 601.2h): of the spell a "whenever you cast" ability triggered on. */
const CAST: Quantity = { bound: 'castMana' };
/** "If five or more mana was spent to cast that spell, ..." in what a cast trigger does (compile.ts keeps it to those). */
const spentOnThatSpell: P<ConditionIR> = map(seq(nOrMore, lit('mana was spent to cast that spell')), ([n]) => versus(CAST, '>=', n));
const spentOnIt: P<ConditionIR> = alt<P<ConditionIR>[]>(
  // "If mana from a Treasure was spent to cast it", "if {C} was spent to cast it": of the spell of the event (of 'spell').
  map(lazy(() => spentCondition), (cond) => (JSON.stringify(cond).includes('"of":"this"') ? null : JSON.parse(JSON.stringify(cond).replaceAll('"of":"source"', '"of":"spell"')) as ConditionIR)),
  map(lit('the amount of mana spent to cast it was less than its mana value'), () => versus(CAST, '<', { stat: 'manaValue', of: { t: 'it' } })),
  map(seq(nOrMore, lit('mana was spent'), toCastIt), ([n]) => versus(CAST, '>=', n)),
  map(seq(lit('no mana was spent'), toCastIt), () => versus(CAST, '=', 0)),
  map(seq(lit('the amount of mana'), alt(lit('spent to cast it'), lit('spent to cast that spell'), lit('you spent')), lit('is greater than'), alt<P<Ref>[]>(map(lit("~ 's"), () => SELF), map(lit('its'), () => ({ t: 'it' as const }))), alt(map(lit('power or toughness'), () => true), map(word('power'), () => false))), ([, , , of, both]) => {
    const over = (stat: 'power' | 'toughness'): ConditionIR => versus(CAST, '>', { stat, of });
    return both ? any(over('power'), over('toughness')) : over('power');
  }),
);

/** "When ~ enters, if four or more mana was spent to cast it": of the spell the source itself was, which its permanent remembers (spent.ts). */
export function manaOfSource(when: TriggerIR, cond: ConditionIR): ConditionIR {
  if (when.ev !== 'enters' || when.filter?.nameIsSelf !== true || when.or) return cond;
  return JSON.parse(JSON.stringify(cond).replaceAll('{"bound":"castMana"}', '{"spent":"any","of":"source"}').replaceAll('"of":"spell"', '"of":"source"')) as ConditionIR;
}

/** How the permanent the event is about came to be there (CR 601.2, 400.7): castRecord.ts looks it up. settleCast.ts keeps these to "when ... enters, if ...". */
const howItCame: P<ConditionIR> = alt<P<ConditionIR>[]>(
  map(seq(itOrThat, lit('was cast')), () => ({ c: 'youCast' as const, anyone: true as const })),
  map(seq(itOrThat, alt(lit("wasn't cast"), lit('was not cast'))), () => not({ c: 'youCast', anyone: true })),
  map(alt(lit("you didn't cast it from your hand"), lit('you did not cast it from your hand')), () => not({ c: 'youCast', fromHand: true })),
  map(seq(itOrThat, lit('entered from'), alt(map(lit('your graveyard'), () => true), map(lit('a graveyard'), () => false)), lit('or you cast it from'), alt(map(lit('your graveyard'), () => true), map(lit('a graveyard'), () => false))),
    ([, , mine, , castMine]) => (mine !== castMine ? null : any({ c: 'cameFrom', zone: 'graveyard', ...(mine ? { yours: true as const } : {}) }, { c: 'youCast', from: 'graveyard', ...(mine ? { yours: true as const } : {}) }))),
);

/** What it was as the event found it (CR 603.10a): "it was a Human", "it didn't have decayed". */
const whatItWas: P<ConditionIR> = alt<P<ConditionIR>[]>(
  map(seq(itOrThat, word('was'), word('a', 'an'), filterPhrase), ([, , , f]) => {
    const { zone, ...rest } = f.f;
    return f.plural || rest.controller !== undefined || (zone !== undefined && zone !== 'battlefield') || Object.keys(rest).length === 0 ? null : { c: 'is' as const, what: IT, filter: sortFilter(rest) };
  }),
  // "If it was enchanted or equipped", "if it's enchanted or equipped" of what just became tapped (CR 608.2h, 603.10a).
  map(seq(alt(seq(itOrThat, word('was', 'is')), word("it's")), alt<P<ObjectFilter>[]>(
    map(alt(lit('enchanted or equipped'), lit('equipped or enchanted')), () => ({ anyOf: [{ attached: 'enchanted' as const }, { attached: 'equipped' as const }] })),
    map(word('enchanted', 'equipped'), (w) => ({ attached: w as 'enchanted' | 'equipped' })),
    map(word('historic'), () => ({ anyOf: HISTORIC })))), ([, filter]) => ({ c: 'is' as const, what: IT, filter })),
  map(seq(itOrThat, alt(map(word('had'), () => true), map(seq(didnt, word('have')), () => false)), lazy(() => keywordName)), ([, yes, keyword]) => {
    const is: ConditionIR = { c: 'is', what: IT, filter: { keyword } };
    return yes ? is : not(is);
  }),
);

/** Every condition of this file about what the event was about; eventConditions.ts lists it. */
export const eventFacts: P<ConditionIR> = alt<P<ConditionIR>[]>(
  spentOnIt, howItCame, whatItWas,
  map(lit('it devoured a creature'), () => ({ c: 'compare' as const, a: { devoured: { types: ['creature' as const] } }, cmp: '>=' as const, b: 1 })),   // CR 702.82b
  map(alt(lit('its additional cost was paid'), lit("~ 's additional cost was paid")), () => ({ c: 'extraPaid' as const })),
  map(alt(lit("it's not their turn"), lit("it isn't their turn"), lit('it is not their turn')), () => not({ c: 'forPlayer', who: 'thatPlayer', cond: { c: 'theirTurn' } })),
  map(seq(lit('that player'), didnt, deed, thisTurn), ([, , what]) => (what === 'landPlayed' || what === 'attack' ? null : not(did(what, 'thatPlayer')))),
  // Of the player attacked (CR 508.5): none of your opponents is above them.
  map(lit('no opponent has more life than that player'), () => versus({ playersWho: versus({ lifeOf: 'thatPlayer' }, '>', { lifeOf: 'defendingPlayer' }), among: 'opponents' }, '=', 0)),
);
