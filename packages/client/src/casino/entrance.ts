// The way into the casino from the main menu: a button like the others, with a poker chip.
import './entrance.css';
import { button, make } from '../progress/ui.js';

export function casinoEntrance(open: () => void): HTMLButtonElement {
  const entry = button('ptl-btn cs-entrance', '', open);
  entry.setAttribute('aria-label', 'Casino');
  entry.append(make('span', 'cs-entrance-chip', '♠'), make('span', '', 'Casino'));
  return entry;
}
