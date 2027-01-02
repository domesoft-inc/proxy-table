// A small typed parser-combinator kit over lexer tokens (docs/RULES-ENGINE.md section 3.2, step 4).
//
// A parser takes the tokens, a position and the parse context, and gives a value with the next
// position, or null. Choice is ordered (the first alternative that succeeds wins) unless longest()
// is asked for. Parsers never throw and never mutate the tokens; the context is read-only.
import type { AbilityIR, ResultOf, StepIR } from '../../ir.js';
import type { Token } from '../lexer.js';
import { NUMBER_WORDS } from '../lexer.js';

/** What every sub-grammar may need to know about the card being read. */
export interface ParseCtx {
  /** Subtypes of the card's own type line, title case: lets "Soldiers" read as a subtype. */
  readonly ownSubtypes: readonly string[];
  /** Reads a quoted ability ("has \"{T}: Add {G}.\""), as a nested parse. */
  readonly compileQuoted: (text: string) => AbilityIR[];
  /** The instructions an invented keyword action stands for ("loot"), from the reminder text that explains it; null when the word is none. */
  readonly action?: (word: string) => StepIR[] | null;
  /** The names of the cards in the same pool (learnNames): lets text speak of another card by its name. */
  readonly names?: readonly string[];
  /** In a sentence right after an instruction that moved one permanent: what was done to it, for "if it was an artifact" (CR 608.2h). */
  readonly was?: ResultOf;
  /** A sentence before asked how often this ability has resolved this turn: "it's the second time" asks the same. */
  readonly times?: true;
  /** "Round down each time", a sentence of the same text: how "half X" is rounded in it. */
  readonly round?: 'up' | 'down';
  /** What the card's own text says about linked abilities (text/links.ts linkWords): "the chosen creature" somewhere on it. */
  readonly links?: { readonly chosen?: true };
  /** "Choose two target creature cards ...", a sentence of the same text: what "the chosen cards" are in it. */
  readonly aimed?: unknown;
}

export const PLAIN_CTX: ParseCtx = { ownSubtypes: [], compileQuoted: () => [] };

export type Res<T> = { v: T; i: number } | null;
export type P<T> = (toks: readonly Token[], i: number, c: ParseCtx) => Res<T>;
type Out<X> = X extends P<infer U> ? U : never;
/** The tokens a parser is given. */
export type Toks = Parameters<P<unknown>>[0];
/** What a rule for an instruction reads: the steps it stands for. */
export type Steps = StepIR[];

// What a parser can start with. Nearly every parser of a long choice fails on its first token, so a
// choice asks beforehand which of its alternatives could read that token and calls only those. This
// changes no reading: the ones left out would all have failed. The answer may be too wide, never too
// narrow, and a parser that says nothing (one written by hand) is always called.
interface Starts {
  /** The first tokens it can read, as startKey names them. */
  keys: ReadonlySet<string>;
  /** It can also succeed without reading a token (opt), so whatever comes after it can be first. */
  empty: boolean;
}
/**
 * How much work reading took, counted since the program began: alternatives called and parsers made.
 * Nothing reads it but readerWork.test.ts, which keeps the reader from growing slow unnoticed.
 */
export const work = { tried: 0, made: 0 };

/** A parser that begins with a remembered phrase, and what can come right after that; starts null: anything. */
interface Lead { phrase: P<unknown>; starts: Starts | null }
type Marked<T> = P<T> & {
  starts?: (() => Starts | null) | Starts | null;
  /** The parsers it runs one after the other, for what is seen through: seq, map, lazy. */
  run?: () => readonly P<unknown>[];
  remembers?: true;
  lead?: Lead | null;
};
/** Says what p can start with; worked out when a choice first asks, and once. */
function starting<T>(p: P<T>, starts: () => Starts | null, run?: () => readonly P<unknown>[]): P<T> {
  work.made++;
  (p as Marked<T>).starts = starts;
  if (run) (p as Marked<T>).run = run;
  return p;
}
function startsOf(p: Marked<unknown>): Starts | null {
  if (typeof p.starts === 'function') {
    const ask = p.starts;
    // A grammar that refers to itself asks again before it has answered: that inner question gets "anything".
    p.starts = null;
    p.starts = ask();
  }
  return p.starts ?? null;
}
const startsWith = (...keys: string[]) => (): Starts => ({ keys: new Set(keys), empty: false });

/** Of a parser that only looks: whatever comes after it is first. */
const READS_NOTHING = (): Starts => ({ keys: new Set(), empty: true });

/** The name of a token as a first token: a word or a mark by itself, any other kind by its kind. */
function startKey(tk: Token): string {
  return tk.k === 'word' ? tk.w : tk.k === 'punct' ? tk.p : KIND_KEY[tk.k];
}
/** Never the same as a word or a mark: no word has a digit in it and a mark is one character. */
const KIND_KEY = { num: '#1', sym: '#s', pt: '#pt', self: '#~', quote: '#"' } as const;

