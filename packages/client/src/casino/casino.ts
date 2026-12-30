// The casino, opened from the main menu: a choice of games, each taking the screen until Back.
import './casino.css';
import { onProfile, profile } from '../progress/profile.js';
import { button, make } from '../progress/ui.js';
import { openAirHockey } from './airHockey.js';
import { openBattleship } from './battleship.js';
import { openBilliards } from './billiards.js';
import { openBlackjack } from './blackjack.js';
import { openHiLo } from './hilo.js';
import { openMarbles } from './marbles.js';
import { openMinesweeper } from './minesweeper.js';
import { openPlinko } from './plinko.js';
import { openScratch } from './scratch.js';
import { openSlots } from './slots.js';
import { openTicTacToe } from './tictactoe.js';
import { openWheel } from './wheel.js';
import billiardsArt from './art/billiards.svg';
import blackjackArt from './art/blackjack-table.svg';
import slotsArt from './art/slot-machine.svg';
import tttArt from './art/tictactoe.svg';
import hiloArt from './art/hilo.svg';
import marblesArt from './art/marbles.svg';
import airHockeyArt from './art/airhockey.svg';
import battleshipArt from './art/battleship.svg';
import minesArt from './art/mines.svg';
import plinkoArt from './art/plinko.svg';
import scratchArt from './art/scratch.svg';
import wheelArt from './art/wheel.svg';

const GAMES = [
  { name: 'Slot machine', kind: 'slots', art: slotsArt, about: 'Three reels. Line them up.', open: openSlots },
  { name: 'Blackjack', kind: 'blackjack', art: blackjackArt, about: 'Beat the dealer to 21.', open: openBlackjack },
  { name: 'Plinko', kind: 'plinko', art: plinkoArt, about: 'Drop a ball, watch it bounce.', open: openPlinko },
  { name: 'Scratch cards', kind: 'scratch', art: scratchArt, about: 'Won by playing Magic.', open: openScratch },
  { name: 'Higher or lower', kind: 'hilo', art: hiloArt, about: 'Keep going or cash out.', open: openHiLo },
  { name: 'Wheel of Fortune', kind: 'wheel', art: wheelArt, about: 'At least 50 a spin.', open: openWheel },
  { name: 'Minesweeper', kind: 'mines', art: minesArt, about: 'Clear the field.', open: openMinesweeper },
  { name: 'Marble Race', kind: 'marbles', art: marblesArt, about: 'Back a marble.', open: openMarbles },
  { name: 'Tic-Tac-Toe', kind: 'ttt', art: tttArt, about: 'Friend or computer.', open: openTicTacToe },
  { name: 'Battleship', kind: 'battleship', art: battleshipArt, about: 'Friend or computer.', open: openBattleship },
  { name: 'Air Hockey', kind: 'airhockey', art: airHockeyArt, about: 'Friend or computer.', open: openAirHockey },
  { name: 'Billiards', kind: 'billiards', art: billiardsArt, about: '8-ball for 2 to 4.', open: openBilliards },
] as const;

export function openCasino(root: HTMLElement, onClose: () => void): void {
  const menu = (): void => {
    const page = make('div', 'pg-page cs-scene cs-hall');
    // What you have to play with, in the bottom corner.
    const purse = make('div', 'cs-hall-purse');
    const say = (): void => {
      const { rolls, scratchCards } = profile();
      const cards = scratchCards?.length ?? 0;
      purse.replaceChildren(make('b', '', `${rolls.toLocaleString('en-US')} Pizza Rolls`), make('span', '', `${cards.toLocaleString('en-US')} scratch card${cards === 1 ? '' : 's'}`));
    };
    say();
    const off = onProfile(say);
    const head = make('div', 'pg-head');
    head.append(
      button('st-btn', '← Back', () => {
        off();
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
        off();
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
    page.append(head, floor, purse);
    root.append(page);
  };
  menu();
}
