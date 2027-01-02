// Whether an instruction could add mana as its ability resolves (CR 605.1a). Kept free of imports from
// the engine: the reader asks it to tell a mana ability, and the engine to tell its rider.
import type { StepIR } from '../../ir.js';

/** What is given to something else, or set up for later (CR 603.7, 603.12), is another ability's doing. */
export const notItsOwn = (k: string, v: unknown): boolean => k === 'abilities' || k === 'whenYouDo' || (typeof v === 'object' && v !== null && (v as { op?: string }).op === 'delayed');

/** Instructions that move cards to or from a library. */
const OF_LIBRARY = /"op":"(?:draw|mill|search|impulse|surveil|shuffleInto|revealUntil|dig|discover|cascade|explore|hideaway|cloak|manifest\w*|connives?|collectTops|opponentSplits|temptingLands|threeOffers|threeGifts)"|"op":"wheel"(?![^{}]*"token":)|"op":"(?:move|putRest)"[^{}]*"to":"(?:library|bottom)|"act":"connives"/;

/** Whether an instruction moves a card to or from a library: the ability is then no mana ability (CR 605.1a). A trigger set up by the mana's being spent is another ability. */
export const movesLibrary = (s: StepIR): boolean => OF_LIBRARY.test(JSON.stringify(s, (k, v: unknown) => (k === 'whenSpent' || notItsOwn(k, v) ? undefined : k === 'what' && typeof v === 'object' ? undefined : v)) ?? '');

/** Cards of a library looked at or revealed, and then put somewhere else: "Look at the top card of your library. Put it into your hand." */
const TAKES_FROM_IT = /"op":"look"[^{}]*"zone":"library".*"op":"(?:move|returnToHand|exile)"/;
const ownOnly = (k: string, v: unknown): unknown => (k === 'whenSpent' || notItsOwn(k, v) ? undefined : v);
/** Whether the instructions together move a card to or from a library. */
export const moveLibrary = (steps: readonly StepIR[]): boolean => steps.some(movesLibrary) || TAKES_FROM_IT.test(JSON.stringify(steps, ownOnly));

export const addsMana = (s: StepIR): boolean => (JSON.stringify(s, (k, v: unknown) => (notItsOwn(k, v) ? undefined : v)) ?? '').includes('"op":"addMana"');
