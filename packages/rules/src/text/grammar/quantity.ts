// Quantities: "two", "X", "a", "that many", "for each creature you control", "equal to ~'s power"
// (CR 107.1, 107.3, 608.2h).
import { countAmount, countEach } from './countsMore.js';
import { thatRef, thatRefs } from './referents.js';
import type { ObjectFilter, Quantity, Ref } from '../../ir.js';
import type { P } from './kit.js';
import { ahead, alt, end, lazy, lit, longest, map, mapAt, number, opt, punct, seq, tok, word, not } from './kit.js';
import { LATER } from './filterMore.js';
import { filterPhrase, sortFilter } from './filter.js';
import { colorWord } from './vocab.js';
import { forEachCounter } from './counterWords.js';
import { amountThisWay, forEachThisWay } from './thisWay.js';
import { amountSpent, forEachSpent } from './spent.js';
import { exiledStat } from './namedTokens.js';
import { asCastAmount } from './castRecord.js';
import { castAmount, forEachCast, forEachTurned, greatestCast, turnedAmount } from './turnObjects.js';
import { forEachTurnFact, turnFactAmount, wereDealt, wereDealtBy } from './turnFacts.js';
import { chanceAmount, forEachFlip } from './chanceWords.js';
import { saidOfPlayer } from './otherPlayers.js';
import { target } from './target.js';
import { forVotesReceived } from './secretly.js';
import { forEachVote, votesAmount } from './voting.js';

/** A kind of thing that is devoured: one type or one subtype. */
export const devourable = (f: ObjectFilter): boolean => (Object.keys(f).length === 1 && ((f.types?.length === 1) !== (f.subtypes?.length === 1)));

/** "opponents who control more creatures than you", "opponent who has more cards in hand than you": the players a condition holds for, counted. */
const playersWho: P<Quantity> = map(
  seq(opt(seq(opt(word('of')), word('your'))), word('opponent', 'opponents', 'player', 'players'), alt(map(seq(word('who', 'that'), lazy(() => wereDealt)), ([, c]) => c), map(seq(word('who'), alt(lazy(() => wereDealtBy), lazy(() => saidOfPlayer))), ([, c]) => c))),
  ([, w, cond]) => ({ playersWho: cond, among: w.startsWith('opponent') ? 'opponents' as const : 'all' as const }),
);

/** "Twice", "three times" an amount. */
const timesWord: P<number> = alt(map(word('twice'), () => 2), map(seq(number, word('times')), ([n]) => (n > 1 ? n : null)));

/** A plain amount: a number, a number word, or X. */
export const amount: P<Quantity> = alt<P<Quantity>[]>(
  map(lit('two to the power of x'), () => ({ twoToX: true as const })),
  map(seq(timesWord, word('x')), ([times]) => ({ times, of: { x: true as const } })),
  number,
  // "~ deals X plus 2 damage", "X minus one tokens" (CR 107.1b).
  map(seq(word('x'), word('plus', 'minus'), number), ([, sign, n]): Quantity => ({ minus: [{ x: true }, sign === 'plus' ? 0 - n : n] })),
  map(word('x'), () => ({ x: true as const })),
  // "That many cards from the top of your library", as sameWords.ts says it: "the top that many cards".
  (t, i, c) => { const before = t[i - 1]; return before?.k === 'word' && before.w === 'top' ? thatMany(t, i, c) : null; },
  // "you gain half X life ... Round down each time" (CR 107.1a): only where the text says how it is rounded.
  (t, i, c) => { const way = c.round; return way === undefined ? null : map(lit('half x'), (): Quantity => ({ half: { x: true }, ...(way === 'up' ? { up: true as const } : {}) }))(t, i, c); },
);

/** How many objects a determiner names: "a", "an", "one", "two", "X". */
export const count: P<Quantity> = alt<P<Quantity>[]>(map(word('a', 'an'), () => 1), amount);

/** "Cards named ~ in all graveyards": the ones with the name printed on this card (CR 201.5); the card itself, on the stack, is not there. */
const namedCards: P<ObjectFilter> = map(seq(word('card', 'cards'), lit('named ~ in'), alt(map(lit('your graveyard'), () => true), map(alt(lit('all graveyards'), lit('each graveyard')), () => false))), ([, , mine]) =>
  sortFilter({ namedAsSelf: true, zone: 'graveyard', ...(mine ? { controller: 'you' as const } : {}) }));

/** A plain count of cards or permanents, for what is counted as the spell is cast (castRecord.ts). */
export const countedNow: P<Quantity> = map(seq(lit('the number of'), alt(namedCards, map(filterPhrase, (f) => (f.plural ? f.f : null)))), ([, f]) => ({ count: f }));

/** The energy symbol (CR 107.14). */
export const energySymbol: P<true> = tok((tk) => (tk.k === 'sym' && tk.s === 'E' ? true : null));

/** Whose stat: "~'s", "its", "that creature's". */
const statOwner: P<Ref> = alt<P<Ref>[]>(
  map(lit("~ 's"), () => ({ t: 'self' as const })),
  map(word('its'), () => ({ t: 'it' as const })),
  // A card that calls itself "he" or "she".
  map(word('his', 'her'), () => ({ t: 'self' as const })),
  thatRefs('creature', 'spell', 'card', 'permanent', 'land', 'artifact', 'enchantment', 'token'),
  map(lit("enchanted creature's"), () => ({ t: 'enchanted' as const })),
  map(lit("equipped creature's"), () => ({ t: 'equipped' as const })),
  map(lit("the (creature's|spell's)"), () => ({ t: 'it' as const })),
  // What was sacrificed, as it last was (CR 608.2h); compile.ts settles whether that was a cost or the instruction before.
  map(lit("the sacrificed (creature's|artifact's|permanent's|land's|enchantment's|token's)"), () => ({ t: 'bound' as const, name: SACRIFICED })),
  // What the instruction before tapped.
  map(lit("the tapped (creature's|permanent's|artifact's|land's)"), () => ({ t: 'bound' as const, name: TAPPED })),
);
/** The same thing named after "of": "the mana value of that card", "the power of the sacrificed creature". */
/** The cards in the hand of a player who is a target of their own, met at this place in the text. */
const theirHand = (players: 'opponent' | 'any', i: number): Quantity =>
  ({ count: { zone: 'hand' }, of: { t: 'target', i: -i, req: { what: 'player', players, min: 1, max: 1, text: 'target ' + (players === 'any' ? 'player' : 'opponent') } } });

