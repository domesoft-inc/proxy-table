// For trying the casino out: more Pizza Rolls than anyone could lose. Only for the test profile of the
// testing screen and development pages, never a player's own.
import { changeLocal, profileState } from '../progress/profile.js';
import { button } from '../progress/ui.js';

const REFILL = 1_000_000;

/** The button, or nothing when the profile shown is the player's own. */
export const testRefill = (): HTMLButtonElement[] => (profileState().test
  ? [button('st-btn cs-test', `Test: add ${REFILL.toLocaleString('en-US')} Pizza Rolls`, () => changeLocal((p) => void (p.rolls += REFILL)))]
  : []);
