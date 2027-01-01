// Dash (CR 702.109): the card may be cast for its dash cost rather than its mana cost
// (castWays.ts offers that way). If that cost was paid, the permanent the spell becomes has haste,
// and is returned to its owner's hand at the beginning of the next end step if it is still on the
// battlefield then. Both hang on that one permanent: a copy of the permanent has neither (CR 707.2).
// A copy of the spell on the stack is another matter: the dash cost counts as paid for it too
// (CR 707.10), so the token it becomes has both (stack.ts).
//
// Blitz (CR 702.152) is the same with another end: haste and "when this permanent is put into a
// graveyard from the battlefield, draw a card", and at the next end step it is sacrificed.
import type { AbilityIR, CostPart } from './ir.js';
import { dataSpan, keywordAbility } from './ir.js';
import { newId } from './rng.js';
import type { GameObject, GameState } from './state.js';
import { stamp } from './state.js';

export const DASH_TAG = 'dash';
export const BLITZ_TAG = 'blitz';
export const WARP_TAG = 'warp';
/** The way of a spell cast for its sneak cost (CR 702.190). */
export const SNEAK_TAG = 'sneak';
/** "Return an unblocked attacker you control to hand", the cost of sneak (castWays.ts) and of ninjutsu (keywordAbilities.ts, CR 702.49a). */
export const UNBLOCKED_BACK: CostPart = { k: 'returnToHand', what: { t: 'choose', filter: { types: ['creature'], controller: 'you', attacking: true, blocked: false } }, n: 1 };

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

/** "The controller of the permanent it becomes sacrifices it at the beginning of the next cleanup step", of a spell cast at instant speed (CR 603.7, 514.3a). */
export function lateEnters(state: GameState, now: GameObject): void {
  if (now.zone !== 'battlefield') return;
  state.delayed.push({
    id: newId(state, 'd', (id) => state.delayed.some((d) => d.id === id)), created: state.eventSeq, controller: now.controller, source: now.id,
    when: { ev: 'step', step: 'cleanup', whose: 'each' }, effect: { steps: [{ op: 'sacrifice', what: { t: 'it' }, byController: true }] },
    bindings: { it: { obj: now.id } }, once: true, duration: 'permanent', confidence: 'understood', text: 'its controller sacrifices it',
  });
}

/** Which of the two a spell was cast for, or null. */
export const hastyWay = (tag: string | undefined): 'dash' | 'blitz' | null => (tag === DASH_TAG || tag === BLITZ_TAG ? tag : null);

const LAST_CARD: AbilityIR = {
  kind: 'triggered', conf: 'understood', span: dataSpan('When this permanent is put into a graveyard from the battlefield, draw a card (blitz)'),
  when: { ev: 'dies', filter: { nameIsSelf: true } }, optional: false, effect: { steps: [{ op: 'draw', who: 'you', n: 1 }] },
};

/** stack.ts calls this as a spell cast for its dash or blitz cost becomes a permanent (CR 702.109a, 702.152a). */
export function dashedEnters(state: GameState, now: GameObject, how: 'dash' | 'blitz'): void {
  if (now.zone !== 'battlefield') return;
  state.effects.push({
    id: newId(state, 'e', (x) => state.effects.some((e) => e.id === x)),
    layer: '6', timestamp: stamp(state), source: now.id, controller: now.controller,
    affected: { locked: [now.id] }, modify: { k: 'addAbilities', abilities: [keywordAbility('haste'), ...(how === 'blitz' ? [LAST_CARD] : [])] },
    cda: false, duration: 'permanent', createdTurn: state.turn.number, origin: 'resolved',
  });
  // CR 603.7: a delayed trigger of the spell's controller. It names the permanent by what it is
  // now: once that has left the battlefield there is nothing to return (CR 400.7).
  state.delayed.push({
    id: newId(state, 'd', (id) => state.delayed.some((d) => d.id === id)), created: state.eventSeq, controller: now.controller, source: now.id,
    when: { ev: 'step', step: 'end', whose: 'each' }, effect: { steps: [how === 'dash' ? { op: 'returnToHand', what: { t: 'it' } } : { op: 'sacrifice', what: { t: 'it' } }] },
    bindings: { it: { obj: now.id } }, once: true, duration: 'permanent', confidence: 'understood',
    text: how === 'dash' ? "return it to its owner's hand (dash)" : 'sacrifice it (blitz)',
  });
}
