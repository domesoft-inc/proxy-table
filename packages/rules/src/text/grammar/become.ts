// "Becomes", "loses", base power and toughness, switching them (CR 613.1d-f, 613.4, 205.1a-b,
// 105.3): as an instruction of a resolving effect (StepIR become) and as what a static ability
// does to the permanents it is about (StaticIR in layers 4 to 7). effect.ts lists becomeClauses
// among its clauses and becomeAcross among the instructions of several sentences; static.ts lists
// becomeChange among the changes of a static ability.
//
// What the words mean, by the rules:
//  - "becomes a green Elk creature": the card types and the subtypes are replaced (CR 205.1a),
//    and the colour (CR 105.3). "becomes a Frog": only the creature types are replaced.
//  - "in addition to its other types", "It's still a land", "becomes an artifact creature": every
//    type it had stays (CR 205.1b). "in addition to its other colors and types": the colours too.
//  - A colour said together with "in addition to its other types" could be meant either way: not read.
//  - "with base power and toughness 3/3" and "becomes a 3/3 ...": layer 7b (CR 613.4b).
import type { Color } from '@proxytable/shared';
import type { AbilityIR, BecomeMod, Duration, KeywordId, Quantity, Ref, StaticIR, StepIR } from '../../ir.js';
import { LANDWALKS } from './vocab.js';
import { ARTIFACT_SUBTYPES, BASIC_LAND_MANA, keywordAbility, LAND_SUBTYPES, OTHER_SUBTYPES } from '../../ir.js';
import type { CardType } from '../../state.js';
import type { Token } from '../lexer.js';
import type { P, ParseCtx } from './kit.js';
import { alt, lazy, lit, longest, many, map, not, number, opt, punct, seq, tok, word } from './kit.js';
import { duration } from './duration.js';
import { tokenName } from './token.js';
import type { KeywordRead } from './keyword.js';
import { betweenNon, filterPhrase } from './filter.js';
import { keywordItems, keywordList } from './keyword.js';
import { itRef, objectRef } from './target.js';
import { CARD_TYPES, KNOWN_SUBTYPES, besidesTypes, colorWord, keywordName, PLAIN_KEYWORDS, singular, subtype, subtypeWord } from './vocab.js';

type Steps = StepIR[];
type Affected = Extract<StaticIR, { layer: unknown }>['affected'];

// ---------------------------------------------------------------------------------------------
// What it becomes
// ---------------------------------------------------------------------------------------------

/** "3/3" as a base power and toughness: plain numbers, no sign. */
const basePT: P<[number, number]> = tok((tk) => (tk.k === 'pt' && /^\d+$/.test(tk.p) && /^\d+$/.test(tk.t) ? [Number(tk.p), Number(tk.t)] : null));
/** The same, or "X/X" with a "where X is ..." to say what X is (CR 107.3). */
const sizePT: P<[Quantity, Quantity]> = alt<P<[Quantity, Quantity]>[]>(basePT,
  // "Each equal to X plus 1" (CR 107.3).
  map(seq(lit('each equal to x plus'), number), ([, n]): [Quantity, Quantity] => [{ minus: [{ x: true }, 0 - n] }, { minus: [{ x: true }, 0 - n] }]),
  tok((tk) => (tk.k === 'pt' && tk.p.toLowerCase() === 'x' && tk.t.toLowerCase() === 'x' ? [{ x: true }, { x: true }] : null)));

/** "red", "red and white", "white, blue, and black". */
const colorList: P<Color[]> = (t, i, c) => {
  const first = colorWord(t, i, c);
  if (!first) return null;
  const out = [first.v];
  let at = first.i;
  for (;;) {
    const next = seq(alt(seq(punct(','), word('and')), punct(','), word('and')), colorWord)(t, at, c);
    if (!next) break;
    out.push(next.v[1]);
    at = next.i;
  }
  return { v: out, i: at };
};

/** A card type a permanent can be, singular or plural. */
export const typeWord: P<CardType> = tok((tk) => {
  if (tk.k !== 'word') return null;
  const w = singular(tk.w).w as CardType;
  return CARD_TYPES.includes(w) && w !== 'instant' && w !== 'sorcery' ? w : null;
});

const KNOWN = new Set(KNOWN_SUBTYPES.map((s) => s.toLowerCase()));

interface Spec {
  article: boolean;
  pt: [Quantity, Quantity] | null;
  colors: Color[];
  /** "a colorless land" (CR 105.2c). */
  colorless: boolean;
  /** "named Plain Citizen" (CR 612.8): static abilities only. */
  named: string | null;
  subtypes: string[];
  types: CardType[];
  /** What the text says is kept: the types, the colours and the types, or nothing said. */
  keeps: 'types' | 'colorsAndTypes' | 'still' | null;
  /** "with haste": keywords it has for as long (CR 613.1f). */
  keywords: KeywordRead[];
/** 'with "Whenever this creature attacks, ..."': an ability it has for as long. */
  quoted: AbilityIR[];
  legendary: boolean;
  /** "with all creature types" (CR 205.3m). */
  every: boolean;
  noEquipment?: true;
}

