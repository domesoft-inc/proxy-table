// "For as long as ~ remains on the battlefield, gain control of that permanent, it loses all abilities, and it can't
// attack or block": one duration said first for a list of instructions (CR 611.2a), each of which has it.
import type { StepIR } from '../../ir.js';
import type { Token } from '../lexer.js';
import { duration } from './duration.js';
import type { P, ParseCtx } from './kit.js';

const isWord = (t: Token | undefined, w: string): boolean => t?.k === 'word' && t.w === w;
const isComma = (t: Token | undefined): boolean => t?.k === 'punct' && t.p === ',';

/** The instructions, each read with the duration at its end; null unless every one of them is read so. */
export function durationFirst(clause: P<StepIR[]>, toks: readonly Token[], s: number, e: number, c: ParseCtx): StepIR[] | null {
  const lead = duration(toks.slice(0, e), s, c);
  if (!lead || !isComma(toks[lead.i])) return null;
  const said = toks.slice(s, lead.i);
  const parts: Token[][] = [[]];
  for (let k = lead.i + 1; k < e; k++) {
    const t = toks[k] as Token;
    if (isComma(t)) { parts.push([]); if (isWord(toks[k + 1], 'and')) k++; continue; }
    (parts[parts.length - 1] as Token[]).push(t);
  }
  const out: StepIR[] = [];
  for (const p of parts) {
    // (A verb by itself, "gain", begins a part; the end of a sentence was cut off before.)
    const line = [...p, ...said];
    const r = p.length === 0 ? null : clause(line, 0, c);
    if (!r || r.i !== line.length || r.v.some((x) => x.op === 'manual')) return null;
    out.push(...r.v);
  }
  return out;
}
