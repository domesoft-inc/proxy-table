// Whether an instruction could add mana as its ability resolves (CR 605.1a). Kept free of imports from
// the engine: the reader asks it to tell a mana ability, and the engine to tell its rider.
import type { StepIR } from '../../ir.js';

/** What is given to something else, or set up for later (CR 603.7), is another ability's doing. */
export const notItsOwn = (k: string, v: unknown): boolean => k === 'abilities' || (typeof v === 'object' && v !== null && (v as { op?: string }).op === 'delayed');

export const addsMana = (s: StepIR): boolean => (JSON.stringify(s, (k, v: unknown) => (notItsOwn(k, v) ? undefined : v)) ?? '').includes('"op":"addMana"');