const inAddition: P<'types' | 'colorsAndTypes' | 'still'> = alt(
  // compile.ts's words for "It's still a land": the types are kept, and a colour said with it is the new colour (CR 105.3, 205.1b).
  map(lit('in addition to its other card types'), () => 'still' as const),
  map(lit('in addition to (its|their) other colors and types'), () => 'colorsAndTypes' as const),
  map(besidesTypes, () => 'types' as const),
);
/** Of each of the things that become it, its own (layers.ts works it out). */
const OWN_MANA_VALUE: Quantity = { stat: 'manaValue', of: { t: 'self' } };
const withBase: P<[Quantity, Quantity]> = alt<P<[Quantity, Quantity]>[]>(
  map(seq(lit('with base power and toughness'), basePT), ([, pt]) => pt),
  // "an artifact creature with power and toughness each equal to its mana value".
  map(seq(word('with'), opt(word('base')), lit('power and toughness each equal to (its|their) mana value')), () => [OWN_MANA_VALUE, OWN_MANA_VALUE]),
);
const withKeywords: P<KeywordRead[]> = map(seq(word('with'), keywordItems), ([, ks]) => ks);
const listedKeywords: P<KeywordRead[]> = map(seq(punct(','), keywordItems), ([, ks]) => (ks.length > 1 ? ks : null));
const noLonger = lit("that's no longer an equipment");
const allTypes = alt(lit('and all creature types'), lit('with all creature types'));
/** "that's still a land", in the same sentence (CR 205.1b). */
const stillHere = seq(alt(lit("that's"), lit('that is'), lit("that're"), lit('that are')), word('still'), opt(word('a', 'an')), word('land', 'lands'));

const QUOTED = seq(alt(lit('and gains'), word('with', 'and')), tok((tk) => (tk.k === 'quote' ? tk.text : null)));
/** 'with "Whenever this creature attacks, ..."' or, after keywords, 'and "..."': read as abilities of what it becomes; one that is not read whole is not read at all. */
const withQuoted: P<AbilityIR[]> = (t, i, c) => {
  const r = QUOTED(t, i, c);
  if (!r) return null;
  const abilities = c.compileQuoted(r.v[1]);
  return abilities.length === 0 ? null : { v: abilities, i: r.i };
};

/** "a 2/2 red and white Clown creature", "green Elk creature with base power and toughness 3/3", "black Zombies in addition to their other colors and types". */
const spec: P<Spec> = (t, i, c) => {
  let at = i;
  const article = word('a', 'an')(t, at, c);
  if (article) at = article.i;
  const legendary = word('legendary')(t, at, c);
  if (legendary) at = legendary.i;
  let pt: [Quantity, Quantity] | null = null;
  const lead = sizePT(t, at, c);
  if (lead) { pt = lead.v; at = lead.i; }
  const colors = colorList(t, at, c);
  if (colors) at = colors.i;
  const colorless = colors ? null : word('colorless')(t, at, c);
  if (colorless) at = colorless.i;
  const subtypes: string[] = [];
  let known = true;
  for (;;) {
    const r = subtypeWord(c.ownSubtypes)(t, at, c);
    if (!r) break;
    const lower = r.v.subtype.toLowerCase();
    if (!KNOWN.has(lower) && !c.ownSubtypes.some((s) => s.toLowerCase() === lower)) known = false;
    subtypes.push(r.v.subtype);
    at = r.i;
  }
  const types: CardType[] = [];
  for (;;) {
    const r = typeWord(t, at, c);
    if (!r) break;
    if (!types.includes(r.v)) types.push(r.v);
    at = r.i;
  }
  if (subtypes.length === 0 && types.length === 0) return null;
  let keeps: Spec['keeps'] = null;
  let keywords: KeywordRead[] = [];
  let quoted: AbilityIR[] = [];
  let every = false;
  let named: string | null = null;
  let afterBase = false;
  let noEquipment = false;
  for (let round = 0; round < 5; round++) {
    const all = every ? null : allTypes(t, at, c);
    if (all) { every = true; at = all.i; continue; }
    const stays = keeps === null ? stillHere(t, at, c) : null;
    if (stays) { keeps = 'types'; at = stays.i; continue; }
    // "A 4/4 Spirit artifact creature that's no longer an Equipment."
    const shed = noEquipment ? null : noLonger(t, at, c);
    if (shed) { noEquipment = true; at = shed.i; continue; }
    const base = pt === null ? withBase(t, at, c) : null;
    if (base) { pt = base.v; at = base.i; afterBase = true; continue; }
    // "With base power and toughness 8/8, flying, and first strike": one list.
    const has = keywords.length === 0 ? withKeywords(t, at, c) ?? (base === null && pt !== null && afterBase ? listedKeywords(t, at, c) : null) : null;
    if (has) { keywords = has.v; at = has.i; continue; }
    const says = quoted.length === 0 ? withQuoted(t, at, c) : null;
    if (says) { quoted = says.v; at = says.i; continue; }
    const called: { v: string; i: number } | null = named === null ? tokenName(t, at, c) : null;
    if (called) { named = called.v; at = called.i; continue; }
    if (keeps !== null) continue;
    const kept: { v: 'types' | 'colorsAndTypes' | 'still'; i: number } | null = inAddition(t, at, c);
    if (kept) { keeps = kept.v; at = kept.i; }
  }
  // A capitalised word with no article, no card type and nothing else that says a type is meant
  // may be an adjective of the card's own making ("is Unblockable"): only subtypes known as such.
  // Two such words, or the name of a card ("Enchanted permanent is a Moon Ring"), are a card's name: a copy of it, not two creature types.
  if (!known && types.length === 0 && keeps === null && pt === null && (!article || subtypes.length > 1 || c.names?.some((n) => n.toLowerCase() === subtypes.join(' ').toLowerCase()))) return null;
  return { v: { article: article !== null, pt, colors: colors?.v ?? [], colorless: colorless !== null, named, subtypes, types, keeps, keywords, quoted, legendary: legendary !== null, every, ...(noEquipment ? { noEquipment: true as const } : {}) }, i: at };
};

