// The pattern language of the template table (docs/RULES-ENGINE.md section 3.2, step 5).
//
//   literal words and "~" and punctuation   must be there ("~ can't be blocked")
//   (a|an|one)                              one of these words
//   [optional words]                        may be there
//   {name:grammar}                          a typed capture read by a sub-grammar
import type { ObjectFilter, PlayerRef, Quantity, Ref, CostIR, Duration } from '../../ir.js';
import type { KeywordId } from '../../ir.js';
import type { CostSymbol } from '@proxytable/shared';
import type { P } from '../grammar/kit.js';
import { lit, map, number, opt, seq, word } from '../grammar/kit.js';
import { cost, manaRun } from '../grammar/cost.js';
import { duration } from '../grammar/duration.js';
import { filterPhrase } from '../grammar/filter.js';
import { keywordList } from '../grammar/keyword.js';
import { player } from '../grammar/player.js';
import { amount, count } from '../grammar/quantity.js';
import { damageRecipient, objectRef, target } from '../grammar/target.js';

/** The grammars a slot may name, and the type each gives. */
export interface SlotTypes {
  amount: Quantity; count: Quantity; number: number; target: Ref; object: Ref; recipient: Ref; player: PlayerRef;
  duration: Duration; filter: ObjectFilter; keywords: KeywordId[]; cost: CostIR; mana: CostSymbol[];
}
export type SlotName = keyof SlotTypes;

const GRAMMARS: { [K in SlotName]: P<SlotTypes[K]> } = {
  amount, count, number, target, object: objectRef, recipient: damageRecipient, player, duration,
  filter: map(filterPhrase, (f) => f.f), keywords: keywordList, cost, mana: manaRun,
};

export type Slots = Record<string, unknown>;

/** Splits a pattern into its parts, keeping [ ... ] groups whole. */
function parts(pattern: string): string[] {
  const out: string[] = [];
  let i = 0;
  while (i < pattern.length) {
    const ch = pattern.charAt(i);
    if (/\s/.test(ch)) { i++; continue; }
    if (ch === '[') {
      const close = pattern.indexOf(']', i);
      out.push(pattern.slice(i, close + 1));
      i = close + 1;
      continue;
    }
    let j = i;
    while (j < pattern.length && !/\s/.test(pattern.charAt(j))) j++;
    out.push(pattern.slice(i, j));
    i = j;
  }
  return out;
}

function part(p: string): P<Slots> {
  if (p.startsWith('[')) {
    const inner = parts(p.slice(1, -1)).map(part);
    return map(opt(seq(...inner)), (vs) => Object.assign({}, ...(vs ?? [])) as Slots);
  }
  const slotM = /^\{(\w+):(\w+)\}([.,]?)$/.exec(p);
  if (slotM) {
    const [, name, grammar, tail] = slotM as unknown as [string, string, SlotName, string];
    const g = GRAMMARS[grammar];
    if (!g) throw new Error('unknown slot grammar ' + grammar);
    const slotP = map(g as P<unknown>, (v) => ({ [name]: v }) as Slots);
    return tail ? map(seq(slotP, lit(tail)), ([v]) => v) : slotP;
  }
  const trail = /^(.+?)([.,:])$/.exec(p);
  if (trail && !/^\{.*\}$/.test(p)) return map(seq(lit(trail[1] as string), lit(trail[2] as string)), () => ({}));
  if (/^\(.*\)$/.test(p)) return map(word(...p.slice(1, -1).split('|')), () => ({}));
  return map(lit(p), () => ({}));
}

/** A parser for a whole pattern; its value is the captured slots. */
export function compilePattern(pattern: string): P<Slots> {
  const ps = parts(pattern.toLowerCase().replace(/\{(\w+):(\w+)\}/gi, (_m, a: string, b: string) => '{' + a + ':' + b + '}')).map(part);
  return map(seq(...ps), (vs) => Object.assign({}, ...vs) as Slots);
}

/** How many literal words a pattern has: templates are tried most specific first. */
export function specificity(pattern: string): number {
  return pattern.replace(/\{[^}]*\}/g, ' ').replace(/[[\]()|]/g, ' ').split(/\s+/).filter((w) => w !== '').length;
}
