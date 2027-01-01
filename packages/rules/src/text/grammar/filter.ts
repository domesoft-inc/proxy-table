// Object filters: "nontoken creature an opponent controls", "another target Soldier you control",
// "instant or sorcery spell", "creature card from your graveyard" (CR 109, 115.1, 205).
//
// A filter phrase is [another|other] adjectives nouns suffixes. The determiner in front ("a",
// "target", "each", "two") belongs to the caller. A phrase the ObjectFilter cannot say exactly
// (two card types at once, "artifact creature"; alternatives across fields, "creature or Vehicle")
// is refused rather than read loosely.
import type { Color, CostSymbol } from '@proxytable/shared';
import { parseManaCost } from '@proxytable/shared';
import type { Comparison, KeywordId, ObjectFilter } from '../../ir.js';
import type { CardType, Supertype, ZoneName } from '../../state.js';
import { counterKind } from './counterWords.js';
import type { P } from './kit.js';
import { ahead, alt, beginsWith, lazy, lit, many, map, not, number, opt, punct, remembered, seq, tok, word } from './kit.js';
import { CARD_TYPES, COLOR_WORDS, SUPERTYPES, colorWord, keywordName, singular, subtype } from './vocab.js';
import { namedSuffix } from './named.js';
import { craftedSuffix, linkedSuffix } from './linked.js';
import { LATER, moreAdjective, moreSuffix, thatIsMore, traitSuffix } from './filterMore.js';

type Adj =
  | { tapped: boolean } | { attacking: true } | { blocking: true } | { token: boolean } | { supertype: Supertype }
  | { color: Color } | { colorless: true } | { nonType: CardType } | { nonSuper: Supertype } | { nonColor: Color }
  | { nonSub: string }
  | { nonCombat: 'attacking' | 'blocking' }
  /** "red or green", "white, blue, or black": at least one of them. */
  | { colorsAny: Color[] }
  | { more: Partial<ObjectFilter> };

const adjectiveWord: P<Adj> = tok((tk) => {
  if (tk.k !== 'word') return null;
  const w = tk.w;
  const more = moreAdjective(tk);
  if (more) return { more };
  if (w === 'tapped') return { tapped: true };
  if (w === 'untapped') return { tapped: false };
  if (w === 'attacking') return { attacking: true };
  if (w === 'blocking') return { blocking: true };
  if (w === 'blocked') return { more: { attacking: true, blocked: true } };   // CR 509.1h
  if (w === 'unblocked') return { more: { attacking: true, blocked: false } };   // CR 509.1h: only an attacking creature is unblocked
  if (w === 'nontoken') return { token: false };
  if (w === 'non-outlaw') return { more: { not: { subtypes: [...OUTLAWS] } } };
  if ((SUPERTYPES as readonly string[]).includes(w)) return { supertype: w as Supertype };
  const color = COLOR_WORDS[w];
  if (color) return { color };
  if (w === 'colorless') return { colorless: true };
  const non = /^non-?([a-z]+)$/.exec(w);
  if (non) {
    const rest = non[1] as string;
    if (rest === 'attacking' || rest === 'blocking') return { nonCombat: rest };   // CR 508.1k, 509.1g
    if (CARD_TYPES.includes(rest as CardType)) return { nonType: rest as CardType };
    if ((SUPERTYPES as readonly string[]).includes(rest)) return { nonSuper: rest as Supertype };
    const c = COLOR_WORDS[rest];
    if (c) return { nonColor: c };
    if (/^[Nn]on-[A-Z]/.test(tk.raw)) return { nonSub: rest.charAt(0).toUpperCase() + rest.slice(1) };
  }
  return null;
});

/** One noun: a card type, a subtype, "permanent", "spell", "card", with "token"/"card"/"spell" after. */
interface Noun { commander?: true; designation?: 'ringBearer'; types: CardType[]; subtypes: string[]; allTypes?: CardType[]; allSubtypes?: string[]; zone?: ZoneName; token?: true; plural: boolean;
  /** "Dragon creature card or Ugin planeswalker card": whole alternatives, each a subtype with its card type. */
  anyOf?: ObjectFilter[];
  /** "permanent card": a card that is no instant and no sorcery (CR 110.4a), wherever it is. */
  permanentCard?: true;
  /** "Non-Aura enchantment" in a list: said of this alternative only. */
  without?: string;
  /** "A creature or basic land card": basic is said of this alternative only. */
  basic?: true;
  /** Whole alternatives of different make: an adjective before the first would be of which of them? */
  mixed?: true }

const typeWord: P<{ type: CardType; plural: boolean }> = tok((tk) => {
  if (tk.k !== 'word') return null;
  const { w, plural } = singular(tk.w);
  return CARD_TYPES.includes(w as CardType) ? { type: w as CardType, plural } : null;
});

const kindWord: P<{ kind: 'permanent' | 'spell' | 'card' | 'token'; plural: boolean }> = tok((tk) => {
  if (tk.k !== 'word') return null;
  const { w, plural } = singular(tk.w);
  return w === 'permanent' || w === 'spell' || w === 'card' || w === 'token' ? { kind: w, plural } : null;
});