const gains = (ks: readonly KeywordRead[]): BecomeMod => ({ layer: '6', modify: { k: 'addAbilities', abilities: ks.map(({ kw, ...rest }) => keywordAbility(kw, rest)) } });

const isArtifactCreature = (types: readonly CardType[]): boolean => types.length === 2 && types.includes('artifact') && types.includes('creature');

/** The changes a spec stands for, in layer order; still: a following sentence says a type is kept ("It's still a land"). null: not read. */
function specMods(s: Spec, still: boolean): BecomeMod[] | null {
  const out: BecomeMod[] = s.named === null ? [] : [{ layer: '3', modify: { k: 'setName', name: s.named } }];
  if (s.colorless && s.keeps !== null) return null;
  const keepsTypes = s.keeps !== null || still || isArtifactCreature(s.types);
  // "becomes a black Zombie in addition to its other types": black as well, or black only? Not guessed.
  if (s.keeps === 'types' && s.colors.length > 0) return null;
  if (s.legendary && !keepsTypes && (s.types.length === 0 || s.subtypes.length === 0)) return null;
  if (keepsTypes) out.push({ layer: '4', modify: { k: 'addTypes', supertypes: s.legendary ? ['legendary'] : [], types: s.types, subtypes: s.subtypes } });
  else if (s.types.length === 0) {
    // "becomes a Treasure", "becomes a Forest": an artifact or land type, not a creature type (CR 205.3, 305.7). Not read.
    if (s.subtypes.some((x) => OTHER_SUBTYPES.has(x.toLowerCase()))) return null;
    if (s.subtypes.length > 0) out.push({ layer: '4', modify: { k: 'setTypes', supertypes: null, types: null, subtypes: s.subtypes, creatureTypes: true } });
  }
  // "becomes a 2/2 creature with all creature types": what it was goes, unless the next sentence keeps it.
  else if (s.every) return null;
  // "Becomes an enchantment": the other card types go, and with them the subtypes that were theirs (CR 205.1a; layers.ts).
  // "Becomes a creature" with no creature type: whether it keeps those it had is not worked out.
  else if (s.subtypes.length === 0 && s.types.includes('creature')) return null;
  else if (s.subtypes.length === 0) out.push({ layer: '4', modify: { k: 'setTypes', supertypes: null, types: s.types, subtypes: null } });
  else {
    out.push({ layer: '4', modify: { k: 'setTypes', supertypes: null, types: s.types, subtypes: s.subtypes } });
    // "Becomes a legendary 4/4 red Dragon creature" (CR 205.4b): supertypes it had it keeps.
    if (s.legendary) out.push({ layer: '4', modify: { k: 'addTypes', supertypes: ['legendary'], types: [], subtypes: [] } });
  }
  if (s.noEquipment) out.push({ layer: '4', modify: { k: 'removeTypes', supertypes: [], types: [], subtypes: ['Equipment'] } });
  if (s.every) out.push({ layer: '4', modify: { k: 'everyCreatureType' } });
  if (s.colors.length > 0) out.push({ layer: '5', modify: s.keeps === 'colorsAndTypes' ? { k: 'addColors', colors: s.colors } : { k: 'setColors', colors: s.colors } });
  if (s.colorless) out.push({ layer: '5', modify: { k: 'setColors', colors: [] } });
  if (s.pt) out.push({ layer: '7b', modify: { k: 'setPT', power: s.pt[0], toughness: s.pt[1] } });
  const has = [...s.keywords.map(({ kw, ...rest }) => keywordAbility(kw, rest)), ...s.quoted];
  if (has.length > 0) out.push({ layer: '6', modify: { k: 'addAbilities', abilities: has } });
  return out;
}

// ---------------------------------------------------------------------------------------------
// The parts of a sentence
// ---------------------------------------------------------------------------------------------

const losesAll: P<BecomeMod[]> = map(seq(word('lose', 'loses'), lit('all abilities'), opt(lit('except mana abilities'))), ([, , mana]) => [{ layer: '6' as const, modify: { k: 'removeAbilities' as const, which: 'all' as const, ...(mana ? { exceptMana: true as const } : {}) } }]);
/** "Lose all land types and abilities" (CR 305.7): basic land types and what they give, then every ability. */
const losesLand: P<BecomeMod[]> = map(seq(word('lose', 'loses'), lit('all land types and abilities')), (): BecomeMod[] =>
  [{ layer: '4', modify: { k: 'setTypes', supertypes: null, types: null, subtypes: [], landTypes: true } }, { layer: '6', modify: { k: 'removeAbilities', which: 'all' } }]);
