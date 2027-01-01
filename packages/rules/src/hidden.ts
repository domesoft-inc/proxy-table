// What a question gives away by being asked, or by not being asked (CR 400.2).
//
// The others at the table see who is asked and what for (engine.waitingOn), never the cards. So a choice among
// cards that only some players know is asked whatever fits: with one card that fits, with none, and with more
// alike. With none the player reads so and goes on; going on without a word would tell everybody.
import type { AbilityIR } from './ir.js';
import type { GameObject, GameState, ObjId, Seat, ShownFor } from './state.js';
import { findObject, zoneList } from './state.js';

/** Whether a player holds a card that not everybody has been shown: of a hand of none, or one that lies open, there is nothing to give away. */
export const holdsSecret = (state: GameState, seat: Seat): boolean => zoneList(state, 'hand', seat).some((id) => findObject(state, id)?.revealedTo !== 'all');

/**
 * Shows a card of a hand for a while, to everyone or to some (CR 701.20a, 701.20e). until: the spell or ability it was
 * shown to pay for, while that is on the stack, or another reason that lasts; without one, until the next time a player
 * would get priority, which is once what is resolving has resolved. Shown for several things, it is shown until the last
 * of them is over. What was seen of the card before is seen again afterwards (hideShown).
 */
export function showInHand(state: GameState, id: ObjId, to: Seat[] | 'all', until: ShownFor = 'now'): void {
  const obj = findObject(state, id);
  if (!obj) return;
  const now = to === 'all' || obj.revealedTo === 'all' ? 'all' : [...new Set([...obj.revealedTo, ...to])];
  const known = now === 'all' ? obj.revealedTo === 'all' : now.length === obj.revealedTo.length;
  // Known for good already, and not only for a while: nothing to end.
  if (known && obj.shownFor === undefined) return;
  if (obj.shownFor === undefined && obj.revealedTo.length > 0) obj.shownBefore = [...obj.revealedTo as Seat[]];
  obj.shownFor = [...obj.shownFor ?? [], until];
  obj.revealedTo = now;
}

/** Whether this, which a card is shown for, still goes on. */
function stillShown(state: GameState, obj: GameObject, why: ShownFor): boolean {
  if (why === 'now') return false;
  if (why === 'upkeep') return state.turn.step === 'upkeep';
  if (why !== 'miracle') return state.zones.stack.includes(why.stack);
  const its = (x: { source: ObjId | null; ability: AbilityIR | null } | null | undefined): boolean => x?.source === obj.id && x.ability?.kind === 'triggered' && x.ability.when.ev === 'miracle';
  return state.pendingTriggers.some(its) || state.zones.stack.some((s) => its(findObject(state, s)?.stack));
}

/** Turns the cards that were shown for a while back to their owners once it is over (GameObject.shownFor). Asked before a player gets priority, when all that happened has triggered. */
export function hideShown(state: GameState): void {
  for (const hand of Object.values(state.zones.hand)) {
    for (const id of hand) {
      const obj = findObject(state, id);
      if (!obj?.shownFor) continue;
      const left = obj.shownFor.filter((why) => stillShown(state, obj, why));
      if (left.length > 0) { obj.shownFor = left; continue; }
      delete obj.shownFor;
      obj.revealedTo = obj.shownBefore ?? [];
      delete obj.shownBefore;
    }
  }
}
