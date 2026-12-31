// What a question gives away by being asked, or by not being asked (CR 400.2).
//
// The others at the table see who is asked and what for (engine.waitingOn), never the cards. So a choice among
// cards that only some players know is asked whatever fits: with one card that fits, with none, and with more
// alike. With none the player reads so and goes on; going on without a word would tell everybody.
import type { AbilityIR } from './ir.js';
import type { GameState, ObjId, Seat } from './state.js';
import { findObject, zoneList } from './state.js';

/** Whether a player holds a card that not everybody has been shown: of a hand of none, or one that lies open, there is nothing to give away. */
export const holdsSecret = (state: GameState, seat: Seat): boolean => zoneList(state, 'hand', seat).some((id) => findObject(state, id)?.revealedTo !== 'all');

/** Turns the cards that were shown for a while back to their owners once it is over (GameObject.shownFor). Asked before a player gets priority, when all that happened has triggered. */
export function hideShown(state: GameState): void {
  for (const hand of Object.values(state.zones.hand)) {
    for (const id of hand) {
      const obj = findObject(state, id);
      if (!obj?.shownFor) continue;
      const its = (x: { source: ObjId | null; ability: AbilityIR | null } | null | undefined): boolean => x?.source === id && x.ability?.kind === 'triggered' && x.ability.when.ev === 'miracle';
      if (obj.shownFor === 'upkeep' ? state.turn.step === 'upkeep' : state.pendingTriggers.some(its) || state.zones.stack.some((s) => its(findObject(state, s)?.stack))) continue;
      delete obj.shownFor;
      obj.revealedTo = [];
    }
  }
}