/** Any keyword can be lost, also one that says more: every protection, every ward (CR 613.1f). */
const lostKeywords: P<KeywordId[]> = map(many(keywordName, alt(seq(punct(','), word('and')), punct(','), word('and')), 1), (ks) => (ks.every((k) => PLAIN_KEYWORDS.has(k) || k === 'flanking' || k === 'protection' || k === 'ward') ? ks : null));
/** "loses all landwalk abilities" (CR 702.14a). */
const losesLandwalk: P<BecomeMod[]> = map(seq(word('lose', 'loses'), lit('all landwalk abilities')), () => [{ layer: '6' as const, modify: { k: 'removeAbilities' as const, which: [...LANDWALKS] } }]);
const losesKeywords: P<BecomeMod[]> = map(seq(word('lose', 'loses'), lostKeywords), ([, ks]) => [{ layer: '6' as const, modify: { k: 'removeAbilities' as const, which: ks } }]);
/** "lose hexproof and shroud and can't have hexproof or shroud" (CR 113.11): the same keywords twice, or it is not read. */
const barsKeywords: P<BecomeMod[]> = map(seq(word('lose', 'loses'), keywordList, lit("and can't have"), opt(lit('or gain')), alt(map(seq(keywordList, word('or'), keywordList), ([a, , b]) => [...a, ...b]), keywordList)), ([, ks, , , no]) =>
  (ks.length === no.length && ks.every((k) => no.includes(k)) ? [{ layer: '6' as const, modify: { k: 'removeAbilities' as const, which: ks, barred: true as const } }] : null));
const setPT = (power: Quantity | null, toughness: Quantity | null): BecomeMod[] => [{ layer: '7b', modify: { k: 'setPT', power, toughness } }];
const hasBase: P<BecomeMod[]> = alt(
  map(seq(word('has', 'have'), lit('base power and base toughness each equal to (its|their) mana value')), () => setPT(OWN_MANA_VALUE, OWN_MANA_VALUE)),
  map(seq(word('has', 'have'), lit('base power and toughness'), sizePT), ([, , [p, t]]) => setPT(p, t)),
  map(seq(word('has', 'have'), lit('base power'), number), ([, , n]) => setPT(n, null)),
  map(seq(word('has', 'have'), lit('base toughness'), number), ([, , n]) => setPT(null, n)),
);
/** "have base power and toughness X/X" in an instruction: X is worked out as it runs (CR 107.3, 608.2h). */
const sizedBase: P<BecomeMod[]> = alt(
  // "Its base power becomes equal to the number of Towns you control", in the words sameWords.ts puts it in (CR 613.4b).
  map(seq(word('has'), lit('base power equal to the number of'), lazy(() => filterPhrase)), ([, , f]) => (f.plural && (f.f.zone ?? 'battlefield') === 'battlefield' ? setPT({ count: f.f }, null) : null)),
  map(seq(word('has', 'have'), lit('base power and toughness'), sizePT), ([, , [p, t]]) => setPT(p, t)));
/** "can't have its power or toughness increased": nothing adds to them in layer 7c from then on. */
const noGrowth: P<BecomeMod[]> = map(lit("can't have (its|their) power or toughness increased"), () => [{ layer: '7c' as const, modify: { k: 'noIncrease' as const } }]);
/** "and gains flying", said with something else of the same objects (alone it is effect.ts's own grant). */
const gainsKeywords: P<BecomeMod[]> = map(seq(word('gain', 'gains', 'has', 'have'), keywordItems), ([, ks]) => [gains(ks)]);
const setColor = (verb: P<string>): P<BecomeMod[]> =>
  alt<P<BecomeMod[]>[]>(
    // "~ is all colors", "all Slivers are colorless" (CR 105.2).
    map(seq(verb, alt(map(lit('all colors'), (): Color[] => ['W', 'U', 'B', 'R', 'G']), map(word('colorless'), (): Color[] => []))), ([, colors]) => [{ layer: '5' as const, modify: { k: 'setColors' as const, colors } }]),
    map(seq(verb, colorList, lit('in addition to (its|their) other colors')), ([, colors]) => [{ layer: '5' as const, modify: { k: 'addColors' as const, colors } }]),
    map(seq(verb, colorList, not(inAddition)), ([, colors]) => [{ layer: '5' as const, modify: { k: 'setColors' as const, colors } }]));
const toSpec = (verb: P<string>, still: boolean): P<BecomeMod[]> => map(seq(verb, spec), ([, s]) => specMods(s, still));

/** "gains all creature types", "loses all creature types" (CR 205.3m, 205.1b): set in layer 4. */
const everyKind: P<BecomeMod[]> = map(seq(word('gain', 'gains', 'lose', 'loses'), lit('all creature types')), ([verb]): BecomeMod[] =>
  [{ layer: '4', modify: verb.startsWith('gain') ? { k: 'everyCreatureType' } : { k: 'setTypes', supertypes: null, types: null, subtypes: [], creatureTypes: true } }]);

