// Energy counters as something to pay with: {E} (CR 107.14). They are counters on a player (CR
// 122.1), given like any other (effects/counters.ts) and taken away as they are paid.
import { emit } from './events.js';
import type { GameState, Seat } from './state.js';
import { playerOf } from './state.js';

export const energyOf = (state: GameState, seat: Seat): number => playerOf(state, seat).counters.energy ?? 0;

/** Takes that many from the player, who has them (checked before). */
export function payEnergy(state: GameState, seat: Seat, n: number): void {
  if (n <= 0) return;
  const p = playerOf(state, seat);
  const left = energyOf(state, seat) - n;
  if (left > 0) p.counters.energy = left; else delete p.counters.energy;
  emit(state, 'public', { k: 'counters', on: { player: seat }, kind: 'energy', delta: -n, by: seat });
}
