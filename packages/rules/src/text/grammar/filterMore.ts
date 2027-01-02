// Filter words that look past the object's own characteristics (ir.ts ObjectFilter, the fields
// filterMore.ts of the engine judges): what is attached to it ("that are equipped"), its counters
// ("with a bounty counter on it"), damage ("damaged"), how many colours it has ("multicolored"),
// what it is in combat with ("blocking or blocked by ~") and how it compares with another object
// ("with power greater than ~'s power"), CR 122.1, 120.3, 105.2, 509.1g, 208.
//
// filter.ts hooks these in; nothing here reads a noun, so this file depends on the kit alone.
import type { Comparison, KeywordId, ObjectFilter, Quantity, Ref, StepIR } from '../../ir.js';
import type { Token } from '../lexer.js';
import type { P } from './kit.js';
import { ahead, alt, lazy, lit, many, map, not, number, opt, punct, seq, tok, word } from './kit.js';
import { counterKind } from './counterWords.js';
import { chanceAmount } from './chanceWords.js';
import { colorWord, keywordName } from './vocab.js';
import { filterPhrase } from './filter.js';

/** CR 700.6. */
export const HISTORIC: ObjectFilter[] = [{ types: ['artifact'] }, { supertypes: ['legendary'] }, { subtypes: ['Saga'] }];

type Part = Partial<ObjectFilter>;

/** An adjective before the noun: "damaged", "multicolored", "monocolored". */
export function moreAdjective(tk: Token): Part | null {
  if (tk.k !== 'word') return null;
  if (tk.w === 'damaged') return { damaged: true };
  if (tk.w === 'multicolored' || tk.w === 'multicolor') return { colorCount: ['>=', 2] };
  // CR 700.6, 700.9.
  if (tk.w === 'historic') return { anyOf: HISTORIC };
  if (tk.w === 'modified') return { anyOf: [{ counters: { kind: '*' } }, { attached: 'equipped' }, { attached: 'enchanted', attachedBy: 'itsController' }] };
  if (tk.w === 'transformed') return { trait: { transformed: true } };   // CR 712.1
  if (tk.w === 'double-faced') return { trait: { twoFaces: true } };   // CR 712.1
  if (tk.w === 'foretold') return { trait: { foretold: true } };   // CR 702.143a
  if (tk.w === 'kicked') return { trait: { kicked: true } };   // CR 702.33d
  if (tk.w === 'suspected') return { designation: 'suspected' };   // CR 701.60b
  if (tk.w === 'goaded') return { goaded: true };
  if (tk.w === 'face-down' || tk.w === 'face-up') return { faceDown: tk.w === 'face-down' };
  if (tk.w === 'monocolored') return { colorCount: ['=', 1] };
  return null;
}

/** After "that's" / "that are": "equipped", "enchanted" (an Equipment or an Aura is attached, CR 301.5, 303.4). */
export const thatIsMore: P<Part> = alt<P<Part>[]>(
  map(alt(lit('enchanted or equipped'), lit('equipped or enchanted')), (): Part => ({ anyOf: [{ attached: 'enchanted' }, { attached: 'equipped' }] })),
  map(word('equipped'), (): Part => ({ attached: 'equipped' })),
  map(lit('goaded or suspected'), (): Part => ({ anyOf: [{ goaded: true }, { designation: 'suspected' }] })),
  map(alt(lit('enchanted by an aura you control'), lit('enchanted by auras you control')), (): Part => ({ attached: 'enchanted', attachedBy: 'you' })),
  map(word('enchanted'), (): Part => ({ attached: 'enchanted' })),
  map(word('damaged'), (): Part => ({ damaged: true })),
  map(word('multicolored'), (): Part => ({ colorCount: ['>=', 2] })),
  map(lit('all colors'), (): Part => ({ colorCount: ['>=', 5] })),
);

const onIt = seq(word('on'), word('it', 'them'));
type Counters = NonNullable<ObjectFilter['counters']>;

/** What follows "with" about counters: "a bounty counter on it", "three or more +1/+1 counters on it", "a counter on it", "no counters on it". */
const counterItem: P<Counters> = alt<P<Counters>[]>(
  map(seq(word('a', 'an'), word('counter'), onIt), (): Counters => ({ kind: '*' })),
  map(seq(opt(lit('one or more')), word('counters'), onIt), (): Counters => ({ kind: '*' })),
  map(seq(lit('no counters'), onIt), (): Counters => ({ kind: '*', n: ['=', 0] })),
  map(seq(word('no'), counterKind, word('counters'), onIt), ([, kind]): Counters => ({ kind, n: ['=', 0] })),
  map(seq(number, lit('or more'), counterKind, word('counters'), onIt), ([n, , kind]): Counters => ({ kind, n: ['>=', n] })),
  map(seq(number, lit('or fewer'), counterKind, word('counters'), onIt), ([n, , kind]): Counters => ({ kind, n: ['<=', n] })),
  map(seq(lit('one or more'), counterKind, word('counters'), onIt), ([, kind]): Counters => ({ kind })),
  map(seq(word('a', 'an'), counterKind, word('counter'), onIt), ([, kind]): Counters => ({ kind })),
  map(seq(counterKind, word('counters'), onIt), ([kind]): Counters => ({ kind })),
);

