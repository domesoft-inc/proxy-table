// Costs: "{2}{R}, {T}, Sacrifice a creature:" (CR 118, 602.1, 107.5-107.6).
//
// costPart reads one comma-separated part; compile.ts keeps a part it cannot read as an
// 'unread' cost part, so the rest of the cost still counts.
import { parseManaCost } from '@proxytable/shared';
import type { CostSymbol } from '@proxytable/shared';
import type { ObjectFilter, CostIR, CostPart, Quantity } from '../../ir.js';
import type { P } from './kit.js';
import { alt, lit, many, map, number, opt, punct, seq, tok, word } from './kit.js';
import { anotherOr, filterPhrase, sortFilter } from './filter.js';
import { amount, count, equalTo, energySymbol } from './quantity.js';

/** One braced mana symbol, through the shared reader (CR 107.4). */
export const manaSymbol: P<CostSymbol> = tok((tk) => {
  if (tk.k !== 'sym' || tk.s === 'T' || tk.s === 'Q') return null;
  const parsed = parseManaCost('{' + tk.s + '}');
  return parsed && parsed.length === 1 ? parsed[0] : parsed && parsed.length === 0 ? { kind: 'generic', n: 0 } : null;
});

/** A run of mana symbols, "{2}{R}{R}"; {0} reads as an empty cost. */
export const manaRun: P<CostSymbol[]> = map(many(manaSymbol, undefined, 1), (s) => s.filter((x) => !(x.kind === 'generic' && x.n === 0)));

/** An amount of energy (CR 107.14): "{E}{E}", "six {E}", "X {E}". */
export const energyRun: P<Quantity> = alt<P<Quantity>[]>(
  map(seq(amount, energySymbol), ([n]) => n),
  map(many(energySymbol, undefined, 1), (all): Quantity => all.length),
);

type Piece = { mana: CostSymbol[]; waterbend?: true } | { tap: true } | { untap: true } | { part: CostPart; also?: CostPart; more?: CostPart[] };

const counterKind: P<string> = tok((tk) => (tk.k === 'pt' ? tk.p + '/' + tk.t : tk.k === 'word' && !['counter', 'counters'].includes(tk.w) ? tk.w : null));

/** A description without where the cards are and whose: the cost says that itself. */
const withoutPlace = ({ zone: _zone, controller: _controller, ...f }: ObjectFilter): ObjectFilter => f;

