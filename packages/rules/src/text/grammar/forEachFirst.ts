// "For each land you control, draw a card", "for each creature exiled this way, its controller draws a card":
// the number said before the instruction. It is the instruction once with that number.
import type { Quantity, StepIR } from '../../ir.js';
import type { P } from './kit.js';
import { lit, not, opt, punct, seq, word } from './kit.js';
import { forEach } from './quantity.js';
import { forEachThisWay } from './thisWay.js';

type Steps = StepIR[];
const DOES: readonly StepIR['op'][] = ['draw', 'gainLife', 'loseLife', 'counters', 'mill', 'damage', 'proliferate', 'token'];

/** The one instruction, done n times over; null when it is not one plain "a card", "1 life", "a counter". */
function times(steps: Steps, n: Quantity): StepIR | null {
  const s = steps.length === 1 ? steps[0] : undefined;
  if (!s || !DOES.includes(s.op) || !('n' in s) || s.n !== 1) return null;
  // "Put a +1/+1 counter on that creature": each of the things counted, which is not the same.
  if (/"t":"(?:it|each)"|"by":|"divide"|"upTo"|"max":(?!1\b)/.test(JSON.stringify(s))) return null;
  return { ...s, n } as StepIR;
}

/** clause: how one instruction is read (effect.ts). */
export const forEachFirst = (clause: P<Steps>): P<Steps> => (t, i, c) => {
  const way = seq(forEachThisWay, opt(punct(',')))(t, i, c);
  const lead = way ?? seq(forEach, punct(','), not(lit('its controller')))(t, i, c);
  if (!lead) return null;
  const n = lead.v[0];
  const rest = clause(t, lead.i, c);
  // "... you lose 1 life unless you pay {1}": a payment for each of them, not one for all of it.
  if (!rest || word('unless')(t, rest.i, c)) return null;
  const one = times(rest.v, n);
  if (!one) return null;
  const whose = 'who' in one ? one.who : undefined;
  if (whose === 'controllerOfIt') {
    // "Its controller draws a card": each player as many as were theirs (CR 608.2h).
    if (!way || typeof n !== 'object' || !('result' in n) || n.filter?.controller !== undefined) return null;
    return { v: [{ op: 'eachDoes', who: 'eachPlayer', body: { steps: [{ ...one, who: 'thatPlayer', n: { ...n, filter: { ...(n.filter ?? {}), controller: 'thatPlayer' } } } as StepIR] } }], i: rest.i };
  }
  return whose === undefined || whose === 'you' || whose === 'eachOpponent' || whose === 'eachPlayer' ? { v: [one], i: rest.i } : null;
};
