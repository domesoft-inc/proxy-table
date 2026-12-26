// "Draw that many cards": "that many" must be a number the engine has when the instruction is
// carried out. It has one from the trigger event (damage dealt, life gained or lost, counters put,
// the creatures of "one or more ... attack": triggers.ts binds 'amount') or from a die rolled or a
// number chosen earlier in the same effect (effects/chance.ts). Anywhere else the words are not
// read, and the line is left to the players.
import type { EffectIR, StepIR, TriggerIR } from '../ir.js';
import type { AbilityBody } from './templates/table.js';

/** Trigger events whose facts carry an amount. */
function carriesAmount(w: TriggerIR): boolean {
  return ['dealsDamage', 'dealtDamage', 'gainsLife', 'losesLife', 'countersPut'].includes(w.ev) || (w.ev === 'attacks' && w.oneOrMore === true);
}

const INNER = ['body', 'ifYouDo', 'whenYouDo', 'ifYouDont', 'win', 'lose', 'then', 'otherwise'] as const;

/** null when a "draw that many" of this ability has no number to stand on. */
export function settleAmount(body: AbilityBody): AbilityBody | null {
  if (body.kind !== 'spell' && body.kind !== 'activated' && body.kind !== 'triggered') return body;
  if (!JSON.stringify(body.effect).includes('"bound":"amount"')) return body;
  const fromEvent = body.kind === 'triggered' && [body.when, ...(body.when.or ?? [])].every(carriesAmount);
  let ok = true;
  const visit = (steps: readonly StepIR[], had: boolean): void => {
    let have = had;
    for (const s of steps) {
      if (s.op === 'draw' && typeof s.n === 'object' && 'bound' in s.n && s.n.bound === 'amount' && !have) ok = false;
      if (s.op === 'roll' || s.op === 'chooseValue') have = true;
      const rec = s as unknown as Record<string, unknown>;
      // What is set up for later runs on its own, without the event's number (CR 603.7).
      for (const key of INNER) { const inner = rec[key] as EffectIR | undefined; if (inner) visit(inner.steps, key === 'whenYouDo' ? false : have); }
      if (s.op === 'modal') for (const m of s.modes) visit(m.steps, have);
      // (A delayed trigger is in INNER as 'body' with the event's number: it has its own event, so no.)
      if (s.op === 'delayed' && JSON.stringify(s.body).includes('"bound":"amount"')) ok = false;
    }
  };
  visit(body.effect.steps, fromEvent);
  return ok ? body : null;
}
