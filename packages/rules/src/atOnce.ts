// What a replacement or prevention effect does in the place of an event, or besides ("instead that player
// mills that many cards", "prevent that damage and create that many tokens"; CR 614.6, 615.5). It is no
// ability of its own and never waits on the stack: its instructions are carried out at once, by the executor
// every effect goes through, on an object nobody sees or answers (as a mana ability's, manaRider.ts).
import { clone } from './clone.js';
import { effectsRunner } from './effectsRunner.js';
import type { CardLibrary } from './library.js';
import type { StepIR } from './ir.js';
import { dataSpan } from './ir.js';
import { dropAtOnce } from './manaRider.js';
import type { Binding, Derived, GameState, Json, ObjId, Seat, Task, TaskOf } from './state.js';
import { findObject } from './state.js';
import { createStackAbility } from './zones.js';

export const AT_ONCE = 'atOnce';

export interface AtOnce {
  /** The effect's controller, and its source as it was. */
  by: Seat;
  source: ObjId | null;
  src: Derived | null;
  steps: StepIR[];
  bindings: Record<string, Binding>;
  /** The effects on a draw that have had their say in the draw this takes the place of (CR 614.5). */
  without?: readonly string[];
  /** The X of the spell that the permanent was, for what it does as it enters (CR 107.3m). */
  x?: number;
  /** The source is still entering as this is done, and sees nothing of it (CR 603.6d, 614.12; enterDeed.ts). */
  entering?: true;
  /** What was entering already when this came up: worked out by runAtOnce. */
  also?: ObjId[];
  text: string;
}

/** Carries the instructions out now, or once the open question is answered. What they ask is left on the agenda, above the task that goes on after. */
export function runAtOnce(state: GameState, lib: CardLibrary, a: AtOnce): void {
  if (a.steps.length === 0) return;
  // Put onto the battlefield by what another permanent does as it enters: that one sees nothing of this either.
  const outer = a.entering && a.also === undefined ? state.objects[state.zones.stack[state.zones.stack.length - 1] ?? '']?.stack : undefined;
  if (outer?.asEnters !== undefined) a = { ...a, also: [outer.asEnters, ...(outer.asAlso ?? [])] };
  if (state.pending) {
    const t: Task = { k: 'custom', module: 'zones', name: AT_ONCE, stage: 0, memo: { a: clone(a) as unknown as Json } };
    state.agenda.splice(Math.max(0, state.agenda.length - 1), 0, t);
    return;
  }
  const id = createStackAbility(state, lib, {
    kind: 'triggered', controller: a.by, source: a.source, sourceLki: a.src, abilityIndex: null, text: a.text, confidence: 'understood', bindings: a.bindings,
    ability: { kind: 'triggered', conf: 'understood', span: dataSpan(a.text), when: { ev: 'step' }, optional: false, effect: { steps: clone(a.steps) } },
  });
  const st = findObject(state, id)?.stack;
  if (!st) return;
  st.atOnce = 'part';
  if (a.x !== undefined) st.x = a.x;
  if (a.entering && a.source !== null) { st.asEnters = a.source; if (a.also) st.asAlso = [...a.also]; }
  if (a.without) st.without = [...a.without];
  const depth = state.agenda.length;
  effectsRunner(state, lib, { k: 'resolveTop', phase: 'effects', step: 0, stage: 0, memo: { obj: id } } as TaskOf<'resolveTop'>);
  const top = state.agenda[state.agenda.length - 1];
  if (state.agenda.length === depth + 1 && top?.k === 'resolveTop' && top.phase === 'finish' && top.memo.obj === id) {
    state.agenda.pop();
    dropAtOnce(state, id);
  }
}

/** The task of one that waited. */
export const runAtOnceTask = (state: GameState, lib: CardLibrary, t: Task): void => runAtOnce(state, lib, t.memo.a as unknown as AtOnce);

/** The effects on draws the instruction being carried out has had already: what draws in the place of a draw is not replaced by the same effect again (CR 614.5). */
export const drawsWithout = (state: GameState): readonly string[] => state.objects[state.zones.stack[state.zones.stack.length - 1] ?? '']?.stack?.without ?? [];