/** What a run of parsers can start with: the first of them, and the next while those before may read nothing. */
function startsOfRun(ps: readonly P<unknown>[]): Starts | null {
  const keys = new Set<string>();
  for (const p of ps) {
    const s = startsOf(p);
    if (!s) return null;
    for (const k of s.keys) keys.add(k);
    if (!s.empty) return { keys, empty: false };
  }
  return { keys, empty: true };
}

/** What a choice can start with: whatever any of its alternatives can. */
function startsOfChoice(ps: readonly P<unknown>[]): Starts | null {
  const keys = new Set<string>();
  let empty = false;
  for (const p of ps) {
    const s = startsOf(p);
    if (!s) return null;
    for (const k of s.keys) keys.add(k);
    empty ||= s.empty;
  }
  return { keys, empty };
}

/** The parsers p runs in order, when the first of them is a remembered phrase; null for any other. */
function runOf(p: Marked<unknown>, deep = 0): readonly P<unknown>[] | null {
  if (p.remembers) return [p];
  const ps = deep < 8 ? p.run?.() : undefined;
  const first = ps?.[0] && runOf(ps[0], deep + 1);
  return ps && first ? [...first, ...ps.slice(1)] : null;
}
/**
 * Whether an alternative is sure to fail for what comes after the phrase it begins with: "creatures you
 * control" is read once, and of twenty alternatives beginning with it only those are called that can read
 * the word after it. Like the look at the first token it changes no reading.
 */
function hopeless(p: Marked<unknown>, t: readonly Token[], i: number, c: ParseCtx): boolean {
  if (p.lead === undefined) {
    p.lead = null;
    const run = runOf(p);
    if (run?.[0]) p.lead = { phrase: run[0], starts: run.length > 1 ? startsOfRun(run.slice(1)) : null };
  }
  const { lead } = p;
  if (!lead) return false;
  const r = lead.phrase(t, i, c);
  if (!r) return true;
  if (!lead.starts || lead.starts.empty) return false;
  const tk = t[r.i];
  return !tk || !lead.starts.keys.has(startKey(tk));
}

/** The alternatives worth calling at a token, in their order. Sorted out only for a choice that is used again and again: some are made for one use. */
function chooser(ps: readonly P<unknown>[]): (tk: Token | undefined) => readonly P<unknown>[] {
  if (ps.length < 3) return () => ps;
  let byKey: Map<string, P<unknown>[]> | null = null;
  let others: readonly P<unknown>[] = [];
  let uses = 0;
  return (tk) => {
    if (!byKey) {
      if (++uses < 10) return ps;
      const all = ps.map((p) => ({ p, s: startsOf(p) }));
      others = all.filter(({ s }) => !s || s.empty).map(({ p }) => p);
      byKey = new Map();
      for (const { s } of all) for (const k of s?.keys ?? []) if (!byKey.has(k)) byKey.set(k, all.filter((a) => !a.s || a.s.empty || a.s.keys.has(k)).map((a) => a.p));
    }
    return tk ? byKey.get(startKey(tk)) ?? others : others;
  };
}

/** One word, any of the given spellings (lower case). Number words match too ("one"). */
export function word(...alts: string[]): P<string> {
  return starting((t, i) => {
    const tok = t[i];
    return tok && tok.k === 'word' && alts.includes(tok.w) ? { v: tok.w, i: i + 1 } : null;
  }, startsWith(...alts));
}

/** One punctuation mark. */
export function punct(...alts: string[]): P<string> {
  return starting((t, i) => {
    const tok = t[i];
    return tok && tok.k === 'punct' && alts.includes(tok.p) ? { v: tok.p, i: i + 1 } : null;
  }, startsWith(...alts));
}

/** The card's own name, "~". */
export const self: P<true> = starting((t, i) => (t[i]?.k === 'self' ? { v: true, i: i + 1 } : null), startsWith(KIND_KEY.self));

/** Any single token that passes test. */
export function tok<T>(test: (tk: Token) => T | null | undefined): P<T> {
  return (t, i) => {
    const tk = t[i];
    if (!tk) return null;
    const v = test(tk);
    return v === null || v === undefined ? null : { v, i: i + 1 };
  };
}

/**
 * A fixed phrase: "until end of turn", "~ can't block". Words, "~", punctuation and "{T}" are
 * written as they read; a word in parentheses with bars is a choice: "(a|an)".
 */