/** CR 700.12: an outlaw is any of these. */
export const OUTLAWS: readonly string[] = ['Assassin', 'Mercenary', 'Pirate', 'Rogue', 'Warlock'];
const outlawNoun = word('outlaw', 'outlaws');
const commanderNoun = word('commander', 'commanders');
const subtypes = many(subtype);
const ringBearer = lazy(() => word('ring-bearer', 'ring-bearers'));
/** A noun: subtypes, at most one card type, then permanent/spell/card/token words; or "commander" alone. */
const noun: P<Noun> = (t, i, c) => {
  // "Target commander": on the battlefield, where nothing else is said (CR 903.3, 109.2).
  const chief = commanderNoun(t, i, c);
  if (chief) return typeWord(t, chief.i, c) || kindWord(t, chief.i, c) ? null : { v: { types: [], subtypes: [], commander: true, zone: 'battlefield', plural: chief.v === 'commanders' }, i: chief.i };
  // CR 701.54a: a creature its controller chose as its Ring-bearer.
  const bearer = ringBearer(t, i, c);
  if (bearer) return { v: { types: [], subtypes: [], designation: 'ringBearer', plural: bearer.v === 'ring-bearers' }, i: bearer.i };
  const outlaw = outlawNoun(t, i, c);
  const subs = outlaw ? { v: [], i: outlaw.i } : subtypes(t, i, c) as { v: { subtype: string; plural: boolean }[]; i: number };
  let at = subs.i;
  const out: Noun = { types: [], subtypes: subs.v.map((s) => s.subtype), plural: outlaw?.v === 'outlaws' || subs.v.some((s) => s.plural) };
  const ty = typeWord(t, at, c);
  if (ty) { out.types.push(ty.v.type); out.plural ||= ty.v.plural; at = ty.i; }
  // A second card type is "artifact creature": both at once (allTypes).
  const second = typeWord(t, at, c);
  if (second) {
    if (typeWord(t, second.i, c)) return null;
    out.allTypes = [out.types[0] as CardType, second.v.type];
    out.types = [];
    out.plural ||= second.v.plural;
    at = second.i;
  }
  let permanent = false;
  for (;;) {
    const k = kindWord(t, at, c);
    if (!k) break;
    out.plural ||= k.v.plural;
    if (k.v.kind === 'token') out.token = true;
    // ("Permanent spell": a spell that is no instant and no sorcery, CR 110.4b.)
    else if (k.v.kind === 'spell') { out.zone = 'stack'; if (permanent) out.permanentCard = true; }
    else if (k.v.kind === 'permanent') { out.zone = 'battlefield'; permanent = true; }
    // "Permanent card": the card is not on the battlefield, and "permanent" says which cards (CR 110.4a).
    else if (k.v.kind === 'card' && permanent && out.zone === 'battlefield') { delete out.zone; out.permanentCard = true; }
    at = k.i;
  }
  if (at === i) return null;
  if (outlaw) { out.subtypes = [...OUTLAWS]; return { v: out, i: at }; }
  // Two subtypes in a row ("Human Soldier") mean both; the filter's list means either.
  if (out.subtypes.length > 2) return null;
  if (out.subtypes.length === 2) { out.allSubtypes = out.subtypes; out.subtypes = []; }
  return { v: out, i: at };
};

/** "Artifact, creature, or non-Aura enchantment": a card type without a subtype, one of a list (CR 205.3). */
const nonNoun: P<Noun> = (t, i, c) => {
  const a = adjectiveWord(t, i, c);
  const n = a && 'nonSub' in a.v ? noun(t, a.i, c) : null;
  return a && 'nonSub' in a.v && n && n.v.types.length === 1 && n.v.subtypes.length === 0 ? { v: { ...n.v, without: a.v.nonSub }, i: n.i } : null;
};

/** "or", commas, and "and" between plurals ("artifacts and enchantments you control" is their union). */
const andOr = seq(word('and'), punct('/'), word('or'));   // the lexer gives "and/or" as three tokens
const orJoin = alt(seq(punct(','), word('or')), seq(punct(','), andOr), andOr, seq(punct(','), word('and')), word('or'), word('and'), punct(','));

/**
 * "a Wizard, Dragon or a Knight card": an article before the last of a list of three or more adds
 * nothing. Never after "and" ("a creature and a land" is two things), and not between two ("a
 * Forest or an Island" is left to whoever reads the two halves).
 */
const orArticle = seq(alt(seq(punct(','), word('or')), word('or')), word('a', 'an'));
const lastWithArticle: P<unknown> = (t, i, c) => {
  const before = t[i - 2];
  if (!before || before.k !== 'punct' || before.p !== ',') return null;
  return orArticle(t, i, c);
};
const nounJoin = alt(lastWithArticle, orJoin);

/** "... or basic land card", after another kind. */
const basicLand: P<Noun> = map(seq(word('basic'), noun), ([, n]) => (n.types.join() === 'land' && n.subtypes.length === 0 ? { ...n, basic: true as const } : null));

/**
 * The nouns of a list. A list ends in "or" or "and": what follows a comma alone is the next part of
 * the sentence ("as long as you control a Mountain, creatures you control have haste").
 */
const nounList: P<Noun[]> = (t, i, c) => {
  const first = noun(t, i, c);
  if (!first) return null;
  const all = [first.v];
  let keep = 1;
  let at = first.i;
  let end = first.i;
  for (;;) {
    const join = nounJoin(t, at, c);
    const next = join ? basicLand(t, join.i, c) ?? noun(t, join.i, c) ?? nonNoun(t, join.i, c) : null;
    if (!join || !next || next.i === at) break;
    const bare = join.i === at + 1 && t[at]?.k === 'punct';
    // "Whenever you cast a red spell, Birds and Frogs you control ...": one spell ends there, and several things begin.
    if (bare && next.v.plural && !(all[all.length - 1] as Noun).plural && (all[all.length - 1] as Noun).zone === 'stack') break;
    all.push(next.v);
    at = next.i;
    if (!bare) { keep = all.length; end = at; }
  }
  return { v: all.slice(0, keep), i: end };
};