type GivenPart = CostPart;
const sacrificed = (filter: ObjectFilter, n: Quantity = 1): GivenPart => ({ k: 'sacrifice', what: { t: 'choose', filter }, n });
/** One thing sacrificed among others: "~", "a Swamp", "another green creature", "thirteen Blood tokens". */
const oneGiven: P<{ self: true } | { f: ObjectFilter; n: Quantity }> = alt<P<{ self: true } | { f: ObjectFilter; n: Quantity }>[]>(
  map(lit('~'), () => ({ self: true as const })),
  map(seq(word('another'), filterPhrase), ([, f]) => (f.plural ? null : { f: sortFilter({ ...f.f, other: true }), n: 1 })),
  map(seq(count, opt(word('other')), filterPhrase), ([n, other, f]) => ({ f: other === undefined ? f.f : sortFilter({ ...f.f, other: true }), n })),
);
/** "An artifact or another creature", "another creature or a Blood token", "another creature or token": one thing, of either kind. */
const eitherGiven: P<ObjectFilter> = alt<P<ObjectFilter>[]>(
  map(seq(word('another'), word('creature', 'artifact', 'enchantment', 'land'), lit('or token')), ([, w]) => ({ anyOf: [{ types: [w as 'creature' | 'artifact' | 'enchantment' | 'land'] }, { token: true }], other: true })),
  map(seq(alt(word('a', 'an'), word('another')), filterPhrase, word('or'), alt(word('a', 'an'), word('another')), filterPhrase), ([a, x, , b, y]) => (x.plural || y.plural ? null
    : { anyOf: [a === 'another' ? sortFilter({ ...x.f, other: true }) : x.f, b === 'another' ? sortFilter({ ...y.f, other: true }) : y.f] })),
);
const kindWord = map(word('artifact', 'creature', 'enchantment', 'land', 'planeswalker'), (w) => w as 'artifact' | 'creature' | 'enchantment' | 'land' | 'planeswalker');
const colorWord = map(word('white', 'blue', 'black', 'red', 'green'), (w) => ({ white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' } as const)[w as 'white']);
const HALF_LIFE: Quantity = { half: { lifeOf: 'you' }, up: true };

/** One part of a cost. */
export const costPart: P<Piece> = alt<P<Piece>[]>(
  map(lit('{T}'), () => ({ tap: true as const })),
  map(lit('{Q}'), () => ({ untap: true as const })),
  map(manaRun, (mana) => ({ mana })),
  // "Waterbend {3}" (CR 701.67): mana that tapped artifacts and creatures may pay.
  map(seq(word('waterbend'), manaRun), ([, mana]) => ({ mana, waterbend: true as const })),
  // "Remove three quest counters from ~ and sacrifice it": "it" is the card itself only after its own name.
  map(seq(word('remove'), count, counterKind, word('counter', 'counters'), lit('from ~ and sacrifice it')), ([, n, kind]) =>
    ({ part: { k: 'removeCounters' as const, kind, n }, also: { k: 'sacrifice' as const, what: { t: 'self' as const }, n: 1 } })),
  // "Sacrifice a red creature, a green creature, and a white creature": three permanents, one of each, ~ perhaps among them (CR 118.3).
  map(seq(word('sacrifice'), oneGiven, punct(','), oneGiven, punct(','), word('and'), oneGiven), ([, a, , b, , , c]) => {
    const all = [a, b, c];
    if (all.filter((x) => 'self' in x).length > 1 || all.some((x) => 'f' in x && x.n !== 1)) return null;
    const [first, ...rest] = all.map((x): GivenPart => ('self' in x ? { k: 'sacrifice', what: { t: 'self' }, n: 1 } : sacrificed(all.some((y) => 'self' in y) ? sortFilter({ ...x.f, other: true }) : x.f)));
    return { part: first as GivenPart, more: rest };
  }),
  // "Sacrifice an artifact, creature, or land", "a black or artifact creature": one thing, of any of the kinds.
  map(seq(word('sacrifice'), word('a', 'an'), kindWord, punct(','), kindWord, punct(','), word('or'), kindWord), ([, , a, , b, , , c]) => ({ part: sacrificed({ types: [a, b, c] }) })),
  map(seq(word('sacrifice'), word('a', 'an'), colorWord, lit('or artifact creature')), ([, , color]) => ({ part: sacrificed({ anyOf: [{ types: ['creature'], colors: [color] }, { allTypes: ['artifact', 'creature'] }] }) })),
  map(lit('unattach ~'), () => ({ part: { k: 'unattach' as const, n: 1 } })),
  // "Discard three cards with different names", "sacrifice three artifact tokens with different names", "discard two nonland cards with the same name" (CR 201.2b), "reveal two cards from your hand that share a color".
  map(seq(word('discard', 'sacrifice'), number, filterPhrase, alt(map(lit('with different names'), () => 'names' as const), map(lit('with the same name'), () => 'name' as const))), ([verb, n, f, alike]) =>
    (n < 2 || !f.plural || (verb === 'discard' ? f.f.zone !== undefined && f.f.zone !== 'hand' : f.f.zone !== undefined) || (f.f.controller !== undefined && f.f.controller !== 'you') ? null
      : { part: { k: verb as 'discard' | 'sacrifice', what: { t: 'choose' as const, filter: verb === 'discard' ? sortFilter({ ...f.f, zone: 'hand' as const }) : f.f }, n, alike } })),
  // "Tap two untapped creatures you control that share a creature type" (CR 205.3m).
  map(seq(word('tap'), number, word('untapped'), filterPhrase, lit('that share a creature type')), ([, n, , f]) => (n < 2 || !f.plural || f.f.controller !== 'you' || f.f.zone !== undefined ? null
    : { part: { k: 'tapOther' as const, what: { t: 'choose' as const, filter: f.f }, n, alike: 'creatureType' as const } })),
  map(seq(word('reveal'), number, filterPhrase, lit('that share a color')), ([, n, f]) => (n < 2 || f.f.zone !== 'hand' ? null : { part: { k: 'reveal' as const, what: { t: 'choose' as const, filter: withoutPlace(f.f) }, n, alike: 'color' as const } })),
  // "Remove twelve time counters from ~ and exile it".
  map(seq(word('remove'), count, counterKind, lit('counters from ~ and exile it')), ([, n, kind]) => ({ part: { k: 'removeCounters' as const, kind, n }, also: { k: 'exile' as const, what: { t: 'self' as const }, n: 1 } })),
  map(seq(word('sacrifice'), oneGiven, word('and'), oneGiven), ([, a, , b]) => {
    if ('self' in a && 'self' in b) return null;
    // One permanent pays once (CR 118.3): beside ~ itself, the other is another.
    const beside = 'self' in a || 'self' in b;
    const part = (x: typeof a): GivenPart => ('self' in x ? { k: 'sacrifice', what: { t: 'self' }, n: 1 } : sacrificed(beside ? sortFilter({ ...x.f, other: true }) : x.f, x.n));
    return { part: part(a), also: part(b) };
  }),
  map(seq(word('sacrifice'), eitherGiven), ([, f]) => ({ part: sacrificed(f) })),
  // "Sacrifice ~ and any number of creatures you control": ~ itself is none of those (CR 118.3).
  map(seq(lit('sacrifice ~ and any number of'), opt(word('other')), filterPhrase), ([, , f]) => {
    const { zone, controller, ...of } = f.f;
    return !f.plural || (zone !== undefined && zone !== 'battlefield') || (controller !== undefined && controller !== 'you') ? null
      : { part: { k: 'sacrifice' as const, what: { t: 'self' as const }, n: 1 }, also: { k: 'sacrifice' as const, what: { t: 'choose' as const, filter: sortFilter({ ...of, other: true }) }, n: { x: true as const } } };
  }),
  map(lit('sacrifice ~'), () => ({ part: { k: 'sacrifice' as const, what: { t: 'self' as const }, n: 1 } })),
  // "Sacrifice a Swamp and a Forest": two permanents, one of each (CR 118.3: one permanent pays for one of them only).
  map(seq(word('sacrifice'), word('a', 'an'), filterPhrase, word('and'), word('a', 'an'), filterPhrase), ([, , a, , , b]) => (a.plural || b.plural ? null : {
    part: { k: 'sacrifice' as const, what: { t: 'choose' as const, filter: a.f }, n: 1 }, also: { k: 'sacrifice' as const, what: { t: 'choose' as const, filter: b.f }, n: 1 },
  })),
  // What bargain takes (CR 702.166a): a token is not a card type, so the three are said together.
  map(seq(lit('sacrifice an artifact'), punct(','), lit('enchantment'), punct(','), lit('or token')), () => ({ part: { k: 'sacrifice' as const, what: { t: 'choose' as const, filter: { anyOf: [{ types: ['artifact' as const] }, { types: ['enchantment' as const] }, { token: true as const }] } }, n: 1 } })),
  // "Sacrifice half the lands you control, rounded up".
  map(seq(lit('sacrifice half the'), filterPhrase, punct(','), word('rounded'), word('up', 'down')), ([, f, , , way]) => {
    const { controller, zone, ...of } = f.f;
    return !f.plural || controller !== 'you' || (zone !== undefined && zone !== 'battlefield') || Object.keys(of).some((k) => k !== 'types') ? null
      : { part: { k: 'sacrifice' as const, what: { t: 'choose' as const, filter: of }, n: { half: { count: f.f }, ...(way === 'up' ? { up: true as const } : {}) } } };
  }),
  map(seq(word('sacrifice'), count, filterPhrase), ([, n, f]) => ({ part: { k: 'sacrifice' as const, what: { t: 'choose' as const, filter: f.f }, n } })),
  map(seq(word('sacrifice'), anotherOr), ([, filter]) => ({ part: { k: 'sacrifice' as const, what: { t: 'choose' as const, filter }, n: 1 } })),
  map(seq(word('sacrifice'), word('another'), filterPhrase),
    ([, , f]) => ({ part: { k: 'sacrifice' as const, what: { t: 'choose' as const, filter: sortFilter({ ...f.f, other: true }) }, n: 1 } })),
  // "Exile two creature cards from a single graveyard": anybody's, all of them out of one (CR 404.2).
  map(seq(word('exile'), number, filterPhrase, lit('from a single graveyard')), ([, n, f]) => (n < 2 || !f.plural || f.f.zone !== undefined || f.f.controller !== undefined ? null
    : { part: { k: 'exile' as const, what: { t: 'choose' as const, filter: sortFilter({ ...f.f, zone: 'graveyard' as const }) }, n, alike: 'yard' as const } })),
  // "Tap any number of untapped creatures you control other than ~ with total power 10 or greater": no crewing (CR 702.122).
  map(seq(lit('tap any number of untapped creatures you control other than ~ with total power'), number, lit('or greater')), ([, n]) => ({ part: { k: 'tapOther' as const, what: { t: 'choose' as const, filter: { types: ['creature' as const], other: true as const, tapped: false } }, n: 0, totalPower: n, team: true as const } })),
  // "Discard your hand": also with no card in it.
  map(lit('discard your hand'), () => ({ part: { k: 'discard' as const, what: { t: 'choose' as const, filter: { zone: 'hand' as const } }, n: 0, all: true as const } })),
  // What teamwork takes (CR 702.194a).
  map(seq(lit('tap any number of creatures you control with total power'), number, lit('or more')), ([, n]) => ({ part: { k: 'tapOther' as const, what: { t: 'choose' as const, filter: { types: ['creature' as const], tapped: false } }, n: 0, totalPower: n, team: true as const } })),
  // "Collect evidence 4" (CR 701.59a).
  map(seq(lit('collect evidence'), number), ([, n]) => ({ part: { k: 'exile' as const, what: { t: 'choose' as const, filter: { zone: 'graveyard' as const } }, n: 0, totalMana: n } })),
  map(seq(lit('exile the top'), opt(count), word('card', 'cards'), lit('of your library')), ([, n]) => ({ part: { k: 'mill' as const, n: n ?? 1, exile: true as const } })),
  map(seq(lit('exile the top'), filterPhrase, lit('of your graveyard')), ([, f]) => (f.plural || f.f.zone !== undefined || f.f.controller !== undefined ? null
    : { part: { k: 'exile' as const, what: { t: 'choose' as const, filter: sortFilter({ ...f.f, zone: 'graveyard' as const }) }, n: 1, top: true as const } })),
  // "The top three black cards of your graveyard": the topmost that fit.
  map(seq(lit('exile the top'), number, filterPhrase, lit('of your graveyard')), ([, n, f]) => (!f.plural || n < 2 || f.f.zone !== undefined || f.f.controller !== undefined ? null
    : { part: { k: 'exile' as const, what: { t: 'choose' as const, filter: sortFilter({ ...f.f, zone: 'graveyard' as const }) }, n, top: true as const } })),
  map(lit('reveal your hand'), () => ({ part: { k: 'reveal' as const, what: { t: 'choose' as const, filter: { zone: 'hand' as const } }, n: 0, all: true as const } })),
  // "Exile two cards from your graveyard and ~".
  map(seq(word('exile'), count, filterPhrase, lit('and ~')), ([, n, f]) => (f.f.zone !== 'graveyard' ? null
    : { part: { k: 'exile' as const, what: { t: 'choose' as const, filter: f.f }, n }, also: { k: 'exile' as const, what: { t: 'self' as const }, n: 1 } })),
  map(seq(lit('exile another'), filterPhrase), ([, f]) => (f.plural ? null : { part: { k: 'exile' as const, what: { t: 'choose' as const, filter: sortFilter({ ...f.f, other: true }) }, n: 1 } })),
  // "Sacrifice any number of creatures", "tap any number of untapped creatures you control": as many as are announced (CR 107.3a, 601.2b).
  map(seq(word('sacrifice', 'tap'), alt(map(lit('any number of'), () => false), map(lit('one or more'), () => true)), filterPhrase), ([verb, some, f]) => {
    const { zone, controller, ...of } = f.f;
    if (!f.plural || (zone !== undefined && zone !== 'battlefield') || (verb === 'tap' ? controller !== 'you' || of.tapped !== false : controller !== undefined && controller !== 'you')) return null;
    return { part: { k: verb === 'tap' ? 'tapOther' as const : 'sacrifice' as const, what: { t: 'choose' as const, filter: of }, n: { x: true as const }, ...(some ? { some: true as const } : {}) } };
  }),
  // "Sacrifice all creatures you control": nothing to choose, and payable with none (CR 118.5).
  map(seq(lit('sacrifice all'), filterPhrase), ([, f]) => {
    const { zone, controller, ...of } = f.f;
    return !f.plural || controller !== 'you' || (zone !== undefined && zone !== 'battlefield') ? null : { part: { k: 'sacrifice' as const, what: { t: 'choose' as const, filter: of }, n: { count: f.f } } };
  }),
  map(seq(word('exile'), alt(map(lit('one or more'), () => true), map(lit('any number of'), () => false)), filterPhrase), ([, some, f]) => (!f.plural || f.f.zone !== 'graveyard' ? null
    : { part: { k: 'exile' as const, what: { t: 'choose' as const, filter: f.f }, n: { x: true as const }, ...(some ? { some: true as const } : {}) } })),
  map(lit("put a card an opponent owns from exile into that player's graveyard"), () => ({ part: { k: 'toGraveyard' as const, what: { t: 'choose' as const, filter: { zone: 'exile' as const } }, n: 1, opponents: true as const } })),
  map(seq(lit('put'), number, lit("cards your opponents own from exile into their owners' graveyards")), ([, n]) => ({ part: { k: 'toGraveyard' as const, what: { t: 'choose' as const, filter: { zone: 'exile' as const } }, n, opponents: true as const } })),
  map(lit("put ~ on the bottom of its owner's library"), () => ({ part: { k: 'toLibrary' as const, what: { t: 'self' as const }, n: 1, bottom: true as const } })),
  map(lit('put ~ from your graveyard on the bottom of your library'), () => ({ part: { k: 'toLibrary' as const, what: { t: 'self' as const }, n: 1, from: 'graveyard' as const, bottom: true as const } })),
  map(seq(word('put'), count, word('card', 'cards'), lit('from your graveyard on the bottom of your library')), ([, n]) =>
    ({ part: { k: 'toLibrary' as const, what: { t: 'choose' as const, filter: { zone: 'graveyard' as const } }, n, bottom: true as const } })),
  map(seq(lit('pay half your life'), opt(punct(',')), lit('rounded up')), () => ({ part: { k: 'life' as const, n: HALF_LIFE } })),
  // "Reveal X blue cards from your hand": as many as are announced (CR 107.3a).
  map(seq(word('reveal'), count, filterPhrase), ([, n, f]) => (f.f.zone !== 'hand' || (f.f.controller !== undefined && f.f.controller !== 'you') ? null
    : { part: { k: 'reveal' as const, what: { t: 'choose' as const, filter: withoutPlace(f.f) }, n } })),
  map(lit('reveal ~ from your hand'), () => ({ part: { k: 'reveal' as const, what: { t: 'self' as const }, n: 1, from: 'hand' as const } })),
  map(seq(word('remove'), alt(map(word('all'), () => ({ all: true as const })), map(lit('one or more'), () => ({ some: true as const }))), counterKind, word('counters'), word('from'), alt(lit('~'), word('it'))),
    ([, how, kind]) => ({ part: { k: 'removeCounters' as const, kind, n: { x: true as const }, ...how } })),
  // "Discard this card": the ability of a card in hand (CR 113.6).
  map(seq(word('mill'), count, word('card', 'cards')), ([, n]) => ({ part: { k: 'mill' as const, n } })),
  map(lit('discard ~'), () => ({ part: { k: 'discard' as const, what: { t: 'self' as const }, n: 1 } })),
  // "Discard a card at random" (CR 701.9b): nobody chooses.
  map(seq(word('discard'), count, word('card', 'cards'), lit('at random')), ([, n]) => (typeof n !== 'number' && !isX(n) ? null : { part: { k: 'discard' as const, what: { t: 'choose' as const, filter: { zone: 'hand' as const } }, n, random: true as const } })),
  // "Discard another card named ~" (CR 201.2).
  map(lit('discard another card named ~'), () => ({ part: { k: 'discard' as const, what: { t: 'choose' as const, filter: { zone: 'hand' as const, namedAsSelf: true as const } }, n: 1 } })),
  map(lit('put a card from your hand on top of your library'), () => ({ part: { k: 'toLibrary' as const, what: { t: 'choose' as const, filter: { zone: 'hand' as const } }, n: 1 } })),
  // "Discard a Mountain card or a red card": one card, of either description (CR 118.3).
  map(seq(word('discard'), word('a', 'an'), filterPhrase, word('or'), word('a', 'an'), filterPhrase), ([, , a, , , b]) =>
    ([a, b].every((f) => !f.plural && (f.f.zone === undefined || f.f.zone === 'hand') && f.f.controller === undefined && f.f.owner === undefined)
      ? { part: { k: 'discard' as const, what: { t: 'choose' as const, filter: { zone: 'hand' as const, anyOf: [a, b].map(({ f: { zone: _z, ...rest } }) => rest) } }, n: 1 } } : null)),
  map(seq(word('discard'), count, filterPhrase), ([, n, f]) =>
    (f.f.zone === undefined || f.f.zone === 'hand'
      ? { part: { k: 'discard' as const, what: { t: 'choose' as const, filter: sortFilter({ ...f.f, zone: 'hand' as const }) }, n } }
      : null)),
  // "Pay 1 life for each card in your hand", as the cost is paid (CR 119.4, 602.2b).
  map(lit('pay 1 life for each card in your hand'), () => ({ part: { k: 'life' as const, n: { cards: 'hand' as const, of: 'you' as const } } })),
  // The one amount costs.ts can work out as the cost is paid (CR 903.4).
  map(seq(lit('pay life'), equalTo), ([, n]) => (typeof n === 'object' && ('commanderColors' in n || ('cards' in n && n.cards === 'hand' && n.of === 'you')) ? { part: { k: 'life' as const, n } } : null)),
  // "Pay {E}{E}", and without its verb after "you may pay", "unless you pay" (CR 107.14).
  map(seq(opt(word('pay')), energyRun), ([, n]) => (typeof n === 'number' || isX(n) ? { part: { k: 'energy' as const, n } } : null)),
  map(seq(word('pay'), amount, word('life')), ([, n]) => ({ part: { k: 'life' as const, n } })),
  map(lit("pay life equal to the number of colors in your commanders' color identity"), () => ({ part: { k: 'life' as const, n: { commanderColors: true as const } } })),
  map(seq(word('remove'), count, lit('counters from among other artifacts creatures and planeswalkers you control')),
    ([, n]) => ({ part: { k: 'removeCounters' as const, kind: '*', n, among: { types: ['artifact' as const, 'creature' as const, 'planeswalker' as const], other: true } } })),
  map(seq(word('remove'), count, counterKind, word('counter', 'counters'), word('from'), alt(lit('~'), word('it'))),
    ([, n, kind]) => ({ part: { k: 'removeCounters' as const, kind, n } })),
  // "Remove any number of storage counters from ~": as many as are announced, none among them (CR 107.3a, 601.2b).
  map(seq(lit('remove any number of'), counterKind, word('counters'), word('from'), alt(lit('~'), word('it'))),
    ([, kind]) => ({ part: { k: 'removeCounters' as const, kind, n: { x: true as const } } })),
  // "Remove a counter from ~": of whatever kind (costs.ts asks when there are several).
  map(seq(word('remove'), count, word('counter', 'counters'), word('from'), alt(lit('~'), word('it'))), ([, n]) => ({ part: { k: 'removeCounters' as const, kind: '*', n } })),
  // "Remove two +1/+1 counters from among creatures you control": only from what the payer controls (CR 118.3).
  map(seq(word('remove'), count, opt(counterKind), word('counter', 'counters'), lit('from among'), filterPhrase), ([, n, kind, , , f]) =>
    (f.plural && f.f.controller === 'you' && (f.f.zone === undefined || f.f.zone === 'battlefield') ? { part: { k: 'removeCounters' as const, kind: kind ?? '*', n, among: f.f } } : null)),
  map(seq(lit('remove one or more'), opt(counterKind), word('counters'), lit('from among'), filterPhrase), ([, kind, , , f]) =>
    (f.plural && f.f.controller === 'you' && (f.f.zone === undefined || f.f.zone === 'battlefield') ? { part: { k: 'removeCounters' as const, kind: kind ?? '*', n: { x: true as const }, among: f.f, some: true as const } } : null)),
  // "Remove a counter from a permanent you control", "Remove X counters from an artifact or creature you control": all from one.
  map(seq(word('remove'), count, opt(counterKind), word('counter', 'counters'), word('from'), alt(map(word('a', 'an'), () => false), map(word('another'), () => true)), filterPhrase), ([, n, kind, , , another, f]) =>
    (!f.plural && f.f.controller === 'you' && (f.f.zone === undefined || f.f.zone === 'battlefield') ? { part: { k: 'removeCounters' as const, kind: kind ?? '*', n, among: another ? sortFilter({ ...f.f, other: true }) : f.f, one: true as const } } : null)),
  map(seq(word('put'), count, counterKind, word('counter', 'counters'), word('on'), alt(lit('~'), word('it'))), ([, n, kind]) => ({ part: { k: 'putCounters' as const, kind, n } })),
  // "Put a -1/-1 counter on a creature you control": the payer chooses the creature (CR 601.2b).
  map(seq(word('put'), word('a', 'an'), counterKind, word('counter'), word('on'), word('a', 'an'), filterPhrase), ([, , kind, , , , f]) =>
    (f.plural || f.f.controller !== 'you' || (f.f.zone !== undefined && f.f.zone !== 'battlefield') ? null : { part: { k: 'counterOn' as const, what: { t: 'choose' as const, filter: f.f }, n: 1, counter: { kind, n: 1 } } })),
  // "Reveal a Dinosaur card from your hand" (CR 701.20), "behold a Dragon" (CR 701.4a).
  map(seq(word('reveal'), word('a', 'an'), filterPhrase), ([, , f]) =>
    (f.plural || f.f.zone !== 'hand' || (f.f.controller !== undefined && f.f.controller !== 'you') ? null : { part: { k: 'reveal' as const, what: { t: 'choose' as const, filter: withoutPlace(f.f) }, n: 1 } })),
  // A forecast ability (CR 702.57b): the card itself.
  map(lit('reveal ~ from your hand'), () => ({ part: { k: 'reveal' as const, what: { t: 'self' as const }, n: 1 } })),
  // "... and exile it": the exiled card is the permanent's own to speak of (CR 607.2a), once the spell has become one.
  map(seq(word('behold'), word('a', 'an'), filterPhrase, lit('and exile it')), ([, , f]) =>
    (f.plural || f.f.zone !== undefined || f.f.controller !== undefined ? null : { part: { k: 'exile' as const, what: { t: 'choose' as const, filter: sortFilter({ ...f.f, zone: 'hand' as const }) }, n: 1, orYours: true as const, linked: true as const } })),
  map(seq(word('behold'), word('a', 'an'), filterPhrase), ([, , f]) =>
    (f.plural || f.f.zone !== undefined || f.f.controller !== undefined ? null : { part: { k: 'reveal' as const, what: { t: 'choose' as const, filter: f.f }, n: 1, orYours: true as const } })),
  map(seq(word('behold'), number, filterPhrase), ([, n, f]) =>
    (!f.plural || n < 2 || f.f.zone !== undefined || f.f.controller !== undefined ? null : { part: { k: 'reveal' as const, what: { t: 'choose' as const, filter: f.f }, n, orYours: true as const } })),
  // "Blight 1" (CR 701.68a).
  map(seq(word('blight'), count), ([, n]) => ((typeof n === 'number' ? n < 1 : !('x' in n)) ? null : { part: { k: 'counterOn' as const, what: { t: 'choose' as const, filter: { types: ['creature' as const], controller: 'you' as const } }, n: 1, counter: { kind: '-1/-1', n: typeof n === 'number' ? n : { x: true as const } } } })),
  map(lit('exert ~'), () => ({ part: { k: 'exert' as const, n: 1 as const } })),
  map(seq(word('mill'), count, word('card', 'cards')), ([, n]) => ({ part: { k: 'mill' as const, n } })),
  map(seq(lit('exile ~ from your'), word('graveyard', 'hand')), ([, z]) => ({ part: { k: 'exile' as const, what: { t: 'self' as const }, n: 1, from: z as 'graveyard' | 'hand' } })),
  map(lit('exile ~'), () => ({ part: { k: 'exile' as const, what: { t: 'self' as const }, n: 1 } })),
  // "four other artifact creatures and/or Vehicles you control": either kind counts.
  map(seq(word('exile'), count, opt(word('other')), lit('artifact creatures'), opt(word('and')), opt(punct('/')), opt(word('or')), lit('vehicles you control')), ([, n, other]) =>
    ({ part: { k: 'exile' as const, what: { t: 'choose' as const, filter: { anyOf: [{ allTypes: ['artifact' as const, 'creature' as const] }, { subtypes: ['Vehicle'] }], controller: 'you' as const, ...(other !== undefined ? { other: true as const } : {}) } }, n } })),
  // "Exile another creature card from your graveyard": one that is not the card itself.
  map(seq(word('exile'), word('another'), filterPhrase), ([, , f]) => (f.plural || f.f.zone !== 'graveyard' ? null : { part: { k: 'exile' as const, what: { t: 'choose' as const, filter: { ...f.f, other: true as const } }, n: 1 } })),
  // The materials of craft (CR 702.167a-b), as sameWords.ts writes the keyword out: permanents and cards alike.
  map(lit('exile one or more things from among your permanents and graveyard'), () => ({ part: { k: 'exile' as const, what: { t: 'choose' as const, filter: { other: true as const } }, n: 1, orMore: true as const, orYard: true as const } })),
  map(lit('exile two things that share a card type from among your permanents and graveyard'), () => ({ part: { k: 'exile' as const, what: { t: 'choose' as const, filter: { other: true as const } }, n: 2, orYard: true as const, alike: 'cardType' as const } })),
  map(seq(word('exile'), alt(map(seq(number, lit('or more')), ([n]) => ({ n, orMore: true as const })), map(count, (n) => ({ n }))), filterPhrase, lit('from among your permanents and graveyard')), ([, n, f]) =>
    (f.f.zone !== undefined || f.f.controller !== undefined || typeof n.n !== 'number' ? null : { part: { k: 'exile' as const, what: { t: 'choose' as const, filter: sortFilter({ ...f.f, other: true }) }, ...n, orYard: true as const } })),
  // "four or more red instant and/or sorcery cards from your graveyard".
  map(seq(word('exile'), number, lit('or more'), filterPhrase), ([, n, , f]) =>
    (n < 1 || !f.plural || f.f.zone !== 'graveyard' || f.f.controller !== 'you' ? null : { part: { k: 'exile' as const, what: { t: 'choose' as const, filter: f.f }, n, orMore: true as const } })),
  map(seq(word('exile'), count, filterPhrase), ([, n, f]) => ({ part: { k: 'exile' as const, what: { t: 'choose' as const, filter: f.f }, n } })),
  // "Put a creature card exiled with ~ into its owner's graveyard" (CR 607.2a).
  map(seq(word('put'), count, filterPhrase, lit("into its owner's graveyard")), ([, n, f]) => (n !== 1 || f.plural || f.f.linkedTo !== 'exiled' ? null : { part: { k: 'toGraveyard' as const, what: { t: 'choose' as const, filter: f.f }, n } })),
  map(lit("return ~ to its owner's hand"), () => ({ part: { k: 'returnToHand' as const, what: { t: 'self' as const }, n: 1 } })),
  map(seq(word('return'), count, filterPhrase, alt(lit("to its owner's hand"), lit("to their owner's hand"))),
    ([, n, f]) => ({ part: { k: 'returnToHand' as const, what: { t: 'choose' as const, filter: f.f }, n } })),
  map(seq(word('untap'), count, filterPhrase), ([, n, f]) =>
    ({ part: { k: 'untapOther' as const, what: { t: 'choose' as const, filter: f.f }, n } })),
  map(seq(word('return'), word('another'), filterPhrase, lit("to its owner's hand")),
    ([, , f]) => (f.plural ? null : { part: { k: 'returnToHand' as const, what: { t: 'choose' as const, filter: sortFilter({ ...f.f, other: true }) }, n: 1 } })),
  // "Tap another untapped Rogue you control" (CR 602.1a): not the source.
  map(seq(lit('tap another'), filterPhrase), ([, f]) =>
    (f.plural || f.f.controller !== 'you' ? null : { part: { k: 'tapOther' as const, what: { t: 'choose' as const, filter: sortFilter({ ...f.f, other: true, tapped: false }) }, n: 1 } })),
  // "Tap enchanted creature", "sacrifice enchanted creature" (CR 303.4).
  map(seq(word('tap', 'sacrifice'), lit('enchanted'), word('creature', 'land', 'permanent', 'artifact')), ([how]) => ({ part: { k: how === 'tap' ? 'tapOther' as const : 'sacrifice' as const, what: { t: 'host' as const }, n: 1 } })),
  map(seq(word('tap'), count, filterPhrase), ([, n, f]) =>
    ({ part: { k: 'tapOther' as const, what: { t: 'choose' as const, filter: sortFilter({ ...f.f, tapped: false }) }, n } })),
);

/** Pieces in the IR's field order, so equal costs are equal JSON. */
export function buildCost(pieces: readonly Piece[]): CostIR {
  const mana: CostSymbol[] = [];
  let tap = false;
  let untap = false;
  const parts: CostPart[] = [];
  let sawMana = false;
  const waterbend: CostSymbol[] = [];
  for (const p of pieces) {
    if ('mana' in p) { mana.push(...p.mana); sawMana = true; if ('waterbend' in p) waterbend.push(...p.mana); }
    else if ('tap' in p) tap = true;
    else if ('untap' in p) untap = true;
    else parts.push(p.part, ...(p.also ? [p.also] : []), ...(p.more ?? []));
  }
  const out: CostIR = { parts };
  const ordered: CostIR = { ...(sawMana ? { mana } : {}), ...(tap ? { tap: true as const } : {}), ...(untap ? { untap: true as const } : {}),
    // What {T} taps is tapped once: it is none of the others (CR 118.3).
    parts: tap ? out.parts.map((part) => (part.k === 'tapOther' && part.what.t === 'choose' && !part.what.filter.other ? { ...part, besides: true as const } : part)) : out.parts };
  if (waterbend.length > 0) ordered.waterbend = waterbend;
  return ordered;
}

/** A whole cost read in one go (used by templates and keyword parameters, "Ward {2}"). */
export const cost: P<CostIR> = map(many(costPart, alt(seq(punct(','), opt(word('and'))), word('and')), 1), (pieces) => {
  const built = buildCost(pieces);
  // How many are at least one, or all there are, is known only of an ability's own cost (compile.ts readActivated).
  return built.parts.some((p) => ('some' in p && p.some) || ('all' in p && p.all && p.k === 'removeCounters')) ? null : built;
});

/** The unit amount for "{X}" in costs (CR 107.3). */
export const isX = (q: Quantity): boolean => typeof q === 'object' && 'x' in q;