export function lit(phrase: string): P<string> {
  const known = PHRASES.get(phrase);
  if (known) return known;
  const parts = phrase.trim().split(/\s+/).filter((p) => p !== '').map(litPart);
  const made = map(seq(...parts), () => phrase);
  PHRASES.set(phrase, made);
  return made;
}
/** Each phrase made once: many a rule names its phrases while it runs. Phrases are written in the grammar, never taken from a card, so they are few. */
const PHRASES = new Map<string, P<string>>();

function litPart(part: string): P<unknown> {
  if (part === '~') return self;
  if (/^\(.*\)$/.test(part)) return word(...part.slice(1, -1).split('|'));
  if (/^\{.*\}$/.test(part)) {
    const s = part.slice(1, -1).toUpperCase();
    return starting(tok((tk) => (tk.k === 'sym' && tk.s === s ? true : null)), startsWith(KIND_KEY.sym));
  }
  if (/^[a-z'][a-z'-]*$/i.test(part)) return word(part.toLowerCase());
  if (/^[+-]?(?:\d+|X)\/[+-]?(?:\d+|X)$/i.test(part)) {
    const [p, t] = part.toUpperCase().split('/') as [string, string];
    return starting(tok((tk) => (tk.k === 'pt' && tk.p === p && tk.t === t ? true : null)), startsWith(KIND_KEY.pt));
  }
  if (/^\d+$/.test(part)) return starting(tok((tk) => (tk.k === 'num' && tk.n === Number(part) ? true : null)), startsWith(KIND_KEY.num));
  return punct(part);
}

/** All of them in order; the value is the tuple of their values. */
export function seq<Ps extends P<unknown>[]>(...ps: Ps): P<{ [K in keyof Ps]: Out<Ps[K]> }> {
  return starting((t, i, c) => {
    const vs: unknown[] = [];
    let at = i;
    for (const p of ps) {
      const r = p(t, at, c);
      if (!r) return null;
      vs.push(r.v);
      at = r.i;
    }
    return { v: vs as { [K in keyof Ps]: Out<Ps[K]> }, i: at };
  }, () => startsOfRun(ps), () => ps);
}

/** The first that succeeds. */
export function alt<Ps extends P<unknown>[]>(...ps: Ps): P<Out<Ps[number]>> {
  const at = chooser(ps);
  return starting((t, i, c) => {
    for (const p of at(t[i])) {
      if (hopeless(p, t, i, c)) continue;
      work.tried++;
      const r = p(t, i, c);
      if (r) return r as Res<Out<Ps[number]>>;
    }
    return null;
  }, () => startsOfChoice(ps));
}

/** The one that reads furthest; the earliest on a tie. */
export function longest<Ps extends P<unknown>[]>(...ps: Ps): P<Out<Ps[number]>> {
  const at = chooser(ps);
  return starting((t, i, c) => {
    let best: Res<unknown> = null;
    for (const p of at(t[i])) {
      if (hopeless(p, t, i, c)) continue;
      work.tried++;
      const r = p(t, i, c);
      if (r && (!best || r.i > best.i)) best = r;
    }
    return best as Res<Out<Ps[number]>>;
  }, () => startsOfChoice(ps));
}

export function opt<T>(p: P<T>): P<T | undefined> {
  return starting<T | undefined>((t, i, c) => p(t, i, c) ?? { v: undefined, i }, () => {
    const s = startsOf(p);
    return s && { keys: s.keys, empty: true };
  });
}

/** Zero or more (one or more with min 1), with an optional separator between them. */
export function many<T>(p: P<T>, sep?: P<unknown>, min = 0): P<T[]> {
  return starting((t, i, c) => {
    const vs: T[] = [];
    let at = i;
    for (;;) {
      let next = at;
      if (vs.length > 0 && sep) {
        const s = sep(t, at, c);
        if (!s) break;
        next = s.i;
      }
      const r = p(t, next, c);
      if (!r || r.i === at) break;
      vs.push(r.v);
      at = r.i;
    }
    return vs.length >= min ? { v: vs, i: at } : null;
  }, () => {
    const s = startsOf(p);
    return s && { keys: s.keys, empty: s.empty || min === 0 };
  });
}

/** A value made from another; f returning null makes the parse fail. */
export function map<A, B>(p: P<A>, f: (a: A, c: ParseCtx) => B | null): P<B> {
  return starting((t, i, c) => {
    const r = p(t, i, c);
    if (!r) return null;
    const v = f(r.v, c);
    return v === null ? null : { v, i: r.i };
  }, () => startsOf(p), () => [p]);
}

/** The same for what depends on where it is said: f is told the place of its first token (a target numbered later, quantity.ts). */
export function mapAt<A, B>(p: P<A>, f: (a: A, at: number) => B | null): P<B> {
  return starting((t, i, c) => {
    const r = p(t, i, c);
    const v = r && f(r.v, i);
    return r === null || v === null ? null : { v, i: r.i };
  }, () => startsOf(p), () => [p]);
}

