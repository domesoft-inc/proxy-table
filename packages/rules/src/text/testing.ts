// Helpers for the text compiler's tests: run one sub-grammar over a phrase. Pure, like the rest.
// The grammars import each other in a circle. Loaded from the compiler, as the app does, every one has what it is made of; a
// test file that loads one of them first would leave others with parts missing, for the next test files in that worker too.
import './compile.js';
import type { AbilityIR } from '../ir.js';
import { lex } from './lexer.js';
import type { P, ParseCtx } from './grammar/kit.js';
import { PLAIN_CTX, whole } from './grammar/kit.js';

/** The value p reads from the whole phrase, or null. */
export function parseWith<T>(p: P<T>, text: string, ctx: ParseCtx = PLAIN_CTX): T | null {
  const v = whole(p)(lex(text), 0, ctx)?.v;
  return v === undefined ? null : withoutSpans(v);
}

/** IR without where it was read from, for comparing readings of different texts. */
export function withoutSpans<T>(v: T): T {
  return JSON.parse(JSON.stringify(v, (k, x: unknown) => (k === 'span' || k === 'why' || k === 'texts' ? undefined : x))) as T;
}

/** A parse context whose quoted abilities read as nothing (sub-grammar tests). */
export const NO_QUOTES: ParseCtx = PLAIN_CTX;

export type { AbilityIR };