/** Nouns joined by "or" and commas: alternatives within one field only. */
const nounGroup: P<Noun> = map(nounList, (input) => {
  let ns = input;
  if (ns.length === 1) return ns[0] as Noun;
  // "instant or sorcery spell", "artifact or creature card": the last noun's kind is everyone's.
  const lastNoun = ns[ns.length - 1] as Noun;
  // "Artifacts, enchantments, and/or tokens": a token of any type is one more alternative, and no word about the others (CR 111.1).
  if (lastNoun.token && lastNoun.types.length + lastNoun.subtypes.length === 0 && lastNoun.plural && ns.slice(0, -1).every((n) => n.plural && n.types.length === 1 && n.subtypes.length === 0 && n.zone === undefined && n.token === undefined && n.without === undefined && n.permanentCard === undefined)) {
    return { types: [], subtypes: [], plural: true, anyOf: [{ types: ns.slice(0, -1).flatMap((n) => n.types) }, { token: true }] };
  }
  if (ns.slice(0, -1).every((n) => n.zone === undefined && n.token === undefined)) {
    ns = ns.map((n) => ({ ...n, ...(lastNoun.zone ? { zone: lastNoun.zone } : {}), ...(lastNoun.token ? { token: true as const } : {}), ...(lastNoun.permanentCard ? { permanentCard: true as const } : {}) }));
  }
  const first = ns[0] as Noun;
  // "Goblin permanent spell or Arcane spell": "permanent" is said of one alternative only (CR 110.4b), which one filter cannot keep.
  if (ns.some((n) => n.permanentCard !== first.permanentCard)) return null;
  // "A Bird or basic land card", "a Saga or enchantment creature": one of two whole descriptions (CR 205.2b, 205.4).
  if (ns.length === 2 && ns.some((n) => n.basic || n.allTypes !== undefined) && ns.every((n) => n.allSubtypes === undefined && n.token === undefined && n.without === undefined && n.zone === first.zone && n.commander === undefined
    && n.types.length + n.subtypes.length + (n.allTypes ? 1 : 0) === 1)) {
    return { ...(first.zone ? { zone: first.zone } : {}), types: [], subtypes: [], plural: ns.some((n) => n.plural), mixed: true,
      anyOf: ns.map((n) => (n.allTypes ? { allTypes: n.allTypes } : n.subtypes.length > 0 ? { subtypes: n.subtypes } : n.basic ? { types: n.types, supertypes: ['basic' as const] } : { types: n.types })) };
  }
  if (ns.some((n) => n.basic || n.allTypes !== undefined || n.allSubtypes !== undefined)) return null;
  if (ns.some((n) => n.without !== undefined)) {
    if (ns.some((n) => n.types.length !== 1 || n.subtypes.length > 0 || n.zone !== first.zone || n.token !== first.token)) return null;
    return { ...first, types: [], plural: ns.some((n) => n.plural), anyOf: ns.map((n) => ({ types: n.types, ...(n.without === undefined ? {} : { not: { subtypes: [n.without] } }) })) };
  }
  // "Fungus and Saproling creatures", "Elf, Druid, and Shaman creatures": the card type after the
  // last subtype is everyone's, and the subtypes are alternatives (CR 205.3).
  if (lastNoun.types.length === 1 && lastNoun.subtypes.length === 1 && ns.slice(0, -1).every((n) => n.types.length === 0 && n.subtypes.length === 1)) {
    const last = ns[ns.length - 1] as Noun;
    return { ...last, subtypes: ns.map((n) => n.subtypes[0] as string), plural: ns.some((n) => n.plural) };
  }
  // "Dragon creature or planeswalker", "Wall creature or artifact": the subtype belongs to the card
  // type it stands before (CR 205.3); the other card type is a whole description of its own (anyOf).
  // It is never spread over the second card type: an artifact that is no Wall is meant too.
  if (first.types.length === 1 && first.subtypes.length === 1 && ns.slice(1).every((n) => n.types.length === 1 && n.subtypes.length === 0 && n.token === first.token)) {
    return { ...first, types: [], subtypes: [], plural: ns.some((n) => n.plural), anyOf: [{ types: first.types, subtypes: first.subtypes }, ...ns.slice(1).map((n) => ({ types: n.types }))] };
  }
  // "Zombies and/or artifacts": a subtype or a card type, each a whole description (anyOf).
  if (ns.length === 2 && ns.every((n) => n.types.length + n.subtypes.length === 1 && (n.zone === undefined || (n.zone === 'stack' && first.zone === 'stack')) && n.token === undefined) && first.types.length !== (ns[1] as Noun).types.length && (first.plural === (ns[1] as Noun).plural || /* its plural is the same word */ (ns[1] as Noun).subtypes[0] === 'Spacecraft')) {
    return { ...(first.zone ? { zone: first.zone } : {}), types: [], subtypes: [], plural: first.plural, anyOf: ns.map((n) => (n.types.length > 0 ? { types: n.types } : { subtypes: n.subtypes })) };
  }
  const sameShape = ns.every((n) => n.types.length === first.types.length && n.subtypes.length === first.subtypes.length
    && n.zone === first.zone && n.token === first.token);
  // "Plant, Treefolk, or land card", "Equipment, instant, or sorcery card": subtypes and card types in one list, each a whole description (anyOf).
  if (!sameShape && ns.length > 2 && ns.every((n) => n.types.length + n.subtypes.length === 1 && n.zone === first.zone && n.token === undefined && n.commander === undefined)) {
    return { ...first, types: [], subtypes: [], plural: ns.some((n) => n.plural), mixed: true, anyOf: ns.map((n) => (n.types.length > 0 ? { types: n.types } : { subtypes: n.subtypes })) };
  }
  if (!sameShape) return null;
  // "Dragon creature card or Ugin planeswalker card": each a subtype of its own card type, so the
  // two lists cannot say it; either whole description fits (anyOf).
  if (first.types.length === 1 && first.subtypes.length === 1) {
    return { ...first, types: [], subtypes: [], plural: ns.some((n) => n.plural), anyOf: ns.map((n) => ({ types: [n.types[0] as CardType], subtypes: [n.subtypes[0] as string] })) };
  }
  if (first.types.length === 1 && first.subtypes.length === 0) {
    return { ...first, types: ns.map((n) => n.types[0] as CardType), plural: ns.some((n) => n.plural) };
  }
  if (first.subtypes.length === 1 && first.types.length === 0) {
    return { ...first, subtypes: ns.map((n) => n.subtypes[0] as string), plural: ns.some((n) => n.plural) };
  }
  return null;
});

const cmp: P<Comparison> = alt(
  map(lit('or greater'), () => '>=' as const), map(lit('or more'), () => '>=' as const),
  map(lit('or less'), () => '<=' as const), map(lit('or fewer'), () => '<=' as const),
);

type Suffix = Partial<ObjectFilter>;
const statSuffix = (name: 'power' | 'toughness' | 'manaValue', words: string): P<Suffix> =>
  alt(
    // "With mana value 4 or 5": the one or the other.
    map(seq(lit('with ' + words), number, word('or'), number), ([, a, , b]): Suffix => ({ anyOf: [{ [name]: ['=', a] as [Comparison, number] }, { [name]: ['=', b] as [Comparison, number] }] })),
    // "With power 4, 5, or 6".
    map(seq(lit('with ' + words), many(number, punct(','), 2), punct(','), word('or'), number), ([, some, , , last]): Suffix => ({ anyOf: [...some, last].map((n) => ({ [name]: ['=', n] as [Comparison, number] })) })),
    map(seq(lit('with ' + words), number, cmp), ([, n, c]): Suffix => ({ [name]: [c, n] as [Comparison, number] })),
    map(seq(lit('with ' + words), number), ([, n]): Suffix => ({ [name]: ['=', n] as [Comparison, number] })),
  );

