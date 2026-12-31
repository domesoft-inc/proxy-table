// "Each player who discarded a card this way", "each opponent who doesn't" (StepIR eachDoes with did):
// somebody must have been offered, or told to do, that very thing by the eachDoes before it. Where
// none was, the words are left to the players.
import type { DoneByEach, EffectIR, StepIR } from '../ir.js';
import type { AbilityBody } from './templates/table.js';

type EachDoes = Extract<StepIR, { op: 'eachDoes' }>;
/** What a player does first in it, when a later instruction can name that. */
export function actOf(s: EachDoes): DoneByEach | undefined {
  const lead = s.body.steps[0];
  const first = lead?.op === 'may' ? lead.body.steps[0] : lead;
  return first?.op === 'discard' ? 'discarded' : first?.op === 'playerSacrifices' ? 'sacrificed' : undefined;
}

/** null when a "who does" follows no instruction told to the same players. */
export function settleInTurn(body: AbilityBody): AbilityBody | null {
  if (!('effect' in body) || !JSON.stringify(body.effect).includes('"did":')) return body;
  let ok = true;
  body = JSON.parse(JSON.stringify(body)) as typeof body;
  const visit = (e: EffectIR): void => {
    const told: EachDoes[] = [];
    for (const s of e.steps) {
      if (s.op === 'eachDoes') {
        if (s.did === undefined) told.push(s);
        else {
          // "Who discarded a card this way": the last of those that had them discard. Where that is the last of all, nothing need be said of it.
          const one: EachDoes | undefined = [...told].reverse().find((x) => s.act === undefined || actOf(x) === s.act);
          if (!one || (one.who !== s.who && one.who !== 'eachPlayer')) ok = false;
          if (one === told[told.length - 1]) delete s.act;
        }
      }
      for (const v of Object.values(s)) if (typeof v === 'object' && v !== null && 'steps' in v) visit(v as EffectIR);
      if (s.op === 'modal') s.modes.forEach(visit);
    }
  };
  visit(body.effect);
  return ok ? body : null;
}