const statOf: P<Ref> = alt<P<Ref>[]>(
  map(lit('~'), () => ({ t: 'self' as const })),
  thatRef('creature', 'spell', 'card', 'permanent', 'land', 'artifact', 'token'),
  map(lit('the sacrificed (creature|artifact|permanent|land|enchantment|token)'), () => ({ t: 'bound' as const, name: SACRIFICED })),
  map(lit('the (creature|permanent|artifact|land) tapped this way'), () => ({ t: 'bound' as const, name: TAPPED })),
);
/** Placeholder binding names the reader settles before an ability leaves compile.ts (settleMore.ts). */
export const SACRIFICED = 'sacrificed';
export const DIFFERENCE = 'difference';
export const TAPPED = 'tapped';
/** The other permanent tapped to pay for the ability (effects/context.ts of the same name). */
export const TAPPED_FOR_COST = 'tappedForCost';

const stat: P<'power' | 'toughness' | 'manaValue'> = alt(
  map(word('power'), () => 'power' as const),
  map(word('toughness'), () => 'toughness' as const),
  map(lit('mana value'), () => 'manaValue' as const),
);

const counterKind: P<string> = tok((tk) => (tk.k === 'pt' ? tk.p + '/' + tk.t : tk.k === 'word' && !['counter', 'counters', 'a', 'an', 'cards', 'card'].includes(tk.w) && tk.n === undefined ? tk.w : null));
const counterHolder: P<Ref> = alt<P<Ref>[]>(
  map(lit('~'), () => ({ t: 'self' as const })),
  map(word('it'), () => ({ t: 'it' as const })),
  thatRef('creature', 'permanent'),
);

/** "basic land types among lands you control", "different mana values among cards in your graveyard" (kinds.ts). */
const amongKinds: P<Quantity> = map(seq(opt(word('different')), alt(map(lit('basic land (type|types)'), () => 'basicLandType' as const), map(lit('mana (cost|costs)'), () => 'manaCost' as const), map(lit('mana (value|values)'), () => 'manaValue' as const), map(word('power', 'powers'), () => 'power' as const), map(lit('creature (type|types)'), () => 'creatureType' as const), map(lit('planeswalker types'), () => 'planeswalkerType' as const), map(lit('card types'), () => 'cardType' as const), map(lit('color pairs'), () => 'colorPair' as const)), word('among'), filterPhrase), ([said, kind, , f]) =>
  (f.plural && (kind !== 'planeswalkerType' || ((f.f.zone ?? 'battlefield') === 'battlefield' && (f.f.types ?? []).join() === 'planeswalker')) && (kind !== 'creatureType' || ((f.f.zone ?? 'battlefield') === 'battlefield' && (f.f.types ?? []).includes('creature'))) && (kind !== 'cardType' || (f.f.zone ?? 'battlefield') === 'battlefield') && (kind !== 'colorPair' || JSON.stringify(f.f.colorCount) === '["=",2]') && ((kind !== 'power' && kind !== 'manaCost') || said !== undefined) && (kind !== 'basicLandType' || (f.f.zone ?? 'battlefield') === 'battlefield') ? { kindsAmong: f.f, kind } : null));

/** The binding of how often multikicker was paid (copyKeywords.ts TIMES_PAID). */
const TIMES_KICKED = 'timesPaid';
const kickedOne = alt(lit('~'), lit('this spell'), word('it'));

