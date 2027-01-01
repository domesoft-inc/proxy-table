// Keyword abilities as written on a card (CR 702): "Flying", "Ward {2}", "Ward—Pay 3 life",
// "Equip {1}{W}", "Crew 3", "Protection from red", "Enchant creature", "Partner with <name>".
import type { Quantity } from '../../ir.js';
import type { AbilityOf, CostIR, KeywordId, KeywordQuality, ObjectFilter } from '../../ir.js';
import type { Token } from '../lexer.js';
import type { P } from './kit.js';
import { alt, lazy, lit, map, many, not, number, opt, punct, seq, word } from './kit.js';
import { cost } from './cost.js';
import { filterPhrase, sortFilter } from './filter.js';
import { PLAIN_KEYWORDS, colorWord, keywordName } from './vocab.js';
import { kickerX, moreGrantable, moreKeywordReads, wardX } from './keywordsMore.js';
import { castKeywordReads } from './casts.js';
import { copyKeywordReads } from './copyKeywords.js';
import { designationKeywords } from './designations.js';
import { suspendKeywordReads } from './suspend.js';

/** A keyword with its parameter, as the fields of a keyword AbilityIR. */
export interface KeywordRead { kw: KeywordId; n?: number; x?: Quantity; cost?: CostIR; filter?: ObjectFilter; quality?: KeywordQuality; arg?: string; less?: AbilityOf<'activated'>['less']; limit?: 'oncePerTurn' }

const dash = opt(alt(punct('—'), punct('-'), punct(':')));

/** CR 702.16a: "from <quality>": a colour, or a kind of object. "everything" has no filter. */
const protectionQuality: P<ObjectFilter> = alt<P<ObjectFilter>[]>(
  map(colorWord, (color): ObjectFilter => ({ colors: [color] })),
  map(word('multicolored', 'monocolored'), (w): ObjectFilter => ({ colorCount: w === 'multicolored' ? ['>=', 2] : ['=', 1] })),   // CR 105.2
  // From a player: from whatever they control, or own where nobody controls it (CR 702.16k).
  map(alt(lit('each of your opponents'), lit('your opponents')), (): ObjectFilter => ({ controller: 'opponent' })),
  map(word('ring-bearers'), (): ObjectFilter => ({ designation: 'ringBearer' })),   // Anybody's (CR 701.54a).
  map(seq(word('snow'), not(alt(filterPhrase, word('permanents', 'creatures', 'lands')))), (): ObjectFilter => ({ supertypes: ['snow'] })),   // CR 205.4
  // Chosen as the permanent that gives it entered (CR 614.12, 607.2d; statics.ts chosenQuality).
  map(lit('the chosen (color|colour)'), (): ObjectFilter => ({ chosenColor: true })),
  map(alt(lit('each color'), lit('all colors')), (): ObjectFilter => ({ colors: ['W', 'U', 'B', 'R', 'G'] })),
  map(seq(lit('mana value'), number, alt(map(lit('or less'), () => '<=' as const), map(lit('or greater'), () => '>=' as const))), ([, n, cmp]): ObjectFilter => ({ manaValue: [cmp, n] })),
  // rules.ts judges the quality with nothing to compare with and no library: counters, damage and colours only.
  map(filterPhrase, (f) => (f.f.attached || f.f.inCombatWith || f.f.powerVs || f.f.notRef ? null : f.f)),
);

/** The rest of the line, verbatim, for "Partner with <name>" (CR 702.124j). */
const restOfLine: P<string> = (t, i) => {
  if (i >= t.length) return null;
  const parts: string[] = [];
  let at = i;
  while (at < t.length) {
    const tk = t[at] as Token;
    if (tk.k === 'punct' && tk.p === '.' && at === t.length - 1) break;
    parts.push(tk.k === 'word' ? tk.raw : tk.k === 'num' ? String(tk.n) : tk.k === 'self' ? '~' : tk.k === 'punct' ? tk.p : tk.k === 'sym' ? '{' + tk.s + '}' : '');
    at++;
  }
  return { v: parts.join(' ').replace(/ ([,.:;])/g, '$1').trim(), i: at };
};