/** "or" between the alternatives of a "that's a ..." clause; "and" there would mean both at once, which is not read. */
const eitherJoin = alt(seq(punct(','), word('or')), word('or'), punct(','), seq(opt(punct(',')), lazy(() => andOr)));
/** One of the things a "that's ..." clause may name beside another sort of thing: "Zombies and/or tokens", "Otters and/or enchantments". */
const oneSort: P<ObjectFilter> = alt<P<ObjectFilter>[]>(
  map(seq(opt(word('a', 'an')), subtype), ([, s]) => ({ subtypes: [s.subtype] })),
  map(seq(opt(word('a')), word('token', 'tokens')), () => ({ token: true })),
  map(seq(opt(word('a', 'an')), typeWord), ([, ty]) => ({ types: [ty.type] })),
);
/** Of two sorts of things, and never of a list that is all creature types or all colours: those are read below. */
const twoSorts: P<Suffix> = map(seq(oneSort, alt(word('or'), lazy(() => andOr)), oneSort), ([a, , b]): Suffix | null => (Object.keys(a)[0] === Object.keys(b)[0] ? null : { anyOf: [a, b] }));

/**
 * What follows "that's" / "that is" / "that are": creature types ("a Fungus or Saproling",
 * "Fungi or Saprolings"), "a token", colours ("black or red"), or a state ("attacking").
 */
const thatIs: P<Suffix> = alt<P<Suffix>[]>(
  twoSorts,
  // "A card that's an Assassin or has freerunning": either.
  map(seq(word('a', 'an'), subtype, lit('or has'), keywordName), ([, s, , kw]): Suffix => ({ anyOf: [{ subtypes: [s.subtype] }, { keyword: kw as KeywordId }] })),
  map(seq(many(map(seq(opt(word('a', 'an')), subtype), ([, s]) => s.subtype), eitherJoin, 1), not(word('and'))), ([subs]): Suffix => ({ subtypes: subs })),
  // "Each other creature you control that's a token or a Rabbit".
  map(seq(lit('a token or'), word('a', 'an'), subtype), ([, , s]): Suffix => ({ anyOf: [{ token: true }, { subtypes: [s.subtype] }] })),
  map(seq(opt(word('a')), word('token', 'tokens')), (): Suffix => ({ token: true })),
  map(seq(many(colorWord, eitherJoin, 1), not(word('and'))), ([colors]): Suffix => ({ colors })),
  map(lit('attacking one of your opponents'), (): Suffix => ({ attackingFoe: true })),
  map(word('attacking'), (): Suffix => ({ attacking: true })),
  map(word('blocking'), (): Suffix => ({ blocking: true })),
  map(word('tapped'), (): Suffix => ({ tapped: true })),
  map(word('untapped'), (): Suffix => ({ tapped: false })),
  thatIsMore,
);

/** "Permanent you own" (CR 108.3): said of what is on the battlefield; a card you own elsewhere is another phrase. */
const ownedByYou = map(seq(lit('you own'), not(alt(word('in', 'and', 'but'), seq(word('from'), not(lit('the battlefield')))))), (): Suffix => ({ owner: 'you' }));
const youOwn: P<Suffix> = (t, i, c) => {
  const before = t[i - 1];
  if (!before || before.k !== 'word' || /^(cards?|spells?|own|control)$/.test(before.w)) return null;
  return ownedByYou(t, i, c);
};

/** One mana symbol of a cost (CR 107.4). */
const oneSymbol: P<CostSymbol> = tok((tk) => { const read = tk.k === 'sym' && tk.s !== 'T' && tk.s !== 'Q' ? parseManaCost('{' + tk.s + '}') : null; return read === null || read.length > 1 ? null : read[0] ?? { kind: 'generic', n: 0 }; });

