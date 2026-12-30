// A small typed parser-combinator kit over lexer tokens (docs/RULES-ENGINE.md section 3.2, step 4).
//
// A parser takes the tokens, a position and the parse context, and gives a value with the next
// position, or null. Choice is ordered (the first alternative that succeeds wins) unless longest()
// is asked for. Parsers never throw and never mutate the tokens; the context is read-only.
import type { AbilityIR, ResultOf, StepIR } from '../../ir.js';
import type { Token } from '../lexer.js';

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

/** Succeeds with v without reading anything. */
export const pure = <T>(v: T): P<T> => (_t, i) => ({ v, i });
export const fail: P<never> = () => null;

/** One word, any of the given spellings (lower case). Number words match too ("one"). */
export function word(...alts: string[]): P<string> {
  return (t, i) => {
    const tok = t[i];
    return tok && tok.k === 'word' && alts.includes(tok.w) ? { v: tok.w, i: i + 1 } : null;
  };
}

/** One punctuation mark. */
export function punct(...alts: string[]): P<string> {
  return (t, i) => {
    const tok = t[i];
    return tok && tok.k === 'punct' && alts.includes(tok.p) ? { v: tok.p, i: i + 1 } : null;
  };
}

/** The card's own name, "~". */
export const self: P<true> = (t, i) => (t[i]?.k === 'self' ? { v: true, i: i + 1 } : null);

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
  const parts = phrase.trim().split(/\s+/).filter((p) => p !== '').map(litPart);
  return map(seq(...parts), () => phrase);
}

function litPart(part: string): P<unknown> {
  if (part === '~') return self;
  if (/^\(.*\)$/.test(part)) return word(...part.slice(1, -1).split('|'));
  if (/^\{.*\}$/.test(part)) {
    const s = part.slice(1, -1).toUpperCase();
    return tok((tk) => (tk.k === 'sym' && tk.s === s ? true : null));
  }
  if (/^[a-z'][a-z'-]*$/i.test(part)) return word(part.toLowerCase());
  if (/^[+-]?(?:\d+|X)\/[+-]?(?:\d+|X)$/i.test(part)) {
    const [p, t] = part.toUpperCase().split('/') as [string, string];
    return tok((tk) => (tk.k === 'pt' && tk.p === p && tk.t === t ? true : null));
  }
  if (/^\d+$/.test(part)) return tok((tk) => (tk.k === 'num' && tk.n === Number(part) ? true : null));
  return punct(part);
}

/** All of them in order; the value is the tuple of their values. */
export function seq<Ps extends P<unknown>[]>(...ps: Ps): P<{ [K in keyof Ps]: Out<Ps[K]> }> {
  return (t, i, c) => {
    const vs: unknown[] = [];
    let at = i;
    for (const p of ps) {
      const r = p(t, at, c);
      if (!r) return null;
      vs.push(r.v);
      at = r.i;
    }
    return { v: vs as { [K in keyof Ps]: Out<Ps[K]> }, i: at };
  };
}

/** The first that succeeds. */
export function alt<Ps extends P<unknown>[]>(...ps: Ps): P<Out<Ps[number]>> {
  return (t, i, c) => {
    for (const p of ps) {
      const r = p(t, i, c);
      if (r) return r as Res<Out<Ps[number]>>;
    }
    return null;
  };
}

/** The one that reads furthest; the earliest on a tie. */
export function longest<Ps extends P<unknown>[]>(...ps: Ps): P<Out<Ps[number]>> {
  return (t, i, c) => {
    let best: Res<unknown> = null;
    for (const p of ps) {
      const r = p(t, i, c);
      if (r && (!best || r.i > best.i)) best = r;
    }
    return best as Res<Out<Ps[number]>>;
  };
}

export function opt<T>(p: P<T>): P<T | undefined> {
  return (t, i, c) => p(t, i, c) ?? { v: undefined, i };
}

/** Zero or more (one or more with min 1), with an optional separator between them. */
export function many<T>(p: P<T>, sep?: P<unknown>, min = 0): P<T[]> {
  return (t, i, c) => {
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
  };
}

/** A value made from another; f returning null makes the parse fail. */
export function map<A, B>(p: P<A>, f: (a: A, c: ParseCtx) => B | null): P<B> {
  return (t, i, c) => {
    const r = p(t, i, c);
    if (!r) return null;
    const v = f(r.v, c);
    return v === null ? null : { v, i: r.i };
  };
}

/** For grammars that refer to themselves. */
export function lazy<T>(f: () => P<T>): P<T> {
  let p: P<T> | null = null;
  return (t, i, c) => (p ??= f())(t, i, c);
}

/** A named capture, for templates: the same parser, its value labelled. */
export function slot<K extends string, T>(name: K, p: P<T>): P<Record<K, T>> {
  return map(p, (v) => ({ [name]: v }) as Record<K, T>);
}

/** Succeeds when p would fail, reading nothing. */
export function not(p: P<unknown>): P<true> {
  return (t, i, c) => (p(t, i, c) ? null : { v: true, i });
}

/** Succeeds when p would succeed, reading nothing. */
export function ahead(p: P<unknown>): P<true> {
  return (t, i, c) => (p(t, i, c) ? { v: true, i } : null);
}

/** The end of the tokens, after an optional full stop. */
export const end: P<true> = (t, i) => {
  let at = i;
  while (t[at]?.k === 'punct' && ['.', ';', ','].includes((t[at] as { p: string }).p)) at++;
  return at >= t.length ? { v: true, i: at } : null;
};

/** p must read every token (a trailing full stop may be left). */
export function whole<T>(p: P<T>): P<T> {
  return map(seq(p, end), ([v]) => v);
}

/** Runs a parser over a whole token list. */
export function parseAll<T>(p: P<T>, toks: readonly Token[], c: ParseCtx = PLAIN_CTX): T | null {
  return whole(p)(toks, 0, c)?.v ?? null;
}

/** A number: digits or a number word. */
export const number: P<number> = tok((tk) => (tk.k === 'num' && tk.sign === '' ? tk.n : tk.k === 'word' ? tk.n : null));
