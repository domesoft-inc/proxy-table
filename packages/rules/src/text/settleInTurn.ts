// "Each player who discarded a card this way", "each opponent who doesn't" (StepIR eachDoes with did):
// somebody must have been offered, or told to do, that very thing by the eachDoes before it. Where
// none was, the words are left to the players.
import type { EffectIR, StepIR } from '../ir.js';
import type { AbilityBody } from './templates/table.js';

/** null when a "who does" follows no instruction told to the same players. */
export function settleInTurn(body: AbilityBody): AbilityBody | null {
  if (!('effect' in body) || !JSON.stringify(body.effect).includes('"did":')) return body;
  let ok = true;
  const visit = (e: EffectIR): void => {
    let told: Extract<StepIR, { op: 'eachDoes' }> | null = null;
    for (const s of e.steps) {
      if (s.op === 'eachDoes') {
        if (s.did === undefined) told = s;
        else if (!told || (told.who !== s.who && told.who !== 'eachPlayer')) ok = false;
      }
      for (const v of Object.values(s)) if (typeof v === 'object' && v !== null && 'steps' in v) visit(v as EffectIR);
      if (s.op === 'modal') s.modes.forEach(visit);
    }
  };
  visit(body.effect);
  return ok ? body : null;
}
