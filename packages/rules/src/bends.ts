// The four bendings (CR 701.65-701.67, 702.189): each time a player does one it is an event
// abilities can trigger on, and which of them were done this turn is remembered.
import { emit } from './events.js';
import type { GameState, Seat } from './state.js';
import { readTurnLog, turnLog } from './state.js';

export type Bend = 'water' | 'earth' | 'fire' | 'air';
const ALL: readonly Bend[] = ['water', 'earth', 'fire', 'air'];
const key = (seat: Seat, kind: Bend): string => 'bent:' + seat + ':' + kind;

export function noteBend(state: GameState, seat: Seat, kind: Bend): void {
  (turnLog(state).counts ??= {})[key(seat, kind)] = 1;
  emit(state, 'public', { k: 'bent', seat, kind });
}

/** Whether the seat has done all four this turn. */
export const bentAll = (state: GameState, seat: Seat): boolean => ALL.every((kind) => readTurnLog(state)?.counts?.[key(seat, kind)]);