/** "isn't an artifact": the type goes and with it its subtypes; what else it is stays (CR 205.1a, 205.3g). */
const noArtifact: P<BecomeMod[]> = map(lit("isn't an artifact"), () => [{ layer: '4' as const, modify: { k: 'removeTypes' as const, supertypes: [], types: ['artifact' as const], subtypes: [...ARTIFACT_SUBTYPES] } }]);
/** "becomes an enchantment": that and no other card type, and none of their subtypes (CR 205.1a). */
const onlyEnchantment: P<BecomeMod[]> = map(seq(word('become', 'becomes'), lit('an enchantment'), not(alt(word('creature', 'with'), lit('in addition')))), () => [{ layer: '4' as const, modify: { k: 'setTypes' as const, supertypes: null, types: ['enchantment' as const], subtypes: [] } }]);

/** One thing said of the objects, after their name: "loses all abilities", "becomes a 3/3 Elk creature", "has base power and toughness 1/1". */
const part = (still: boolean): P<BecomeMod[]> => longest(
  losesAll, everyKind, losesLandwalk, losesKeywords, barsKeywords, noGrowth, hasBase, sizedBase, lazy(() => replacesAll(word('become', 'becomes'))), toSpec(word('become', 'becomes'), still), setColor(word('become', 'becomes')), gainsKeywords, noArtifact, onlyEnchantment,
);
/** A sentence that only gives keywords is a grant (StepIR grant), not a become. */
const notOnlyGains = (mods: BecomeMod[]): BecomeMod[] | null => (mods.every((m) => m.modify.k === 'addAbilities') ? null : mods);

const joiner = alt(seq(punct(','), word('and')), word('and'), punct(','));

/** One or more parts joined by "and" and commas. */
const partsWith = (one: P<BecomeMod[]>): P<BecomeMod[]> => (t, i, c) => {
  const first = one(t, i, c);
  if (!first) return null;
  const mods = [...first.v];
  let at = first.i;
  for (;;) {
    const j = joiner(t, at, c);
    if (!j) break;
    const next = one(t, j.i, c);
    if (!next) break;
    mods.push(...next.v);
    at = next.i;
  }
  return { v: mods, i: at };
};

/** "It's still a land." (CR 205.1b), said in a sentence of its own after "becomes". */
const stillA = seq(alt(lit("it's"), lit('it is'), lit("they're"), lit('they are'), lit("that's")), word('still'), opt(word('a', 'an')), typeWord);

/** "a Plains", "Swamps": one basic land type (CR 305.6). */
const basicLandType: P<string> = map(seq(opt(word('a', 'an')), subtype), ([, s]) => (Object.hasOwn(BASIC_LAND_MANA, s.subtype) ? s.subtype : null));
const landTypeMod = (type: string | null, from: string[] | undefined, also: boolean): BecomeMod => ({
  layer: '4', modify: also ? { k: 'addTypes', supertypes: [], types: [], subtypes: type === null ? [] : [type] } : { k: 'setTypes', supertypes: null, types: null, subtypes: type === null ? [] : [type], landTypes: true },
  ...(type === null ? { choice: { k: 'landType' as const, ...(from ? { from } : {}) } } : {}),
});
const keepsOthers = map(opt(lit('in addition to (its|their) other types')), (x) => x !== undefined);
/** "becomes the color of your choice", "becomes an Island", "becomes the basic land type of your choice" (CR 105.3, 205.1a, 305.7, 608.2d). The land types only of what is a land (ofLand). */
const ofChoice: P<BecomeMod[]> = map(seq(word('become', 'becomes'), alt<P<BecomeMod>[]>(
  map(lit('the color of your choice'), (): BecomeMod => ({ layer: '5', modify: { k: 'setColors', colors: [] }, choice: { k: 'color' } })),
  map(lit('the color or colors of your choice'), (): BecomeMod => ({ layer: '5', modify: { k: 'setColors', colors: [] }, choice: { k: 'color', some: true } })),
  map(seq(colorWord, lit('in addition to its other colors')), ([color]): BecomeMod => ({ layer: '5', modify: { k: 'addColors', colors: [color] } })),
  map(lit('the creature type of your choice in addition to its other types'), (): BecomeMod => ({ layer: '4', modify: { k: 'addTypes', supertypes: [], types: [], subtypes: [] }, choice: { k: 'creatureType' } })),
  map(seq(lit('the creature type of your choice'), opt(map(seq(lit('other than'), subtype), ([, s]) => s.subtype))), ([, other]): BecomeMod => ({ layer: '4', modify: { k: 'setTypes', supertypes: null, types: null, subtypes: [], creatureTypes: true }, choice: { k: 'creatureType', ...(other === undefined ? {} : { other }) } })),
  map(seq(lit('the basic land type of your choice'), keepsOthers), ([, also]) => landTypeMod(null, undefined, also)),
  // "Every basic land type in addition to their other types" (CR 305.7).
  map(seq(lit('every basic land type'), keepsOthers), ([, also]): BecomeMod | null => (also ? { layer: '4', modify: { k: 'addTypes', supertypes: [], types: [], subtypes: Object.keys(BASIC_LAND_MANA) } } : null)),
  map(seq(basicLandType, word('or'), basicLandType), ([a, , b]) => landTypeMod(null, [a, b], false)),
  map(seq(basicLandType, not(alt(inAddition, joiner))), ([a]) => landTypeMod(a, undefined, false)),
)), ([, m]) => [m]);
/** Whether what is said of land types is said of lands, and a choice of permanents on the battlefield (a spell has no such effect here). */
function fitsChoice(what: Ref, mods: readonly BecomeMod[]): boolean {
  const f = what.t === 'target' ? what.req.filter : what.t === 'each' ? what.filter : undefined;
  const lands = mods.some((m) => m.choice?.k === 'landType' || (m.modify.k === 'setTypes' && m.modify.landTypes));
  // (A colour is given to a spell as well, CR 105.3. A card in a graveyard or anywhere else is not changed: effects/become.ts.)
  if (!lands) return f?.zone === undefined || f.zone === 'battlefield' || (f.zone === 'stack' && mods.every((m) => !m.choice || m.choice.k === 'color'));
  // "That land becomes a Swamp": it says what it speaks of.
  if (what.t === 'it' && what.noun === 'land') return true;
  return f !== undefined && (f.zone ?? 'battlefield') === 'battlefield' && ((f.types?.join() === 'land') || (f.types === undefined && f.subtypes !== undefined && f.subtypes.every((s) => LAND_SUBTYPES.has(s.toLowerCase()))));
}

