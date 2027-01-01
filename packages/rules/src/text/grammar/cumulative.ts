// Cumulative upkeep paid by something done for an opponent (CR 702.24a).
import type { EffectIR, ObjectFilter, StepIR } from '../../ir.js';
import type { P } from './kit.js';
import { alt, lit, map, number, seq, word } from './kit.js';
import { tokenPhrase } from './token.js';

type Steps = StepIR[];
const FOES: ObjectFilter = { types: ['creature'], controller: 'opponent' };
/** "Cumulative upkeep—An opponent gains 1 life" (CR 702.24a): done once for each age counter, for an opponent chosen each time; with nobody it can be done for, it goes. */
export const cumulativeDone: P<Steps> = map(seq(lit('pay the cumulative upkeep by this :'), alt<P<EffectIR>[]>(
  map(seq(lit('an opponent gains'), number, word('life')), ([, n]) => ({ steps: [{ op: 'choosePlayer', from: 'opponent', able: 'gainLife' }, { op: 'gainLife', who: 'thatPlayer', n }] })),
  map(seq(lit('have an opponent create'), tokenPhrase), ([, r]) => (r.attachTo || r.attacking ? null : { steps: [{ op: 'choosePlayer', from: 'opponent' }, { op: 'token', spec: r.spec, n: r.n, under: 'thatPlayer', ...(r.tapped ? { tapped: true as const } : {}) }] })),
  map(lit('put a +1/+1 counter on a creature an opponent controls'), () => ({ steps: [{ op: 'chooses', who: 'you', filter: FOES, n: 1, any: true }, { op: 'counters', kind: '+1/+1', n: 1, on: { t: 'it' } }] })),
)), ([, body]): Steps => {
  const gone: EffectIR = { steps: [{ op: 'sacrifice', what: { t: 'self' } }] };
  // (Where it can be done for none the offer is not made, and it goes: effects/idle.ts. With no age counter there is nothing to do, and it may be paid.)
  const pay: StepIR = { op: 'may', who: 'you', body: { steps: [{ op: 'process', body, times: { countersOn: { t: 'self' }, kind: 'age' } }] }, ifYouDont: gone };
  return [{ op: 'counters', kind: 'age', n: 1, on: { t: 'self' } }, pay];
});