/** Whose stat a comparison is with. "it" and "its own" are what the sentence is about: the reader settles which (settleMore.ts). */
const owner: P<Ref> = alt<P<Ref>[]>(
  map(lit("~ 's"), (): Ref => ({ t: 'self' })),
  map(alt(lit('its own'), word('its'), word('their')), (): Ref => ({ t: 'it' })),
  map(lit("that creature's"), (): Ref => ({ t: 'it' })),
  // (compile.ts keeps it to what follows "amass ... . When you do, ...".)
  map(lit("the amassed army's"), (): Ref => ({ t: 'it' })),
  map(lit("that land's"), (): Ref => ({ t: 'it' })),
  map(lit("equipped creature's"), (): Ref => ({ t: 'equipped' })),
  map(lit("enchanted creature's"), (): Ref => ({ t: 'enchanted' })),
);
/** One kind of thing a card can share a creature type with. */
const kinGroup: P<ObjectFilter> = alt<P<ObjectFilter>[]>(
  map(lit('a creature you control'), (): ObjectFilter => ({ types: ['creature'], controller: 'you' })),
  map(lit('a creature card in your graveyard'), (): ObjectFilter => ({ types: ['creature'], controller: 'you', zone: 'graveyard' })),
);
/** The other object named whole: "than ~", "than it", "by that creature". */
const other: P<Ref> = alt<P<Ref>[]>(
  map(lit('~'), (): Ref => ({ t: 'self' })),
  map(alt(lit('its own'), word('it'), lit('that creature')), (): Ref => ({ t: 'it' })),
  map(lit('equipped creature'), (): Ref => ({ t: 'equipped' })),
  map(lit('enchanted creature'), (): Ref => ({ t: 'enchanted' })),
);
/** What the sentence is about, called by what it is. */
const thatOne: P<Ref> = alt<P<Ref>[]>(
  map(lit('(that|the) (spell|card|permanent|land|token|artifact|enchantment|creature)'), (): Ref => ({ t: 'it' })),
  map(lit('the sacrificed (creature|permanent|artifact)'), (): Ref => ({ t: 'bound', name: 'sacrificed' })),
);
const stat: P<'power' | 'toughness'> = map(word('power', 'toughness'), (w) => w as 'power' | 'toughness');
const than: P<Comparison> = alt<P<Comparison>[]>(
  map(lit('greater than or equal to'), (): Comparison => '>='),
  map(lit('less than or equal to'), (): Comparison => '<='),
  map(lit('greater than'), (): Comparison => '>'),
  map(lit('less than'), (): Comparison => '<'),
);
const more: P<Comparison> = alt<P<Comparison>[]>(
  map(word('greater', 'higher', 'more'), (): Comparison => '>'),
  map(word('less', 'lesser', 'lower'), (): Comparison => '<'),
);

type Versus = NonNullable<ObjectFilter['powerVs']>;
const versus = (s: 'power' | 'toughness', cmp: Comparison, of: Ref, ofStat: 'power' | 'toughness'): Versus =>
  ({ cmp, of, ...(s === 'power' ? {} : { stat: s }), ...(ofStat === s ? {} : { ofStat }) });

/** quantity.ts reads descriptions, so it is loaded after this file and puts its reader here. */
export const LATER: { quantity?: P<Quantity>; filter?: P<{ f: ObjectFilter; plural: boolean }>; clause?: P<StepIR[]> } = {};

/** The description before "attached to it", which would otherwise take those words as its own ("an Aura attached to it"). */
const upToAttached: P<{ f: ObjectFilter; plural: boolean }> = (t, i, c) => {
  const at = t.findIndex((tk, k) => k > i && tk.k === 'word' && tk.w === 'attached');
  const read = at < 0 ? null : LATER.filter?.(t.slice(0, at), i, c) ?? null;
  return read !== null && read.i === at ? read : null;
};

