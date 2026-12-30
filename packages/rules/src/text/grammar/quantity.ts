// Quantities: "two", "X", "a", "that many", "for each creature you control", "equal to ~'s power"
// (CR 107.1, 107.3, 608.2h).
import { thatRef, thatRefs } from './referents.js';
import type { Quantity, Ref } from '../../ir.js';
import type { P } from './kit.js';
import { alt, lazy, lit, longest, map, number, opt, punct, seq, tok, word } from './kit.js';
import { filterPhrase } from './filter.js';
import { colorWord } from './vocab.js';
import { forEachCounter } from './counterWords.js';
import { amountThisWay, forEachThisWay } from './thisWay.js';
import { amountSpent, forEachSpent } from './spent.js';
import { exiledStat } from './namedTokens.js';
import { turnFactAmount } from './turnFacts.js';
import { chanceAmount, forEachFlip } from './chanceWords.js';

/** A plain amount: a number, a number word, or X. */
export const amount: P<Quantity> = alt<P<Quantity>[]>(
  number,
  map(word('x'), () => ({ x: true as const })),
);

/** How many objects a determiner names: "a", "an", "one", "two", "X". */
export const count: P<Quantity> = alt<P<Quantity>[]>(map(word('a', 'an'), () => 1), amount);

/** Whose stat: "~'s", "its", "that creature's". */
const statOwner: P<Ref> = alt<P<Ref>[]>(
  map(lit("~ 's"), () => ({ t: 'self' as const })),
  map(word('its'), () => ({ t: 'it' as const })),
  thatRefs('creature', 'spell', 'card', 'permanent', 'land', 'artifact', 'token'),
  map(lit("enchanted creature's"), () => ({ t: 'enchanted' as const })),
  map(lit("equipped creature's"), () => ({ t: 'equipped' as const })),
  // What was sacrificed, as it last was (CR 608.2h); compile.ts settles whether that was a cost or the instruction before.
  map(lit("the sacrificed (creature's|artifact's|permanent's|land's|enchantment's|token's)"), () => ({ t: 'bound' as const, name: SACRIFICED })),
  // What the instruction before tapped.
  map(lit("the tapped (creature's|permanent's|artifact's|land's)"), () => ({ t: 'bound' as const, name: TAPPED })),
);
/** Placeholder binding names the reader settles before an ability leaves compile.ts (settleMore.ts). */
export const SACRIFICED = 'sacrificed';
export const DIFFERENCE = 'difference';
export const TAPPED = 'tapped';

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

