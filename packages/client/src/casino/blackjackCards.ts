// The playing cards of the blackjack table.
import { make } from '../progress/ui.js';

export const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
export const SUITS = [['♠', 'spades'], ['♥', 'hearts'], ['♦', 'diamonds'], ['♣', 'clubs']] as const;

export function cardFace(card: number): HTMLElement {
  const rank = RANKS[card % 13]!;
  const [mark, suit] = SUITS[Math.floor(card / 13)]!;
  const el = make('div', `cs-card ${suit === 'hearts' || suit === 'diamonds' ? 'red' : ''}`);
  el.setAttribute('role', 'img');
  el.setAttribute('aria-label', `${rank} of ${suit}`);
  el.append(make('b', '', rank), make('span', '', mark));
  return el;
}

export function cardBack(): HTMLElement {
  const el = make('div', 'cs-card back');
  el.setAttribute('role', 'img');
  el.setAttribute('aria-label', 'Face-down card');
  return el;
}