const suffix: P<Suffix> = alt<P<Suffix>[]>(
  // First: "with flash or haste" before "with flash".
  traitSuffix,
  map(seq(lit('with mana cost'), oneSymbol, opt(seq(word('or'), oneSymbol))), ([, a, b]): Suffix => ({ trait: { manaCosts: b ? [[a], [b[1]]] : [[a]] } })),
  map(seq(alt(lit('with the same name as'), lit('that (has|have) the same name as')), opt(word('a', 'an')), lazy(() => filterPhrase)), ([, a, g]): Suffix | null => (g.plural || (a === undefined) !== (g.f.other === true) || g.f.controller !== 'you' || !['battlefield', 'graveyard'].includes(g.f.zone ?? 'battlefield') ? null : { trait: { sharesName: g.f } })),
  map(seq(lit('that (shares|share) a color with'), word('a', 'an'), lazy(() => filterPhrase)), ([, , g]): Suffix | null => (g.plural || (g.f.zone ?? 'battlefield') !== 'battlefield' || g.f.controller !== 'you' ? null : { trait: { sharesColor: g.f } })),
  map(seq(alt(word("that's"), lit('that is'), lit('that are')), thatIs), ([, s]) => s),
  // "each creature that isn't an Insect, Rat, or Squirrel".
  map(seq(alt(lit("that isn't"), lit('that is not'), lit("that aren't")), many(map(seq(opt(word('a', 'an')), subtype), ([, s]) => s.subtype), alt(seq(punct(','), opt(word('or'))), word('or')), 1)), ([, subs]) => ({ not: { subtypes: subs } })),
  map(lit("that isn't enchanted"), () => ({ not: { attached: 'enchanted' as const } })),
  map(lit("that isn't equipped"), () => ({ not: { attached: 'equipped' as const } })),
  map(lit("that aren't equipped"), () => ({ not: { attached: 'equipped' as const } })),
  map(lit('with base power or toughness 1'), () => ({ baseEither: 1 })),
  map(seq(lit('with base power'), number, ahead(not(word('or', 'and')))), ([, n]) => ({ basePower: n })),
  map(lit('you own or control'), () => ({ anyOf: [{ controller: 'you' as const }, { owner: 'you' as const }] })),
  map(lit('you own and control'), () => ({ owner: 'you' as const, controller: 'you' as const })),
  map(lit('you control'), () => ({ controller: 'you' as const })),
  youOwn,
  map(lit("you don't control"), () => ({ controller: 'opponent' as const })),
  map(lit("you own but don't control"), () => ({ owner: 'you' as const, controller: 'opponent' as const })),
  map(lit('you do not control'), () => ({ controller: 'opponent' as const })),
  map(lit('(an|each) opponent controls'), () => ({ controller: 'opponent' as const })),
  map(lit('your opponents control'), () => ({ controller: 'opponent' as const })),
  map(lit('opponents control'), () => ({ controller: 'opponent' as const })),
  map(lit('defending player controls'), () => ({ controller: 'defendingPlayer' as const })),
  map(lit('the defending player controls'), () => ({ controller: 'defendingPlayer' as const })),
  map(lit('that player controls'), () => ({ controller: 'thatPlayer' as const })),
  map(lit('that opponent controls'), () => ({ controller: 'thatPlayer' as const })),
  statSuffix('power', 'power'), statSuffix('toughness', 'toughness'), statSuffix('manaValue', 'mana value'),
  map(lit("with mana value no more than its own power"), (): Suffix => ({ mvWithinSourcePower: true })),
  map(lit('with mana value no more than the entering permanent'), (): Suffix => ({ mvWithinIt: true })),
  map(lit('with a name unlike each Aura you control'), (): Suffix => ({ unlikeYourAuras: true })),
  map(lit('that share a card type with the exiled card'), (): Suffix => ({ typeOfExiled: true })),
  map(seq(lit('with power or toughness'), number, alt(map(lit('or less'), () => '<=' as const), map(lit('or greater'), () => '>=' as const))), ([, n, cmp]) => ({ anyOf: [{ power: [cmp, n] as [Comparison, number] }, { toughness: [cmp, n] as [Comparison, number] }] })),
  map(seq(word('with'), keywordName), ([, kw]) => ({ keyword: kw as KeywordId })),
  // "without flying or islandwalk": neither of them. ("... can't block" is static.ts cantBlockThem's to read.)
  map(seq(word('without'), keywordName, word('or'), keywordName, not(lit("can't block"))), ([, a, , b]) => ({ not: { anyOf: [{ keyword: a as KeywordId }, { keyword: b as KeywordId }] } })),
  map(seq(word('without'), keywordName), ([, kw]) => ({ not: { keyword: kw as KeywordId } })),
  // "without a +1/+1 counter on it" (CR 122.1).
  map(seq(word('without'), word('a', 'an'), lazy(() => counterKind), lit('counter on (it|them)')), ([, , kind]) => ({ not: { counters: { kind } } })),
  map(lit('attacking you or a planeswalker you control'), (): Suffix => ({ attackingYou: 'orWalker' })),
  map(lit('attacking you'), (): Suffix => ({ attackingYou: true })),
  map(lit('paired by ~'), (): Suffix => ({ pairedWithSource: true })),
  // (A Mount speaks of itself as "it": CR 702.171c.)
  map(alt(lit('that saddled ~ this turn'), lit('that saddled it this turn')), (): Suffix => ({ crewedSource: true })),
  map(alt(lit('that crewed ~ this turn'), lit('that crewed it this turn')), (): Suffix => ({ crewedSource: true })),
  // Megamorph is a kind of morph (CR 702.37b).
  map(alt(lit('with a morph ability'), lit('with morph abilities')), (): Suffix => ({ anyOf: [{ keyword: 'morph' }, { keyword: 'megamorph' }] })),
  map(lit('with a basic land type'), (): Suffix => ({ subtypes: ['Plains', 'Island', 'Swamp', 'Mountain', 'Forest'] })),
  map(seq(lit('that targets you or'), lazy(() => aimedAt)), ([, targets]): Suffix => ({ anyOf: [{ targetsYou: true }, { targets }] })),
  map(lit('that targets you'), (): Suffix => ({ targetsYou: true })),
  map(seq(lit('that targets'), opt(word('only')), lit('~')), ([, only]): Suffix => ({ targets: { nameIsSelf: true }, ...(only === undefined ? {} : { trait: { oneTarget: true } }) })),
  map(seq(lit('that targets'), lazy(() => aimedAt)), ([, targets]): Suffix => ({ targets })),
  map(lit('that no mana was spent to cast'), (): Suffix => ({ noManaSpent: true })),
  map(lit("that wasn't cast from its owner's hand"), (): Suffix => ({ notFromHand: true })),
  map(lit("that aren't enchanted"), (): Suffix => ({ not: { attached: 'enchanted' } })),
  map(lit('(in|from) your graveyard'), () => ({ zone: 'graveyard' as const, controller: 'you' as const })),
  map(lit('(in|from) a graveyard'), () => ({ zone: 'graveyard' as const })),
  map(lit('(in|from) all graveyards'), () => ({ zone: 'graveyard' as const })),
  map(lit('(in|from) graveyards'), () => ({ zone: 'graveyard' as const })),
  map(lit("(in|from) your opponents' graveyards"), () => ({ zone: 'graveyard' as const, controller: 'opponent' as const })),
  map(lit("(in|from) defending player's graveyard"), () => ({ zone: 'graveyard' as const, controller: 'defendingPlayer' as const })),
  map(lit('from that graveyard'), () => ({ zone: 'graveyard' as const, controller: 'thatPlayer' as const })),
  map(lit("(in|from) that player's graveyard"), () => ({ zone: 'graveyard' as const, controller: 'thatPlayer' as const })),
  map(lit("(in|from) an opponent's graveyard"), () => ({ zone: 'graveyard' as const, controller: 'opponent' as const })),
  // Your cards in exile, where nobody controls them: the owner stands for the controller (CR 108.4).
  map(lit('you own (in|from) exile'), () => ({ zone: 'exile' as const, controller: 'you' as const })),
  map(lit('that player owns in exile'), () => ({ zone: 'exile' as const, controller: 'thatPlayer' as const })),
  map(lit('(in|from) your hand'), () => ({ zone: 'hand' as const, controller: 'you' as const })),
  map(lit('on the battlefield'), () => ({ zone: 'battlefield' as const })),
  map(lit('other than ~'), () => ({ other: true as const })),
  // Counters, colours, combat and comparisons with another object (filterMore.ts).
  moreSuffix,
  // "named Brass Warden": a card of the same pool, by its name (named.ts).
  namedSuffix,
  // "exiled with ~" (linked.ts, CR 607.2a).
  linkedSuffix,
  craftedSuffix,
);

/** The description with one more exclusion: "nonlegendary, nonland" is none of either. */
export function addNot(f: ObjectFilter, part: ObjectFilter): ObjectFilter | null {
  const prev = f.not ?? {};
  // Exclusions of two kinds ("non-Saga, nonland"): it is none of either.
  const kinds = prev.anyOf ?? Object.entries(prev).map(([k, v]) => ({ [k]: v }) as ObjectFilter);
  const fresh = Object.keys(part)[0] as keyof ObjectFilter;
  if (kinds.length > 0 && kinds.some((x) => Object.keys(x)[0] !== fresh)) return { ...f, not: { anyOf: [...kinds, part] } };
  const next: ObjectFilter = { ...prev };
  for (const [key, value] of Object.entries(part) as [keyof ObjectFilter, unknown][]) {
    const old = prev[key];
    if (old === undefined) (next as Record<string, unknown>)[key] = value;
    else if (Array.isArray(old) && Array.isArray(value)) (next as Record<string, unknown>)[key] = [...old, ...value];
    else return null;
  }
  // not means "matches none of these"; two fields inside it would mean "not both".
  if (Object.keys(next).length > 1) return null;
  return { ...f, not: next };
}