/** A number worked out from the game: "the number of Soldiers you control", "its power", "your life total". */
const plainQuantity: P<Quantity> = longest<P<Quantity>[]>(
  amountThisWay,
  // "the amount of mana spent to cast it" (spent.ts); "the mana value of the exiled card" (namedTokens.ts).
  amountSpent, exiledStat,
  lazy(() => turnFactAmount),
  chanceAmount,
  // "the difference": between the two numbers the sentence compared (settleMore.ts says which).
  map(lit('the difference'), () => ({ bound: DIFFERENCE })),
  map(lit('the number of card types among cards in your graveyard'), () => ({ cardTypesIn: 'you' as const })),
  map(lit("the number of card types among cards in your opponents' graveyards"), () => ({ cardTypesIn: 'opponents' as const })),
  map(lit('the number of card types among cards in all graveyards'), () => ({ cardTypesIn: 'all' as const })),
  map(seq(lit('the number of'), counterKind, word('counter', 'counters'), word('on'), filterPhrase), ([, kind, , , f]) => (f.f.zone === undefined && f.f.controller !== undefined ? { countersAmong: f.f, kind } : null)),
  map(seq(lit('the number of counters on'), counterHolder), ([, on]) => ({ countersOn: on, kind: '*' })),
  map(seq(lit('the number of'), counterKind, word('counter', 'counters'), word('on'), counterHolder), ([, kind, , , on]) => ({ countersOn: on, kind })),
  map(seq(lit('the number of cards in your'), word('hand', 'graveyard', 'library')), ([, z]) => ({ cards: z as 'hand' | 'graveyard' | 'library', of: 'you' as const })),
  // Until the targets are numbered, i says which printed phrase it is (its place in the text), so that
  // the copies "where X is ..." makes of one phrase stay one target (compile.ts numberEffect).
  (t, i, c) => map(seq(lit('the number of'), filterPhrase, lit('target player controls')), ([, f]) => ({ count: f.f, of: { t: 'target' as const, i: -i, req: { what: 'player' as const, players: 'any' as const, min: 1, max: 1, text: 'target player' } } }))(t, i, c),
  map(seq(lit('the number of'), filterPhrase), ([, f]) => ({ count: f.f })),
  map(seq(statOwner, stat), ([of, s]) => ({ stat: s, of })),
  map(seq(opt(word('the')), word('total', 'combined'), stat, word('of'), filterPhrase), ([, , s, , f]) => ({ total: s, of: f.f })),
  map(seq(opt(word('the')), lit('greatest mana value among your commanders')), () => ({ commanderValue: true as const })),
  map(seq(opt(word('the')), word('greatest', 'highest'), stat, word('among'), filterPhrase), ([, , s, , f]) => ({ total: s, of: f.f, greatest: true as const })),
  map(lit('your life total'), () => ({ lifeOf: 'you' as const })),
  map(seq(word('half'), lazy(() => plainQuantity), punct(','), word('rounded'), word('down', 'up')), ([, q, , , way]) => ({ half: q, ...(way === 'up' ? { up: true as const } : {}) })),
  // What happened this turn (state.ts TurnLog).
  map(alt(lit('the number of creatures controlled by any number of target opponents'), lit('for each creature controlled by any number of target opponents')), () => ({ count: { types: ['creature' as const] }, of: { t: 'target' as const, i: 0, req: { what: 'player' as const, players: 'opponent' as const, min: 0, max: 20, text: 'any number of target opponents' } } })),
  map(lit('the number of opponents you have'), () => ({ players: 'opponents' as const })),
  map(seq(lit('your devotion to'), colorWord), ([, c]) => ({ devotion: c })),
  map(lit('the number of tokens you created this turn'), () => ({ happened: 'tokenCreated' as const, who: 'you' as const })),
  map(seq(lit('the number of opponents who have'), number, lit('or more poison counters')), ([, n]) => ({ playersPoisoned: n })),
  map(lit('the number of poison counters that player has'), () => ({ poisonOf: 'thatPlayer' as const })),
  map(alt(lit("the number of colors in your commanders' color identity"), lit("the number of colors in your commander's color identity")), () => ({ commanderColors: true as const })),
  map(lit('the total toughness of creatures that died this turn'), () => ({ happened: 'toughnessDied' as const, who: 'anyone' as const })),
  map(lit('the number of creatures put into your graveyard from the battlefield this turn'), () => ({ happened: 'toYourYard' as const, who: 'you' as const })),
  map(lit('the number of creatures that died this turn'), () => ({ happened: 'creatureDied' as const, who: 'anyone' as const })),
  map(lit('the number of creatures you controlled that died this turn'), () => ({ happened: 'creatureDied' as const, who: 'you' as const })),
  map(seq(opt(lit('the amount of')), opt(word('the')), lit('life you gained this turn')), () => ({ happened: 'lifeGained' as const, who: 'you' as const })),
  map(seq(opt(lit('the amount of')), opt(word('the')), lit('life you lost this turn')), () => ({ happened: 'lifeLost' as const, who: 'you' as const })),
  map(lit("the number of spells you've cast this turn"), () => ({ happened: 'spell' as const, who: 'you' as const })),
  map(lit('the number of spells you cast this turn'), () => ({ happened: 'spell' as const, who: 'you' as const })),
);

