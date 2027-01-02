// The last word on extra turns and phases (grammar/turns.ts): where the sentence that gives one
// follows a payment or a "may" that already has its "If you do, ..." and stands alone after it,
// the card does not say whether the extra turn or phase is part of what was paid for ("you may pay
// {2}. If you do, untap ~. After this phase, there is an additional combat phase."). Read by the
// letter it would be free; read by what was surely meant it would be a guess. That one sentence
// goes back to the players. compile.ts calls settleTurns as an ability is finished.
import type { StepIR } from '../ir.js';
import { isRec } from './links.js';

const isStep = (v: unknown): v is StepIR => isRec(v) && typeof v.op === 'string';

/** A choice whose "if you do" has been read and that has no other branch. */
function boughtSomething(s: StepIR): boolean {
  if (s.op === 'pay') return s.then !== undefined && s.otherwise === undefined;
  if (s.op === 'may') return (s.ifYouDo !== undefined || s.whenYouDo !== undefined) && s.ifYouDont === undefined;
  return false;
}

/** Unread words that the next instruction may hang on: "If it's your main phase", "Otherwise". */
const hangsOn = (s: StepIR | undefined): boolean => s !== undefined && s.op === 'manual' && /^(?:then,? )?(?:if|otherwise|unless|when|as long as)\b/i.test(s.text.trim());
const TURN_OPS: readonly string[] = ['extraPhase', 'extraTurn', 'endTurn', 'endCombat', 'skip'];

export function settleTurns<T>(v: T, say: (s: StepIR) => string): T {
  if (Array.isArray(v)) {
    const list = v.map((x) => settleTurns(x as unknown, say));
    if (!list.every(isStep)) return list as T;
    const steps = list as StepIR[];
    return steps.map((s, i) => {
      const before = steps[i - 1];
      const after = steps[i + 1];
      if (!TURN_OPS.includes(s.op)) return s;
      // A condition nobody read stands before it ("If it's your main phase, there is an additional
      // combat phase ..."): whether the turn changes is the players' to say, with the condition.
      if (hangsOn(before)) return { op: 'manual', text: say(s) } as StepIR;
      // More phases are named than were read ("..., followed by an additional main phase").
      if (s.op === 'extraPhase' && after !== undefined && after.op === 'manual' && /^(?:,\s*)?followed by\b/i.test(after.text.trim())) return { op: 'manual', text: say(s) } as StepIR;
      if ((s.op !== 'extraPhase' && s.op !== 'extraTurn') || before === undefined || !boughtSomething(before)) return s;
      return { op: 'manual', text: say(s) } as StepIR;
    }) as T;
  }
  if (!isRec(v)) return v;
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, settleTurns(x, say)])) as T;
}
