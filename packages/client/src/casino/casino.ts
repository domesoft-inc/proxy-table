// The casino, opened from the main menu: a choice of games, each taking the screen until Back.
import './casino.css';
import { button, make } from '../progress/ui.js';
import { openBlackjack } from './blackjack.js';
import { openSlots } from './slots.js';
import blackjackArt from './art/blackjack-table.svg';
import slotsArt from './art/slot-machine.svg';

const GAMES = [
  { name: 'Slot machine', kind: 'slots', art: slotsArt, about: 'Three reels. 5 free spins a day.', open: openSlots },
  { name: 'Blackjack', kind: 'blackjack', art: blackjackArt, about: 'Beat the dealer to 21.', open: openBlackjack },
] as const;

export function openCasino(root: HTMLElement, onClose: () => void): void {
  const menu = (): void => {
    const page = make('div', 'pg-page cs-scene cs-hall');
    const head = make('div', 'pg-head');
    head.append(
      button('st-btn', '← Back', () => {
        page.remove();
        onClose();
      }),
      make('h1', 'cs-neon', 'Casino'),
      make('span'),
    );
    // The games stand on the floor of the hall: each is its own picture, and the button for it.
    const floor = make('div', 'cs-games');
    for (const game of GAMES) {
      const card = button(`cs-game cs-game-${game.kind}`, '', () => {
        page.remove();
        game.open(root, menu);
      });
      const art = make('img', 'cs-art');
      art.src = game.art;
      art.alt = '';
      const plate = make('span', 'cs-plate');
      plate.append(make('b', '', game.name), make('span', '', game.about));
      card.append(art, plate);
      floor.append(card);
    }
    page.append(head, floor);
    root.append(page);
  };
  menu();
}
