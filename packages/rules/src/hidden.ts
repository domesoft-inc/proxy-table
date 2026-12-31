// What a question gives away by being asked, or by not being asked (CR 400.2).
//
// The others at the table see who is asked and what for (engine.waitingOn), never the cards. So a choice among
// cards that only some players know is asked whatever fits: with one card that fits, with none, and with more
// alike. With none the player reads so and goes on; going on without a word would tell everybody.
import type { GameState, Seat } from './state.js';
import { findObject, zoneList } from './state.js';

/** Whether a player holds a card that not everybody has been shown: of a hand of none, or one that lies open, there is nothing to give away. */
export const holdsSecret = (state: GameState, seat: Seat): boolean => zoneList(state, 'hand', seat).some((id) => findObject(state, id)?.revealedTo !== 'all');