/** "Equip Knight {1}": also as one more ability that is given. */
const equipKind: P<KeywordRead> = map(seq(word('equip'), filterPhrase, dash, cost), ([, f, , c]) => {
    const { zone, ...what } = f.f;
    // "Equip planeswalker {1}": attached to it as though it were a creature.
    if (!f.plural && zone === undefined && JSON.stringify(what) === '{"types":["planeswalker"]}') return { kw: 'equip' as const, cost: c, filter: what };
    if (f.plural || (zone !== undefined && zone !== 'battlefield') || what.controller !== undefined || (what.types ?? ['creature']).join() !== 'creature') return null;
    return { kw: 'equip' as const, cost: c, filter: sortFilter({ ...what, types: ['creature'] }) };
  });

export const keywordRead: P<KeywordRead> = alt<P<KeywordRead>[]>(
  kickerX,
  // "Ward—Pay life equal to ~'s power": as it is when the ward ability resolves (CR 702.21a, 608.2h).
  map(seq(word('ward'), dash, lit("pay life equal to ~ 's power")), () => ({ kw: 'ward' as const, cost: { parts: [{ k: 'life' as const, n: { stat: 'power' as const, of: { t: 'self' as const } } }] } })),
  lazy(() => wardX),
  map(seq(word('ward'), dash, cost), ([, , c]) => (c.mana?.some((s) => s.kind === 'x') ? null : { kw: 'ward' as const, cost: c })),
  map(seq(word('equip'), dash, cost), ([, , c]) => ({ kw: 'equip' as const, cost: c })),
  // CR 702.6c: "Equip legendary creature {3}", "Equip Knight {1}": only such a creature.
  map(seq(word('equip'), word('commander'), dash, cost), ([, , , c]) => ({ kw: 'equip' as const, cost: c, filter: { types: ['creature' as const], commander: true as const } })),
  equipKind,
  map(seq(word('crew', 'saddle'), number), ([kw, n]) => ({ kw: kw as 'crew' | 'saddle', n })),
  map(seq(word('toxic'), number), ([, n]) => ({ kw: 'toxic' as const, n })),
  map(seq(word('cycling'), dash, cost), ([, , c]) => ({ kw: 'cycling' as const, cost: c })),
  // Typecycling (CR 702.29e): cycling that searches; arg is the kind of land named.
  map(seq(lit('basic landcycling'), dash, cost), ([, , c]) => ({ kw: 'cycling' as const, cost: c, arg: 'basic land' })),
  map(seq(word('landcycling', 'plainscycling', 'islandcycling', 'swampcycling', 'mountaincycling', 'forestcycling'), dash, cost), ([w, , c]) => ({ kw: 'cycling' as const, cost: c, arg: w.slice(0, -'cycling'.length) })),
  map(seq(word('flashback'), dash, cost), ([, , c]) => ({ kw: 'flashback' as const, cost: c })),
  map(seq(word('multikicker'), dash, cost), ([, , c]) => ({ kw: 'multikicker' as const, cost: c })),
  map(seq(word('buyback'), dash, cost), ([, , c]) => ({ kw: 'buyback' as const, cost: c })),
  map(seq(word('overload'), dash, cost), ([, , c]) => ({ kw: 'overload' as const, cost: c })),
  map(seq(word('cleave'), dash, cost), ([, , c]) => ({ kw: 'cleave' as const, cost: c })),
  map(seq(word('awaken'), number, dash, cost), ([, n, , c]) => ({ kw: 'awaken' as const, n, cost: c })),
  map(seq(lit('protection from'), protectionQuality), ([, f]) => ({ kw: 'protection' as const, filter: f })),
  map(lit('protection from everything'), () => ({ kw: 'protection' as const })),
  map(seq(lit('hexproof from'), protectionQuality), ([, f]) => ({ kw: 'hexproof' as const, filter: f })),   // CR 702.11d
  // "Enchant player", "Ascend" (designations.ts).
  ...designationKeywords,
  map(lit('enchant creature with another aura attached to it'), () => ({ kw: 'enchant' as const, filter: { types: ['creature' as const], attached: 'enchanted' as const, attachedOther: true as const } })),
  map(seq(word('enchant'), filterPhrase), ([, f]) => ({ kw: 'enchant' as const, filter: f.f })),
  map(seq(lit('partner with'), restOfLine), ([, name]) => ({ kw: 'partnerWith' as const, arg: name })),
  ...moreKeywordReads,
  ...castKeywordReads,
  ...copyKeywordReads,
  ...suspendKeywordReads,
  map(keywordName, (kw) => (PLAIN_KEYWORDS.has(kw) || kw === 'partner' ? { kw } : null)),
);

