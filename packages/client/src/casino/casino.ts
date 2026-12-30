// The casino, opened from the main menu: a choice of games, each taking the screen until Back.
import './casino.css';
import { button, make } from '../progress/ui.js';
import { openBlackjack } from './blackjack.js';
import { openSlots } from './slots.js';

const GAMES = [
  { name: 'Slot machine', icon: '🎰', about: 'Three reels. 5 free spins a day.', open: openSlots },
  { name: 'Blackjack', icon: '🃏', about: 'Beat the dealer to 21.', open: openBlackjack },
] as const;

export function openCasino(root: HTMLElement, onClose: () => void): void {
  const menu = (): void => {
    const page = make('div', 'pg-page');
    const head = make('div', 'pg-head');
    head.append(
      button('st-btn', '← Back', () => {
        page.remove();
        onClose();
      }),
      make('h1', '', 'Casino'),
      make('span'),
    );
    const games = make('div', 'cs-games');
    for (const game of GAMES) {
      const card = button('pg-card cs-game', '', () => {
        page.remove();
        game.open(root, menu);
      });
      card.append(make('span', 'cs-icon', game.icon), make('b', '', game.name), make('span', 'pg-dim', game.about));
      games.append(card);
    }
    page.append(head, games);
    root.append(page);
  };
  menu();
}
