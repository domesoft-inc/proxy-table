// Targets that an opponent chooses for a spell or ability of somebody else: "target creature of an opponent's choice" (CR 601.2c,
// 603.3d). The controller chooses their own targets first, then which opponent it is where there are several, and that one chooses.
import type { Seat, GameState, GameObject, Target } from './state.js';
import { findObject, opponentsOf } from './state.js';
import type { TargetReq } from './ir.js';
import type { Answer, Prompt } from './prompts.js';
import { makePrompt } from './agenda.js';

const theirs = (r: TargetReq): boolean => r.chosenBy === 'anOpponent';
/** Whether an opponent has a say in these targets. */
export const opponentAims = (reqs: readonly TargetReq[]): boolean => reqs.some((r) => theirs(r) && r.max > 0);

/** Who of the opponents could choose: any, or where it says "they control" one who controls something that fits. */
function pickers(state: GameState, obj: GameObject, reqs: readonly TargetReq[], legal: readonly (readonly Target[])[]): Seat[] {
  return opponentsOf(state, obj.controller).filter((seat) => reqs.every((r, i) => !theirs(r) || !r.ofPicker || r.min === 0
    || (legal[i] ?? []).some((x) => 'obj' in x && findObject(state, x.obj)?.controller === seat)));
}

/**
 * The next question about the targets of obj, or null when all are chosen (they are then in its stack data). 'none': nobody
 * can choose. Called again after each answer, which takeAim has noted.
 */
export function nextAim(state: GameState, obj: GameObject, reqs: readonly TargetReq[], legal: readonly (readonly Target[])[], first: readonly Target[][]): Prompt | 'none' | null {
  const st = obj.stack;
  if (!st) return null;
  const ask = (seat: Seat, mine: (r: TargetReq) => boolean, offered: readonly (readonly Target[])[], suggested: readonly Target[][]): Prompt => makePrompt(state, {
    seat, for: obj.id, title: seat === obj.controller ? 'choosing targets' : 'choosing a target for an opponent',
    body: { k: 'targets', reqs: reqs.map((r) => (mine(r) ? r : { ...r, min: 0, max: 0 })), legal: reqs.map((r, i) => (mine(r) ? [...(offered[i] ?? [])] : [])) },
    default: { k: 'targets', chosen: reqs.map((r, i) => (mine(r) ? [...(suggested[i] ?? [])] : [])) },
  });
  if (st.targets.length === 0) {
    if (reqs.some((r) => !theirs(r) && r.max > 0)) return ask(obj.controller, (r) => !theirs(r), legal, first);
    st.targets = reqs.map(() => []);
  }
  if (st.picker === undefined) {
    const able = pickers(state, obj, reqs, legal);
    if (able.length === 0) return 'none';
    if (able.length > 1) {
      return makePrompt(state, {
        seat: obj.controller, for: obj.id, title: 'choosing an opponent',
        body: { k: 'choosePlayer', options: able, text: 'Choose which opponent chooses the target.' }, default: { k: 'choosePlayer', seat: able[0] as Seat },
      });
    }
    st.picker = able[0] as Seat;
  }
  const picker = st.picker;
  if (reqs.every((r, i) => !theirs(r) || r.max === 0 || (st.targets[i] ?? []).length > 0)) return null;
  const open = reqs.map((r, i) => (theirs(r) ? (legal[i] ?? []).filter((x) => !r.ofPicker || ('obj' in x && findObject(state, x.obj)?.controller === picker)) : []));
  // With one thing to choose there is nothing to ask.
  if (reqs.every((r, i) => !theirs(r) || (open[i] as Target[]).length === r.min)) {
    st.targets = reqs.map((r, i) => (theirs(r) ? open[i] as Target[] : st.targets[i] ?? []));
    return null;
  }
  return ask(picker, theirs, open, reqs.map((r, i) => (open[i] as Target[]).slice(0, r.min)));
}

/** An answer to nextAim's question, noted in the stack data. */
export function takeAim(obj: GameObject, reqs: readonly TargetReq[], answer: Answer | undefined): void {
  const st = obj.stack;
  if (!st) return;
  if (answer?.k === 'choosePlayer') st.picker = answer.seat;
  else if (answer?.k === 'targets') st.targets = reqs.map((r, i) => (theirs(r) && st.picker === undefined ? [] : (answer.chosen[i] ?? []).length > 0 ? answer.chosen[i] as Target[] : st.targets[i] ?? []));
}
