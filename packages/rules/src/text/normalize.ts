// Normalising card text before it is read (docs/RULES-ENGINE.md section 3.2, step 1).
//
// Per line: plain quotes and dashes; reminder text set aside (not discarded: compile.ts uses it as
// the definition of a keyword it does not know); the typo dictionary; "enters the battlefield" to
// "enters"; the card's own name, short forms of it and "this creature" to "~" (CR 201.5); a
// flavour-name label before a dash dropped (CR 207.2c ability words have no rules meaning).
// The original line is kept beside the result for display (Span.text).
import type { TypoRule } from './typos.js';
import { TYPOS } from './typos.js';
import { keywordByName } from '../keywords.js';
import { KNOWN_SUBTYPES, RULES_WORDS, singular } from './grammar/vocab.js';

export interface NormContext {
  name: string;
  /** Subtypes of the card's type line, which are never short self-names. */
  subtypes?: readonly string[];
  /** The subtypes of every card of the pool: a word of the name that is one of them is that kind of thing where it can be. */
  pool?: readonly string[];
  /** Typo rules added by the group's override file. */
  typos?: readonly TypoRule[];
}

export interface NormLine {
  /** 1-based line number in the card text. */
  line: number;
  raw: string;
  text: string;
  reminders: string[];
  /** A flavour name or ability word dropped from the front ("Label — When ..."). */
  label?: string;
  /** What normalising changed that a person may want to know: typos fixed. */
  notes: string[];
}

/** Curly quotes, dashes, minus signs, odd spaces. */
export function plainCharacters(s: string): string {
  return s
    .replace(/[\u{2018}\u{2019}\u{201B}\u{2032}]/gu, "'")
    .replace(/[\u{201C}\u{201D}\u{201E}\u{2033}]/gu, '"')
    // The name of a rule, not a quoted ability (CR 704.5j).
    .replace(/"legend rule"/gi, 'legend rule')
    .replace(/[\u{2013}\u{2014}\u{2015}\u{2012}]/gu, '—')
    .replace(/\s--\s/g, ' — ')
    .replace(/\u{2212}/gu, '-')
    .replace(/[\u{A0}\u{2009}\u{202F}\t]/gu, ' ')
    .replace(/[\u{B7}\u{2022}]/gu, '•');
}

/**
 * Takes reminder text out (CR 207.2a): innermost parentheses first, so nested ones go too (the
 * rule manaSources.ts cleanLine uses). An unclosed "(" runs to the end of the line.
 */
export function takeReminders(s: string): { text: string; reminders: string[] } {
  const found: string[][] = [];
  let out = s;
  for (let depth = 0; depth < 6; depth++) {
    const level: string[] = [];
    const next = out.replace(/\(([^()]*)\)/g, (_m, inner: string) => {
      level.push(inner.trim());
      return ' ';
    });
    if (next === out) break;
    found.push(level);
    out = next;
  }
  const open = out.indexOf('(');
  const tail: string[] = [];
  if (open >= 0) {
    tail.push(out.slice(open + 1).trim());
    out = out.slice(0, open);
  }
  // The outermost reminder is the one that explains the line; nested ones are inside it already.
  const outer = found.length > 0 ? (found[found.length - 1] as string[]) : [];
  return { text: out, reminders: [...outer, ...tail].filter((r) => r !== '') };
}

const escapeRe = (s: string): string => s.replace(/[.*+?^$\{\}()|[\]\\]/g, '\\$&');
const wordRe = (phrase: string, flags = 'gi'): RegExp =>
  new RegExp("(?<![A-Za-z0-9'])" + escapeRe(phrase).replace(/\s+/g, '\\s+') + '(?![A-Za-z0-9])', flags);
/** A card name in text: its words may be joined by hyphens where the file name has spaces ("Wind-Scarred Crag"). */
const nameRe = (phrase: string): RegExp =>
  new RegExp("(?<![A-Za-z0-9'])" + escapeRe(phrase).replace(/\s+/g, '[\\s-]+') + '(?![A-Za-z0-9])', 'gi');

/** Levenshtein distance with transpositions counted once, for short words. */
export function editDistance(a: string, b: string): number {
  const d: number[][] = Array.from({ length: a.length + 1 }, (_r, i) => [i, ...Array.from({ length: b.length }, () => 0)]);
  for (let j = 0; j <= b.length; j++) (d[0] as number[])[j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(((d[i - 1] as number[])[j] as number) + 1, ((d[i] as number[])[j - 1] as number) + 1, ((d[i - 1] as number[])[j - 1] as number) + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, ((d[i - 2] as number[])[j - 2] as number) + 1);
      (d[i] as number[])[j] = v;
    }
  }
  return (d[a.length] as number[])[b.length] as number;
}

