// Minesweeper: free to play, and Pizza Rolls for clearing a field. Left click opens, right click (or
// the flag switch) marks, and a click on a number with its flags placed opens the rest around it.
// The game itself is mineGame.ts.
import { MINE_SIZES } from '@proxytable/shared';
import { button, make } from '../progress/ui.js';
import { mineGame } from './mineGame.js';
import { n, openRoom, type Room } from './room.js';

export function openMinesweeper(root: HTMLElement, onClose: () => void): void {
  let cells: HTMLButtonElement[] = [];
  const game = mineGame({
    fresh() {
      const { side } = game.size;
      cells = game.open.map((_, at) => {
        const cell = button('cs-mine', '', () => game.press(at));
        cell.setAttribute('aria-label', `Row ${Math.floor(at / side) + 1}, column ${(at % side) + 1}`);
        cell.addEventListener('contextmenu', (e) => {
          e.preventDefault?.();
          game.mark(at);
        });
        return cell;
      });
      grid.setAttribute('style', `--side: ${side}`);
      grid.replaceChildren(...cells);
    },
    opened(places) {
      for (const at of places) {
        const cell = cells[at]!;
        cell.classList.add('open');
        if (game.field!.mines[at]) {
          cell.classList.add('mine', 'boom');
          continue;
        }
        const count = game.field!.counts[at]!;
        if (count) {
          cell.textContent = String(count);
          cell.classList.add(`n${count}`);
        }
      }
    },
    marked: (at) => void cells[at]!.classList.toggle('flag', game.flags.has(at)),
    ended(won) {
      game.field!.mines.forEach((mine, at) => {
        if (mine && !game.open[at]) cells[at]!.classList.add(won ? 'flag' : 'mine');
      });
    },
    say: (text) => void (room.said.textContent = text),
    draw: () => room.draw(),
  });

  const sizes = make('div', 'cs-controls');
  const sizeButtons = MINE_SIZES.map((s) => button('st-btn cs-bet', `${s.side}×${s.side}`, () => game.start(s.id)));
  sizes.append(...sizeButtons);
  const left = make('b', 'cs-mines-left');
  const flag = button('cs-bet cs-flagging', 'Flag', () => game.toggleFlagging());
  const again = button('cs-spin cs-again', 'New game', () => game.start(game.size.id));
  const bar = make('div', 'cs-controls');
  bar.append(left, flag, again);
  const grid = make('div', 'cs-mines');
  const box = make('div', 'cs-mines-box');
  box.append(grid);

  const room: Room = openRoom(root, onClose, {
    game: 'mines',
    title: 'Minesweeper',
    pays: MINE_SIZES.map((s) => [`${s.name} ${s.side}×${s.side}, ${n(s.mines)} mines`, `${s.pays} 🍕`] as const),
    footnote: 'Free to play. A number says how many of the eight places around it hold a mine. Right click to flag.',
    draw() {
      sizeButtons.forEach((b, i) => b.setAttribute('aria-pressed', String(MINE_SIZES[i] === game.size)));
      flag.setAttribute('aria-pressed', String(game.flagging));
      left.textContent = `Mines left: ${n(game.size.mines - game.flags.size)}`;
    },
  });
  room.play.append(sizes, bar, box);
  game.start(game.size.id);
}
