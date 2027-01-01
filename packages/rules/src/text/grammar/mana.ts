// "Add ..." clauses of mana abilities (CR 106, 605). The forms are those packages/shared
// manaSources.ts reads: "{G}", "{R} or {G}", "{W}, {U}, or {B}", "{C}{C}", "one mana of any color",
// "two mana of any one color", "one mana of any color in your commander's color identity", plus an
// amount ("{G} for each Elf you control") and a spending restriction.
import type { ManaChoice } from '@proxytable/shared';
import type { AmongMana, EachColorMana, LandsMana, ObjectFilter, Quantity, SpendRestrictionIR, StepIR } from '../../ir.js';
import type { P } from './kit.js';
import { alt, lit, longest, many, map, number, opt, punct, seq, tok, word } from './kit.js';
import { filterPhrase } from './filter.js';
import { moreRestrictions } from './spending.js';
import { amount, equalTo, forEach } from './quantity.js';

type Mana = ManaChoice[number];

/** One symbol of an Add clause: {W}..{G}, {C}, or {N} read as N colorless (as manaSources does). */
const addSymbol: P<Mana[]> = tok((tk) => {
  if (tk.k !== 'sym') return null;
  if (['W', 'U', 'B', 'R', 'G', 'C'].includes(tk.s)) return [tk.s as Mana];
  if (/^\d{1,2}$/.test(tk.s)) {
    const n = Number(tk.s);
    return n >= 1 && n <= 20 ? Array.from({ length: n }, (): Mana => 'C') : null;
  }
  return null;
});

const group: P<ManaChoice> = map(many(addSymbol, undefined, 1), (gs) => gs.flat());
/** "six {G}": the symbol so many times over. */
const soMany: P<ManaChoice> = map(seq(number, addSymbol), ([n, s]) => (n >= 2 && n <= 20 && s.length === 1 ? Array.from({ length: n }, () => s).flat() : null));
const orSep = alt(seq(punct(','), word('or')), seq(punct(','), word('and/or')), word('or'), punct(','), punct('/'));

/** "{R}{W}, {W}{U}, or {U}{R}": choices of what one activation makes. */
const choiceList: P<ManaChoice[]> = map(seq(opt(word('one', 'a', 'an')), many(group, orSep, 1), opt(word('mana'))), ([, cs]) => cs);

type AddBody = { choices: ManaChoice[] | 'anyColor' | 'commanderIdentity' | 'chosenColor' | 'devotionColor' | LandsMana | AmongMana | EachColorMana; n: Quantity; combination?: true; or?: ManaChoice[]; noted?: true };

const colorWord = alt(word('color'), word('colour'));
/** "one mana of the chosen color": the colour chosen as the permanent entered (CR 614.12). */
const chosenColor: P<AddBody> = map(seq(alt(number, map(opt(word('a')), () => 1)), lit('mana of the chosen'), colorWord), ([n]) => ({ choices: 'chosenColor' as const, n }));
/** "one mana of ~'s last noted type" (CR 106.1b). */
const notedType: P<AddBody> = map(seq(alt(number, map(opt(word('a')), () => 1)), lit("mana of ~ 's last noted type")), ([n]) => ({ choices: 'chosenColor' as const, noted: true as const, n }));
/** "{G} or one mana of the chosen color". */
const orChosenColor: P<AddBody> = map(seq(group, orSep, chosenColor), ([g, , c]) => ({ ...c, or: [g] }));

