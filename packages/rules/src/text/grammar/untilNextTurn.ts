// "Until your next turn, prevent all damage target permanent would deal", "Until your next turn, instant and sorcery spells you
// cast cost {1} less to cast" (CR 611.2a): what is read when it is said of this turn, lasting longer.
import type { StepIR } from '../../ir.js';
import type { Token } from '../lexer.js';
import type { P } from './kit.js';
import { lit, opt, punct, seq } from './kit.js';

export const untilNextLead: P<unknown> = seq(lit('until your next turn'), opt(punct(',')));

/** The words after the lead with "this turn" said at their end; "attacks each combat if able" is that of one turn (CR 508.1d). */
export function saidOfThisTurn(toks: readonly Token[], from: number, to: number): Token[] {
  const rest = toks.slice(from, to);
  const at = toks[to - 1]?.to ?? 0;
  const words: Token[] = ['this', 'turn'].map((w) => ({ k: 'word', w, raw: w, from: at, to: at }));
  const is = (i: number, w: string): boolean => { const t = rest[i]; return t?.k === 'word' && t.w === w; };
  const k = rest.findIndex((_t, i) => is(i, 'each') && is(i + 1, 'combat') && is(i + 2, 'if') && is(i + 3, 'able') && i + 4 === rest.length);
  return k > 0 ? [...rest.slice(0, k), ...words, ...rest.slice(k + 2)] : [...rest, ...words];
}

/** The instructions, each lasting until your next turn instead of this turn; null when one of them is over at once or can't last so long. */
export function lastingLonger(steps: readonly StepIR[]): StepIR[] | null {
  const out: StepIR[] = [];
  for (const s of steps) {
    if (s.op === 'prevent' && s.n === undefined && !s.chosenSource && !s.thisCombat && !s.avenge && !s.after && !s.told) out.push({ ...s, dur: 'untilYourNextTurn' });
    else if ((s.op === 'rule' || (s.op === 'playerRule' && s.rule.k === 'costChange' && !s.rule.next && s.rule.nth === undefined)) && s.dur === 'untilEOT') out.push({ ...s, dur: 'untilYourNextTurn' });
    else return null;
  }
  return out.length > 0 ? out : null;
}