const twoColors = seq(alt(word("that's"), lit('that is'), lit('that are')), word('both'), colorWord, word('and'), colorWord);
const orLess: P<Comparison> = alt(map(lit('or (less|lower|fewer)'), (): Comparison => '<='), map(lit('or (greater|more|higher)'), (): Comparison => '>='));
const keywordList = many(keywordName, alt(seq(punct(','), word('and'), punct('/'), word('or')), seq(punct(','), word('or')), seq(word('and'), punct('/'), word('or')), word('or'), punct(',')), 2);
/** The rarer descriptions (ir.ts Trait), and lists of keywords and of numbers of which one is enough. */
export const traitSuffix: P<Part> = alt<P<Part>[]>(
  map(lit('other than (enchanted|equipped) creature'), (): Part => ({ not: { trait: { isHost: true } } })),
  map(twoColors, ([, , a, , b]): Part => ({ trait: { colorsAll: [a, b] } })),
  map(alt(lit('created with ~'), lit('created with it')), (): Part => ({ trait: { madeBySource: true } })),
  map(lit('that (has|have) an activated ability with {T} in its cost'), (): Part => ({ trait: { taps: true } })),
  map(seq(lit('attached to a'), word('creature', 'land', 'permanent')), ([, on]): Part => ({ trait: { on: on as 'creature' | 'land' | 'permanent' } })),
  map(lit('attacking alone'), (): Part => ({ attacking: true, trait: { alone: true } })),
  map(lit("that's attacking alone"), (): Part => ({ attacking: true, trait: { alone: true } })),
  map(seq(opt(alt(word("that's"), lit('that is'))), lit('blocking a creature you control')), (): Part => ({ blocking: true, trait: { blocksYours: true } })),
  map(lit('that attacked you this turn'), (): Part => ({ trait: { attackedYou: true } })),
  map(lit("that you've put one or more +1/+1 counters on this turn"), (): Part => ({ trait: { plusByYou: true } })),
  map(lit('attacking enchanted player'), (): Part => ({ trait: { attackingHost: true } })),
  // ("... with enchant creature and \"...\"" says what a token has: token.ts.)
  map(seq(lit('with enchant creature'), not(word('and'))), (): Part => ({ trait: { enchants: 'creature' } })),
  map(lit('attacking a battle'), (): Part => ({ trait: { attackingA: 'battle' } })),
  map(lit('attacking a planeswalker'), (): Part => ({ trait: { attackingA: 'planeswalker' } })),
  map(alt(lit('an opponent protects'), lit('your opponents protect')), (): Part => ({ trait: { foeProtects: true } })),
  map(lit("that doesn't share a land type with a land you control"), (): Part => ({ trait: { noLandTypeOf: { types: ['land'], controller: 'you' } } })),
  map(seq(alt(lit("that wasn't cast"), lit("that weren't cast")), not(word('from'))), (): Part => ({ trait: { uncast: true } })),
  map(lit('with a mana ability'), (): Part => ({ trait: { makesMana: true } })),
  map(lit('without mana abilities'), (): Part => ({ not: { trait: { makesMana: true } } })),
  map(seq(lit('with an activated ability'), opt(lit("that isn't a mana ability"))), ([, notMana]): Part => ({ trait: { activates: notMana ? 'notMana' : 'any' } })),
  map(lit('that (has|have) an adventure'), (): Part => ({ trait: { adventure: true } })),
  map(seq(alt(map(lit('that blocked or (was|were) blocked'), () => true), map(lit('that blocked'), () => false)), opt(seq(lit('by'), word('a', 'an'), (t, i, c) => LATER.filter?.(t, i, c) ?? null)), lit('this turn')), ([either, by]): Part | null =>
    (by && (by[2].plural || (by[2].f.zone ?? 'battlefield') !== 'battlefield' || !either) ? null : { trait: { fought: { as: either ? 'either' : 'blocker', ...(by ? { by: by[2].f } : {}) } } })),
  map(seq(lit('with the'), word('greatest', 'highest', 'least', 'lowest'), alt(map(word('power', 'toughness'), (w) => w as 'power' | 'toughness'), map(lit('mana value'), () => 'manaValue' as const)), lit('among creatures on the battlefield')), ([, w, stat]): Part =>
    ({ trait: { most: { stat, ...(w === 'least' || w === 'lowest' ? { least: true as const } : {}) } } })),
  map(seq(lit('cast from'), alt(map(lit('a graveyard'), () => 'graveyard' as const), map(word('exile'), () => 'exile' as const))), ([, castFrom]): Part => ({ trait: { castFrom } })),
  map(lit('that targets a player'), (): Part => ({ trait: { targetsPlayer: true } })),
  map(seq(alt(word("that's"), lit('that is')), word('the'), alt(map(word('first'), () => 1), map(word('second'), () => 2), map(word('third'), () => 3)), lit('spell cast this turn')), ([, , nthCast]): Part => ({ trait: { nthCast } })),
  map(lit("that attacked during (its|their) controller's last turn"), (): Part => ({ trait: { attackedLastTurn: true } })),
  map(lit('attacking the (last|) chosen player'), (): Part => ({ trait: { attackingChosen: true } })),
  map(alt(lit('that (share|shares) a color with (equipped|enchanted) creature'), lit('that (share|shares) a color with what ~ is attached to')), (): Part => ({ trait: { colorOfHost: true } })),
  map(lit('the active player has controlled continuously since the beginning of the turn'), (): Part => ({ trait: { activeHeld: true } })),
  map(seq(lit('whose controller controls'), word('a', 'an'), (t, i, c) => LATER.filter?.(t, i, c) ?? null), ([, , by]): Part | null => (by.plural || by.f.controller !== undefined || (by.f.zone ?? 'battlefield') !== 'battlefield' ? null : { trait: { hostHas: by.f } })),
  // "With power X": the X announced (CR 107.3a).
  map(seq(lit('with power x'), not(word('or', 'plus', 'minus'))), (): Part => ({ powerIs: { cmp: '=', n: { x: true } } })),
  map(lit('the monarch controls'), (): Part => ({ trait: { monarchs: true } })),
  // "Controlled by a player who was dealt combat damage by three or more Pirates this turn" (CR 510.2).
  map(seq(lit('controlled by'), alt(map(lit('a player'), () => false), map(lit('an opponent'), () => true)), lit('who was dealt combat damage by'), number, lit('or more'), lazy(() => filterPhrase), lit('this turn')), ([, theirs, , n, , f]): Part | null =>
    (!f.plural || f.f.zone !== undefined || f.f.controller !== undefined ? null : { ...(theirs ? { controller: 'opponent' as const } : {}), trait: { controllerHitBy: { turnEvents: { ev: 'dealsDamage', filter: f.f, combat: true }, n } } })),
  map(lit("that (don't|doesn't) have a name"), (): Part => ({ trait: { nameless: true } })),
  map(alt(lit("you don't own"), lit("but don't own")), (): Part => ({ trait: { notYours: true } })),
  // {H} stands for any Phyrexian mana symbol (CR 107.4g).
  map(seq(lit('with {h} in (its|their) mana (cost|costs)')), (): Part => ({ trait: { symbol: 'phyrexian' } })),
  map(seq(lit('with one or more'), colorWord, lit('mana symbols in (its|their) mana (cost|costs)')), ([, c]): Part => ({ trait: { symbol: c } })),
  map(seq(lit('with base power and toughness'), tok((tk) => (tk.k === 'pt' && /^\d+$/.test(tk.p) && /^\d+$/.test(tk.t) ? [Number(tk.p), Number(tk.t)] as [number, number] : null))), ([, base]): Part => ({ trait: { base } })),
  map(seq(opt(word('each')), lit('with power greater than (its|their) base power')), (): Part => ({ trait: { own: { stat: 'power', cmp: '>', than: 'basePower' } } })),
  map(seq(word('with'), stat, lit('equal to (its|their)'), stat), ([, a, , b]): Part | null => (a === b ? null : { trait: { own: { stat: a, cmp: '=', than: b } } })),
  map(lit("that (isn't|aren't) exactly two colors"), (): Part => ({ not: { colorCount: ['=', 2] } })),
  // ("Cards not named ~" of a search are its own, library.ts.)
  (t, i, c) => { const b = t[i - 1]; const a = t[i + 3]; return b?.k === 'word' && /^cards?$/.test(b.w) && !(a?.k === 'word' && a.w === 'from') ? null : map(lit('not named ~'), (): Part => ({ not: { sameNameAsSource: true } }))(t, i, c); },
  map(seq(lit("whose power and toughness aren't equal")), (): Part => ({ trait: { own: { stat: 'power', cmp: '!=', than: 'toughness' } } })),
  map(seq(lit("that (doesn't|don't) have"), keywordList), ([, ks]): Part => ({ not: { anyOf: ks.map((k) => ({ keyword: k as KeywordId })) } })),
  map(seq(lit('with power or toughness'), number, orLess), ([, n, cmp]): Part => ({ anyOf: [{ power: [cmp, n] }, { toughness: [cmp, n] }] })),
  map(seq(alt(word('with'), lit('that (has|have)')), keywordList), ([, ks]): Part => ({ anyOf: ks.map((k) => ({ keyword: k as KeywordId })) })),
  map(seq(lit('that (has|have)'), keywordName), ([, k]): Part => ({ keyword: k as KeywordId })),
);

