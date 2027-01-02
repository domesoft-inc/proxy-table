// How each player arranged their own piles, as the room tells it, so that a pile one of them split is
// split on every screen. ui/playerArea.ts draws by it.
import { onLeftRoom, onServerMessage } from '../net/serverBus.js';
import { registerTableFeature } from './tableFeatures.js';

export interface SharedPiles {
  fanned: readonly string[];
  stacked: readonly string[];
}

const seats = new Map<number, SharedPiles>();
const listeners = new Set<() => void>();

/** The same object until that player changes theirs, so that a change is told by identity. */
export const sharedPilesOf = (seat: number): SharedPiles | undefined => seats.get(seat);

const same = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && a.every((id, i) => id === b[i]);

onServerMessage((m) => {
  // A new connection: the room sends its own again.
  if (m.t === 'seat') return seats.clear();
  if (m.t !== 'piles') return;
  for (const { seat, fanned, stacked } of m.seats) {
    const had = seats.get(seat);
    if (!had || !same(had.fanned, fanned) || !same(had.stacked, stacked)) seats.set(seat, { fanned, stacked });
  }
  for (const fn of [...listeners]) fn();
});
onLeftRoom(() => seats.clear());

registerTableFeature((_parts, ui) => {
  const redraw = (): void => ui.rerender();
  listeners.add(redraw);
  return { destroy: () => void listeners.delete(redraw) };
});