/** A number worked out from the game: "the number of Soldiers you control", "its power", "your life total". */
const plainQuantity: P<Quantity> = longest<P<Quantity>[]>(
  lazy(() => countAmount),   // countsMore.ts
  lazy(() => amountThisWay), lazy(() => votesAmount),
  // "the amount of mana spent to cast it" (spent.ts); "the mana value of the exiled card" (namedTokens.ts).
  lazy(() => amountSpent), lazy(() => exiledStat),
  lazy(() => turnFactAmount),
  lazy(() => turnedAmount), lazy(() => greatestCast), lazy(() => castAmount),
  map(seq(lit('the number of cards'), opt(lit('that were')), lit('put into your graveyard from your hand or library this turn')), () => ({ happened: 'buriedUnplayed' as const, who: 'you' as const })),
  lazy(() => asCastAmount),
  lazy(() => chanceAmount),
  // "the difference": between the two numbers the sentence compared (settleMore.ts says which).
  // "Where X is the amount of damage dealt.": that of the event.
  map(seq(lit('the amount of damage dealt'), ahead(alt(punct('.', ','), end))), () => ({ bound: 'amount' })),
  map(seq(alt(lit('the amount of damage'), lit('the damage')), alt(lit('~'), word('it'), lit('those creatures'), lit('those permanents')), lit('dealt to that player')), () => ({ bound: 'amount' })),
  map(seq(lit('the difference between'), lazy(() => plainQuantity), word('and'), lazy(() => plainQuantity)), ([, a, , b]) => ({ minus: [a, b] as [Quantity, Quantity], abs: true as const })),
  map(seq(lit("the number of spells you've cast"), alt(lit('this turn from anywhere other than your hand'), lit('from anywhere other than your hand this turn'))), () => ({ happened: 'spellFromElsewhere' as const, who: 'you' as const })),
  map(lit("the difference between those players' life totals"), () => ({ lifeGap: true as const })),
  map(lit('the difference between its power and toughness'), () => ({ minus: [{ stat: 'power' as const, of: { t: 'it' as const } }, { stat: 'toughness' as const, of: { t: 'it' as const } }], abs: true as const })),
  map(lit('the difference'), () => ({ bound: DIFFERENCE })),
  map(lit('the number of card types among cards in your graveyard'), () => ({ cardTypesIn: 'you' as const })),
  map(lit("the number of card types among cards in your opponents' graveyards"), () => ({ cardTypesIn: 'opponents' as const })),
  map(lit('the number of card types among cards in all graveyards'), () => ({ cardTypesIn: 'all' as const })),
  map(seq(lit('the number of'), counterKind, word('counter', 'counters'), word('on'), filterPhrase), ([, kind, , , f]) => (f.f.zone === undefined && f.f.controller !== undefined ? { countersAmong: f.f, kind } : null)),
  map(seq(lit('the number of counters'), word('it'), lit('had on it')), () => ({ countersOn: { t: 'it' as const }, kind: '*' })),
  map(seq(lit('the number of'), opt(word('different')), lit('kinds of counters among'), filterPhrase), ([, , , f]) => (f.plural && (f.f.zone ?? 'battlefield') === 'battlefield' ? { countersAmong: f.f, kind: '**' } : null)),
  map(lit("the number of opponents who voted for a choice you didn't vote for"), () => ({ players: 'votedApart' as const })),
  map(lit('the number of players being attacked'), () => ({ players: 'attacked' as const })),
  map(lit('the number of players you attacked this combat'), () => ({ players: 'attackedThisCombat' as const })),
  map(lit('the number of permanents you own that your opponents control'), () => ({ count: { owner: 'you' as const, controller: 'opponent' as const } })),
  map(seq(lit('the number of your opponents with'), number, lit('or more cards in hand')), ([, n]) => ({ playersWho: { c: 'compare' as const, a: { cards: 'hand' as const, of: 'thatPlayer' as const }, cmp: '>=' as const, b: n }, among: 'opponents' as const })),
  map(seq(lit('the number of cards in'), alt(map(lit("that player's hand minus the number of cards in your hand"), () => true), map(lit("your hand minus the number of cards in that player's hand"), () => false))), ([, theirs]) => {
    const [you, they] = [{ cards: 'hand' as const, of: 'you' as const }, { cards: 'hand' as const, of: 'thatPlayer' as const }];
    return { minus: (theirs ? [they, you] : [you, they]) as [Quantity, Quantity] };
  }),
  map(seq(lit('the number of counters on'), counterHolder), ([, on]) => ({ countersOn: on, kind: '*' })),
  // Counters of a player (CR 122.1).
  map(seq(lit('the number of'), counterKind, lit('counters you have')), ([, kind]) => ({ playerCounters: kind, of: 'you' as const })),
  map(seq(lit('the'), opt(word('total')), lit('number of'), counterKind, lit('counters among players')), ([, , , kind]) => ({ playerCounters: kind, of: 'all' as const })),
  map(lit('the greatest mana value among your commanders'), () => ({ commandersValue: 'greatest' as const })),
  map(lit('the greatest mana value of a commander you own on the battlefield or in the command zone'), () => ({ commandersValue: 'greatest' as const, here: true as const })),
  map(lit('the greatest mana value of a commander that player owns on the battlefield or in the command zone'), () => ({ commandersValue: 'greatest' as const, here: true as const, of: 'thatPlayer' as const })),
  map(lit('the mana value of a commander you own on the battlefield or in the command zone'), () => ({ commandersValue: 'greatest' as const, here: true as const, pick: true as const })),
  // "the total mana value of those cards": of what was milled, exiled or revealed just before (CR 608.2c).
  map(seq(opt(word('the')), word('total'), stat, word('of'), alt(map(alt(lit('those cards'), lit('the (milled|exiled|revealed) cards')), () => 'card' as const), map(lit('those (creatures|permanents)'), () => 'permanent' as const))), ([, , s, , noun]) => ({ totalOf: { t: 'it' as const, noun }, sum: s })),
  map(seq(lit('the number of'), filterPhrase, lit("in that player's graveyard")), ([, f]) => (f.f.controller !== undefined || (f.f.zone !== undefined && f.f.zone !== 'graveyard') ? null : { count: sortFilter({ ...f.f, zone: 'graveyard' as const }), of: { t: 'player' as const, p: 'thatPlayer' as const } })),
  map(seq(lit('the number of'), counterKind, word('counter', 'counters'), word('on'), counterHolder), ([, kind, , , on]) => ({ countersOn: on, kind })),
  map(seq(lit('the number of cards in your'), word('hand', 'graveyard', 'library')), ([, z]) => ({ cards: z as 'hand' | 'graveyard' | 'library', of: 'you' as const })),
  // Until the targets are numbered, i says which printed phrase it is (its place in the text), so that
  // the copies "where X is ..." makes of one phrase stay one target (compile.ts numberEffect).
  mapAt(seq(lit('the number of'), filterPhrase, lit('target player controls')), ([, f], i) => ({ count: f.f, of: { t: 'target' as const, i: -i, req: { what: 'player' as const, players: 'any' as const, min: 1, max: 1, text: 'target player' } } })),
  // "the number of counters among creatures target player controls" (CR 122.1).
  mapAt(seq(lit('the number of counters among'), filterPhrase, lit('target player controls')), ([, f], i) => (f.plural ? { count: f.f, counters: true as const, of: { t: 'target' as const, i: -i, req: { what: 'player' as const, players: 'any' as const, min: 1, max: 1, text: 'target player' } } } : null)),
  // "cards equal to the damage dealt to target opponent this turn" (CR 120.3).
  mapAt(lit('the damage dealt to target opponent this turn'), (_v, i) => ({ damageTaken: { t: 'target' as const, i: -i, req: { what: 'player' as const, players: 'opponent' as const, min: 1, max: 1, text: 'target opponent' } } })),
  // "the number of cards in target opponent's hand": how many, which everybody may know (CR 402.3).
  mapAt(alt(map(lit("the number of cards in target opponent's hand"), () => 'opponent' as const), map(lit("the number of cards in target player's hand"), () => 'any' as const)),
    (players, i) => theirHand(players, i)),
  map(lit("the number of cards in that player's hand"), () => ({ cards: 'hand' as const, of: 'thatPlayer' as const })),
  map(seq(opt(lit('the amount of')), opt(word('the')), lit('life that player lost this turn')), () => ({ happened: 'lifeLost' as const, who: 'thatPlayer' as const })),
  map(seq(lit('the number of'), word('equipped', 'enchanted'), filterPhrase), ([, w, f]) => (f.f.attached !== undefined || !f.plural ? null : { count: sortFilter({ ...f.f, attached: w as 'equipped' | 'enchanted' }) })),
  map(seq(lit('the number of'), namedCards), ([, f]) => ({ count: f })),
  map(seq(lit('the number of'), alt(map(word('spells'), () => 'spell' as const), map(lit('noncreature spells'), () => 'noncreatureSpell' as const)), lit('that player has cast this turn')), ([, what]) => ({ happened: what, who: 'thatPlayer' as const })),
  map(seq(lit('the number of'), filterPhrase), ([, f]) => ({ count: f.f })),
  map(seq(lit('the number of differently named'), filterPhrase), ([, f]) => (f.plural ? { count: f.f, distinct: true as const } : null)),
  map(seq(lit('the number of colors among'), filterPhrase, lit("and spells you've cast this turn")), ([, f]) => (f.plural ? { colorsAmong: f.f, cast: true as const } : null)),
  map(seq(lit('the number of colors among'), filterPhrase), ([, f]) => (f.plural ? { colorsAmong: f.f } : null)),
  map(seq(lit('the number of colors'), thatRef('spell', 'card', 'creature', 'permanent'), word('is')), ([, of]) => ({ colorsOf: of })),
  map(lit('the number of colors that (creature|permanent|card) was'), () => ({ colorsOf: { t: 'it' as const } })),
  // "the amount of mana spent to cast that spell" of a cast trigger (triggers.ts CAST_MANA; compile.ts keeps it to those).
  map(alt(lit("the number of cards you've discarded this turn"), lit('the number of cards you discarded this turn')), () => ({ happened: 'cardDiscarded' as const, who: 'you' as const })),
  // "That excess damage", of the event that says so (CR 120.10).
  map(lit('that excess damage'), (): Quantity => ({ bound: 'amount' })),
  // "The amount of life you gained", of the event of this trigger; "this turn" is another amount (settleAmount.ts keeps it to an event with one).
  map(seq(lit('the amount of life you'), word('gained', 'lost'), not(lit('this turn'))), () => ({ bound: 'amount' })),
  // "3 minus the number of cards in their hand": never less than nothing (CR 107.1b).
  map(seq(number, word('minus'), lazy(() => plainQuantity)), ([n, , q]) => ({ minus: [n, q] as [Quantity, Quantity] })),
  map(lit('your starting life total minus your life total'), () => ({ minus: [{ startingLife: 0 }, { lifeOf: 'you' as const }] as [Quantity, Quantity] })),
  map(lit('the number of players in the game'), () => ({ minus: [{ players: 'opponents' as const }, -1] as [Quantity, Quantity] })),
  map(lit('the amount of mana spent to cast that spell'), () => ({ bound: 'castMana' })),
  map(lit('the number of opponents dealt damage this way'), () => ({ bound: 'players' })),
  map(seq(lit('the number of counters among'), filterPhrase), ([, f]) => (f.plural ? { total: 'counters' as const, of: f.f } : null)),
  map(seq(lit('the greatest number of'), filterPhrase, lit('that have a creature type in common')), ([, f]) => (f.plural && (f.f.zone ?? 'battlefield') === 'battlefield' && f.f.types?.join() === 'creature' ? { mostOfOneType: f.f } : null)),
  map(seq(lit('the greatest number of'), filterPhrase), ([, f]) => {
    // "... an opponent controls": of the opponents, the one with the most of them.
    const { controller, ...what } = f.f;
    return f.plural && controller === 'opponent' && what.zone === undefined ? { mostOfOpponent: what } : null;
  }),
  map(seq(lit('the greatest number of'), filterPhrase, lit('a player controls')), ([, f]) => (f.plural && f.f.controller === undefined && f.f.zone === undefined ? { mostOfOpponent: f.f, all: true as const } : null)),
  map(seq(lit('the greatest number of'), alt(map(lit('cards an opponent (has|have) drawn'), () => 'cardDrawn' as const), map(lit('cards an opponent (has|have) discarded'), () => 'cardDiscarded' as const), map(lit('spells an opponent (has|have) cast'), () => 'spell' as const)), lit('this turn')), ([, what]) => ({ mostHappened: what })),
  map(lit('its power minus its base power'), () => ({ minus: [{ stat: 'power' as const, of: { t: 'it' as const } }, { basePowerOf: { t: 'it' as const } }] as [Quantity, Quantity] })),
  map(seq(number, word('minus'), word('x')), ([n]) => ({ minus: [n, { x: true as const }] as [Quantity, Quantity] })),
  map(seq(statOwner, stat), ([of, s]) => ({ stat: s, of })),
  map(seq(lit('the'), stat, word('of'), statOf), ([, s, , of]) => ({ stat: s, of })),
  map(seq(timesWord, lazy(() => plainQuantity)), ([times, of]) => ({ times, of })),
  map(seq(opt(word('the')), word('total', 'combined'), stat, word('of'), filterPhrase), ([, , s, , f]) => ({ total: s, of: f.f })),
  map(seq(opt(word('the')), word('greatest', 'highest'), stat, word('among'), filterPhrase), ([, , s, , f]) => ({ total: s, of: f.f, greatest: true as const })),
  map(seq(opt(word('the')), word('greatest', 'highest'), stat, word('among'), filterPhrase, word('and'), filterPhrase), ([, , s, , f, , g]) => (f.plural && g.plural ? { total: s, of: f.f, greatest: true as const, also: g.f } : null)),
  // "the power of target creature you control" (CR 608.2h).
  map(seq(word('the'), stat, word('of'), lazy(() => target)), ([, s, , of]) => (of.t === 'target' && of.req.what === 'object' && of.req.max === 1 ? { stat: s, of } : null)),
  // "the amount of {E} you have", "... paid this way" (CR 107.14; effect.ts paidEnergy says of which payment).
  map(seq(lit('the amount of'), energySymbol, lit('you have')), () => ({ playerCounters: 'energy', of: 'you' as const })),
  map(seq(lit('the amount of'), energySymbol, lit('paid this way')), () => ({ bound: 'paidEnergy' })),
  map(lit('the total amount of mana paid this way'), () => ({ bound: 'paidEnergy' })),
  map(lit("that player's life total as the turn began"), () => ({ began: 'life' as const, of: 'thatPlayer' as const })),
  map(lit('the number of untapped lands they controlled at the beginning of this turn'), () => ({ began: 'untappedLands' as const, of: 'thatPlayer' as const })),
  map(lit('your life total'), () => ({ lifeOf: 'you' as const })),
  map(lit('the total amount of noncombat damage dealt to your opponents this turn'), () => ({ happened: 'noncombatTaken' as const, who: 'opponents' as const })),
  map(lit('the life total of an opponent with the most life'), () => ({ opponentsLife: 'highest' as const })),
  map(lit('the number of cards in the hand of the opponent with the most cards in hand'), () => ({ opponentsLife: 'highest' as const, hand: true as const })),
  map(lit('your life total minus the life total of an opponent with the most life'), () => ({ minus: [{ lifeOf: 'you' as const }, { opponentsLife: 'highest' as const }] as [Quantity, Quantity] })),
  map(lit('the highest life total among your opponents'), () => ({ opponentsLife: 'highest' as const })),
  map(lit('the highest life total among all players'), () => ({ opponentsLife: 'highest' as const, all: true as const })),
  map(lit('the lowest life total among all players'), () => ({ opponentsLife: 'lowest' as const, all: true as const })),
  // Cards known to be there by everyone, whatever they are (CR 402.3, 406.3).
  // Face down cards there have no mana value (CR 406.3a, 708.2).
  map(lit('the greatest mana value among cards in exile'), () => ({ total: 'manaValue' as const, of: { zone: 'exile' as const, faceDown: false }, greatest: true as const })),
  map(lit('the number of cards your opponents own in exile'), () => ({ count: { zone: 'exile' as const, not: { owner: 'you' as const } } })),
  // CR 702.33c-e; settleMore.ts keeps it to the card with multikicker itself.
  map(seq(lit('the number of'), filterPhrase, word('it', '~'), word('devoured')), ([, f]) => (f.plural && devourable(f.f) ? { devoured: f.f } : null)),
  map(lit('the number of times ~ has mutated'), () => ({ bound: 'timesMutated' })),   // CR 702.140d
  // "the mana value of the exiled card used to craft it" (CR 702.167c), as sameWords.ts writes it.
  map(seq(word('the'), stat, lit('of the card used to craft ~')), ([, s]) => ({ stat: s, of: { t: 'linked' as const, key: 'crafted' as const } })),
  map(seq(lit('the number of times'), kickedOne, lit('was kicked')), () => ({ bound: TIMES_KICKED })),
  map(seq(word('half'), lazy(() => plainQuantity), punct(','), word('rounded'), word('down', 'up')), ([, q, , , way]) => ({ half: q, ...(way === 'up' ? { up: true as const } : {}) })),
  // What happened this turn (state.ts TurnLog).
  map(seq(lit('the number of'), playersWho), ([, q]) => q),
  // Each phrase chooses its own players (compile.ts counted).
  mapAt(alt(lit('the number of creatures controlled by any number of target opponents'), lit('for each creature controlled by any number of target opponents')), (_v, i) => ({ count: { types: ['creature' as const] }, of: { t: 'target' as const, i: -i, req: { what: 'player' as const, players: 'opponent' as const, min: 0, max: 20, text: 'any number of target opponents' } } })),
  // CR 702.179f.
  map(lit('your speed'), () => ({ yours: 'speed' as const })),
  map(lit('the number of opponents you have'), () => ({ players: 'opponents' as const })),
  map(seq(lit('your devotion to'), colorWord, opt(seq(word('and'), colorWord))), ([, c, two]) => ({ devotion: c, ...(two ? { also: two[1] } : {}) })),
  map(seq(lit('the number of'), amongKinds), ([, q]) => q),
  map(lit('the number of creatures in your party'), () => ({ party: 'you' as const })),
  map(lit('the number of opponents you attacked this turn'), () => ({ happened: 'playersAttacked' as const, who: 'you' as const })),
  map(alt(lit("the number of colors in your commanders' color identity"), lit("the number of colors in your commander's color identity")), () => ({ commanderColors: 'you' as const })),
  map(lit("the number of times it's been cast from the command zone this game"), () => ({ commanderCasts: 'it' as const })),
  map(lit("the number of times you've cast your commander from the command zone this game"), () => ({ commanderCasts: 'you' as const })),
  map(alt(lit("the number of permanents you've sacrificed this turn"), lit('the number of permanents you sacrificed this turn')), () => ({ happened: 'sacrificed' as const, who: 'you' as const })),
  map(lit('the number of tokens you created this turn'), () => ({ happened: 'tokenCreated' as const, who: 'you' as const })),
  map(lit('the number of poison counters that player has'), () => ({ poisonOf: 'thatPlayer' as const })),
  map(seq(lit('the number of opponents who have'), number, lit('or more poison counters')), ([, n]) => ({ playersPoisoned: n })),
  map(alt(lit("the number of colors in your commanders' color identity"), lit("the number of colors in your commander's color identity")), () => ({ commanderColors: true as const })),
  map(lit('the total toughness of creatures that died this turn'), () => ({ happened: 'toughnessDied' as const, who: 'anyone' as const })),
  map(lit('the number of creatures put into your graveyard from the battlefield this turn'), () => ({ happened: 'toYourYard' as const, who: 'you' as const })),
  map(lit('the number of creatures that died this turn'), () => ({ happened: 'creatureDied' as const, who: 'anyone' as const })),
  map(lit('the number of permanents put into a graveyard from the battlefield this turn'), () => ({ happened: 'permanentDied' as const, who: 'anyone' as const })),
  map(lit('the number of creatures you controlled that died this turn'), () => ({ happened: 'creatureDied' as const, who: 'you' as const })),
  map(seq(opt(lit('the amount of')), opt(word('the')), alt(lit('life you gained this turn'), lit("life you've gained this turn"))), () => ({ happened: 'lifeGained' as const, who: 'you' as const })),
  map(alt(lit('the total life lost by all players this turn'), lit('the total life all players lost this turn')), () => ({ happened: 'lifeLost' as const, who: 'anyone' as const })),
  map(seq(opt(lit('the amount of')), opt(word('the')), alt(lit('life you lost this turn'), lit("life you've lost this turn"))), () => ({ happened: 'lifeLost' as const, who: 'you' as const })),
  map(seq(lit('the number of cards looked at while'), word('scrying', 'surveilling'), lit('this way')), () => ({ bound: LOOKED_AT })),
  map(lit("the number of spells you've cast this turn"), () => ({ happened: 'spell' as const, who: 'you' as const })),
  map(alt(lit("the number of instant and sorcery spells you've cast this turn"), lit('the number of instant and sorcery spells you cast this turn')), () => ({ happened: 'instantSorcerySpell' as const, who: 'you' as const })),
  map(lit('the number of spells you cast this turn'), () => ({ happened: 'spell' as const, who: 'you' as const })),
);

