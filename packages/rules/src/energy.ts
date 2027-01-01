// Energy counters (CR 107.14, 122.1): a store a player has, spent by abilities and offers that say
// "pay {E}". Gaining them is the instruction 'counters' on a player (effects/counters.ts).
import { emit } from './events.js';
import type { GameState, Seat } from './state.js';
import { playerOf } from './state.js';

export const ENERGY = 'energy';
export const NO_ENERGY = 'You do not have enough energy counters.';

export const energyOf = (state: GameState, seat: Seat): number => playerOf(state, seat).counters[ENERGY] ?? 0;

/** Takes n of them away as a payment; the caller has seen that they are there. */
export function payEnergy(state: GameState, seat: Seat, n: number): void {
  if (n <= 0) return;
  const { counters } = playerOf(state, seat);
  const left = (counters[ENERGY] ?? 0) - n;
  if (left > 0) counters[ENERGY] = left; else delete counters[ENERGY];
  emit(state, 'public', { k: 'counters', on: { player: seat }, kind: ENERGY, delta: -n, by: seat });
}