/** What the game says a protection is from (ir.ts KeywordQuality). */
const quality: P<KeywordQuality> = alt<P<KeywordQuality>[]>(
  map(lit('each of (its|their) colors'), () => ({ k: 'itsColors' as const })),
  map(seq(lit('each color among'), filterPhrase), ([, f]) => (f.plural && (f.f.zone ?? 'battlefield') === 'battlefield' ? { k: 'colorsAmong' as const, of: f.f } : null)),
  map(seq(lit('each mana value among'), filterPhrase), ([, f]) => (f.plural && (f.f.zone ?? 'battlefield') === 'battlefield' ? { k: 'manaValuesAmong' as const, of: f.f } : null)),
  map(lit("each of the exiled card's card types"), () => ({ k: 'exiledTypes' as const })),
  map(lit('the chosen player'), () => ({ k: 'chosenPlayer' as const })),
);

/** Keywords a static ability or an effect can grant: plain ones, ward and protection. */
const grantable: P<KeywordRead> = alt<P<KeywordRead>[]>(
  map(seq(word('protection', 'hexproof'), word('from'), quality), ([kw, , q]) => ({ kw: kw as 'protection' | 'hexproof', filter: { colors: [] }, quality: q })),
  lazy(() => wardX),
  map(seq(word('ward'), dash, cost), ([, , c]) => (c.mana?.some((s) => s.kind === 'x') ? null : { kw: 'ward' as const, cost: c })),
  // "Equipment you control have equip {0}": one more ability beside its own (CR 702.6e).
  map(seq(word('equip'), dash, cost), ([, , c]) => ({ kw: 'equip' as const, cost: c })),
  equipKind,
  map(seq(word('crew', 'saddle'), number), ([kw, n]) => ({ kw: kw as 'crew' | 'saddle', n })),
  map(seq(lit('protection from'), protectionQuality), ([, f]) => ({ kw: 'protection' as const, filter: f })),
  map(lit('protection from everything'), () => ({ kw: 'protection' as const })),
  map(seq(lit('hexproof from'), protectionQuality), ([, f]) => ({ kw: 'hexproof' as const, filter: f })),
  // CR 702.164b: one more toxic ability; their values add up. CR 702.155a: read ahead, for Sagas.
  map(seq(word('toxic'), number), ([, n]) => ({ kw: 'toxic' as const, n })),
  map(lit('read ahead'), () => ({ kw: 'readAhead' as const })),
  ...moreGrantable,
  map(keywordName, (kw) => (PLAIN_KEYWORDS.has(kw) ? { kw } : null)),
);

/** "flying, ward {2}, and haste": keywords with parameters, as granted. */
export const keywordItems: P<KeywordRead[]> = many(grantable, alt(seq(punct(','), word('and')), punct(','), word('and')), 1);

/** "flying, vigilance, and haste": plain keywords for grants ("gains flying and haste"). */
export const keywordList: P<KeywordId[]> = map(
  many(keywordName, alt(seq(punct(','), word('and')), punct(','), word('and')), 1),
  (ks) => (ks.every((k) => PLAIN_KEYWORDS.has(k)) ? ks : null),
);
