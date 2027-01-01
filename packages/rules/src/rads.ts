// Rad counters (CR 729, 122.1i), which lie on players. The ability that goes with them is nobody's card:
// radTriggers makes it for whoever's turn it is, and triggers.collect asks for it as the first main
// phase of a turn begins. What that ability takes
// off a life total is lost "from radiation" (CR 729.1a): with "you gain life rather than lose life
// from radiation" (the rule radHeals) it is gained instead (effects/damage.ts).
import type { GameEvent } from './events.js';
import type { AbilityOf, StepIR } from './ir.js';
import { dataSpan } from './ir.js';
import type { GameState, PendingTrigger } from './state.js';
import { isPlaying } from './state.js';

export const RAD_TEXT = 'Rad counters: mill that many cards. For each nonland card milled this way, lose 1 life and remove one rad counter.';

const NONLAND = { result: 'milled' as const, filter: { not: { types: ['land' as const] } } };
const STEPS: StepIR[] = [
  { op: 'mill', who: 'you', n: { playerCounters: 'rad', of: 'you' } },
  { op: 'loseLife', who: 'you', n: NONLAND, radiation: true },
  { op: 'counters', kind: 'rad', n: NONLAND, on: { t: 'player', p: 'you' }, remove: true },
];

/** CR 729.1: the active player's ability, when they have a rad counter as their precombat main phase begins. */
export function radTriggers(state: GameState, e: GameEvent): Omit<PendingTrigger, 'id'>[] {
  const b = e.e;
  if (b.k !== 'step' || b.step !== 'main1' || !isPlaying(state, b.active) || (state.players[b.active]?.counters.rad ?? 0) <= 0) return [];
  const ability: AbilityOf<'triggered'> = { kind: 'triggered', conf: 'understood', span: dataSpan(RAD_TEXT), optional: false, when: { ev: 'step', step: 'main1' }, effect: { steps: STEPS } };
  return [{ controller: b.active, source: null, sourceLki: null, abilityIndex: null, delayed: null, event: e.seq, confidence: 'understood', ability, builtin: 'rad', bindings: {}, text: RAD_TEXT }];
}
