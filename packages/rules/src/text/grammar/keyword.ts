// Keyword abilities as written on a card (CR 702): "Flying", "Ward {2}", "Ward—Pay 3 life",
// "Equip {1}{W}", "Crew 3", "Protection from red", "Enchant creature", "Partner with <name>".
import type { Quantity } from '../../ir.js';
import type { CostIR, KeywordId, ObjectFilter } from '../../ir.js';
import type { Token } from '../lexer.js';
import type { P } from './kit.js';
import { alt, lit, map, many, number, opt, punct, seq, tok, word } from './kit.js';
import { cost } from './cost.js';
import { filterPhrase } from './filter.js';
import { COLOR_WORDS, PLAIN_KEYWORDS, keywordName } from './vocab.js';
import { moreGrantable, moreKeywordReads } from './keywordsMore.js';
import { castKeywordReads } from './casts.js';
import { copyKeywordReads } from './copyKeywords.js';
import { designationKeywords } from './designations.js';
import { suspendKeywordReads } from './suspend.js';

/** A keyword with its parameter, as the fields of a keyword AbilityIR. */
export interface KeywordRead { kw: KeywordId; n?: number; x?: Quantity; cost?: CostIR; filter?: ObjectFilter; arg?: string; sparesSource?: true }

const dash = opt(alt(punct('—'), punct('-'), punct(':')));

/** CR 702.16a: "from <quality>": a colour, or a kind of object. "everything" has no filter. */
const protectionQuality: P<ObjectFilter> = alt<P<ObjectFilter>[]>(
  tok((tk) => (tk.k === 'word' && COLOR_WORDS[tk.w] ? { colors: [COLOR_WORDS[tk.w]] } as ObjectFilter : null)),
  // The colour chosen for the object that gives the protection (statics.ts puts it in).
  map(lit('the chosen color'), (): ObjectFilter => ({ chosenColor: true })),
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

export const keywordRead: P<KeywordRead> = alt<P<KeywordRead>[]>(
  map(seq(word('ward'), dash, cost), ([, , c]) => ({ kw: 'ward' as const, cost: c })),
  map(seq(word('crew'), number), ([, n]) => ({ kw: 'crew' as const, n })),
  map(seq(word('equip'), dash, cost), ([, , c]) => ({ kw: 'equip' as const, cost: c })),
  map(seq(word('crew'), number), ([, n]) => ({ kw: 'crew' as const, n })),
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
  map(lit('protection from the chosen color but not from ~'), () => ({ kw: 'protection' as const, filter: { chosenColor: true as const }, sparesSource: true as const })),
  map(seq(lit('protection from'), protectionQuality), ([, f]) => ({ kw: 'protection' as const, filter: f })),
  // "Enchant player", "Ascend" (designations.ts).
  ...designationKeywords,
  map(seq(word('enchant'), filterPhrase), ([, f]) => ({ kw: 'enchant' as const, filter: f.f })),
  map(seq(lit('partner with'), restOfLine), ([, name]) => ({ kw: 'partnerWith' as const, arg: name })),
  ...moreKeywordReads,
  ...castKeywordReads,
  ...copyKeywordReads,
  ...suspendKeywordReads,
  map(keywordName, (kw) => (PLAIN_KEYWORDS.has(kw) || kw === 'partner' ? { kw } : null)),
);

/** Keywords a static ability or an effect can grant: plain ones, ward and protection. */
const grantable: P<KeywordRead> = alt<P<KeywordRead>[]>(
  map(seq(word('ward'), dash, cost), ([, , c]) => ({ kw: 'ward' as const, cost: c })),
  map(seq(word('crew'), number), ([, n]) => ({ kw: 'crew' as const, n })),
  map(lit('protection from the chosen color but not from ~'), () => ({ kw: 'protection' as const, filter: { chosenColor: true as const }, sparesSource: true as const })),
  map(seq(lit('protection from'), protectionQuality), ([, f]) => ({ kw: 'protection' as const, filter: f })),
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