/** For grammars that refer to themselves. */
export function lazy<T>(f: () => P<T>): P<T> {
  let p: P<T> | null = null;
  return starting((t, i, c) => (p ??= f())(t, i, c), () => startsOf(p ??= f()), () => [p ??= f()]);
}

/**
 * The same parser, asked only once for each place in one list of tokens: for a phrase that many
 * alternatives begin with ("target creature you control", then a different word in each). Only for a
 * parser that depends on nothing but the tokens and the context, and whose value nobody changes.
 */
export function remembered<T>(p: P<T>): P<T> {
  const known = new WeakMap<readonly Token[], { c: ParseCtx; at: Res<T>[] }>();
  const out: Marked<T> = starting((t, i, c) => {
    let memo = known.get(t);
    if (!memo || memo.c !== c) known.set(t, memo = { c, at: [] });
    const r = memo.at[i];
    return r !== undefined ? r : (memo.at[i] = p(t, i, c));
  }, () => startsOf(p));
  out.remembers = true;
  return out;
}

/** A named capture, for templates: the same parser, its value labelled. */
export function slot<K extends string, T>(name: K, p: P<T>): P<Record<K, T>> {
  return map(p, (v) => ({ [name]: v }) as Record<K, T>);
}

/** Says of a parser written by hand which words it can begin with, so that a choice need not call it for any other. */
export const beginsWith = <T>(p: P<T>, ...words: string[]): P<T> => starting(p, startsWith(...words));

/** Succeeds when p would fail, reading nothing. */
export function not(p: P<unknown>): P<true> {
  return starting((t, i, c) => (p(t, i, c) ? null : { v: true, i }), READS_NOTHING);
}

/** Succeeds when p would succeed, reading nothing. */
export function ahead(p: P<unknown>): P<true> {
  return starting((t, i, c) => (p(t, i, c) ? { v: true, i } : null), READS_NOTHING);
}

/** The end of the tokens, after an optional full stop. */
export const end: P<true> = starting((t, i) => {
  let at = i;
  while (t[at]?.k === 'punct' && ['.', ';', ','].includes((t[at] as { p: string }).p)) at++;
  return at >= t.length ? { v: true, i: at } : null;
}, () => ({ keys: new Set(['.', ';', ',']), empty: true }));

/** p must read every token (a trailing full stop may be left). */
export function whole<T>(p: P<T>): P<T> {
  return map(seq(p, end), ([v]) => v);
}

/** Runs a parser over a whole token list. */
export function parseAll<T>(p: P<T>, toks: readonly Token[], c: ParseCtx = PLAIN_CTX): T | null {
  return whole(p)(toks, 0, c)?.v ?? null;
}

/** A number: digits or a number word. */
export const number: P<number> = starting(tok((tk) => (tk.k === 'num' && tk.sign === '' ? tk.n : tk.k === 'word' ? tk.n : null)), startsWith(KIND_KEY.num, ...Object.keys(NUMBER_WORDS)));

// The marks and joining words that many grammars pass over between two things they read.
/** A comma, or none. */
export const comma = opt(punct(','));
/** The dash or colon between a word and its cost, or none. */
export const dash = opt(alt(punct('—'), punct('-'), punct(':')));
/** The end of a sentence inside one rule, with the "Then" the next may begin with. */
export const dot = seq(punct('.'), opt(word('then')), opt(punct(',')));
/** Between the members of a list: ", and", a comma or "and". */
export const andBetween = alt(seq(punct(','), word('and')), punct(','), word('and'));
/** Between the members of a choice: a comma, ", or" or "or". */
export const orBetween = alt(seq(punct(','), opt(word('or'))), word('or'));

/** From one instruction to the next: a full stop, a comma or the word alone. */
export const breakWord = alt(punct('.'), seq(punct(','), opt(word('then', 'and'))), word('then', 'and'));
/** The same, where the next sentence too may begin with "Then". */
export const stop = alt(seq(punct('.'), opt(word('then'))), seq(punct(','), opt(word('then', 'and'))), word('then', 'and'));
/** "exile it instead" or "instead exile it". */
export const insteadOf = <T>(p: P<T>): P<T> => alt<P<T>[]>(map(seq(word('instead'), p), ([, v]) => v), map(seq(p, word('instead')), ([v]) => v));

/** "3/3" as a base power and toughness: plain numbers, no sign. */
export const basePT: P<[number, number]> = tok((tk) => (tk.k === 'pt' && /^\d+$/.test(tk.p) && /^\d+$/.test(tk.t) ? [Number(tk.p), Number(tk.t)] : null));
/** A quoted ability, its words without the quotes. */
export const quoted: P<string> = tok((tk) => (tk.k === 'quote' ? tk.text : null));