const bare = (w: string): string => w.toLowerCase().replace(/'s?$/, '').replace(/[^a-z0-9-]/g, '');
/** The same word, or a misspelling of it: one slip in five letters or more, two in eight or more. */
export function nearWord(a: string, b: string): boolean {
  const x = bare(a);
  const y = bare(b);
  if (x === y) return x !== '';
  const short = Math.min(x.length, y.length);
  if (short < 5) return false;
  const slips = short >= 8 ? 2 : 1;
  // (Each letter more is a slip of its own: words of very different length need no comparing.)
  return Math.abs(x.length - y.length) <= slips && editDistance(x, y) <= slips;
}

/**
 * The first word of a phrase, lower case, for a look at the text before a pattern is made and run
 * over it: a text without that word has no match. Empty (found in every text) when the word is not
 * plain ASCII, where a pattern without regard to case and toLowerCase may differ.
 */
function firstWordOf(phrase: string): string {
  const first = phrase.split(/\s/, 1)[0] as string;
  return /^[\x21-\x7e]*$/.test(first) ? first.toLowerCase() : '';
}

/** A typo rule's pattern (null when it is not one) and the word a text must have for it, made once for each rule. */
const TYPO_PATTERNS = new WeakMap<TypoRule, { rx: RegExp | null; first: string }>();
function typoPattern(r: TypoRule): { rx: RegExp | null; first: string } {
  let made = TYPO_PATTERNS.get(r);
  if (!made) {
    let rx: RegExp | null = null;
    try { rx = r.kind === 'word' ? wordRe(r.find) : new RegExp(r.find, 'gi'); } catch { /* A pattern that is none changes nothing. */ }
    TYPO_PATTERNS.set(r, made = { rx, first: r.kind === 'word' ? firstWordOf(r.find) : '' });
  }
  return made;
}

/** Applies typo rules; gives the notes of those that changed something. */
export function applyTypos(s: string, rules: readonly TypoRule[]): { text: string; notes: string[] } {
  let out = s;
  let lower = s.toLowerCase();
  const notes: string[] = [];
  for (const r of rules) {
    const { rx, first } = typoPattern(r);
    if (!rx || !lower.includes(first)) continue;
    const next = out.replace(rx, r.replace);
    if (next !== out) {
      if (r.kind === 'word' && r.why === 'spelling') notes.push('read "' + r.find + '" as "' + r.replace + '"');
      out = next;
      lower = out.toLowerCase();
    }
  }
  return { text: out, notes };
}

/**
 * True when short is the name cut at a title break: "Copperwing" for "Copperwing_ Sky Courier",
 * "Jace" for "Jace, the Mind Sculptor". The same rule as manaSources.ts isNameCutAtTitleBreak.
 */
export function isNameCutAtTitleBreak(name: string, short: string): boolean {
  if (short === '' || !name.startsWith(short)) return false;
  return /^(?:[,_:;]|\s[—–-]\s)/.test(name.slice(short.length));
}

const OBJECT_WORDS = ['creature', 'artifact', 'enchantment', 'land', 'permanent', 'card', 'spell', 'equipment', 'aura',
  'vehicle', 'token', 'planeswalker', 'saga', 'battle', 'siege', 'spacecraft', 'planet', 'class', 'case', 'room', 'instant', 'sorcery', 'artifact creature', 'legendary creature']
  .sort((a, b) => b.length - a.length);
const THIS_OBJECT = OBJECT_WORDS.map((o) => wordRe('this ' + o));
/** ("This spell" stays as it is: the words for what was paid for it are those, "if this spell was bargained".) */
const THIS_PERMANENT = OBJECT_WORDS.filter((o) => o !== 'spell').map((o) => wordRe('this ' + o));
/** "This creature" and the like said as "~", but not in the quoted text of an ability, where it is whatever has that ability. */
export const thisSaid = (s: string): string =>
  (/this\s/i.test(s) ? s.split(/("[^"]*")/).map((p, i) => (i % 2 === 1 ? p : THIS_PERMANENT.reduce((t, rx) => t.replace(rx, '~'), p))).join('') : s);
const NEVER_SHORT = new Set([...RULES_WORDS, ...KNOWN_SUBTYPES.map((s) => s.toLowerCase()), 'the', 'of', 'card', 'lord', 'king', 'queen', 'sir', 'lady',
  // Kinds of permanents the list of known ones does not have, that cards are named after ("Allies you control", CR 205.3m).
  'ally', 'phyrexian', 'sliver', 'tiefling', 'eldrazi', 'kobold', 'myr',
  // ("Search your library" on a card named Search for Something.)
  'search']);

/** How a card's text may name the card: exact names, short forms, and the name's words. */
export interface SelfNames { exact: string[]; short: string[]; words: string[]; /** Names that are also a type of the card, in lower case. */ kinds?: string[]; /** The words of the name before its title break, in order. */ base?: string[]; /** Every subtype known, in lower case. */ types?: ReadonlySet<string>; /** The first word of a longer name when it is also a type of the card. */ typed?: string }

const TYPES = new WeakMap<readonly string[], ReadonlySet<string>>();
/** The subtypes of a pool with the common ones and the one of two words (CR 205.3m), in lower case, made once for each pool. */
function typesOf(pool: readonly string[]): ReadonlySet<string> {
  let made = TYPES.get(pool);
  if (!made) TYPES.set(pool, made = new Set([...pool, ...KNOWN_SUBTYPES, 'Time Lord'].map((s) => s.toLowerCase())));
  return made;
}

const TOKEN_AFTER = /^(?: [A-Z][\w'-]*)*(?: (?:legendary|snow|artifact|enchantment|land|creature))* tokens?\b/;
/** What stands before one creature type of an object: its colour ("becomes a blue Ember"). */
const KIND_BEFORE = /\b(?:white|blue|black|red|green|colorless|legendary) $/i;
/**
 * Whether a word of the name says something else where it stands (at, in src), so that it is not the card (CR 201.5):
 * the name of a token or of another card after "named" ("named Ember Imp" on Ember Mage), what is created ("a 2/2 black
 * Ember Imp creature token"), or a creature type: the plural ("Embers you control"), or after a colour.
 */
function saysOther(src: string, at: number, hit: string, names: SelfNames, whole: boolean): boolean {
  const before = src.slice(Math.max(0, at - 60), at);
  const after = src.slice(at + hit.length, at + hit.length + 80);
  if (/\bnamed (?:(?:[A-Z][\w'-]*|of|the) )*$/.test(before) && (!whole || /^(?:'s)? [A-Z]/.test(after) || !before.endsWith('named '))) return true;
  // The second name of two: "creatures named Mine Ember and Tower Ember" on Gate Ember.
  if (!whole && /\bnamed [^.,"]*\b(?:and|or) (?:[A-Z][\w'-]* (?:(?:of|the) )?)+$/.test(before)) return true;
  if (/^(?:'s)? tempts you/.test(after)) return true;
  if (TOKEN_AFTER.test(after) && !/\bthis $/i.test(before)) return true;
  // ("Time Lord" on Time Lord Riddle; a name before its title break is the card, whatever type it has too.)
  if (whole && (names.exact[0] === hit || !hit.includes(' '))) return false;
  const kind = singular(hit);
  return names.types?.has(kind.w) === true && (kind.plural || hit.includes(' ') || KIND_BEFORE.test(before));
}
/** A line that begins with a keyword and its cost ("Escape—{1}{R}", "Waterbend {4}: ..."), or is one: never the card. */
const keywordThere = (src: string, at: number, hit: string): boolean =>
  (at === 0 || src[at - 1] === '\n') && /^(?:\s*(?:\n|$)|\s?—| \{)/.test(src.slice(at + hit.length, at + hit.length + 12));

/** The ways the text may name its own card: full names any case, short forms capitalised only. */
export function selfNames(rawName: string, subtypes: readonly string[] = [], pool: readonly string[] = []): SelfNames {
  const name = plainCharacters(rawName).replace(/\s+/g, ' ').trim();
  const exact = new Set<string>();
  const add = (s: string): void => { const t = s.trim(); if (t.length >= 2) exact.add(t); };
  add(name);
  // File names stand "_" in for ":" or ",".
  if (name.includes('_')) { add(name.replace(/\s*_\s*/g, ', ')); add(name.replace(/\s*_\s*/g, ': ')); }
  const noParen = name.replace(/\s*\([^)]*\)\s*/g, ' ').trim();
  add(noParen);
  for (const m of name.matchAll(/\(([^)]*)\)/g)) add(m[1] ?? '');
  const noDigit = noParen.replace(/\s+\d+$/, '');
  add(noDigit);
  add(noDigit.replace(/\s+card$/i, ''));
  const cut = /^(.+?)(?:[,_:;]|\s[—–-]\s)/.exec(noDigit);
  if (cut && isNameCutAtTitleBreak(noDigit, cut[1] as string)) add(cut[1] as string);
  if (/^the\s/i.test(noDigit)) add(noDigit.replace(/^the\s+/i, ''));
  const base = cut ? (cut[1] as string) : noDigit;
  // Leading words of a long name: "Darth Vader" for "Darth Vader Sith Lord".
  const bw = base.split(/\s+/);
  for (let k = 2; k < bw.length; k++) add(bw.slice(0, k).join(' '));
  // A rank and a surname: "Ensign Vale" for "Ensign Mira Vale".
  if (bw.length > 2 && /^[A-Z]/.test(bw[0] as string) && !RULES_WORDS.has((bw[0] as string).toLowerCase()) && /^[A-Z]/.test(bw[bw.length - 1] as string)) add(bw[0] + ' ' + bw[bw.length - 1]);
  // (Letters with accents too: "Áldan" for "Áldan the Old".)
  const words = base.split(/\s+/).filter((x) => /^\p{Lu}[\p{L}'-]+$/u.test(x));
  const own = new Set(subtypes.map((s) => s.toLowerCase()));
  const short = new Set<string>();
  if (base.split(/\s+/).length >= 2) {
    for (const cand of [words[0], words[words.length - 1]]) {
      // A word of three letters may be any word of the rules, but none with an accent is.
      // ("Vel" for "Vel the Quiet": a word before "the" may be the name, however short; replaceSelf looks where it stands.)
      if (!cand || cand.length < (/[^A-Za-z'-]/.test(cand) || base.startsWith(cand + ' the ') ? 3 : 4)) continue;
      const lower = cand.toLowerCase();
      if (NEVER_SHORT.has(lower) || own.has(lower) || exact.has(cand)) continue;
      short.add(cand);
    }
  }
  const typed = bw.length >= 2 && words[0] === bw[0] && own.has((words[0] as string).toLowerCase()) ? words[0] : undefined;
  const byLength = (a: string, b: string): number => b.length - a.length;
  const nameWords = [...new Set(name.toLowerCase().split(/[^a-z0-9'-]+/).filter((x) => x.length >= 2 && !RULES_WORDS.has(x) || ['of', 'the'].includes(x)))];
  const kinds = [...exact].map((x) => x.toLowerCase()).filter((x) => own.has(x));
  return { exact: [...exact].sort(byLength), short: [...short].sort(byLength), words: nameWords, base: base.split(/\s+/).filter((x) => x !== ''), kinds, types: typesOf(pool), ...(typed !== undefined ? { typed } : {}) };
}

/**
 * "Orrin deals 3 damage to any target" on the planeswalker Orrin Wrathful, whose type is Orrin too: the first word of the name
 * at the start of a clause with a verb right after it is the card (CR 201.5); a type would have "a", "each" or a number before it.
 */
const ACTS = /(^|[.:;,—•]\s+|\b(?:and|then)\s+)(\p{Lu}[\p{L}'-]+)(?= (?:deals|gains|gets|becomes|enters|attacks|dies|fights)\b)/gmu;
/** "Deals combat damage to Orrin": a planeswalker type is never dealt damage without "a" before it. */
/** "If this spell is the first spell you've cast this game, you may cast it ...": "it" is this spell, before it is cast (CR 118.9). */
const FIRST_CAST = /^(If (?:~|this spell) is the first spell you've cast this game, you may cast) it(?= without paying its mana cost)/i;
const HURT = /\bdamage to (\p{Lu}[\p{L}'-]+)(?=[,.])/gu;

/** Words of the card's name standing next to "~" are part of the same reference. */
function absorbNameWords(s: string, words: readonly string[]): string {
  if (!s.includes('~')) return s.replace(/\s{2,}/g, ' ');
  // A misspelled word of the name counts too ("Thalmor ~" on "Thalmore Embassy", "~ Chieftain" on "... Chieftian").
  const isNameWord = (w: string): boolean => words.includes(w.toLowerCase()) || (/^[A-Z]/.test(w) && words.some((n) => nearWord(w, n)));
  const toks = s.split(/(\s+|,(?=\s))/);
  for (let i = 0; i < toks.length; i++) {
    if (toks[i] !== '~') continue;
    // Forward: ", Child of the Force" or " Vader".
    let j = i + 1;
    let last = i;
    while (j < toks.length) {
      const t = toks[j] as string;
      if (t === '' || /^\s+$/.test(t) || t === ',') { j++; continue; }
      if (/^[A-Z][\w'-]*$/.test(t) && !/'s$/.test(t) && isNameWord(t) || (/^(?:of|the)$/.test(t) && isNameWord(t))) { last = j; j++; continue; }
      break;
    }
    // A comma is taken only when a name word follows it.
    for (let k = i + 1; k <= last; k++) toks[k] = '';
    // Backward: "Darth ~".
    let b = i - 1;
    while (b >= 0) {
      const t = toks[b] as string;
      if (t === '' || /^\s+$/.test(t)) { b--; continue; }
      if (/^[A-Z][\w'-]*$/.test(t) && isNameWord(t) && !/^(?:When|Whenever|At|If|As)$/.test(t)) { toks[b] = ''; b--; continue; }
      break;
    }
  }
  return toks.join('').replace(/\s{2,}/g, ' ');
}

const AS_A_KIND_BEFORE = new Set(['a', 'an', 'each', 'another', 'other', 'target', 'all', 'every', 'any', 'no', 'non', 'one', 'two', 'three', 'four', 'five', 'x', 'more', 'those', 'these', 'chosen']);
const AS_A_KIND_AFTER = new Set(['creature', 'creatures', 'token', 'tokens', 'card', 'cards', 'spell', 'spells', 'permanent', 'permanents', 'artifact', 'artifacts', 'enchantment', 'enchantments', 'land', 'lands']);

const KEYWORD_SHORT = /^(?:Escape|Echo|Madness|Miracle|Suspend|Evoke|Bestow)$/;
/** A card named after what it does (CR 701): "Regenerate target creature." on Regenerate, "sacrifice a creature" on Sacrifice. */
function isTheAction(hit: string, src: string, at: number): boolean {
  return /^(?:sacrifice|regenerate|exile)$/i.test(hit) && /^ (?:target|an?|another|all|each) /.test(src.slice(at + hit.length));
}

/** Replaces self-references with "~" (CR 201.5): names, "this creature" and the like, pronouns. */
export function replaceSelf(s: string, names: SelfNames): string {
  // "Manifest dread." on Manifest Dread: a sentence that is the name and nothing more is what is done.
  if (names.exact.some((n) => s.length === n.length + 1 && s.endsWith('.') && s.toLowerCase().startsWith(n.toLowerCase()))) return s;
  // (Each long pattern below runs only on a text that has the plain words it is about: this is run over every line of every card.)
  // "Create Ember Bright, a legendary ... token" on a card named Ash Bright: the token's own name, whatever word of it the card has too (CR 111.4).
  // "Partner with Berin Vale" on a card named Alva Vale: the other card's name, never this card's (CR 702.124j).
  const parts = !s.includes('reate ') && !s.includes('artner with ') ? [s] : s.split(/((?<=\b[Cc]reate )[A-Z][\w'-]*(?: (?:the |of )?[A-Z][\w'-]*)*(?=, a legendary\b)|(?<=^[Pp]artner with ).+)/m);
  if (parts.length > 1) return parts.map((p, i) => (i % 2 === 1 ? p : replaceSelf(p, names))).join('');
  // "... token named Kobolds of Ember Keep" on Ember Keep: the token's whole name, the card's name in it too (CR 111.4); so "a creature named Keeper of Ember" on Ember (CR 201.2).
  const own = !/(?:token|creature|card) named /.test(s) ? [s] : s.split(/(?<=\b(?:token|creature|card) named )((?:[A-Z][\w'-]* )+of (?:the )?(?:[A-Z][\w'-]*(?: |\b))+)/);
  if (own.length > 1) return own.map((p, i) => (i % 2 === 1 ? p : replaceSelf(p, names))).join('');
  // "a creature named Orrin Vale, Mara's Herald" on Mara, the Quiet: the other card's name, with this card's name in it as an owner (CR 201.2).
  const named = !s.includes('named ') ? null : /(?<=\bnamed )((?:[A-Z][\w'-]*)(?:,? (?:[A-Z][\w'-]*|of|the))*)/.exec(s);
  if (named && names.exact.some((n) => (named[1] as string).indexOf(n + "'s ") > 0) && !names.exact.some((n) => (named[1] as string).startsWith(n))) {
    const at = named.index + (named[1] as string).length;
    return replaceSelf(s.slice(0, named.index), names) + named[1] + replaceSelf(s.slice(at), names);
  }
  let out = s;
  for (const n of names.exact) {
    if (!out.toLowerCase().includes(firstWordOf(n))) continue;
    // "Each Garruk you control" on a card named Garruk: the planeswalker type, not the card (CR 205.3j); "empower Jace" is a keyword action (CR 701.71a).
    out = out.replace(nameRe(n), (hit: string, ...rest: unknown[]) => {
      const at = rest[rest.length - 2] as number;
      const src = rest[rest.length - 1] as string;
      if (isTheAction(hit, src, at)) return hit;
      if (names.kinds?.includes(n.toLowerCase()) && /\b(?:each|empower) $/i.test(src.slice(0, at))) return hit;
      // A card named as a keyword or another word of the rules ("Enchanted creature has fear" on Fear): the word, unless written as a name.
      if (!n.includes(' ') && /^[a-z]/.test(hit) && (RULES_WORDS.has(hit) || KEYWORD_ALONE.test(hit) || keywordByName(hit) !== null)) return hit;
      return saysOther(src, at, hit, names, true) ? hit : '~';
    });
  }
  out = misspelledName(out, names);
  // A short form at the very start followed by a colon is a keyword being defined ("Leech: When ~
  // ..." on a card named Leech Bat), not the card naming itself.
  for (const n of names.short) {
    if (!out.includes(n)) continue;
    out = out.replace(wordRe(n, 'g'), (hit: string, ...rest: unknown[]) => {
      const at = rest[rest.length - 2] as number;
      const src = rest[rest.length - 1] as string;
      const lineStart = at === 0 || src[at - 1] === '\n';
      if (lineStart && src[at + hit.length] === ':') return hit;
      // "For each creature you control, ..." on For the Keep: a word this short is the card only inside a sentence.
      // "Your Ring-bearer" (CR 701.54a) on a card named Song of the Ring.
      if (hit === 'Ring' && src.startsWith('-bearer', at + hit.length)) return hit;
      if (/^[A-Z][a-z]{2}$/.test(hit) && !/[a-z] $/.test(src.slice(0, at))) return hit;
      if (keywordThere(src, at, hit) || saysOther(src, at, hit, names, false)) return hit;
      // "Enchanted permanent is a <card name>": another card's name, not a list of types.
      const other = /\bis an? ([A-Z][\w'-]*) $/.exec(src.slice(Math.max(0, at - 40), at));
      if (other && !names.words.includes((other[1] as string).toLowerCase())) return hit;
      // A line that is nothing but the word is a keyword line, not a sentence about the card.
      const lineEnd = at + hit.length === src.length || src[at + hit.length] === '\n';
      if (lineStart && lineEnd) return hit;
      // "Escape—{1}{R}, ..." on Escape Speed: the same with its cost.
      if (lineStart && KEYWORD_SHORT.test(hit) && /^\s*—/.test(src.slice(at + hit.length))) return hit;
      // "Umbra armor" on a card named Bear Umbra: the keyword (CR 702.89).
      if (lineStart && /^(?:Umbra|Totem)$/.test(hit) && /^ armor\b/.test(src.slice(at + hit.length))) return hit;
      // A word of the name that is also what things are called ("for each Whelp you control", "a 1/1
      // red Whelp creature token" on Whelp Tender) is that kind of thing where it stands as one: after
      // a word that counts or picks, or before the noun it describes. A card names itself bare (CR 201.5).
      // (The word before is read backward from here: a pattern run over everything before would start again at every letter of a long text.)
      const spaced = at > 0 && src[at - 1] === ' ';
      let from = at - 1;
      if (spaced) while (from > 0 && /[A-Za-z-]/.test(src[from - 1] as string)) from--;
      const before = spaced ? src.slice(from, at - 1).toLowerCase() : '';
      const after = /^[ ]([A-Za-z]+)(?:[ ]([A-Za-z]+))?/.exec(src.slice(at + hit.length));
      if (AS_A_KIND_BEFORE.has(before) || (after && (AS_A_KIND_AFTER.has((after[1] as string).toLowerCase()) || ((after[1] as string).toLowerCase() === 'you' && /^controls?$/i.test(after[2] ?? ''))))) return hit;
      return '~';
    });
  }
  out = out.replace(FIRST_CAST, '$1 this spell');
  if (names.typed !== undefined && out.includes(names.typed)) out = out.replace(ACTS, (hit: string, before: string, word: string) => (word === names.typed ? before + '~' : hit))
    // "Put a loyalty counter on Orrin.": no permanent is meant by a type alone.
    .replace(/(?<=\bcounters? on )(\p{Lu}[\p{L}'-]+)(?=[.,;])/gu, (word: string) => (word === names.typed ? '~' : word))
    .replace(HURT, (hit: string, word: string) => (word === names.typed ? 'damage to ~' : hit));
  if (/this\s/i.test(out)) for (const rx of THIS_OBJECT) out = out.replace(rx, '~');
  // What is left of a longer name next to "~" ("~ Vader", "Darth ~", "~, Child of ~") goes too.
  if (names.words.length > 0) out = absorbNameWords(out, names.words);
  // A title the file name leaves out, between the name and its verb: "~, Keeper of Keys attacks".
  if (out.includes('~')) out = out.replace(TITLE_AFTER_SELF, '~');
  // "the ~" and "~ ~" from a name used with its article or twice over.
  // (But "if ... was spent to cast ~, ~ enters with ..." says it twice: the comma ends the condition.)
  out = out.replace(/\bthe ~/gi, '~').replace(/(\b(?:to|as you) cast )?~(?:\s*,?\s+~)+/g, (all, cast: string | undefined, at: number, src: string) => ((cast !== undefined && /^(?:to|as you) cast ~, ~$/i.test(all)) || (all === '~, ~' && src.slice(0, at).endsWith('named ')) ? all : (cast ?? '') + '~'));
  // A card of two ("Ash and Ember deal combat damage"): one object all the same (CR 201.5).
  out = out.replace(/\b(when(?:ever)? ~) (deal|attack|enter|die|block|become)\b(?=[ ,])/gi, '$1 $2s');
  if (!/\b(?:he|she|him|his|her)/i.test(out)) return out;
  // In the exceptions of a copy "he" and "her" are what "it" and "its" are on other cards: "except his name is ~" (CR 707.9b).
  out = out.replace(/(\b(?:enter as|becomes?) a copy of\b[^.]*?\bexcept\b)([^.]*)/i, (_, a: string, b: string) => a + b
    .replace(/\b(?:his|her)\b/gi, 'its').replace(/\b(?:he|she)(?='s\b)/gi, 'it').replace(/\b(?:he|she)\b/gi, 'it').replace(/\bon him\b/gi, 'on it'));
  // Pronouns in a self-reference position (the group writes "him" and "her" for the card).
  out = out.replace(/\bher(?= (?:power|toughness|mana value)\b)/gi, "~'s");
  out = out.replace(/\b(in addition to )(?:his|her)(?= other\b)/gi, '$1its');
  out = out.replace(/\b(?:him|her)self\b/gi, 'itself').replace(/\bhis\b/gi, "~'s").replace(/\b(?:he|she)\b/gi, '~').replace(/\b(?:him|her)\b/gi, '~');
  return out;
}

const TITLE_WORD = "(?:[A-Z][A-Za-z'-]*|of|the|\\d+)";
const TITLE_AFTER_SELF = new RegExp('~, ' + TITLE_WORD + '(?: ' + TITLE_WORD + '){0,3}(?= (?:enters|attacks|dies|deals|blocks|leaves)\\b)', 'g');

/**
 * The card's name misspelled in its own text ("Tamriel" on "Temriel", "Serpintine dragon" on
 * "Serpentine Dragon"): the leading words of the name, each the same or one slip away. A single
 * word must be capitalised, six letters or more, and not a word the rules or a type line use.
 */
function misspelledName(s: string, names: SelfNames): string {
  const base = names.base ?? [];
  if (base.length === 0 || (base[0] as string).length < 5) return s;
  const toks = s.split(/(\s+)/);
  for (let i = 0; i < toks.length; i += 2) {
    const first = toks[i] as string;
    if (!/^[A-Z]/.test(first)) continue;
    let k = 0;
    let slips = 0;
    while (k < base.length && i + 2 * k < toks.length) {
      const w = (toks[i + 2 * k] as string).replace(/[.,:;]+$/, '');
      const b = base[k] as string;
      if (w === '' || !/^[A-Za-z][\w'-]*$/.test(w) || !nearWord(w, b)) break;
      if (bare(w) !== bare(b)) slips++;
      k++;
      if (/[.,:;]$/.test(toks[i + 2 * (k - 1)] as string)) break;
    }
    if (k === 0 || slips === 0) continue;
    const lower = bare(first);
    // (The plural of a kind is that kind: "Squirrels" on a card named Squirrel Keeper.)
    if (k === 1 && (lower.length < 6 || NEVER_SHORT.has(lower) || NEVER_SHORT.has(singular(lower).w) || NOT_A_LABEL_WORD.has(lower) || /'s$/.test(first.replace(/[.,:;]+$/, '')))) continue;
    const lastTok = toks[i + 2 * (k - 1)] as string;
    const src = toks.join('');
    const at = toks.slice(0, i).join('').length;
    const hit = toks.slice(i, i + 2 * (k - 1) + 1).join('');
    if (keywordThere(src, at, hit) || saysOther(src, at, hit.replace(/[.,:;]+$/, ''), names, false) || /^(?:an?|another|each)$/i.test(toks[i - 2] ?? '')) continue;
    const tail = /[.,:;]+$/.exec(lastTok)?.[0] ?? '';
    for (let j = i; j <= i + 2 * (k - 1); j++) toks[j] = '';
    toks[i] = '~' + tail;
  }
  return toks.join('');
}

/** Words that never belong to a label written without a dash: the rules vocabulary, subtypes, and words that open a sentence. */
const NOT_A_LABEL_WORD = new Set([...RULES_WORDS, ...KNOWN_SUBTYPES.map((x) => x.toLowerCase()),
  'otherwise', 'instead', 'unless', 'while', 'after', 'before', 'during', 'once', 'only', 'next', 'both', 'every', 'no', 'non', 'pay', 'remove', 'reveal',
  'activate', 'transform', 'attach', 'goad', 'scry', 'surveil', 'mill', 'search', 'shuffle', 'prevent', 'look', 'cast', 'play', 'copy', 'flip', 'roll',
  'kicker', 'multikicker', 'suspend', 'escape', 'bestow', 'morph', 'buyback', 'echo', 'evoke', 'dash', 'blitz', 'foretell', 'plot', 'warp', 'madness', 'miracle', 'unearth', 'ninjutsu', 'overload', 'entwine', 'level']);

/**
 * A label the plain pattern refuses, before a dash: numbered ("3. WEAKENED — Creatures get
 * -4/-4."), or with quotation marks or the full stop of an abbreviation in it ("No. 8 to No. 24 —
 * {2}: ...", "Sam \"Lefty\" Marsh's Trick — When ..."). The second kind only when what follows the
 * dash starts as an ability does (a trigger word or a cost), so that neither a sentence ending
 * before a keyword's dash ("Flying. Ward — Pay 2 life") nor a quotation with its attribution is
 * taken for one (CR 207.2c: such labels have no rules meaning).
 */
function oddLabel(s: string): RegExpExecArray | null {
  const numbered = /^(\d{1,2}\.\s*[^.:"{}—•]{1,56}?)\s*—\s*(\S.*)$/.exec(s);
  if (numbered) return numbered;
  const m = /^([^:{}—•]{1,60}?)\s*—\s*(\S.*)$/.exec(s);
  if (!m) return null;
  const label = m[1] as string;
  if (!/^(?:(?:When|Whenever|At the beginning of|As long as)\b|\{[^}]+\})/.test(m[2] as string)) return null;
  if ((label.match(/"/g) ?? []).length % 2 !== 0) return null;
  // Every full stop must close an abbreviation or an initial, never a sentence.
  const stops = label.match(/\S*\./g) ?? [];
  if (!stops.every((w) => /^"?(?:No|Mr|Mrs|Ms|Dr|St|Jr|Sr|vs|Vs|[A-Z])\.$/.test(w))) return null;
  return m;
}

const RULES_LABEL = /^(?:solved|to solve|max speed|boast|outlast|exhaust|power-up|forecast)$/i;
const KEYWORD_WITH_DASH = /^(?:waterbend|ward|equip|choose|suspend|kicker|escape|cycling|\w+cycling|basic landcycling|flashback|morph|megamorph|disguise|crew|enchant|protection|level|bestow|partner|impending|prototype)\b/i;
/** Keywords whose cost follows a dash ("Squad—{1}, Discard a card") but which also begin flavour names ("Dash Attack —"): only when nothing else stands before the dash. */
const KEYWORD_ALONE = /^(?:squad|buyback|replicate|unearth|ninjutsu|mayhem|spectacle|dash|evoke|blitz|foretell|plot|madness|miracle|entwine|disturb|prowl|surge|freerunning|sneak|emerge|warp|encore|embalm|eternalize|echo|harmonize|beam me up|escalate|awaken \d+)$/i;

/**
 * Drops a flavour name or ability word in front of a dash: "Mamba Mode — When ~ attacks, ..."
 * (CR 207.2c). Not "Choose one —" and not a keyword with its cost after a dash ("Ward—Pay 3 life").
 */
export function stripLabel(s: string): { text: string; label?: string } {
  // A station symbol before the name is no part of it: "8+ | Big Mode — When ~ attacks, ..." (CR 722.2a).
  // Nor are the numbers of a row in a results table: "2—9 | Trapped! — You lose 3 life" (CR 706.3a).
  const symbol = /^(\d+(?:\+|\s*[-–—]\s*\d+)?\s*\|\s*)(\S.*)$/s.exec(s);
  if (symbol) { const rest = stripLabel(symbol[2] as string); return { ...rest, text: (symbol[1] as string) + rest.text }; }
  const m = /^([^.:"{}—•]{1,60}?)\s*—\s*(\S.*)$/.exec(s) ?? /^([^.:"{}—•]{1,60}?)\s+-\s+(\S.*)$/.exec(s) ?? oddLabel(s);
  if (!m) {
    // A label with no dash, before a trigger word: "Big Moment Whenever ~ attacks, ...".
    const t = /^((?:[A-Z0-9][\w'&/-]*\s+){1,6})(?=(?:When|Whenever|At the beginning of)\b)(.*)$/.exec(s);
    if (t && !/^(?:When|Whenever|At)\b/.test(s)) return { text: t[2] as string, label: (t[1] as string).trim() };
    // The same before a cost that ends in a colon ("Second Wind {1}{G}: ..."), and before the
    // card's own name and its verb ("Cold Snap ~ gets -2/-2 as long as ..."). Never a rules word,
    // a subtype or a keyword: "Equip {2}" and "Enchanted ~ gets ..." stay as they are.
    const u = /^((?:[A-Z0-9][\w'&/-]*\s+){1,6})(?=\{[^}]+\}[^.:"—]*:\s*\S|~ (?:gets?|has|have|can't|cannot|is|enters|deals|attacks|blocks|doesn't|must|loses|gains)\b)(.*)$/.exec(s);
    if (u && !KEYWORD_ALONE.test((u[1] as string).trim()) && (u[1] as string).trim().split(/\s+/).every((w) => !NOT_A_LABEL_WORD.has(w.toLowerCase()) && !KEYWORD_WITH_DASH.test(w))) {
      return { text: u[2] as string, label: (u[1] as string).trim() };
    }
    return { text: s };
  }
  const label = (m[1] as string).trim();
  // (Of a keyword list, the keyword that has the dash is the last one: "Flash, ward—Pay 2 life".)
  if (label === '' || KEYWORD_ALONE.test(label) || KEYWORD_WITH_DASH.test(label) || KEYWORD_WITH_DASH.test(label.split(/,\s*/).pop() ?? '') || label.split(/\s+/).length > 8) return { text: s };
  // Words before a dash that the rules give a meaning (unlike an ability word, CR 207.2c): a Case
  // that is solved (CR 719.3), max speed (CR 702.179), boast (CR 702.142), exhaust (CR 702.177), power-up (CR 702.193),
  // forecast (CR 702.57). Kept, so the line is not read as though it always applied.
  // Nor who faces a villainous choice (CR 701.55a): that is the beginning of the sentence.
  if (RULES_LABEL.test(label) || /\bfaces? a villainous choice$/i.test(label)) return { text: s };
  // Nor the infinity sign, which holds its ability back until the permanent is harnessed (CR 702.186b).
  if (/^(?:[+-]?\d+|~|\u221e)$/.test(label)) return { text: s };
  return { text: m[2] as string, label };
}

/**
 * A loyalty cost at the start of a line, as files write it (CR 606.4): in square brackets
 * ("[+1]:", "[-3]:", "[0]:"), with a dash standing in for the minus sign (plainCharacters has
 * made every dash "—"), or with spaces inside. Becomes "+1:", "-3:", "0:", "-X:".
 */
export function loyaltyCost(s: string): string {
  const m = /^\s*(\[)?\s*([+—-]?)\s*(\d{1,3}|X)\s*(\])?\s*:/i.exec(s);
  if (!m) return s;
  const sign = m[2] === '—' ? '-' : m[2] ?? '';
  // Bare "X:" is not a loyalty cost, and neither is a bracket that is not closed.
  if ((m[1] === undefined) !== (m[4] === undefined) || ((m[3] as string).toUpperCase() === 'X' && sign === '')) return s;
  if (m[1] === undefined && sign === '' && m[0].trim() === m[3] + ':') return s;
  return sign + (m[3] as string).toUpperCase() + ':' + s.slice(m[0].length);
}

const WORD_TYPOS = TYPOS.filter((r) => r.kind === 'word');
const PATTERN_TYPOS = TYPOS.filter((r) => r.kind === 'pattern');

const NO_POOL: readonly string[] = [];
/** The names of the card in hand, worked out once for all its lines. */
const SELF_NAMES = new WeakMap<NormContext, SelfNames>();
function selfNamesFor(ctx: NormContext): SelfNames {
  let names = SELF_NAMES.get(ctx);
  if (!names) SELF_NAMES.set(ctx, names = selfNames(ctx.name, ctx.subtypes ?? [], ctx.pool ?? NO_POOL));
  return names;
}

/** Normalises one line. */
export function normalizeLine(raw: string, ctx: NormContext, line = 1): NormLine {
  const own = ctx.typos ?? [];
  const rules = own.length > 0 ? [...TYPOS, ...own] : TYPOS;
  const plain = loyaltyCost(plainCharacters(raw));
  const { text: noReminder, reminders } = takeReminders(plain);
  const names = selfNamesFor(ctx);
  // Word typos first ("this creautre"), then the self-name, then the punctuation patterns that look for "~".
  const words = applyTypos(noReminder, own.length > 0 ? rules.filter((r) => r.kind === 'word') : WORD_TYPOS);
  // A flavour label is cut before the self-name is replaced, since a label may share words with the
  // name ("Moonlit Feast — ..." on a card named "Moonlit Feast Keeper").
  const early = stripLabel(words.text.trim());
  const labelled = early.label !== undefined
    ? { text: replaceSelf(early.text, names).trim(), label: early.label }
    : stripLabel(replaceSelf(words.text.trim(), names).trim());
  let label = labelled.label;
  const pats = applyTypos(labelled.text, own.length > 0 ? rules.filter((r) => r.kind === 'pattern') : PATTERN_TYPOS);
  const typo = { text: pats.text, notes: [...words.notes, ...pats.notes] };
  let text = typo.text;
  // A label after a loyalty or other cost: "+1: Name — Draw a card."
  const costLabel = /^([^:"]{1,40}:\s*)(.*)$/.exec(text);
  if (costLabel && label === undefined) {
    const inner = stripLabel((costLabel[2] as string).trim());
    if (inner.label !== undefined) { text = (costLabel[1] as string) + inner.text; label = inner.label; }
  }
  // "protection from white and from blue" is two keyword abilities said together (CR 702.16g).
  text = text.replace(/\b(protection from (?:white|blue|black|red|green)) and from (?=(?:white|blue|black|red|green)\b)/gi, '$1 and protection from ');
  text = text.replace(/\s+/g, ' ').replace(/\s+([.,:;])/g, '$1').replace(/([.,;])(?=[A-Za-z~{])/g, '$1 ').trim();
  const out: NormLine = {
    line, raw, text,
    reminders: reminders.map((r) => applyTypos(replaceSelf(r, names), rules).text),
    notes: typo.notes,
  };
  if (label !== undefined) out.label = label;
  return out;
}

/** Normalises every line of a card's text. */
export function normalizeText(text: string, ctx: NormContext): NormLine[] {
  return text.split(/\r?\n/).map((raw, k) => normalizeLine(raw, ctx, k + 1));
}