/** Not both basic and a land: no land, or not basic. */
export const NO_BASIC_LAND: readonly ObjectFilter[] = [{ not: { types: ['land'] } }, { not: { supertypes: ['basic'] } }];
/** A suffix after the noun. */
export const moreSuffix: P<Part> = alt<P<Part>[]>(
  // "with a Communicator attached to them": the subtype of what is attached (CR 301.5, 303.4).
  map(seq(word('with'), word('a', 'an'), upToAttached, lit('attached to (it|them)')), ([, , g]): Part | null =>
    (Object.keys(g.f).join() === 'subtypes' && g.f.subtypes?.length === 1 && !g.plural ? { attached: 'equipped', attachedKind: g.f.subtypes[0] as string } : null)),
  // "attached to it", "that are attached to ~", "that's attached to a creature" (CR 301.5, 303.4).
  map(seq(opt(alt(word("that's"), lit('that is'), lit('that are'))), lit('attached to'), alt<P<NonNullable<ObjectFilter['attachedTo']>>[]>(
    map(lit('~'), () => 'self' as const), map(word('it'), () => 'it' as const), map(lit('that creature'), () => 'that' as const), map(word('you'), () => 'you' as const),
    map(alt(lit('a creature you control'), lit('creatures you control')), () => 'yourCreature' as const), map(alt(lit('a permanent you control'), lit('permanents you control')), () => 'yourPermanent' as const),
    map(lit('a creature'), () => 'creature' as const), map(word('creatures'), () => 'creature' as const),
    map(lit('a land'), () => 'land' as const), map(word('lands'), () => 'land' as const), map(lit('a permanent'), () => 'permanent' as const), map(word('permanents'), () => 'permanent' as const),
  )), ([, , attachedTo]): Part => ({ attachedTo })),
  // "of the chosen type", "of the chosen color", "with the chosen name": chosen as the source entered (CR 614.12; text/enterChoice.ts).
  map(seq(lit('of the chosen'), opt(word('creature')), word('type', 'types')), (): Part => ({ chosenType: true })),
  map(alt(lit('that (are|is) one or more colors'), lit("that's one or more colors")), (): Part => ({ not: { colorless: true } })),
  // "a land card with a basic land type" (CR 305.6): any of the five.
  map(lit('with a basic land type'), (): Part => ({ subtypes: ['Plains', 'Island', 'Swamp', 'Mountain', 'Forest'] })),
  // "each permanent you control that's a creature or Vehicle": a description within the description.
  map(seq(alt(word("that's"), lit('that is')), word('a', 'an'), (t, i, c) => LATER.filter?.(t, i, c) ?? null), ([, , f]): Part | null => (f.plural || f.f.zone !== undefined || f.f.controller !== undefined ? null : { anyOf: [f.f] })),
  map(lit('of that type'), (): Part => ({ chosenType: true })),
  map(seq(alt(lit("that aren't"), lit("that isn't")), lit('of the chosen type')), (): Part => ({ not: { chosenType: true } })),
  map(alt(seq(lit('of the chosen'), word('color', 'colour')), lit('of that color')), (): Part => ({ chosenColor: true })),
  map(alt(lit('with the chosen name'), lit('with that name'), lit('that has the chosen name')), (): Part => ({ chosenName: true })),
  map(alt(lit('other than a basic land card'), lit('other than basic land cards')), (): Part => ({ anyOf: NO_BASIC_LAND.map((f) => ({ ...f })) })),
  // "with a +1/+1 counter on it or haste": either (anyOf).
  map(seq(word('with'), counterItem, word('or'), keywordName), ([, counters, , kw]): Part => ({ anyOf: [{ counters }, { keyword: kw as KeywordId }] })),
  map(seq(word('with'), keywordName, word('or'), counterItem), ([, kw, , counters]): Part => ({ anyOf: [{ keyword: kw as KeywordId }, { counters }] })),
  map(seq(word('with'), counterItem), ([, counters]): Part => ({ counters })),
  map(lit("with mana value less than or equal to the number of cards in its controller's graveyard"), (): Part => ({ manaValueYard: true })),
  // "with mana value X or less": the X announced for the spell or ability (CR 107.3a); settleMore.ts keeps it to those that have one.
  // "with mana value less than or equal to ~'s power", "equal to that spell's mana value"; an amount with a target of its own is not read here.
  map(seq(lit('with mana value'), alt<P<Comparison>[]>(than, map(alt(lit('equal to or less than')), (): Comparison => '<='), map(lit('equal to'), (): Comparison => '=')), alt<P<Quantity>[]>(map(lit('that damage'), (): Quantity => ({ bound: 'amount' })), /* Of a card chosen after the roll; a target is chosen before it (CR 601.2c). */ map(seq(lazy(() => chanceAmount), ahead(lit('from your hand'))), ([n]) => n), map((t, i, c) => LATER.quantity?.(t, i, c) ?? null, (n: Quantity) => (JSON.stringify(n).includes('"bound":') ? null : n)))), ([, cmp, n]): Part | null => (JSON.stringify(n).includes('"t":"target"') || JSON.stringify(n).includes('"x":true')
    // "... the number of lands in its controller's graveyard": of each creature that is looked at, which this cannot say.
    || /"count":.*"of":\{"t":"it"\}/.test(JSON.stringify(n)) ? null : { manaValueVs: { cmp, n } })),
  // "with power greater than or equal to the chosen number": a number chosen in the same effect.
  // "with power of the chosen quality": after "choose odd or even" (clash.ts).
  map(seq(word('with'), alt(map(word('power', 'toughness'), (w) => w as 'power' | 'toughness'), map(lit('mana value'), () => 'manaValue' as const)), lit('of the chosen quality')), ([, stat]): Part => ({ parity: { stat } })),
  map(seq(lit('with power'), alt<P<Comparison>[]>(than, map(lit('equal to'), (): Comparison => '=')), lazy(() => chanceAmount)), ([, cmp, n]): Part => ({ powerIs: { cmp, n } })),
  // The creature given up, as it was (CR 608.2h).
  map(seq(word('with'), word('power', 'toughness'), than, lit("the exploited creature's"), word('power', 'toughness')), ([, of, cmp, , by]): Part | null => (of !== by ? null : { powerIs: { cmp, n: { bound: of === 'power' ? 'exploitedPower' : 'exploitedToughness' }, ...(of === 'toughness' ? { of } : {}) } })),
  // "with power less than or equal to the number of Islands you control"; the power of another object is powerVs.
  map(seq(word('with'), word('power', 'toughness'), than, (t, i, c) => number(t, i, c) ?? LATER.quantity?.(t, i, c) ?? null), ([, of, cmp, n]): Part | null => (typeof n === 'number' ? { [of]: [cmp, n] } : /"bound":|"stat":|"t":"(?:target|it)"|"x":true/.test(JSON.stringify(n)) ? null : { powerIs: { cmp, n, ...(of === 'toughness' ? { of: 'toughness' as const } : {}) } })),
  map(seq(lit('with total power and toughness'), number, word('or'), word('less', 'greater')), ([, n, , w]): Part => ({ powerIs: { cmp: w === 'less' ? '<=' : '>=', n, of: 'total' } })),
  // "with toughness X or less": the X announced, or the "where X is ..." after it (CR 107.3a, 107.3i).
  map(seq(word('with'), word('power', 'toughness'), word('x'), word('or'), word('less', 'greater')), ([, of, , , more]): Part => ({ powerIs: { cmp: more === 'less' ? '<=' : '>=', n: { x: true }, ...(of === 'toughness' ? { of } : {}) } })),
  // "with an even mana value", "with even mana values" (zero is even).
  map(seq(word('with'), opt(word('an')), word('odd', 'even'), word('mana'), word('value', 'values')), ([, , is]): Part => ({ manaValueIs: is as 'odd' | 'even' })),
  map(lit('with lesser mana value'), (): Part => ({ manaValueVs: { cmp: '<', n: { stat: 'manaValue', of: { t: 'it' } } } })),
  // "With mana value X plus 1", "less than X" (CR 107.3a).
  map(seq(lit('with mana value x plus'), number), ([, n]): Part => ({ manaValueX: '=', manaValuePlus: n })),
  map(lit('with mana value less than x'), (): Part => ({ manaValueX: '<' })),
  map(seq(lit('with mana value x'), opt(seq(word('or'), word('less', 'greater')))), ([, more]): Part => ({ manaValueX: more === undefined ? '=' : more[1] === 'less' ? '<=' : '>=' })),
  // "that entered the battlefield this turn", "that didn't enter this turn" (CR 400.7).
  map(seq(lit('that entered'), opt(lit('the battlefield')), lit('this turn')), (): Part => ({ enteredThisTurn: true })),
  map(seq(lit('that (was|were) cast this turn'), not(word('from'))), (): Part => ({ trait: { castThisTurn: true } })),
  map(lit('that entered or (was|were) cast from a graveyard'), (): Part => ({ trait: { fromYard: true } })),
  map(seq(alt(lit("that didn't enter"), lit('that did not enter')), opt(lit('the battlefield')), lit('this turn')), (): Part => ({ not: { enteredThisTurn: true } })),
  // "each creature that attacked this turn", "creatures that player controls that didn't attack this turn" (CR 508.1).
  map(lit('that attacked this turn'), (): Part => ({ attackedThisTurn: true })),
  map(alt(lit("that didn't attack this turn"), lit('that did not attack this turn')), (): Part => ({ not: { attackedThisTurn: true } })),
  map(lit("that didn't attack or enter this turn"), (): Part => ({ not: { anyOf: [{ attackedThisTurn: true }, { enteredThisTurn: true }] } })),
  // "with no abilities", "with abilities" (CR 113.3).
  map(lit('with no abilities'), (): Part => ({ plain: true })),
  map(lit('with abilities'), (): Part => ({ not: { plain: true } })),
  // "with three or more different colors" (CR 105.2).
  map(seq(word('with'), number, lit('or more'), opt(word('different')), word('colors')), ([, n]): Part => ({ colorCount: ['>=', n] })),
  map(seq(alt(word("that's"), lit('that is'), lit('that are')), word('exactly'), number, word('colors', 'color')), ([, , n]): Part => ({ colorCount: ['=', n] })),
  // "that dealt damage to it this turn" (CR 120.3).
  map(seq(lit('that dealt damage to'), other, lit('this turn')), ([, ref]): Part => ({ dealtDamageTo: ref })),
  map(lit('with {X} in (its|their) mana (cost|costs)'), (): Part => ({ xCost: true })),
  map(lit('with a mana cost that contains {X}'), (): Part => ({ xCost: true })),
  // "creatures you control named ~"; "a card named ~" is a search's own (library.ts), but not "a card named ~ from your graveyard".
  (t, i, c) => { const b = t[i - 1]; const a = t[i + 2]; return b?.k === 'word' && /^cards?$/.test(b.w) && !(a?.k === 'word' && a.w === 'from') ? null : map(lit('named ~'), (): Part => ({ namedAsSelf: true }))(t, i, c); },
  map(lit('with the same name as ~'), (): Part => ({ sameNameAsSource: true })),
  map(lit("that (don't|doesn't) have the same name as ~"), (): Part => ({ not: { sameNameAsSource: true } })),
  map(alt(lit("that's attacking one of your opponents"), lit('that is attacking one of your opponents'), lit('that are attacking one of your opponents')), (): Part => ({ attackingFoe: true })),
  map(alt(lit('attacking one of your opponents'), lit('attacking your opponents')), (): Part => ({ attackingFoe: true })),
  // (Of a trigger that one player is the event's own: designations.ts namedControllerEvent.)
  (t, i, c) => (t.slice(0, i).some((x) => x.k === 'word' && (x.w === 'whenever' || x.w === 'when')) ? null : map(lit('enchanted player controls'), (): Part => ({ ofEnchanted: true }))(t, i, c)),
  map(lit('attacking that player'), (): Part => ({ attackingThat: true })),
  map(lit('attacking you'), (): Part => ({ attackingYou: true })),
  map(seq(lit('that dealt'), opt(word('combat')), word('damage'), opt(lit('to you')), lit('this turn')), ([, combat, , you]): Part => ({ hasDealtDamage: { ...(you !== undefined ? { to: 'you' as const } : {}), ...(combat !== undefined ? { combat: true as const } : {}) } })),
  map(lit('that (was|were) dealt damage this turn'), (): Part => ({ wasDealtDamage: true })),
  map(lit('with mana value less than or equal to the number of counters among permanents you control'), (): Part => ({ manaValueAmong: true })),
  map(seq(lit('that you'), opt(lit('cycled or')), lit('discarded this turn')), (): Part => ({ diedThisTurn: 'discarded' })),
  // ("A card not named ~" is a search's own, library.ts.)
  (t, i, c) => { const b = t[i - 1]; return b?.k === 'word' && /^cards?$/.test(b.w) ? null : map(lit('not named ~'), (): Part => ({ not: { namedAsSelf: true } }))(t, i, c); },
  map(lit('in your hand that (was|were) drawn this turn'), (): Part => ({ diedThisTurn: 'drawn', zone: 'hand', controller: 'you' })),
  map(lit('that (was|were) milled this turn'), (): Part => ({ diedThisTurn: 'milled' })),
  lazy(() => putThere),
  map(lit('that (was|were) put into your graveyard from the battlefield this turn'), (): Part => ({ diedThisTurn: true, zone: 'graveyard', controller: 'you' })),
  // "blocking or blocked by ~" (CR 509.1g).
  // "That blocked or was blocked by it this turn", "that was blocked by that creature this turn" (CR 509.1, by the turn's log).
  map(seq(word('that'), alt<P<'either' | 'blocker' | 'blocked'>[]>(map(lit('blocked or (was|were) blocked by'), () => 'either' as const), map(lit('(was|were) blocked by'), () => 'blocked' as const), map(word('blocked'), () => 'blocker' as const)),
    alt<P<Ref>[]>(map(alt(word('it'), lit('that creature')), (): Ref => ({ t: 'it' })), map(lit('~'), (): Ref => ({ t: 'self' }))), lit('this (turn|combat)')), ([, foughtIt, ref]): Part => ({ inCombatWith: ref, foughtIt })),
  map(seq(lit('blocking or blocked by'), other), ([, ref]): Part => ({ inCombatWith: ref })),
  // "target creature blocked by ~": the attacker it blocks (CR 509.1g).
  map(lit('blocked by ~'), (): Part => ({ attacking: true, inCombatWith: { t: 'self' } })),
  map(seq(opt(word('that')), alt(word("it's"), lit('~ is')), word('blocking')), (): Part => ({ attacking: true, inCombatWith: { t: 'self' } })),
  // "for each creature blocking it" (CR 509.1g): blocking, and that one.
  map(seq(word('blocking'), alt<P<Ref>[]>(map(lit('equipped creature'), (): Ref => ({ t: 'equipped' })), map(lit('enchanted creature'), (): Ref => ({ t: 'enchanted' })), map(lit('~'), (): Ref => ({ t: 'self' })), map(alt(word('it'), lit('that creature')), (): Ref => ({ t: 'it' })))), ([, ref]): Part => ({ blocking: true, inCombatWith: ref })),
  // "with power greater than ~'s power", "with toughness less than its power".
  map(seq(word('with'), stat, than, owner, stat), ([, s, cmp, of, ofStat]): Part => ({ powerVs: versus(s, cmp, of, ofStat) })),
  // ("The sacrificed creature": as it last was, quantity.ts SACRIFICED; settleMore.ts says where that is known.)
  map(seq(alt(lit('that (share|shares) a creature type with'), lit('that (share|shares) at least one creature type with')), alt(other, map(lit('the sacrificed (creature|permanent)'), (): Ref => ({ t: 'bound', name: 'sacrificed' })))), ([, ref]): Part => ({ sharesTypeWith: ref })),
  // "that shares a creature type with a creature you control or a creature card in your graveyard", "that doesn't ..." (CR 205.3m).
  map(seq(alt(map(lit('that shares a creature type with'), () => true), map(lit("that doesn't share a creature type with"), () => false)), kinGroup, opt(map(seq(word('or'), kinGroup), ([, g]) => g))), ([shares, a, b]): Part => {
    const kinOf = b ? [a, b] : [a];
    return shares ? { kinOf } : { not: { kinOf } };
  }),
  // "with the same name as that spell", "that have the same name as it" (CR 201.2a).
  map(seq(alt(lit('with the same name as'), lit('that (have|has) the same name as')), alt(other, thatOne)), ([, ref]): Part => (ref.t === 'self' ? { sameNameAsSource: true } : { sharesNameWith: ref })),
  // "With the same name as the exiled card" (CR 201.2a, 607.2a): of any card ~ has exiled.
  map(seq(alt(lit('with the same name as'), lit('that (have|has) the same name as')), alt(lit('the exiled card'), lit('a card exiled with ~'))), (): Part => ({ nameOfExiled: true })),
  map(lit("that doesn't have the same name as another permanent you control"), (): Part => ({ loneName: true })),
  map(seq(alt(lit("that don't have the same name as"), lit("that doesn't have the same name as")), alt(other, thatOne)), ([, ref]): Part => ({ not: { sharesNameWith: ref } })),
  map(seq(lit('that (share|shares) a card type with'), other), ([, ref]): Part => ({ sharesTypeWith: ref, cardTypes: true })),
  // "... a permanent type": not kindred (CR 110.4).
  map(seq(lit('that (share|shares) a permanent type with'), other), ([, ref]): Part => ({ sharesTypeWith: ref, cardTypes: 'permanent' })),
  // "a creature card with an even mana value", "creatures with even mana values" (CR 202.3; zero is even).
  map(alt(seq(lit('with an'), word('even', 'odd'), lit('mana value')), seq(word('with'), word('even', 'odd'), lit('mana values'))), ([, is]): Part => ({ manaValueIs: is as 'odd' | 'even' })),
  // "with greater power than its own", "with higher toughness than it": the same stat of both.
  map(seq(word('with'), more, stat, word('than'), other), ([, cmp, s, , of]): Part => ({ powerVs: versus(s, cmp, of, s) })),
  map(seq(word('with'), more, lit('mana value than that creature')), ([, cmp]): Part => ({ manaValueVs: { cmp, n: { stat: 'manaValue', of: { t: 'it' } } } })),
);

/** "That were put there from the battlefield this turn", "... from anywhere this turn" after the graveyard they lie in (CR 400.7). */
export const putThere: P<Part> = map(seq(lit('that (was|were) put there'), opt(alt<P<NonNullable<ObjectFilter['diedThisTurn']>>[]>(
  map(lit('from the battlefield'), () => true as const), map(lit('from anywhere other than the battlefield'), () => 'elsewhere' as const),
  map(lit('from (your|their|a) library'), () => 'library' as const), map(lit('from libraries'), () => 'library' as const), map(lit('from anywhere'), () => 'anywhere' as const),
)), lit('this turn')), ([, from]): Part => ({ diedThisTurn: from ?? 'anywhere' }));
