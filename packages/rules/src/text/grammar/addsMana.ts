// Whether an instruction could add mana as its ability resolves (CR 605.1a). Kept free of imports from
// the engine: the reader asks it to tell a mana ability, and the engine to tell its rider.
import type { StepIR } from '../../ir.js';

/** What is given to something else, or set up for later (CR 603.7), is another ability's doing. */
export const notItsOwn = (k: string, v: unknown): boolean => k === 'abilities' || (typeof v === 'object' && v !== null && (v as { op?: string }).op === 'delayed');

/** Instructions that move cards to or from a library. */
const OF_LIBRARY = /"op":"(?:draw|mill|search|impulse|surveil|shuffleInto|revealUntil|dig|discover|cascade|explore|hideaway|cloak|manifest\w*|connives?)"|"op":"(?:move|putRest)"[^{}]*"to":"(?:library|bottom)|"act":"connives"/;

/** Whether an instruction moves a card to or from a library: the ability is then no mana ability (CR 605.1a). A trigger set up by the mana's being spent is another ability. */
export const movesLibrary = (s: StepIR): boolean => OF_LIBRARY.test(JSON.stringify(s, (k, v: unknown) => (k === 'whenSpent' || notItsOwn(k, v) ? undefined : k === 'what' && typeof v === 'object' ? undefined : v)) ?? '');

export const addsMana = (s: StepIR): boolean => (JSON.stringify(s, (k, v: unknown) => (notItsOwn(k, v) ? undefined : v)) ?? '').includes('"op":"addMana"');