/** "one mana of any color that a land an opponent controls could produce", "of any type that a land you control could produce" (CR 106.7). */
const whoseLands = alt(
  map(alt(lit('a land an opponent controls'), lit('lands an opponent controls'), lit('lands your opponents control')), () => 'opponent' as const),
  map(alt(lit('a land you control'), lit('lands you control')), () => 'you' as const),
);
const landsMana: P<AddBody> = map(
  seq(opt(word('one', 'a')), lit('mana of any'), alt(map(colorWord, () => 'color' as const), map(word('type'), () => 'type' as const)), word('that'), whoseLands, lit('could produce')),
  ([, , of, , lands]) => ({ choices: { lands, of }, n: 1 }),
);
const COLOR_PAIRS: ManaChoice[] = (['W', 'U', 'B', 'R', 'G'] as const).flatMap((a, i, all) => all.slice(i + 1).map((b): ManaChoice => [a, b]));
const gatesMana: P<AddBody> = map(
  seq(opt(word('one', 'a')), lit('mana of any'), word('color', 'type'), lit('that a gate you control could produce')),
  ([, , of]) => ({ choices: { lands: 'you' as const, of: of as 'color' | 'type', subtype: 'Gate' }, n: 1 }),
);

const anyColor: P<AddBody> = alt<P<AddBody>[]>(
  gatesMana,
  map(seq(opt(word('one', 'a')), lit('mana of any color that a basic land you control could produce')), () => ({ choices: { lands: 'you' as const, of: 'color' as const, basic: true as const }, n: 1 })),
  // One of the ten pairs (CR 106.1).
  map(lit('two mana of different colors'), () => ({ choices: COLOR_PAIRS, n: 1 })),
  map(lit('an amount of mana of a chosen color equal to your devotion to that color'), () => ({ choices: 'devotionColor' as const, n: 1 })),
  landsMana,
  map(seq(opt(word('one', 'a')), lit('mana of any'), colorWord, word('among'), filterPhrase), ([, , , , f]) => (f.plural && f.f.controller === 'you' && ['battlefield', 'graveyard'].includes(f.f.zone ?? 'battlefield') ? { choices: { colorsOf: f.f }, n: 1 } : null)),
  // "Add one mana of any of the exiled card's colors": of the cards ~ exiled (CR 607.2a), none of them when there is none (CR 106.5).
  map(seq(opt(word('one', 'a')), lit('mana of any of the exiled'), word("card's", "cards'"), word('colors')), () => ({ choices: { colorsOf: { zone: 'exile' as const, linkedTo: 'exiled' as const } }, n: 1 })),
  map(seq(opt(word('one', 'a')), lit('mana of any'), colorWord, lit("in your commander's color identity")), () => ({ choices: 'commanderIdentity' as const, n: 1 })),
  map(seq(opt(word('one', 'a')), lit('mana of any'), colorWord, lit("in your commander's colour identity")), () => ({ choices: 'commanderIdentity' as const, n: 1 })),
  map(seq(number, lit('mana of any one'), colorWord), ([n]) => ({ choices: 'anyColor' as const, n })),
  // "X mana of any one color", with X said after it (effect.ts).
  map(seq(lit('x mana of any one'), colorWord), () => ({ choices: 'anyColor' as const, n: { x: true as const } })),
  // "that much mana of any one color": the amount the event carried.
  map(seq(lit('that much mana of any one'), colorWord), () => ({ choices: 'anyColor' as const, n: { bound: 'amount' } })),
  map(seq(opt(word('one', 'a')), lit('mana of any'), colorWord), () => ({ choices: 'anyColor' as const, n: 1 })),
  map(seq(lit('one mana of any one'), colorWord), () => ({ choices: 'anyColor' as const, n: 1 })),
);

/** The lexer gives "and/or" as three tokens. */
const andOr = seq(word('and'), punct('/'), word('or'));

/** "that much {G}", "twice that much mana ...": of the number the event or the effect has (settleAmount.ts keeps it to those). */
const thatMuch: P<Quantity> = map(seq(opt(word('twice')), lit('that much')), ([twice]) => (twice ? { times: 2, of: { bound: 'amount' } } : { bound: 'amount' }));

