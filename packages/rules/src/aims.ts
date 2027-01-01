// Targets that an opponent chooses for a spell or ability of somebody else: "target creature of an opponent's choice" (CR 601.2c,
// 603.3d). The controller chooses their own targets first, then which opponent it is where there are several, and that one chooses.
import type { Seat, GameState, GameObject, Target } from './state.js';
import { findObject, opponentsOf, sameTarget } from './state.js';
import type { TargetReq } from './ir.js';
import type { Answer, Prompt } from './prompts.js';
import { makePrompt } from './agenda.js';
import { firstTargets } from './targetChoice.js';

const theirs = (r: TargetReq): boolean => r.chosenBy === 'anOpponent';
/** Whether an opponent has a say in these targets. */
export const opponentAims = (reqs: readonly TargetReq[]): boolean => reqs.some((r) => theirs(r) && r.max > 0);

/** What this opponent may choose from: what is legal, theirs where it says "they control", and none of what the controller chose where the text says "another" (CR 115.3, 601.2c). */
function openTo(state: GameState, seat: Seat, reqs: readonly TargetReq[], legal: readonly (readonly Target[])[], chosen: readonly (readonly Target[])[]): Target[][] {
  return reqs.map((r, i) => {
    if (!theirs(r)) return [];
    const taken = reqs.flatMap((o, j) => (!theirs(o) && (j < i ? r.apart : o.apart) ? chosen[j] ?? [] : []));
    return (legal[i] ?? []).filter((x) => (!r.ofPicker || ('obj' in x && findObject(state, x.obj)?.controller === seat)) && !taken.some((t) => sameTarget(t, x)));
  });
}

/** The requirements with nothing asked for those that are not these. */
const only = (reqs: readonly TargetReq[], mine: (r: TargetReq) => boolean): TargetReq[] => reqs.map((r) => (mine(r) ? r : { ...r, min: 0, max: 0 }));

/** What the controller may choose for one of theirs: nothing that would leave "another target" without any. */
const leavesSome = (reqs: readonly TargetReq[], legal: readonly (readonly Target[])[], i: number): readonly Target[] =>
  (reqs[i]?.min !== 1 || !reqs.some((r) => r.apart) ? legal[i] ?? [] : (legal[i] ?? []).filter((x) => firstTargets(reqs, legal.map((l, j) => (j === i ? [x] : l))) !== null));

/**
 * The next question about the targets of obj, or null when all are chosen (they are then in its stack data). 'none': nobody
 * can choose. Called again after each answer, which takeAim has noted.
 */
export function nextAim(state: GameState, obj: GameObject, reqs: readonly TargetReq[], legal: readonly (readonly Target[])[], first: readonly Target[][]): Prompt | 'none' | null {
  const st = obj.stack;
  if (!st) return null;
  const ask = (seat: Seat, mine: (r: TargetReq) => boolean, offered: readonly (readonly Target[])[], suggested: readonly Target[][]): Prompt => makePrompt(state, {
    seat, for: obj.id, title: seat === obj.controller ? 'choosing targets' : 'choosing a target for an opponent',
    body: { k: 'targets', reqs: only(reqs, mine), legal: reqs.map((r, i) => (mine(r) ? [...(offered[i] ?? [])] : [])) },
    default: { k: 'targets', chosen: reqs.map((r, i) => (mine(r) ? [...(suggested[i] ?? [])] : [])) },
  });
  if (st.targets.length === 0) {
    if (reqs.some((r) => !theirs(r) && r.max > 0)) return ask(obj.controller, (r) => !theirs(r), reqs.map((_, i) => leavesSome(reqs, legal, i)), first);
    st.targets = reqs.map(() => []);
  }
  if (st.picker === undefined) {
    const able = opponentsOf(state, obj.controller).filter((seat) => firstTargets(only(reqs, theirs), openTo(state, seat, reqs, legal, st.targets)) !== null);
    if (able.length === 0) return 'none';
    if (able.length > 1) {
      return makePrompt(state, {
        seat: obj.controller, for: obj.id, title: 'choosing an opponent',
        body: { k: 'choosePlayer', options: able, text: 'Choose which opponent chooses the target.' }, default: { k: 'choosePlayer', seat: able[0] as Seat },
      });
    }
    st.picker = able[0] as Seat;
  }
  // (Answered with no target is answered too: "up to one target".)
  if (st.aimed) return null;
  const open = openTo(state, st.picker, reqs, legal, st.targets);
  const suggested = firstTargets(only(reqs, theirs), open);
  if (suggested === null) return 'none';
  // With one thing to choose there is nothing to ask.
  if (reqs.every((r, i) => !theirs(r) || (open[i] as Target[]).length === r.min)) {
    st.targets = reqs.map((r, i) => (theirs(r) ? open[i] as Target[] : st.targets[i] ?? []));
    st.aimed = true;
    return null;
  }
  return ask(st.picker, theirs, open, suggested);
}

/** An answer to nextAim's question, noted in the stack data. */
export function takeAim(obj: GameObject, reqs: readonly TargetReq[], answer: Answer | undefined): void {
  const st = obj.stack;
  if (!st) return;
  if (answer?.k === 'choosePlayer') st.picker = answer.seat;
  else if (answer?.k === 'targets') {
    const now = st.picker !== undefined;
    st.targets = reqs.map((r, i) => (theirs(r) === now ? answer.chosen[i] ?? [] : st.targets[i] ?? []));
    if (now) st.aimed = true;
  }
}
