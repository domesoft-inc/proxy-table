// Keyword counters (CR 122.1b): a counter named for one of a short list of keywords gives the
// permanent it is on that keyword, in layer 6 (CR 613.1f). Any number of them is one keyword.
import type { AbilityIR, KeywordId } from './ir.js';
import { dataSpan, keywordAbility } from './ir.js';
import type { Derived, DerivedAbility } from './state.js';

/** The counters CR 122.1b names, by the kind a "put a ... counter" instruction gives them, for the keywords the engine has. */
export const KEYWORD_COUNTERS: Readonly<Record<string, KeywordId>> = {
  flying: 'flying', 'first strike': 'firstStrike', 'double strike': 'doubleStrike', deathtouch: 'deathtouch', exalted: 'exalted',
  haste: 'haste', hexproof: 'hexproof', indestructible: 'indestructible', lifelink: 'lifelink', menace: 'menace', reach: 'reach',
  shadow: 'shadow', trample: 'trample', vigilance: 'vigilance',
};

/** The keyword a counter of this kind gives, or null. */
export function keywordOfCounter(kind: string): KeywordId | null {
  const k = kind.toLowerCase();
  return Object.hasOwn(KEYWORD_COUNTERS, k) ? (KEYWORD_COUNTERS[k] as KeywordId) : null;
}

/**
 * The keyword abilities a permanent's counters give it, as layer 6 begins: the effects of that
 * layer ("loses all abilities") then apply to them as to its other abilities. (A counter put on
 * after such an effect began would by its timestamp still give its keyword: that order is not
 * kept, and is a fix when it matters.)
 */
export function keywordCounterAbilities(d: Pick<Derived, 'counters'>): DerivedAbility[] {
  const out: DerivedAbility[] = [];
  for (const [kind, n] of Object.entries(d.counters)) {
    const kw = n > 0 ? keywordOfCounter(kind) : null;
    if (kw !== null) out.push({ ir: keywordAbility(kw), origin: { k: 'rule', rule: 'counter:' + kind.toLowerCase() } });
  }
  return out;
}

/** What a suspected permanent has for as long as it is (CR 701.60c); given where keyword counters give theirs, and with the same order left out. */
const SUSPECTED: readonly AbilityIR[] = [
  keywordAbility('menace'),
  { kind: 'static', conf: 'understood', span: dataSpan("This creature can't block."), mods: [{ rule: { k: 'cantBlock', affected: { t: 'self' } } }] },
];
export const suspectedAbilities = (designations: readonly string[] | undefined): DerivedAbility[] =>
  (designations?.includes('suspected') ? SUSPECTED.map((ir) => ({ ir, origin: { k: 'rule' as const, rule: 'counter:suspected' } })) : []);