const nonTypeWord: P<CardType> = remembered(map(adjectiveWord, (a) => ('nonType' in a ? a.nonType : null)));
const oneSubtype: P<string> = remembered(map(subtype, (s) => (s.plural ? null : s.subtype)));
const cardNoun = word('spell', 'spells', 'card', 'cards', 'permanent', 'permanents');

/** "Commander creature", "noncommander creature" (CR 903.3): a word before a card type; alone it is a noun (nounGroup). */
const commanderKind = map(word('commander', 'noncommander', 'non-commander'), (w): Adj => ({ more: { commander: w === 'commander' } }));
const commanderWord: P<Adj> = beginsWith((t, i, c) => {
  const r = commanderKind(t, i, c);
  return r && typeWord(t, r.i, c) ? r : null;
}, 'commander', 'noncommander', 'non-commander');
const anyOfThem = word('an', 'each', 'all', 'target', 'another');
const manyNoun: P<true> = (t, i, c) => { const n = typeWord(t, i, c) ?? subtype(t, i, c); return n?.v.plural ? { v: true, i: n.i } : null; };
const snowAnd = seq(word('snow', 'legendary'), word('and'), oneSubtype);
const attachedKind = map(word('enchanted', 'equipped'), (w): Adj => ({ more: { attached: w as 'enchanted' | 'equipped' } }));
/** "Attacking or blocking" is either; any other adjective is one word. */
const adjective: P<Adj> = alt<P<Adj>[]>(
  // CR 701.60b, 702.171b, 702.112b.
  map(word('suspected', 'saddled', 'renowned'), (w): Adj => ({ more: { designation: w as 'suspected' | 'saddled' | 'renowned' } })),
  commanderWord,
  // "Enchanted creature or enchantment creature": a creature of either kind (CR 303.4).
  map(seq(word('enchanted'), word('creature', 'creatures'), word('or', 'and'), word('enchantment'), ahead(word('creature', 'creatures'))), () => ({ more: { anyOf: [{ attached: 'enchanted' as const }, { types: ['enchantment' as const] }] } })),
  map(seq(word('attacking'), punct(','), lit('blocking'), opt(punct(',')), lit('or tapped')), () => ({ more: { anyOf: [{ attacking: true as const }, { blocking: true as const }, { tapped: true as const }] } })),
  map(lit('blocking or blocked'), () => ({ more: { anyOf: [{ blocking: true as const }, { attacking: true as const, blocked: true as const }] } })),
  map(lit('attacking or tapped'), () => ({ more: { anyOf: [{ attacking: true as const }, { tapped: true as const }] } })),
  map(lit('tapped or blocking'), () => ({ more: { anyOf: [{ tapped: true as const }, { blocking: true as const }] } })),
  map(seq(word('nonattacking'), opt(seq(punct(','), word('nonblocking')))), ([, also]) => ({ more: { not: also === undefined ? { attacking: true as const } : { anyOf: [{ attacking: true as const }, { blocking: true as const }] } } })),
  map(lit('attacking or blocking'), () => ({ more: { anyOf: [{ attacking: true as const }, { blocking: true as const }] } })),
  // "a noncreature or Dragon spell", "a Hero or noncreature spell": either half.
  map(seq(nonTypeWord, word('or'), oneSubtype, ahead(cardNoun)), ([type, , sub]) => ({ more: { anyOf: [{ not: { types: [type] } }, { subtypes: [sub] }] } })),
  map(seq(oneSubtype, word('or'), nonTypeWord, ahead(cardNoun)), ([sub, , type]) => ({ more: { anyOf: [{ subtypes: [sub] }, { not: { types: [type] } }] } })),
  // "Land and/or legendary permanent cards": either.
  map(seq(word('land'), alt(lit('and/or'), lit('and / or'), word('or')), word('legendary'), ahead(lit('permanent cards'))), () => ({ more: { anyOf: [{ types: ['land' as const] }, { supertypes: ['legendary' as const] }] } })),
  // "a legendary or Rat card": either.
  map(seq(word('legendary'), word('or'), oneSubtype, ahead(cardNoun)), ([, , sub]) => ({ more: { anyOf: [{ supertypes: ['legendary' as const] }, { subtypes: [sub] }] } })),
  // "an instant, sorcery, or Villain spell", "an instant or sorcery or Villain spell".
  map(seq(lit('artifact , enchantment , or legendary'), ahead(cardNoun)), () => ({ more: { anyOf: [{ types: ['artifact' as const, 'enchantment' as const] }, { supertypes: ['legendary' as const] }] } })),
  map(seq(lit('instant , sorcery ,'), word('or'), oneSubtype, ahead(cardNoun)), ([, , sub]) => ({ more: { anyOf: [{ types: ['instant' as const, 'sorcery' as const] }, { subtypes: [sub] }] } })),
  // "Snow and Zombie creatures": either (several of them, so none has to be both).
  beginsWith((t, i, c) => { const r = snowAnd(t, i, c); return r && manyNoun(t, r.i, c) ? { v: { more: { anyOf: [{ supertypes: [r.v[0] as Supertype] }, { subtypes: [r.v[2]] }] } }, i: r.i } : null; }, 'snow', 'legendary'),
  // "a red or green creature", "white, blue, or black", "black and/or green" (CR 105.2).
  map(many(colorWord, alt(eitherJoin, lit('and / or')), 2), (colorsAny): Adj => ({ colorsAny })),
  adjectiveWord,
  // "Whenever an enchanted creature dies": any of them. Without the article it is the one the source is on (Ref enchanted).
  // So with "each equipped creature", "target equipped creature" and the plural, "equipped creatures you control", "equipped Warriors".
  beginsWith((t, i, c) => ((i > 0 && anyOfThem(t, i - 1, c)) || manyNoun(t, i + 1, c) ? attachedKind(t, i, c) : null), 'enchanted', 'equipped'),
  // "a 1/1 creature": that power and that toughness.
  tok((tk): Adj | null => (tk.k === 'pt' && /^\d+$/.test(tk.p) && /^\d+$/.test(tk.t) ? { more: { power: ['=', Number(tk.p)], toughness: ['=', Number(tk.t)] } } : null)),
);