// ---------------------------------------------------------------------------------------------
// Instructions of a resolving effect (StepIR become)
// ---------------------------------------------------------------------------------------------

const each_ = opt(word('each'));
const become = (what: Ref, mods: BecomeMod[], dur: Duration | undefined): StepIR => ({ op: 'become', what, mods, dur: dur ?? 'permanent' });

/** "+2/-1" as two numbers. */
const ptChange: P<[number, number]> = tok((tk) => (tk.k === 'pt' && /^[+-]\d+$/.test(tk.p) && /^[+-]\d+$/.test(tk.t) ? [Number(tk.p) + 0, Number(tk.t) + 0] : null));

/** "<objects> loses all abilities and becomes ... [until end of turn]"; with no duration it lasts (CR 611.2a). */
const said = (still: boolean): P<Steps> => alt<P<Steps>[]>(
  map(seq(objectRef, each_, map(partsWith(alt(ofChoice, part(still))), notOnlyGains), opt(duration)), ([what, , mods, dur]) => (fitsChoice(what, mods) ? [become(what, mods, dur)] : null)),
  map(seq(duration, punct(','), objectRef, each_, map(partsWith(alt(ofChoice, part(still))), notOnlyGains)), ([dur, , what, , mods]) => (fitsChoice(what, mods) ? [become(what, mods, dur)] : null)),
);

/** "Creatures your opponents control get -4/-0 and lose all abilities until end of turn": a pump (layer 7c) and the rest, of the same objects. */
const pumpAnd: P<Steps> = map(
  seq(objectRef, each_, word('get', 'gets'), ptChange, joiner, map(partsWith(alt(ofChoice, part(false))), notOnlyGains), duration),
  ([what, , , [p, tg], , mods, dur]): Steps | null => !fitsChoice(what, mods) ? null : [{ op: 'pump', what, p, t: tg, dur }, become({ t: 'it' }, mods, dur)],
);

/** The reference in "that creature's", "target creature's", "~'s", "its": the words with the possessive taken off. */
const possessive: P<Ref> = (t, i, c) => {
  const its = word('its', 'their')(t, i, c);
  if (its) return { v: { t: 'it' }, i: its.i };
  for (let k = i; k < Math.min(t.length, i + 10); k++) {
    const tk = t[k] as Token;
    if (tk.k !== 'word') { if (tk.k === 'self' || betweenNon(t, k, c)) continue; return null; }
    if (tk.w === "'s") {
      // "~'s": the lexer gives the possessive of the card's own name as a word of its own.
      const r = objectRef(t.slice(0, k), i, c);
      return r && r.i === k ? { v: r.v, i: k + 1 } : null;
    }
    if (!tk.w.endsWith("'s")) continue;
    const bare: Token = { ...tk, w: tk.w.slice(0, -2), raw: tk.raw.slice(0, -2) };
    const r = objectRef([...t.slice(0, k), bare], i, c);
    return r && r.i === k + 1 ? { v: r.v, i: k + 1 } : null;
  }
  return null;
};

/** "switch target creature's power and toughness until end of turn" (CR 613.4d). */
const switchPT: P<Steps> = map(seq(word('switch'), possessive, lit('power and toughness'), opt(duration)), ([, what, , dur]) =>
  [become(what, [{ layer: '7d', modify: { k: 'switchPT' } }], dur)]);
/** "Switch the power and toughness of each of up to two target creatures until end of turn." */
const switchEach: P<Steps> = map(seq(lit('switch the power and toughness of'), objectRef, opt(duration)), ([, what, dur]) => [become(what, [{ layer: '7d', modify: { k: 'switchPT' } }], dur)]);

/**
 * "..., but it is a black Zombie in addition to its other colors and types": said of what the
 * instruction before put onto the battlefield, from then on. Only with what it keeps said.
 */
const butItIs: P<Steps> = map(seq(opt(word('but')), itRef, word('is', 'are'), spec), ([, what, , s]) => {
  const mods = s.keeps === null ? null : specMods(s, false);
  return mods === null ? null : [become(what, mods, undefined)];
});

