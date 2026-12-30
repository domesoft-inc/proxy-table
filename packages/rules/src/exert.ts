// Exert (CR 701.43): a permanent its controller chooses to have stay tapped through their next untap
// step. As an attack is declared it is an optional cost of attacking (CR 508.1g, 701.43d; combat.ts asks);
// as "Exert ~" before a colon it is part of what an ability costs (costs.ts).
import { emit } from './events.js';
import { newId } from './rng.js';
import type { GameState, ObjId, Seat } from './state.js';
import { findObject } from './state.js';
import { noteExerted } from './turnFacts.js';

/** CR 701.43a-b: also when it is untapped or was exerted already; each one ends with the same untap step. */
export function exert(state: GameState, seat: Seat, id: ObjId): void {
  if (findObject(state, id)?.zone !== 'battlefield') return;   // CR 701.43c
  state.ruleEffects.push({ id: newId(state, 'r', (r) => state.ruleEffects.some((e) => e.id === r)), rule: 'doesntUntap', objs: [id], controller: seat, duration: 'nextUntap', untapOf: seat, createdTurn: state.turn.number });
  noteExerted(state, id);
  emit(state, 'public', { k: 'acted', obj: id, act: 'exerted' });
}