/** The comma of "non-Saga, nonland permanent": only between two exclusions. */
export const betweenNon: P<unknown> = (t, i) => {
  const non = (k: number): boolean => { const tk = t[k]; return tk?.k === 'word' && /^non-?[a-z]/.test(tk.w); };
  const tk = t[i];
  return tk?.k === 'punct' && tk.p === ',' && non(i - 1) && non(i + 1) ? { v: null, i: i + 1 } : null;
};

const leadWord = opt(alt(map(word('another'), () => 'another'), map(word('other'), () => 'other')));
const adjectives = many(adjective, opt(betweenNon));
const suffixes = many(suffix);
/** The whole phrase. The value also says whether its noun was plural. */
/** "Suspended card you own": in exile, with suspend and a time counter (CR 702.62b); whose it is, nobody controlling it there, its owner says (CR 108.4). */
const suspendedCard: P<{ f: ObjectFilter; plural: boolean }> = map(seq(word('suspended'), word('card', 'cards'), opt(lit('you own'))), ([, noun, own]) =>
  ({ f: { keyword: 'suspend' as const, counters: { kind: 'time' }, zone: 'exile' as const, ...(own ? { controller: 'you' as const } : {}) }, plural: noun === 'cards' }));
export const filterPhrase: P<{ f: ObjectFilter; plural: boolean }> = remembered((t, i, c) => {
  if (t[i]?.k === 'word' && t[i].w === 'suspended') return suspendedCard(t, i, c);
  const lead = leadWord(t, i, c) as { v: string | undefined; i: number };
  const adjs = adjectives(t, lead.i, c) as { v: Adj[]; i: number };
  const nouns = nounGroup(t, adjs.i, c);
  if (!nouns) return null;
  const sufs = suffixes(t, nouns.i, c) as { v: Suffix[]; i: number };
  let f: ObjectFilter = {};
  if (lead.v !== undefined) f.other = true;
  for (const a of adjs.v) {
    let next: ObjectFilter | null = f;
    if ('tapped' in a) next = { ...f, tapped: a.tapped };
    else if ('attacking' in a) next = { ...f, attacking: true };
    else if ('blocking' in a) next = { ...f, blocking: true };
    else if ('token' in a) next = { ...f, token: a.token };
    else if ('supertype' in a) next = { ...f, supertypes: [...(f.supertypes ?? []), a.supertype] };
    else if ('color' in a) next = { ...f, colors: [...(f.colors ?? []), a.color] };
    else if ('colorsAny' in a) next = f.colors ? null : { ...f, colors: a.colorsAny };
    else if ('colorless' in a) next = { ...f, colorless: true };
    else if ('nonType' in a) next = addNot(f, { types: [a.nonType] });
    else if ('nonSuper' in a) next = addNot(f, { supertypes: [a.nonSuper] });
    else if ('nonColor' in a) next = addNot(f, { colors: [a.nonColor] });
    else if ('nonSub' in a) next = addNot(f, { subtypes: [a.nonSub] });
    else if ('nonCombat' in a) next = addNot(f, { [a.nonCombat]: true });
    else if ('more' in a) next = (a.more.anyOf && f.anyOf) || (a.more.trait && f.trait) || (a.more.not && f.not) ? null : { ...f, ...a.more };
    if (next === null) return null;
    f = next;
  }
  // Two supertypes or colours side by side mean both, but the lists mean either.
  if ((f.supertypes?.length ?? 0) > 1 || ((f.colors?.length ?? 0) > 1 && !adjs.v.some((a) => 'colorsAny' in a))) return null;
  let n = nouns.v;
  // "Basic land cards and/or Gate cards": where each noun has its own "card", what stands before the first is said of that one alone. And no card is a basic Gate, no Equipment is equipped ("each equipped creature and Equipment you control", CR 301.5).
  const own = n.anyOf !== undefined && (f.supertypes?.[0] === 'basic' || f.attached === 'equipped' && n.anyOf.some((x) => x.subtypes?.includes('Equipment'))) || t.slice(adjs.i, nouns.i).filter((w) => w.k === 'word' && (w.w === 'card' || w.w === 'cards')).length > 1;
  const { other: lone, ...said } = f;
  if (n.mixed && Object.keys(said).length > 0) return null;
  if (own && Object.keys(said).length > 0) {
    const kinds: ObjectFilter[] = n.anyOf ?? (n.subtypes.length === 0 ? n.types.map((x) => ({ types: [x] })) : n.types.length === 0 ? n.subtypes.map((x) => ({ subtypes: [x] })) : []);
    if (kinds.length < 2 || said.anyOf || said.not && kinds[0]?.not) return null;
    n = { ...n, types: [], subtypes: [], anyOf: [sortFilter({ ...kinds[0], ...said }), ...kinds.slice(1)] };
    f = lone ? { other: true } : {};
  }
  if (n.types.length > 0) f.types = n.types;
  if (n.subtypes.length > 0) f.subtypes = n.subtypes;
  if (n.allTypes) f.allTypes = n.allTypes;
  if (n.allSubtypes) f.allSubtypes = n.allSubtypes;
  if (n.anyOf) {
    if (f.anyOf) return null;
    f.anyOf = n.anyOf;
  }
  if (n.token) {
    if (f.token === false) return null;
    f.token = true;
  }
  if (n.commander) f.commander = true;
  if (n.designation) f.designation = n.designation;
  if (n.zone) f.zone = n.zone;
  if (n.permanentCard) {
    const next = addNot(f, { types: ['instant', 'sorcery'] });
    if (next === null) return null;
    f = next;
  }
  // "Artifact, enchantment, or creature with flying": only creatures fly, so that is said of the last kind alone (CR 302.4, 702.9a).
  const before = lastIsCreature(n);
  const aboutCreatures = before === null ? [] : sufs.v.filter((s) => ofCreaturesOnly(s));
  if (before !== null && aboutCreatures.length > 0) {
    // "Modified artifact or creature with flying": what an adjective has put among the alternatives already would be lost.
    if (f.anyOf && !n.anyOf) return null;
    const mine: ObjectFilter = { types: ['creature'] };
    for (const s of aboutCreatures) for (const [key, value] of Object.entries(s)) {
      if (key in mine) return null;
      (mine as Record<string, unknown>)[key] = value;
    }
    delete f.types;
    f.anyOf = [...before, sortFilter(mine)];
  }
  for (const s of sufs.v) {
    if (aboutCreatures.includes(s)) continue;
    if (s.not) {
      // "without flying": never mixed with "non-" words, since not means "matches none of these".
      const next = addNot(f, s.not);
      if (next === null) return null;
      f = next;
      continue;
    }
    for (const [key, value] of Object.entries(s)) {
      const old = (f as Record<string, unknown>)[key];
      if (old !== undefined && JSON.stringify(old) !== JSON.stringify(value) && key !== 'zone') return null;
      (f as Record<string, unknown>)[key] = value;
    }
  }
  // "Land creatures and/or creatures you control with menace": which of the two has menace, nothing here keeps.
  if (n.mixed && Object.keys(f).some((k) => !['anyOf', 'controller', 'zone', 'other', 'owner'].includes(k))) return null;
  return { v: { f: sortFilter(f), plural: n.plural }, i: sufs.i };
});

