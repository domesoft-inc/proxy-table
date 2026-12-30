// Dash (CR 702.109): the card may be cast for its dash cost rather than its mana cost
// (castWays.ts offers that way). If that cost was paid, the permanent the spell becomes has haste,
// and is returned to its owner's hand at the beginning of the next end step if it is still on the
// battlefield then. Both hang on that one permanent: a copy of the permanent has neither (CR 707.2).
// A copy of the spell on the stack is another matter: the dash cost counts as paid for it too
// (CR 707.10), so the token it becomes has both (stack.ts).
import { keywordAbility } from './ir.js';
import { newId } from './rng.js';
import type { GameObject, GameState } from './state.js';
import { stamp } from './state.js';

export const DASH_TAG = 'dash';
export const WARP_TAG = 'warp';

/** CR 702.185a: cast for its warp cost, it is exiled at the next end step and may be cast from exile on a later turn. */
export function warpedEnters(state: GameState, now: GameObject): void {
  if (now.zone !== 'battlefield') return;
  state.delayed.push({
    id: newId(state, 'd', (id) => state.delayed.some((d) => d.id === id)), created: state.eventSeq, controller: now.controller, source: now.id,
    when: { ev: 'step', step: 'end', whose: 'each' }, effect: { steps: [{ op: 'warpExile', what: { t: 'it' } }] },
    bindings: { it: { obj: now.id } }, once: true, duration: 'permanent', confidence: 'understood',
    text: 'exile it (warp); it may be cast from exile on a later turn',
  });
}

/** stack.ts calls this as a spell cast for its dash cost becomes a permanent (CR 702.109a). */
export function dashedEnters(state: GameState, now: GameObject): void {
  if (now.zone !== 'battlefield') return;
  state.effects.push({
    id: newId(state, 'e', (x) => state.effects.some((e) => e.id === x)),
    layer: '6', timestamp: stamp(state), source: now.id, controller: now.controller,
    affected: { locked: [now.id] }, modify: { k: 'addAbilities', abilities: [keywordAbility('haste')] },
    cda: false, duration: 'permanent', createdTurn: state.turn.number, origin: 'resolved',
  });
  // CR 603.7: a delayed trigger of the spell's controller. It names the permanent by what it is
  // now: once that has left the battlefield there is nothing to return (CR 400.7).
  state.delayed.push({
    id: newId(state, 'd', (id) => state.delayed.some((d) => d.id === id)), created: state.eventSeq, controller: now.controller, source: now.id,
    when: { ev: 'step', step: 'end', whose: 'each' }, effect: { steps: [{ op: 'returnToHand', what: { t: 'it' } }] },
    bindings: { it: { obj: now.id } }, once: true, duration: 'permanent', confidence: 'understood',
    text: "return it to its owner's hand (dash)",
  });
}
