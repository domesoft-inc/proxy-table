// "Remove up to three counters from target permanent", "remove any number of counters from among permanents on the
// battlefield" (CR 122.1, 608.2d): who resolves it says how many of each kind come off each of them.
import { makePrompt } from '../agenda.js';
import { chars, controllerOf } from '../characteristics.js';
import type { Answer } from '../prompts.js';
import type { ObjId } from '../state.js';
import { findObject, getObject, howMany, playerOf } from '../state.js';
import { separate, withParts } from '../swarm.js';
import type { Out, Run, StepOf } from './context.js';
import { MANUAL, askFor, objectsOf, quantity, whole } from './context.js';
import { counterStays } from '../playerRules.js';
import { changeCounters } from './counters.js';
import { began, resultLog } from './results.js';

/** Counters nobody wants on what is theirs. */
const HARM = new Set(['-1/-1', 'stun', '-0/-1', '-1/-0', '-2/-1', '-2/-2', '-0/-2', 'finality']);

export function takeCounters(run: Run, said: StepOf<'takeCounters'>, answers: Answer[] | null): Out {
  const { state, lib, memo } = run;
  // "Up to X counters": how many that is, worked out as it is done.
  const most0 = said.n === undefined ? undefined : whole(quantity(run, said.n));
  if (most0 === null) return MANUAL('Remove the counters (the engine could not work out how many).');
  const { n: _n, ...rest0 } = said;
  const step: Omit<typeof said, 'n'> & { n?: number } = { ...rest0, ...(most0 === undefined ? {} : { n: most0 }) };
  const on = objectsOf(run, step.from).filter((id) => findObject(state, id)?.zone === 'battlefield');
  const done = step.asked ?? [];
  if (step.asked === undefined && !answers) began(run, 'countersRemoved');
  const piles = on.flatMap((id) => Object.entries(getObject(state, id).counters).filter(([k, n]) => n > 0 && (step.kind === undefined || step.kind === k) && !done.includes(k) && !counterStays(state, lib, id, k)).map(([kind, n]) => ({ id, kind, n: n * howMany(getObject(state, id)) })))   // (Each of a swarm has as many.)
    .sort((a, b) => on.indexOf(a.id) - on.indexOf(b.id) || (a.kind < b.kind ? -1 : a.kind > b.kind ? 1 : 0));
  memo.them = on;
  if (piles.length === 0 || step.n === 0) return 'next';
  // With a number to keep to, one kind after the other: how many are left to take depends on the answer before.
  const now = step.n === undefined ? piles : piles.slice(0, 1);
  const rest = piles.slice(now.length).reduce((s, p) => s + p.n, 0);
  const least = (most: number): number => (step.n !== undefined && !step.upTo ? Math.min(most, Math.max(0, step.n - rest)) : 0);
  const most = (p: { n: number }): number => Math.min(p.n, step.n ?? p.n);
  if (!answers) {
    // What it does for each of them often costs life: the answer proposed takes what does harm or belongs to another, and stays short of the last point.
    let spare = Math.max(0, playerOf(state, run.you).life - 1);
    return askFor(run, now.map((p) => {
      const mine = controllerOf(state, lib, getObject(state, p.id)) === run.you;
      const want = mine === HARM.has(p.kind) ? Math.min(most(p), spare) : 0;
      spare -= want;
      return makePrompt(state, {
        seat: run.you, for: run.obj.id, title: 'removing counters',
        body: { k: 'chooseNumber', min: least(most(p)), max: most(p), text: 'Remove how many ' + p.kind + ' counters from ' + (chars(state, lib, p.id).name || 'the face-down permanent') + (howMany(findObject(state, p.id)) > 1 ? ' (a stack of ' + howMany(findObject(state, p.id)) + ')' : '') + '?' },
        default: { k: 'chooseNumber', n: Math.max(least(most(p)), want) },
      });
    }));
  }
  let taken = 0;
  /** What each of them was divided into by the kinds before: the next kind comes off all of those. */
  const parts = new Map<ObjId, ObjId[]>();
  now.forEach((p: { id: ObjId; kind: string; n: number }, i) => {
    const a = answers[i];
    const n = Math.max(least(most(p)), Math.min(most(p), a?.k === 'chooseNumber' ? Math.floor(a.n) : 0));
    if (n <= 0) return;
    // Of a swarm, as many lose all they have as that makes, and one more the rest.
    memo.them = withParts(state, (memo.them as ObjId[] | undefined) ?? on, () => {
      const own = parts.get(p.id) ?? [p.id];
      parts.set(p.id, own);
      let left = n;
      for (let k = 0; k < own.length && left > 0; k++) {
        const at = own[k] as ObjId;
        const each = getObject(state, at).counters[p.kind] ?? 0;
        if (each <= 0) continue;
        const rest = separate(state, at, Math.max(1, Math.floor(left / each)));
        if (rest !== null) own.splice(k + 1, 0, rest);
        const off = Math.min(left, each);
        changeCounters(state, { obj: at }, p.kind, -off, run.you);
        left -= off * howMany(findObject(state, at));
      }
      taken += n - left;
    });
  });
  resultLog(run).countersRemoved += taken;
  if (step.n === undefined || taken >= step.n) return 'next';
  return [{ ...step, n: step.n - taken, asked: [...done, ...now.map((p) => p.kind)] }];
}