/** Keywords that do something for creatures alone; flash, ward or cycling could be meant of any card beside them. */
const CREATURE_KEYWORDS: ReadonlySet<string> = new Set(['flying', 'reach', 'trample', 'firstStrike', 'doubleStrike', 'vigilance', 'menace', 'defender', 'haste', 'shadow', 'horsemanship', 'fear', 'intimidate', 'skulk']);
/** "with flying", "without flying", "with power 4 or greater": what only a creature can be asked. */
const ofCreaturesOnly = (s: ObjectFilter): boolean => {
  const keys = Object.keys(s);
  if (keys.length !== 1) return false;
  if (s.not) return ofCreaturesOnly(s.not) && s.not.not === undefined;
  return s.power !== undefined || s.toughness !== undefined || (typeof s.keyword === 'string' && CREATURE_KEYWORDS.has(s.keyword));
};
/** Of a list of kinds that ends in "or creature": the kinds before it; null for any other noun. */
const lastIsCreature = (n: Noun): ObjectFilter[] | null => {
  if (n.mixed || n.allTypes || n.allSubtypes) return null;
  if (n.anyOf) {
    const end = n.anyOf[n.anyOf.length - 1] as ObjectFilter;
    return n.types.length + n.subtypes.length === 0 && Object.keys(end).length === 1 && end.types?.length === 1 && end.types[0] === 'creature' ? n.anyOf.slice(0, -1) : null;
  }
  return n.types.length > 1 && n.subtypes.length === 0 && n.types[n.types.length - 1] === 'creature' ? [{ types: n.types.slice(0, -1) }] : null;
};

/** What a spell is aimed at: "a creature", "a permanent you control" (CR 115.1). Of the battlefield only. */
const aimedAt: P<ObjectFilter> = alt(map(lit('~'), (): ObjectFilter => ({ nameIsSelf: true })), map(seq(word('a', 'an'), filterPhrase), ([, { f, plural }]) => {
  const { zone, ...rest } = f;
  return plural || (zone !== undefined && zone !== 'battlefield') || rest.commander ? null : sortFilter(rest);
}));

/** Fields in one fixed order, so equal filters are equal JSON. */
export function sortFilter(f: ObjectFilter): ObjectFilter {
  const order: (keyof ObjectFilter)[] = ['types', 'subtypes', 'allTypes', 'allSubtypes', 'supertypes', 'colors', 'colorless', 'not', 'controller', 'tapped',
    'other', 'token', 'attacking', 'blocking', 'blocked', 'commander', 'owner', 'keyword', 'power', 'toughness', 'manaValue', 'zone', 'onStack', 'nameIsSelf', 'namedAsSelf', 'sameNameAsSource', 'name',
    'attached', 'attachedBy', 'attachedKind', 'attachedTo', 'counters', 'damaged', 'plain', 'colorCount', 'inCombatWith', 'foughtIt', 'dealtDamageTo', 'wasDealtDamage', 'hasDealtDamage', 'powerVs', 'sharesTypeWith', 'kinOf', 'sharesNameWith', 'cardTypes', 'notRef', 'anyOf', 'manaValueX', 'manaValueVs', 'goaded', 'faceDown', 'designation', 'xCost', 'enteredThisTurn', 'baseEither', 'basePower', 'powerIs', 'parity', 'diedThisTurn', 'manaValueAmong', 'manaValueYard', 'attackingYou', 'attackingFoe', 'attackingThat', 'chosenType', 'chosenColor', 'chosenName', 'linkedTo', 'mvWithinSourcePower', 'mvWithinIt', 'unlikeYourAuras', 'typeOfExiled', 'onSource', 'notFromHand', 'noManaSpent', 'targetsYou', 'pairedWithSource', 'unpaired', 'crewedSource'];
  const out: Record<string, unknown> = {};
  // "Each other creature that shares a creature type with it": other than it, which need not be the source.
  if (f.sharesNameWith && f.other && !f.notRef) { const { other: _o, ...rest } = f; return sortFilter({ ...rest, notRef: f.sharesNameWith }); }
  if (f.sharesTypeWith && f.other && !f.notRef) { const { other: _o, ...rest } = f; return sortFilter({ ...rest, notRef: f.sharesTypeWith }); }
  for (const key of order) if (f[key] !== undefined) out[key] = key === 'not' ? sortFilter(f.not as ObjectFilter) : f[key];
  // Never lose a field this list has not heard of: a description without it would fit too much.
  for (const [key, v] of Object.entries(f)) if (v !== undefined && !(key in out)) out[key] = v;
  return out as ObjectFilter;
}
LATER.filter = filterPhrase;

/** "another creature or an artifact": two descriptions, and only the first leaves the card itself out. */
export const anotherOr: P<ObjectFilter> = map(seq(word('another'), filterPhrase, word('or'), word('a', 'an'), filterPhrase), ([, a, , , b]) =>
  (a.plural || b.plural || a.f.controller !== undefined || b.f.controller !== undefined || a.f.zone !== undefined || b.f.zone !== undefined ? null : { anyOf: [sortFilter({ ...a.f, other: true }), b.f] }));
/** "Up to" of a search is kept where it matters: of cards of no stated quality, as many as said must be found otherwise (CR 701.23d). */
export const bareSearch = (filter: ObjectFilter, upTo: true | undefined): { upTo?: true } => (upTo && Object.keys(filter).length === 0 ? { upTo: true } : {});