/** "... plus 1", "... minus 2" after a quantity (CR 107.1). */
export const quantityPhrase: P<Quantity> = longest<P<Quantity>[]>(
  map(seq(plainQuantity, opt(seq(word('plus', 'minus'), number))), ([q, more]): Quantity =>
    (more === undefined ? q : { minus: [q, more[0] === 'plus' ? 0 - more[1] : more[1]] })),
  map(seq(word('twice'), plainQuantity), ([, q]): Quantity => ({ times: 2, of: q })),
  // "... plus the number of Zombie cards in all graveyards": a sum, as a difference with the second turned about.
  map(seq(plainQuantity, word('plus'), plainQuantity), ([a, , b]): Quantity => ({ minus: [a, { times: -1, of: b }] })),
);

/** "equal to ~'s power", "equal to the number of Soldiers you control", "equal to your life total". */
export const equalTo: P<Quantity> = map(seq(lit('equal to'), quantityPhrase), ([, q]) => q);

/** ", where X is the number of lands you control": a letter defined after its use (CR 107.3); Y the same way. */
export const whereLetter: P<{ letter: string; q: Quantity }> = map(seq(opt(tok((tk) => (tk.k === 'punct' && tk.p === ',' ? true : null))), word('where', 'were'), word('x', 'y'), word('is', 'was'), opt(lit('equal to')), quantityPhrase), ([, , letter, , , q]) => ({ letter, q }));
export const whereX: P<Quantity> = map(whereLetter, (w) => (w.letter === 'x' ? w.q : null));

/** The binding of a cast trigger that holds the words of power of the spell. */
export const CAST_WORDS = 'castWords';

/** "for each artifact you control": a count that multiplies the amount before it. */
export const forEach: P<Quantity> = alt<P<Quantity>[]>(
  // "for each player being attacked" (CR 506.2).
  map(lit('for each (player|opponent) being attacked'), () => ({ players: 'attacked' as const })),
  map(lit("for each opponent who can't"), () => ({ opponentsWhoCouldNot: true as const })),
  map(lit('for each poison counter they have'), () => ({ poisonOf: 'thatPlayer' as const })),
  map(lit('for each poison counter that player has'), () => ({ poisonOf: 'thatPlayer' as const })),
  map(lit('for each poison counter your opponents have'), () => ({ poisonOnOpponents: true as const })),
  map(seq(lit('for each opponent who has'), number, lit('or fewer cards in hand')), ([, n]) => ({ playersShortHanded: n })),
  map(lit('for each aura you controlled that was attached to it'), () => ({ aurasItHad: 'you' as const })),
  map(seq(lit('for each opponent'), opt(lit('you have'))), () => ({ players: 'opponents' as const })),
  map(lit("for each time you've cast your commander from the command zone this game"), () => ({ commanderCasts: 'you' as const })),
  // "for each charge counter on ~", "for each counter it had" (counterWords.ts).
  forEachCounter,
  forEachThisWay,
  // "for each {R} spent to activate this ability" (spent.ts).
  forEachSpent,
  forEachFlip,
  // "for each of those cards that are still exiled" (settleExiled.ts keeps it to a delayed trigger after such an exile).
  map(seq(lit('for each of those cards'), alt(lit('that are still exiled'), lit('still exiled'), lit('that remain exiled'))), () => ({ stillExiled: true as const })),
  // "for each of that spell's colors" (CR 105.2).
  map(seq(lit('for each of'), statOwner, word('colors')), ([, of]) => ({ colorsOf: of })),
  // The group's Shouts: the words in the name of the mode chosen (triggers.ts castBindings; compile.ts keeps it to "whenever you cast").
  map(lit('for each word of power used to cast it'), () => ({ bound: CAST_WORDS })),
  map(seq(lit('for each'), filterPhrase, lit('attached to ~')), ([, f]) => ({ count: { ...f.f, onSource: true as const } })),
  map(seq(lit('for each'), filterPhrase), ([, f]) => ({ count: f.f })),
);

/** "that many", "that much": the amount the trigger or previous instruction carried. */
export const thatMany: P<Quantity> = map(seq(word('that'), word('many', 'much')), () => ({ bound: 'amount' }));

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