/** What was just put somewhere, as the start of a sentence says it: one, or each of several. */
const whatIs = alt(word("it's"), lit('that creature is'), lit('the creature is'), lit('each of them is'), lit('they are'), lit("they're"), lit('those creatures are'));
/** "It's black and is a Nightmare in addition to its other creature types": black alone, and one type more (CR 105.3, 205.1b). */
const colorAndType: P<BecomeMod[]> = map(seq(colorList, word('and'), opt(word('is', 'are')), word('a', 'an'), subtype, besidesTypes), ([colors, , , , s]) =>
  [{ layer: '4', modify: { k: 'addTypes', supertypes: [], types: [], subtypes: [s.subtype] } }, { layer: '5', modify: { k: 'setColors', colors } }]);
const besideWhatItIs: P<BecomeMod[]> = map(spec, (s) => (s.keeps === null ? null : specMods(s, false)));
/** "It's a black Zombie in addition to its other colors and types.", "Each of them is a 1/1 Spirit with flying in addition to its other types.": the same in a sentence of its own, with "and has no abilities" (CR 613.1f). */
const itsA: P<Steps> = map(seq(whatIs, alt(colorAndType, besideWhatItIs), opt(seq(word('and'), word('has', 'have'), lit('no abilities')))), ([, mods, none]) =>
  [become({ t: 'it' }, none ? [...mods, { layer: '6', modify: { k: 'removeAbilities', which: 'all' } }] : mods, undefined)]);

/** "It has flying and is an Angel in addition to its other types.": an ability and a type more (CR 205.1b, 613.1f). */
const hasAndIs: P<Steps> = map(seq(alt(word('it'), lit('that creature')), word('has'), keywordList, word('and'), word('is'), besideWhatItIs), ([, , ks, , , mods]) =>
  [become({ t: 'it' }, [...mods, gains(ks.map((kw) => ({ kw })))], undefined)]);

/** "They're Zombies in addition to their other types.": of several objects just moved. */
const theyreAlso: P<Steps> = map(seq(lit("they're"), (t, i, c) => { const r = subtype(t, i, c); return r && r.v.plural ? r : null; }, lit('in addition to their other types')), ([, s]): Steps =>
  [become({ t: 'it' }, [{ layer: '4', modify: { k: 'addTypes', supertypes: [], types: [], subtypes: [s.subtype] } }], undefined)]);

/** "and it's goaded" (CR 701.15), after what was said of the same permanent. */
const itsGoaded: P<Steps> = map(seq(alt(lit("it's"), lit('it is'), lit('the token is'), lit('that token is'), lit('the tokens are'), lit('those tokens are'), lit("they're"), lit('they are')), word('goaded'), opt(lit('for the rest of the game'))), ([, , ever]): Steps => [{ op: 'goad', what: { t: 'it' }, ...(ever ? { dur: 'permanent' as const } : {}) }]);

/** "For each of those permanents, choose a different opponent. Each opponent gains control of the permanent for which they were chosen" (CR 608.2d). */
export const handsOut: P<Steps> = map(seq(lit('for each of those'), word('permanents', 'creatures'), punct(','), lit('choose a different opponent'), punct('.'),
  lit('each opponent gains control of the'), word('permanent', 'creature'), lit('for which they were chosen')), (): Steps => [{ op: 'handOut', what: { t: 'it' } }]);

/**
 * "Until end of turn, target creature gets +1/+0 and becomes an artifact in addition to its other
 * types": the second verb is read as a clause of its own, which says no duration; the one the
 * sentence began with is its duration too (CR 611.2a). null when the clause before has none to take.
 */
export function underLeadingDuration(steps: Steps, before: StepIR): Steps | null {
  if (!steps.some((s) => s.op === 'become' && s.dur === 'permanent')) return steps;
  if (before.op !== 'pump' && before.op !== 'grant') return null;
  const dur = before.dur;
  return steps.map((s) => (s.op === 'become' && s.dur === 'permanent' ? { ...s, dur } : s));
}

/**
 * "If ~ is a Spirit, it becomes ...", "..., if ~ is an enchantment, it becomes ...": "it" at the
 * start of an ability that has just spoken of its own source is that source, not the thing a
 * trigger's event was about. In an activated ability there is nothing else "it" could be.
 */
export function settleBecome<T extends { kind: string }>(body: T | null): T | null {
  if (body === null || (body.kind !== 'activated' && body.kind !== 'triggered')) return body;
  const b = body as unknown as { kind: 'activated' | 'triggered'; effect: { steps: Steps }; ifCond?: { c: string; what?: Ref } };
  const first = b.effect.steps[0];
  if (!first) return body;
  const own = (s: StepIR | undefined): StepIR | null => (s && s.op === 'become' && s.what.t === 'it' ? { ...s, what: { t: 'self' } } : null);
  const ofSelf = (cond: { c: string; what?: Ref } | undefined): boolean => cond !== undefined && cond.c === 'is' && cond.what?.t === 'self';
  let steps: Steps | null = null;
  if (b.kind === 'activated' || ofSelf(b.ifCond)) {
    const mine = own(first);
    if (mine) steps = [mine, ...b.effect.steps.slice(1)];
  }
  if (steps === null && first.op === 'if' && ofSelf(first.cond as { c: string; what?: Ref }) && first.then) {
    const mine = own(first.then.steps[0]);
    if (mine) steps = [{ ...first, then: { ...first.then, steps: [mine, ...first.then.steps.slice(1)] } }, ...b.effect.steps.slice(1)];
  }
  return steps === null ? body : ({ ...body, effect: { ...b.effect, steps } } as T);
}