const oneOrOther: P<Quantity> = map(seq(alt(number, plainQuantity), word('or'), plainQuantity, opt(punct(',')), lit('whichever is greater')), ([a, , b]): Quantity => ({ minus: [a, b], greater: true }));
/** "the number of Zombies you control or the number of Zombie cards in your graveyard, whichever is greater" (CR 107.1); looked for only where those words stand. */
const whicheverGreater: P<Quantity> = (t, i, c) => (t.some((tk, k) => k > i && tk.k === 'word' && tk.w === 'whichever') ? oneOrOther(t, i, c) : null);

/** "... plus 1", "... minus 2" after a quantity (CR 107.1). */
export const quantityPhrase: P<Quantity> = longest<P<Quantity>[]>(
  whicheverGreater,
  map(seq(plainQuantity, opt(seq(word('plus', 'minus'), number))), ([q, more]): Quantity =>
    (more === undefined ? q : { minus: [q, more[0] === 'plus' ? 0 - more[1] : more[1]] })),
  // "one plus the number of instant and sorcery spells you've cast this turn".
  map(seq(number, word('plus'), plainQuantity), ([n, , q]): Quantity => ({ minus: [q, 0 - n] })),
  map(seq(timesWord, plainQuantity), ([times, of]): Quantity => ({ times, of })),
  // "... plus the number of Zombie cards in all graveyards": a sum, as a difference with the second turned about.
  map(seq(plainQuantity, word('plus'), plainQuantity), ([a, , b]): Quantity => ({ minus: [a, { times: -1, of: b }] })),
);

