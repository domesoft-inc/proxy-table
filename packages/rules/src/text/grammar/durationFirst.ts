// "For as long as ~ remains on the battlefield, gain control of that permanent, it loses all abilities, and it can't
// attack or block": one duration said first for a list of instructions (CR 611.2a), each of which has it.
import type { StepIR } from '../../ir.js';
import type { Token } from '../lexer.js';
import { duration } from './duration.js';
import type { P, ParseCtx } from './kit.js';

const isWord = (t: Token | undefined, ...w: string[]): boolean => t?.k === 'word' && w.includes(t.w);
const isComma = (t: Token | undefined): boolean => t?.k === 'punct' && t.p === ',';
/** What goes on about the thing the part before was about: "..., gets +5/+3, and gains flying". */
const GOES_ON = ['gets', 'get', 'gains', 'gain', 'becomes', 'become', 'loses', 'lose', 'has', 'have', 'is', 'are', "can't"];
const IT: Token = { k: 'word', w: 'it', from: 0, to: 0 } as unknown as Token;

/** The instructions, each read with the duration at its end; null unless every one of them is read so. */
export function durationFirst(clause: P<StepIR[]>, toks: readonly Token[], s: number, e: number, c: ParseCtx): StepIR[] | null {
  const lead = duration(toks.slice(0, e), s, c);
  if (!lead || !isComma(toks[lead.i])) return null;
  const said = toks.slice(s, lead.i);
  const read = (part: readonly Token[]): StepIR[] | null => {
    const line = [...part, ...said];
    const r = clause(line, 0, c);
    return !r || r.i !== line.length || r.v.length === 0 || r.v.some((x) => x.op === 'manual') ? null : r.v;
  };
  /** From k to the end: the longest first part that reads, and the rest after its comma or "and". No way back: what a part says is not divided twice. */
  const from = (k: number, first: boolean): StepIR[] | null => {
    for (let to = e; to > k; to--) {
      if (to < e && !isComma(toks[to]) && !isWord(toks[to], 'and')) continue;
      if (to < e && isWord(toks[to], 'and') && isComma(toks[to - 1])) continue;
      const part = toks.slice(k, to);
      // "gain control of ..." is an order; "gain flying" goes on about what came before.
      const goesOn = !first && isWord(part[0], ...GOES_ON) && !(isWord(part[0], 'gain') && isWord(part[1], 'control'));
      const v = read(goesOn ? [IT, ...part] : part);
      if (!v) continue;
      if (to === e) return v;
      const rest = from(isComma(toks[to]) && isWord(toks[to + 1], 'and') ? to + 2 : to + 1, false);
      return rest && [...v, ...rest];
    }
    return null;
  };
  return from(lead.i + 1, true);
}