export const becomeClauses: P<Steps>[] = [said(false), pumpAnd, switchPT, switchEach, butItIs, itsA, hasAndIs, theyreAlso, itsGoaded];

/** "~ becomes a 2/2 red and white Clown creature until end of turn. It's still a land.": two sentences, one instruction. */
/** "Choose a creature type other than Wall. Target creature becomes that type until end of turn." (CR 205.3m, 608.2d): the choice is part of the change. */
const becomesThat: P<Steps> = map(seq(opt(word('you')), lit('choose a creature type'), opt(map(seq(lit('other than'), subtype), ([, s]) => s.subtype)), punct('.'), objectRef, word('become', 'becomes'), lit('that type'), opt(duration)), ([, , other, , what, , , dur]): Steps | null => {
  const mods: BecomeMod[] = [{ layer: '4', modify: { k: 'setTypes', supertypes: null, types: null, subtypes: [], creatureTypes: true }, choice: { k: 'creatureType', ...(other === undefined ? {} : { other }) } }];
  return fitsChoice(what, mods) ? [become(what, mods, dur)] : null;
});
export const becomeAcross: P<Steps> = alt(map(seq(said(true), opt(punct('.')), stillA), ([steps]) => steps), becomesThat);

// ---------------------------------------------------------------------------------------------
// What a static ability does (StaticIR)
// ---------------------------------------------------------------------------------------------

/** A static "is a 4/4 Giant Archer creature. It is still a land.": the second sentence belongs to the first. */
const isSpec: P<BecomeMod[]> = (t, i, c: ParseCtx) => {
  const r = seq(word('is', 'are'), spec)(t, i, c);
  if (!r) return null;
  const still = seq(punct('.'), stillA)(t, r.i, c);
  // "is a Wizard in addition to its other types" and "is green in addition to its other colors" are static.ts's own.
  const mods = specMods(r.v[1], still !== null);
  return mods === null ? null : { v: mods, i: still ? still.i : r.i };
};

/**
 * "is an Insect artifact creature with base power and toughness 0/1 and has indestructible, and it loses all other
 * abilities, card types, and creature types" (CR 205.1a, 613.1): what is named replaces the card types and creature
 * types; every ability goes before the ones the same effect gives are added.
 */
const other = seq(lit('all other'), alt(
  map(seq(lit('abilities'), punct(','), lit('card types'), punct(','), lit('and creature types')), () => true),
  map(lit('card types and creature types'), () => false),
  map(alt(lit('card types and abilities'), lit('abilities and card types')), () => true),
  map(lit('card types'), () => false),
));
export const replacesAll = (verb: P<string>): P<BecomeMod[]> => map(
  seq(verb, spec, opt(seq(joiner, gainsKeywords)), joiner, opt(word('it')), word('lose', 'loses'), other), ([, s, has, , , , [, abilities]]) => {
    if (s.keeps !== null || s.types.length === 0 || (s.subtypes.length === 0 && s.types.join() !== 'land') || s.every || s.legendary || s.named !== null) return null;
    // "A colorless land" with no land type named: a land keeps the ones it has (CR 205.1a).
    const out: BecomeMod[] = [{ layer: '4', modify: { k: 'setTypes', supertypes: null, types: s.types, subtypes: s.subtypes.length === 0 ? null : s.subtypes } }];
    if (s.colorless) out.push({ layer: '5', modify: { k: 'setColors', colors: [] } });
    if (s.colors.length > 0) out.push({ layer: '5', modify: { k: 'setColors', colors: s.colors } });
    if (abilities) out.push({ layer: '6', modify: { k: 'removeAbilities', which: 'all' } });
    const given = [...s.keywords.map(({ kw, ...rest }) => keywordAbility(kw, rest)), ...s.quoted];
    if (given.length > 0) out.push({ layer: '6', modify: { k: 'addAbilities', abilities: given } });
    if (has) out.push(...has[1]);
    if (s.pt) out.push({ layer: '7b', modify: { k: 'setPT', power: s.pt[0], toughness: s.pt[1] } });
    return out;
  });

/** One change of a static ability: "lose haste", "loses all abilities", "have base power and toughness 1/1", "is a 4/4 Giant creature". */
export const becomeChange = (who: Affected): P<StaticIR[]> => map(
  longest(losesAll, losesLand, map(seq(word('is', 'are'), lit('all creature types')), (): BecomeMod[] => [{ layer: '4', modify: { k: 'everyCreatureType' } }]), losesKeywords, barsKeywords, hasBase, everyKind, isSpec, replacesAll(word('is', 'are')), setColor(word('is', 'are'))),
  (mods): StaticIR[] => mods.map((m) => ({ layer: m.layer, affected: who, modify: m.modify })),
);
