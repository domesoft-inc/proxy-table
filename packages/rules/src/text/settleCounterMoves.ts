// Where "those counters" and "that had a counter put on them this way" (grammar/counterMoves.ts) mean something.
import type { CostIR, EffectIR, StepIR, TriggerIR } from '../ir.js';
import { namesPlayer } from './settleMore.js';

const GONE: readonly string[] = ['dies', 'leaves'];

/**
 * Whether the words stand where the engine knows what they speak of: "its counters" of the one
 * permanent the ability saw leave (CR 122.8, 603.10a), "this way" right after counters were put.
 */
export function counterMovesFit(body: object): boolean {
  const words = JSON.stringify(body);
  // Targets chosen at random are chosen as a triggered ability is put on the stack (triggers.ts chooseTargets); nothing else may read it.
  if (words.includes('"byChance":true') && !('when' in body)) return false;
  // The same of one that another player chooses: a player the event names, and no other target beside it.
  const picker = /"chosenBy":"(\w+)"/.exec(words)?.[1];
  if (words.includes('{"t":"player","p":"targetPlayer"}') && !words.includes('"beside":')) return false;
  if (picker !== undefined && picker !== 'anOpponent') {
    const when = 'when' in body ? body.when as TriggerIR : null;
    if (!when || when.or || words.split('"req":{').length !== 2) return false;
    if (picker === 'thatPlayer' ? when.whose === 'your' || !namesPlayer(when) : when.oneOrMore || (picker === 'defendingPlayer' ? when.ev !== 'attacks' : !when.filter)) return false;
  }
  // "When that creature dies this turn, put its counters on ...": the one permanent the delayed trigger watches (CR 603.7c).
  if ('effect' in body && (body.effect as EffectIR).steps.some((s) => s.op === 'delayed' && JSON.stringify(s.body).includes('"like":{"t":"it"'))) {
    return (body.effect as EffectIR).steps.every((s) => !JSON.stringify(s).includes('"like":{') || (s.op === 'delayed' && s.watch === 'object' && s.when.ev === 'dies' && !s.when.oneOrMore && !JSON.stringify(s.body).includes('"op":"delayed"'))) && amongFits(body, words);
  }
  if (words.includes('"like":{')) {
    const when = 'when' in body ? body.when as TriggerIR : null;
    // "Put ~'s counters on that creature", after ~ was sacrificed to pay for the ability (CR 122.8, 608.2h).
    const ownOnly = !words.includes('"like":{"t":"it"');
    if (ownOnly && 'cost' in body && soldItself(body.cost as CostIR)) return amongFits(body, words);
    // "Whenever a creature you control enters, put the same number of each kind of counter on that creature": ~ is there itself.
    if (ownOnly && when && !when.or && !when.oneOrMore && when.ev === 'enters' && words.includes('"on":{"t":"it"')) return amongFits(body, words);
    if (!when || ![when, ...(when.or ?? [])].every((w) => GONE.includes(w.ev) && !w.oneOrMore)) return false;
  }
  if (words.includes('"wore":')) {
    const when = 'when' in body ? body.when as TriggerIR : null;
    if (!when || ![when, ...(when.or ?? [])].every((w) => GONE.includes(w.ev) && !w.oneOrMore)) return false;
    // "It" is what left only in the first instruction: after another one it may be something else.
    if (!('effect' in body) || (body.effect as EffectIR).steps.some((s, i) => i > 0 && JSON.stringify(s).includes('"wore":'))) return false;
  }
  if (words.includes('"samePut"')) {
    const when = 'when' in body ? body.when as TriggerIR : null;
    if (!when || when.ev !== 'countersPut' || !when.oneOrMore || when.or) return false;
  }
  if (words.includes('"t":"wasAttached"') && !words.includes('"note":"attached"') && !('cost' in body && soldItself(body.cost as CostIR))) return false;
  // The card exiled to pay: one card of a hand, and nothing else exiled for it.
  if (words.includes('"paid":true') && words.includes('"op":"suspend"')) {
    const parts = 'cost' in body ? (body.cost as CostIR).parts.filter((p) => p.k === 'exile') : [];
    const [p] = parts;
    if (parts.length !== 1 || p?.k !== 'exile' || p.n !== 1 || p.what.t !== 'choose') return false;
  }
  return amongFits(body, words) && gainSuspendFits(body, words);
}

/** Whether every "it gains suspend" follows, in the same instructions, a card being exiled with time counters or getting them there: nothing else is "it" for it (CR 702.62). */
function gainSuspendFits(body: object, words: string): boolean {
  if (!words.includes('"op":"gainSuspend"')) return true;
  const fits = (steps: readonly StepIR[]): boolean => steps.every((s, i) => {
    if (s.op === 'gainSuspend') {
      const b = steps[i - 1];
      return b?.op === 'suspend' || (b?.op === 'counters' && b.kind === 'time' && !b.remove && b.on.t === 'it' && steps[i - 2]?.op === 'exile');
    }
    return Object.values(s).every((v) => typeof v !== 'object' || v === null || !Array.isArray((v as { steps?: unknown }).steps) || fits((v as EffectIR).steps));
  });
  return 'effect' in body && fits((body.effect as EffectIR).steps);
}

/** Whether paying that cost sacrifices the permanent it is on. */
const soldItself = (cost: CostIR): boolean => cost.parts.some((p) => p.k === 'sacrifice' && p.what.t === 'self');

function amongFits(body: object, words: string): boolean {
  if (!words.includes('"among":true')) return true;
  const fits = (steps: readonly StepIR[]): boolean => steps.every((s, i) => {
    if (s.op === 'chooses' && s.among && s.filter.controller === 'you') return steps[i - 1]?.op === 'proliferate' || steps[i - 1]?.op === 'counters';
    return Object.values(s).every((v) => typeof v !== 'object' || v === null || !Array.isArray((v as { steps?: unknown }).steps) || fits((v as EffectIR).steps));
  });
  return !('effect' in body) || fits((body.effect as EffectIR).steps);
}
