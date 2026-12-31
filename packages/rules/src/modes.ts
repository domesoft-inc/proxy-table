// Which modes were chosen for which list (CR 700.2). An effect may hold two or more modal
// instructions ("Choose one or both —" and, further down, "Choose one —"); each is a list of its own
// whose choices are made and carried out on their own. A list is named by its place among the modal
// instructions of the effect: 0 for the first.
//
// The choices for the first are StackData.modes, as they always were; those for the later ones are
// StackData.moreModes, which is there only when there are later ones. A spell with two lists that was
// already on the stack in a game saved before moreModes existed has only the flat list, chosen (with
// its targets) for both: it resolves by it.
import type { StepIR } from './ir.js';
import type { StackData } from './state.js';

export type Modal = Extract<StepIR, { op: 'modal' }>;
/** The modes chosen for each list of an effect, in the order of the lists. */
export type ModeLists = readonly (readonly number[])[];

/** The lists of modes chosen as a spell is cast or an ability put on the stack. One inside another instruction ("if ..., choose one") is chosen as that instruction is carried out. */
export const modalsOf = (steps: readonly StepIR[]): Modal[] => steps.filter((s): s is Modal => ownList(s));

/** A list its controller chooses from in advance; one another player chooses from is asked about as it is carried out (CR 701.55a). */
export const ownList = (s: { op: string; who?: unknown }): boolean => s.op === 'modal' && s.who === undefined;

/** Whether the choice for this list was made, "none" included. */
export function modesSettled(st: StackData, list: number): boolean {
  if (list === 0) return st.modes.length > 0 || st.noModes === true;
  return st.moreModes ? st.moreModes[list - 1] !== undefined : st.complete && st.modes.length > 0;
}

/** The modes chosen for one list; none while it was not asked about. */
export function modesFor(st: StackData, list: number): readonly number[] {
  return list === 0 || !st.moreModes ? st.modes : st.moreModes[list - 1] ?? [];
}

export const modeLists = (steps: readonly StepIR[], st: StackData): ModeLists => modalsOf(steps).map((_m, list) => modesFor(st, list));

/** The first list still to be asked about, or -1: they are asked in the order they are written. */
export const nextList = (steps: readonly StepIR[], st: StackData): number => modalsOf(steps).findIndex((_m, list) => !modesSettled(st, list));

/** Writes down the modes chosen for a list. */
export function settleModes(steps: readonly StepIR[], st: StackData, list: number, modes: readonly number[]): void {
  const chosen = [...new Set(modes)].sort((a, b) => a - b);
  if (list > 0) {
    (st.moreModes ??= [])[list - 1] = chosen;
    return;
  }
  st.modes = chosen;
  if (chosen.length === 0) st.noModes = true;
  if (modalsOf(steps).length > 1) st.moreModes = [];
}

/** The instructions with each list replaced by those of its chosen modes. */
export function chosenSteps(steps: readonly StepIR[], lists: ModeLists): StepIR[] {
  let list = 0;
  return steps.flatMap((s) => (s.op === 'modal' && ownList(s) ? (lists[list++] ?? []).flatMap((m) => s.modes[m]?.steps ?? []) : [s]));
}

/** These modes of one list and none of the others: to look at what they need by themselves. */
export const onlyModes = (steps: readonly StepIR[], modal: Modal, modes: readonly number[]): ModeLists => modalsOf(steps).map((m) => (m === modal ? modes : []));
