// Scratch cards: won by playing Magic, scratched here. The game itself is scratchGame.ts.
import { CASINO_LEVEL, ITEM_CHANCE, MAX_DROPS, MONEY_CHANCE, SCORE_PER_CARD, SCRATCH_TIERS, THEMED_CHANCE } from '@proxytable/shared';
import { button, make } from '../progress/ui.js';
import { foil } from './foil.js';
import { picture, pictureName, preloadPictures } from './pictures.js';
import { n, openRoom, type Room } from './room.js';
import { nameOf, pileOf, scratchGame, testDrops } from './scratchGame.js';

const inHundred = (chance: number): string => `${+(chance * 100).toFixed(1)} in 100`;

export function openScratch(root: HTMLElement, onClose: () => void): void {
  preloadPictures();
  const ticket = make('div', 'cs-ticket');
  const title = make('b', 'cs-title');
  const grid = make('div', 'cs-cells');
  const cells = Array.from({ length: 9 }, (_, i) => button('cs-cell', '', () => game.scratch(i)));
  grid.append(...cells);
  let icons: readonly string[] = [];

  const game = scratchGame({
    lay(card) {
      silver.cover();
      silver.canvas.hidden = false;
      cells.forEach((cell, i) => {
        cell.replaceChildren();
        cell.className = 'cs-cell';
        cell.setAttribute('aria-label', `Scratch place ${i + 1}`);
      });
      if (!card) return;
      const tier = SCRATCH_TIERS[card.tier]!;
      ticket.setAttribute('style', `--tier: ${tier.color}`);
      title.replaceChildren(make('span', '', nameOf(card)), picture('💰', 'small', ''), make('span', '', n(tier.rolls)));
    },
    under(what) {
      icons = what;
      cells.forEach((cell, at) => cell.replaceChildren(picture(what[at]!, '', '')));
    },
    open(i) {
      cells[i]!.classList.add('open');
      cells[i]!.setAttribute('aria-label', pictureName(icons[i]!));
    },
    done(winning) {
      silver.canvas.hidden = true;
      for (const i of winning) cells[i]!.classList.add('hit');
    },
    clear: (i) => silver.clear(i),
    say: (text) => void (room.said.textContent = text),
    draw: () => room.draw(),
  });
  const silver = foil(() => void game.begin(), (i) => game.rubbed(i));
  const area = make('div', 'cs-area');
  area.append(grid, silver.canvas);
  ticket.append(title, area);
  const all = button('cs-bet cs-all', 'Scratch all', () => cells.forEach((_, i) => game.scratch(i)));
  const next = button('cs-spin cs-next', 'Next card', () => {
    game.put(null);
    room.draw();
  });
  const pile = make('div', 'cs-pile');

  const room: Room = openRoom(root, onClose, {
    game: 'scratch',
    title: 'Scratch Cards',
    pays: [
      [[picture('💰', 'small', ''), make('span', '', 'Pizza Rolls (any card)')], inHundred(MONEY_CHANCE)],
      [[picture('🎁', 'small', ''), make('span', '', 'Cosmetic (any card)')], inHundred(ITEM_CHANCE * THEMED_CHANCE)],
      ['Themed cards dropped', inHundred(THEMED_CHANCE)],
    ],
    footnote: `From level ${CASINO_LEVEL}, finish a game of Magic to earn cards: one for winning and one for every ${SCORE_PER_CARD} points of match score, up to ${MAX_DROPS}. Thirty rarities: the rarer the card, the more rolls it pays.`,
    extras: testDrops(),
    draw() {
      game.follow();
      const kinds = game.waiting();
      ticket.hidden = !game.card;
      all.hidden = !game.card || game.covered === 0;
      next.hidden = !game.card || game.covered > 0 || kinds.length === 0;
      pile.replaceChildren(...pileOf(game, () => room.draw()));
    },
  });
  // The room asks before it writes the purse and the stats.
  Object.defineProperties(room, { hidden: { get: () => game.hidden }, hold: { get: () => game.halfway } });
  room.play.append(ticket, all, next, pile);
  room.draw();
}