/** "equal to ~'s power", "equal to the number of Soldiers you control", "equal to your life total". */
LATER.quantity = quantityPhrase;

export const equalTo: P<Quantity> = map(seq(lit('equal to'), quantityPhrase), ([, q]) => q);

/** ", where X is the number of lands you control": a letter defined after its use (CR 107.3); Y the same way. */
export const whereLetter: P<{ letter: string; q: Quantity }> = map(seq(opt(tok((tk) => (tk.k === 'punct' && tk.p === ',' ? true : null))), word('where', 'were'), word('x', 'y'), word('is', 'was'), opt(lit('equal to')), quantityPhrase), ([, , letter, , , q]) => ({ letter, q }));
export const whereX: P<Quantity> = map(whereLetter, (w) => (w.letter === 'x' ? w.q : null));

/** The binding of "whenever you scry" that holds how many cards were looked at (CR 701.22a; compile.ts keeps it to such a trigger). */
export const LOOKED_AT = 'lookedAt';
/** The binding of a cast trigger that holds the words of power of the spell. */
export const CAST_WORDS = 'castWords';

/** "for each artifact you control": a count that multiplies the amount before it. */
export const forEach: P<Quantity> = alt<P<Quantity>[]>(
  // "for each card in target opponent's hand", as "the number of cards in ..." above.
  mapAt(seq(lit('for each card in target'), word("opponent's", "player's"), word('hand')), ([, whose], i) => theirHand(whose === "opponent's" ? 'opponent' : 'any', i)),
  map(lit('for each card your opponents own in exile'), () => ({ count: { zone: 'exile' as const, not: { owner: 'you' as const } } })),
  map(lit("for each card in your opponents' hands"), () => ({ count: { zone: 'hand' as const, controller: 'opponent' as const } })),
  map(lit("for each card in defending player's hand"), () => ({ count: { zone: 'hand' as const, controller: 'defendingPlayer' as const } })),
  lazy(() => countEach),   // countsMore.ts
  map(seq(lit('for each'), energySymbol, lit('paid this way')), () => ({ bound: 'paidEnergy' })),
  lazy(() => forEachVote), lazy(() => forVotesReceived),
  // "for each differently named dungeon you've completed" (CR 309.7).
  map(lit("for each differently named dungeon you've completed"), () => ({ yours: 'dungeons' as const })),
  map(seq(lit('for each'), amongKinds), ([, q]) => q),
  // "for each creature blocking it beyond the first": one fewer, and never less than none (CR 107.1b).
  map(seq(lit('for each'), filterPhrase, lit('beyond the first')), ([, f]) => (f.plural || (f.f.zone ?? 'battlefield') !== 'battlefield' ? null : { minus: [{ count: f.f }, 1] as [Quantity, Quantity] })),
  map(lit('for each counter among players and permanents'), () => ({ allCounters: true as const })),
  map(seq(lit('for each land your opponents control that could produce {C}')), () => ({ landsMaking: 'C' as const, whose: 'opponents' as const })),
  map(seq(lit('for each graveyard with'), number, lit('or more cards in it')), ([, n]) => ({ playersWho: { c: 'compare' as const, a: { cards: 'graveyard' as const, of: 'thatPlayer' as const }, cmp: '>=' as const, b: n }, among: 'all' as const })),
  map(lit("for each card type among spells you've cast this turn"), () => ({ castTypes: 'you' as const })),
  map(lit('for each card type among cards in your graveyard'), () => ({ cardTypesIn: 'you' as const })),
  map(seq(lit('for each 1 life you'), word('gained', 'lost'), not(lit('this turn'))), () => ({ bound: 'amount' })),
  map(lit('for each spell that player has cast this turn'), () => ({ happened: 'spell' as const, who: 'thatPlayer' as const })),
  map(seq(lit('for each card fewer than'), number, lit("in that player's hand")), ([, n]) => ({ minus: [n, { cards: 'hand' as const, of: 'thatPlayer' as const }] as [Quantity, Quantity] })),
  map(lit("for each card in that player's hand"), () => ({ cards: 'hand' as const, of: 'thatPlayer' as const })),
  mapAt(alt(map(lit("for each card in target opponent's hand"), () => 'opponent' as const), map(lit("for each card in target player's hand"), () => 'any' as const)),
    (players, i) => ({ count: { zone: 'hand' as const }, of: { t: 'target' as const, i: -i, req: { what: 'player' as const, players, min: 1, max: 1, text: 'target ' + (players === 'any' ? 'player' : 'opponent') } } })),
  map(lit("for each time you've cast a commander from the command zone this game"), () => ({ commanderCasts: 'you' as const })),
  map(lit('for each creature in your party'), () => ({ party: 'you' as const })),
  // Of an event about several players at once (TriggerMore.players; compile.ts keeps it to one).
  map(seq(lit('for each opponent dealt damage'), opt(lit('this way'))), () => ({ bound: 'players' })),
  map(lit('for each opponent who drew a card this way'), () => ({ result: 'drew' as const, filter: { controller: 'opponent' as const } })),
  // "for each player being attacked" (CR 506.2).
  map(seq(lit('for each opponent you attacked'), opt(lit('this turn')), not(word('this', 'last', 'with'))), () => ({ happened: 'playersAttacked' as const, who: 'you' as const })),
  map(lit('for each (player|opponent) being attacked'), () => ({ players: 'attacked' as const })),
  map(lit('for each (player|opponent) you attacked this combat'), () => ({ players: 'attackedThisCombat' as const })),
  map(seq(lit('for each'), playersWho), ([, q]) => q),
  map(seq(lit("for each card you've drawn this turn"), not(word('this', 'last', 'with'))), () => ({ happened: 'cardDrawn' as const, who: 'you' as const })),
  lazy(() => forEachTurned),
  lazy(() => forEachCast),
  lazy(() => forEachTurnFact),
  // Of each permanent a static ability changes (static.ts): "for each time it has attacked this turn" (CR 508.1).
  map(lit('for each time (it|they) (has|have) attacked this turn'), () => ({ timesAttacked: 'each' as const })),
  map(lit("for each opponent who can't"), () => ({ opponentsWhoCouldNot: true as const })),
  map(alt(lit('for each poison counter they have'), lit('for each poison counter that player has')), () => ({ poisonOf: 'thatPlayer' as const })),
  map(seq(lit('for each creature that convoked'), word('it', '~')), () => ({ convokers: true as const })),
  map(lit('for each poison counter your opponents have'), () => ({ poisonOnOpponents: true as const })),
  map(seq(lit('for each opponent'), opt(lit('you have'))), () => ({ players: 'opponents' as const })),
  map(lit("for each time you've cast your commander from the command zone this game"), () => ({ commanderCasts: 'you' as const })),
  // "for each color among permanents you control" (CR 105.2); "for each kind of counter on it" (CR 122.1).
  map(seq(lit('for each color among'), filterPhrase), ([, f]) => (f.plural ? { colorsAmong: f.f } : null)),
  map(seq(lit('for each kind of counter on'), counterHolder), ([, on]) => ({ countersOn: on, kind: '**' })),
  // "for each creature it devoured" (CR 702.82b).
  map(seq(lit('for each'), filterPhrase, word('it', '~'), word('devoured')), ([, f]) => (!f.plural && devourable(f.f) ? { devoured: f.f } : null)),
  map(seq(lit('for each time'), kickedOne, lit('was kicked')), () => ({ bound: TIMES_KICKED })),
  map(seq(lit('for each'), counterKind, lit('counter you have')), ([, kind]) => ({ playerCounters: kind, of: 'you' as const })),
  // "for each charge counter on ~", "for each counter it had" (counterWords.ts).
  lazy(() => forEachCounter),
  map(lit('for each unspent mana you have'), () => ({ unspentMana: 'you' as const })),
  lazy(() => forEachThisWay),
  // "for each {R} spent to activate this ability" (spent.ts).
  lazy(() => forEachSpent),
  lazy(() => forEachFlip),
  // "for each of those cards that are still exiled" (settleExiled.ts keeps it to a delayed trigger after such an exile).
  map(seq(lit('for each of those cards'), alt(lit('that are still exiled'), lit('still exiled'), lit('that remain exiled'))), () => ({ stillExiled: true as const })),
  // "for each of that spell's colors" (CR 105.2).
  map(seq(lit('for each of'), statOwner, word('colors')), ([, of]) => ({ colorsOf: of })),
  // The group's Shouts: the words in the name of the mode chosen (triggers.ts castBindings; compile.ts keeps it to "whenever you cast").
  map(lit('for each word of power used to cast it'), () => ({ bound: CAST_WORDS })),
  // "for each land you control and each land card in your graveyard": both counts together (CR 107.1).
  map(seq(lit('for each'), filterPhrase, lit('and each'), filterPhrase), ([, a, , b]) => ({ minus: [{ count: a.f }, { times: -1, of: { count: b.f } }] as [Quantity, Quantity] })),
  map(lit("for each instant and sorcery spell you've cast this turn"), () => ({ happened: 'instantSorcerySpell' as const, who: 'you' as const })),
  map(seq(lit("for each spell you've cast this turn"), not(lit('other than'))), () => ({ happened: 'spell' as const, who: 'you' as const })),
  map(lit('for each creature card put into your graveyard from anywhere this turn'), () => ({ happened: 'creatureCardBuried' as const, who: 'you' as const })),
  map(seq(lit('for each card looked at while'), word('scrying', 'surveilling'), lit('this way')), () => ({ bound: LOOKED_AT })),
  map(alt(lit("for each card you've discarded this turn"), lit('for each card you discarded this turn')), () => ({ happened: 'cardDiscarded' as const, who: 'you' as const })),
  // "for each creature target player controls": i as above, until the targets are numbered.
  mapAt(seq(lit('for each'), filterPhrase, word('target'), word('player', 'opponent'), word('controls')), ([, f, , whose], i) => (f.plural || f.f.controller !== undefined || (f.f.zone !== undefined && f.f.zone !== 'battlefield') ? null
    : { count: f.f, of: { t: 'target' as const, i: -i, req: { what: 'player' as const, players: whose === 'opponent' ? 'opponent' as const : 'any' as const, min: 1, max: 1, text: 'target ' + whose } } })),
  // "for each tapped creature its controller controls": of the player whose the thing spoken of is.
  map(seq(lit('for each'), filterPhrase, lit('its controller controls')), ([, f]) => (f.f.controller !== undefined || f.f.zone !== undefined && f.f.zone !== 'battlefield' ? null : { count: f.f, of: { t: 'it' as const } })),
  // "for each Aura you controlled that was attached to it" (settleCounterMoves.ts keeps it to what the ability saw leave).
  map(seq(lit('for each'), word('aura', 'equipment'), opt(lit('you controlled')), lit('that was attached to it')), ([, w, mine]) => ({ wore: w === 'aura' ? 'Aura' : 'Equipment', ...(mine !== undefined ? { by: 'you' as const } : {}) })),
  map(seq(lit('for each'), filterPhrase, lit('attached to ~')), ([, f]) => ({ count: { ...f.f, onSource: true as const } })),
  map(seq(lit('for each'), namedCards), ([, f]) => ({ count: f })),
  map(seq(lit('for each'), filterPhrase), ([, f]) => ({ count: f.f })),
  // "For every three cards in your graveyard": one for each three of them, what is left over counts for nothing (CR 107.1a).
  map(seq(lit('for every'), number, filterPhrase), ([, parts, f]) => (!f.plural || parts < 2 ? null : { half: { count: f.f }, parts })),
  // "for each equipped creature you control", "for each enchanted permanent" (CR 301.5, 303.4): any of them, not the one the source is on.
  map(seq(lit('for each'), word('equipped', 'enchanted'), filterPhrase), ([, w, f]) => (f.f.attached !== undefined ? null : { count: sortFilter({ ...f.f, attached: w as 'equipped' | 'enchanted' }) })),
);