/** "X mana in any combination of colors", "three mana in any combination of {R} and/or {G}". */
const combination: P<AddBody> = map(
  seq(alt<P<Quantity>[]>(thatMuch, amount), lit('mana in any combination of'), alt<P<ManaChoice[] | 'anyColor'>[]>(map(word('colors', 'colours'), () => 'anyColor' as const), map(many(group, alt(seq(opt(punct(',')), andOr), seq(opt(punct(',')), word('and')), punct(',')), 2), (gs) => gs))),
  ([n, , choices]) => ({ choices, n, combination: true as const }),
);

const amountOf: P<AddBody> = map(seq(lit('an amount of'), group, opt(word('mana')), equalTo), ([, g, , q]) => ({ choices: [g], n: q }));
// "that much {G}": one symbol, as much of it as that. ("That much {G}{G}" is no wording of a card.)
const thatMuchOf: P<AddBody> = map(seq(thatMuch, group), ([n, g]) => (g.length === 1 ? { choices: [g], n } : null));

export const restriction: P<SpendRestrictionIR> = longest<P<SpendRestrictionIR>[]>(
  // The longer wordings first (spending.ts); effect.ts takes a restriction only when it reads its whole sentence.
  ...moreRestrictions,
  map(lit("spend this mana only to cast spells you don't own"), () => ({ k: 'spells' as const, notOwned: true as const })),
  map(seq(lit('spend this mana only to cast'), filterPhrase), ([, f]) => {
    const filter: ObjectFilter = { ...f.f };
    if (filter.zone === 'stack') delete filter.zone;
    return Object.keys(filter).length === 0 ? { k: 'spells' as const } : { k: 'spells' as const, filter };
  }),
  map(lit("spend this mana only to cast spells you don't own"), () => ({ k: 'spells' as const, notOwned: true as const })),
  map(lit('spend this mana only to activate abilities'), () => ({ k: 'abilities' as const })),
);

/** "For each color among permanents you control, add one mana of that color" (CR 105.2, 106.1). */
const eachColor: P<StepIR> = map(seq(lit('for each'), colorWord, word('among'), filterPhrase, punct(','), lit('add one mana of that'), colorWord), ([, , , f]) =>
  (f.plural && (f.f.zone === undefined || f.f.zone === 'battlefield' || f.f.linkedTo === 'crafted') ? { op: 'addMana' as const, choices: { eachColorAmong: f.f }, n: 1 } : null));

/** "One mana of any color for each charge counter removed this way": each is its own choice (CR 608.2d). */
const anyForEach: P<AddBody> = map(seq(lit('one mana of any'), colorWord, forEach), ([, , n]) => ({ choices: 'anyColor' as const, n, combination: true as const }));

/** The whole clause: "add {G} or {U}", with "for each" and a restriction sentence after it. */
export const addChosenMana: P<StepIR> = map(lit('a player of your choice adds {c}'), (): StepIR => ({ op: 'addMana', choices: [['C']], n: 1, toChosen: true }));

export const addMana: P<StepIR> = alt(eachColor, map(
  seq(word('add'), opt(lit('an additional')), alt<P<AddBody>[]>(combination, chosenColor, orChosenColor, notedType, anyForEach, anyColor, amountOf, thatMuchOf, // "{B} or {G} for each ...": each mana is its own choice, so any combination (CR 608.2d).
    // "Add X {G} or X {W}, where X is ...": all of the one kind chosen.
    map(many(map(seq(word('x'), group), ([, g]) => g), word('or'), 1), (choices): AddBody => ({ choices, n: { x: true } })),
    map(soMany, (g): AddBody => ({ choices: [g], n: 1 })),
    map(seq(choiceList, opt(forEach)), ([choices, each]): AddBody => ({ choices, n: each ?? 1, ...(each && choices.length > 1 ? { combination: true as const } : {}) })))),
  ([, , body]): StepIR => ({ op: 'addMana', choices: body.choices, n: body.n, ...(body.combination ? { combination: true as const } : {}), ...(body.or ? { or: body.or } : {}), ...(body.noted ? { noted: true as const } : {}) }),
));
