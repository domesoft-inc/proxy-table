// "Exile all creatures you control, then draw that many cards" (CR 608.2c): where neither the ability's
// event nor a number made earlier in the effect says how many, "that many" is how many objects the
// instruction right before it really acted on. Only after an instruction that acts on a whole group
// ("all creatures"), and only at the same level of the same effect; settleAmount.ts leaves the rest by hand.
import type { EffectIR, ResultOf, StepIR } from '../ir.js';
import { carriesAmount } from './settleAmount.js';
import { ownWords } from './settleCast.js';
import type { AbilityBody } from './templates/table.js';

const DONE: Partial<Record<StepIR['op'], ResultOf>> = { exile: 'exiled', destroy: 'destroyed', sacrifice: 'sacrificed', returnToHand: 'returned' };
const MANY = '{"bound":"amount"}';

export function settleThatMany(body: AbilityBody): AbilityBody {
  if (!('effect' in body) || !JSON.stringify(body.effect).includes(MANY)) return body;
  if (body.kind === 'triggered' && [body.when, ...(body.when.or ?? [])].some(carriesAmount)) return body;
  const fix = (e: EffectIR): EffectIR => {
    let made = false;
    return { steps: e.steps.map((s, i): StepIR => {
      if (s.op === 'roll' || s.op === 'chooseValue') made = made || s.op === 'roll' || s.of === 'number';
      const before = e.steps[i - 1];
      const of = before ? DONE[before.op] : undefined;
      if (made || !before || of === undefined || !('what' in before) || (before.what as { t: string }).t !== 'each' || !ownWords(s).includes(MANY)) return s;
      if (s.op !== 'draw' && s.op !== 'revealUntil' && s.op !== 'gainLife' && s.op !== 'token') return s;
      return JSON.parse(JSON.stringify(s).split(MANY).join(JSON.stringify({ result: of }))) as StepIR;
    }) };
  };
  return { ...body, effect: fix(body.effect) } as AbilityBody;
}
