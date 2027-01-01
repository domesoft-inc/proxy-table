// Other cards spoken of by name: "a creature named Brass Warden", "When Brass Warden enters",
// "if you control both Brass Warden and Tin Sentry" (CR 201.2: a card's name is a characteristic
// like any other, and an object "named" something is one whose name is exactly that).
//
// A name is read only when it is the name of a card in the same pool (ParseCtx.names, learned by
// compile.ts learnNames): nothing here guesses where a name ends. The card's own name never gets
// this far, normalize.ts has made it "~" (CR 201.5).
import type { ConditionIR, ObjectFilter } from '../../ir.js';
import type { CardType } from '../../state.js';
import { sideless } from '../../library.js';
import type { Token } from '../lexer.js';
import { lex } from '../lexer.js';
import { plainCharacters } from '../normalize.js';
import type { P } from './kit.js';
import { alt, lit, many, map, opt, punct, seq, word } from './kit.js';

/** One pool name as the words the lexer makes of it; punctuation is left out on both sides. */
interface Entry { name: string; words: string[] }

/** What a token is when a name is compared: its word or number, null for anything a name cannot hold. */
function nameWord(tk: Token | undefined): string | null {
  if (!tk) return null;
  if (tk.k === 'word') return tk.w;
  if (tk.k === 'num' && tk.sign === '') return String(tk.n);
  return null;
}

/** Punctuation a name may be written with or without: "Mara, the Quiet", "Mara the Quiet", "Mara_ the Quiet" in a file name. */
const inName = (tk: Token | undefined): boolean => tk !== undefined && tk.k === 'punct' && [',', ':', '_', '—', '-'].includes(tk.p);

function entryOf(name: string): Entry | null {
  const toks = lex(plainCharacters(name));
  const words: string[] = [];
  for (const tk of toks) {
    if (tk.k === 'punct') continue;
    const w = nameWord(tk);
    if (w === null) return null;
    words.push(w);
  }
  return words.length > 0 ? { name, words } : null;
}

/** The pool's names by their first word, longest first, built once for each list of names. */
const INDEX = new WeakMap<readonly string[], Map<string, Entry[]>>();
function indexOf(names: readonly string[]): Map<string, Entry[]> {
  let idx = INDEX.get(names);
  if (!idx) INDEX.set(names, idx = indexNames(names));
  return idx;
}
function indexNames(names: readonly string[]): Map<string, Entry[]> {
  const idx = new Map<string, Entry[]>();
  const seen = new Set<string>();
  for (const n of names) {
    const e = entryOf(n);
    if (!e) continue;
    const key = e.words.join(' ');
    if (seen.has(key)) continue;
    seen.add(key);
    const first = e.words[0] as string;
    const list = idx.get(first);
    if (list) list.push(e); else idx.set(first, [e]);
  }
  for (const list of idx.values()) list.sort((a, b) => b.words.length - a.words.length);
  return idx;
}

/** The pool's names and a few more. Their index is the pool's with those added: the pool may be every card there is. */
export function withNames(names: readonly string[], more: readonly string[]): readonly string[] {
  const all = [...names, ...more];
  const pool = indexOf(names);
  const idx = new Map(pool);
  for (const [first, added] of indexNames(more)) {
    const list = pool.get(first) ?? [];
    const fresh = added.filter((e) => !list.some((x) => x.words.join(' ') === e.words.join(' ')));
    idx.set(first, [...list, ...fresh].sort((a, b) => b.words.length - a.words.length));
  }
  INDEX.set(all, idx);
  return all;
}

/** Reads one pool name at i: every word of it in order, one punctuation mark allowed between two words. */
function nameAt(minWords: number): P<string> {
  return (t, i, c) => {
    if (!c.names || c.names.length === 0) return null;
    const firstTok = t[i];
    const first = nameWord(firstTok);
    if (first === null) return null;
    // A name is written with a capital (or starts with a number): "the storm" is not the card "The Storm".
    if (firstTok?.k === 'word' && !/^[A-Z]/.test(firstTok.raw)) return null;
    for (const e of indexOf(c.names).get(first) ?? []) {
      if (e.words.length < minWords) continue;
      let at = i + 1;
      let ok = true;
      for (let k = 1; k < e.words.length; k++) {
        if (inName(t[at])) at++;
        if (nameWord(t[at]) !== e.words[k]) { ok = false; break; }
        at++;
      }
      if (ok) return { v: e.name, i: at };
    }
    return null;
  };
}

/** A pool name after "named", where nothing but a name can stand. */
export const cardName: P<string> = nameAt(1);

/**
 * A pool name standing by itself as the subject or object of a sentence ("When Brass Warden
 * enters"). Only names of two or more words: one word alone ("Dragon", "Ruin") is too easily
 * plain English or a creature type.
 */
export const bareCardName: P<string> = nameAt(2);

/** "named Brass Warden", after a filter's nouns. */
export const namedSuffix: P<Partial<ObjectFilter>> = map(seq(word('named'), cardName, opt(map(seq(word('or'), cardName), ([, name]) => name))), ([, name, or]) => (or === undefined ? { name } : { anyOf: [{ name }, { name: or }] }));

/** The pool's names without the number that tells the two sides of a card apart in a card file ("Mask 1"). */
const SIDELESS = new WeakMap<readonly string[], readonly string[]>();
function sidelessNames(names: readonly string[]): readonly string[] {
  let list = SIDELESS.get(names);
  if (!list) SIDELESS.set(names, list = names.map(sideless));
  return list;
}
const meldName: P<string> = (t, i, c) => (c.names ? nameAt(1)(t, i, { ...c, names: sidelessNames(c.names) }) : null);

/**
 * "you both own and control Mara, Orrin, and ~" (CR 712.4a), of cards that meld. One word is enough
 * for a name here: nothing but names can stand after "both own and control".
 */
export const ownAllCondition: P<ConditionIR> = alt<P<ConditionIR>[]>(
  map(seq(lit('you both own and control'), many(meldName, punct(','), 1), opt(punct(',')), lit('and ~')), ([, names]) => ({ c: 'ownAll' as const, names })),
  // "You both own and control ~ and a creature named Mara".
  map(seq(lit('you both own and control ~ and'), word('a', 'an'), word('creature', 'artifact', 'land', 'enchantment'), word('named'), meldName), ([, , type, , name]) => ({ c: 'ownAll' as const, names: [name], type: type as CardType })),
);

const controlsNamed = (name: string): ConditionIR => ({ c: 'controls', filter: { name } });

/**
 * "you control Brass Warden", "you control both Brass Warden and Tin Sentry": a permanent of each
 * name (CR 603.4 for the intervening "if"). "both" needs two names.
 */
export const namedCondition: P<ConditionIR> = map(seq(lit('you control'), opt(word('both')), many(bareCardName, word('and'), 1)), ([, both, names]) => {
  if (names.length === 1) return both === undefined ? controlsNamed(names[0] as string) : null;
  if (both !== undefined && names.length !== 2) return null;
  return { c: 'all' as const, conds: names.map(controlsNamed) };
});
