// Where each seat's plate is on the table, for the add-ons that hang something on it.
import type { TableParts } from './tableFeatures.js';

export function seatPlateOf({ root, own, opponentArea }: TableParts, seat: number, mySeat: number): HTMLElement | null {
  return opponentArea(seat)?.querySelector<HTMLElement>('.seat-plate')
    ?? root.querySelector<HTMLElement>(`.seat-area[data-seat="${seat}"] .seat-plate`)
    ?? (seat === mySeat ? own.querySelector<HTMLElement>('.seat-plate') : null);
}