/** "that many", "that much": the amount the trigger or previous instruction carried. */
export const thatMany: P<Quantity> = map(seq(opt(word('twice')), alt(seq(word('that'), word('many', 'much')), lit('that number of'))), ([twice]) => (twice ? { times: 2, of: { bound: 'amount' } } : { bound: 'amount' }));

/**
 * An amount and an optional "for each" after it: "a +1/+1 counter ... for each" is
 * {count} when the amount is 1. Any other amount with "for each" is refused (no product in the IR).
 */
export function withForEach(base: Quantity, each: Quantity | undefined): Quantity | null {
  if (each === undefined) return base;
  if (base === 1) return each;
  return typeof base === 'number' && base > 1 ? { times: base, of: each } : null;
}

export const optForEach = opt(forEach);

/** "+2/-1" as two quantities; "+X/+X" with X announced. */
export const ptChange: P<[Quantity, Quantity]> = tok((tk) => {
  if (tk.k !== 'pt' || !/^[+-]/.test(tk.p) || !/^[+-]/.test(tk.t)) return null;
  const q = (s: string): Quantity | null => {
    const body = s.slice(1);
    if (body === 'X') return s.startsWith('+') ? { x: true } : { times: -1, of: { x: true } };
    return /^\d+$/.test(body) ? (s.startsWith('-') ? 0 - Number(body) : Number(body)) : null;
  };
  const p = q(tk.p);
  const t = q(tk.t);
  return p === null || t === null ? null : [p, t];
});
