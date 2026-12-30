// Minesweeper: free to play, and Pizza Rolls for clearing a field. Left click opens, right click (or
// the flag switch) marks, and a click on a number with its flags placed opens the rest around it.
import { MINE_SIZES, around, layField, sweep, type MineField, type MineSize } from '@proxytable/shared';
import { act } from '../progress/profile.js';
import { button, make } from '../progress/ui.js';
import { n, openRoom, type Room } from './room.js';
import { blip, dig, explosion, flag as plant, jingle, womp } from './sound.js';

export function openMinesweeper(root: HTMLElement, onClose: () => void): void {
  let size: (typeof MINE_SIZES)[number] = MINE_SIZES[0];
  let field: MineField | null = null;
  let open: boolean[] = [];
  const flags = new Set<number>();
  let opened = 0;
  let over = false;
  let flagging = false;
  let cells: HTMLButtonElement[] = [];

  const sizes = make('div', 'cs-controls');
  const sizeButtons = MINE_SIZES.map((s) => button('st-btn cs-bet', `${s.side}×${s.side}`, () => start(s.id)));
  sizes.append(...sizeButtons);
  const left = make('b', 'cs-mines-left');
  const flag = button('cs-bet cs-flagging', 'Flag', () => {
    flagging = !flagging;
    room.draw();
  });
  const again = button('cs-spin cs-again', 'New game', () => start(size.id));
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
      sizeButtons.forEach((b, i) => b.setAttribute('aria-pressed', String(MINE_SIZES[i] === size)));
      flag.setAttribute('aria-pressed', String(flagging));
      left.textContent = `Mines left: ${n(size.mines - flags.size)}`;
    },
  });
  room.play.append(sizes, bar, box);

  function start(id: MineSize): void {
    size = MINE_SIZES.find((s) => s.id === id)!;
    field = null;
    opened = 0;
    over = false;
    flags.clear();
    open = Array<boolean>(size.side * size.side).fill(false);
    cells = open.map((_, at) => {
      const cell = button('cs-mine', '', () => press(at));
      cell.setAttribute('aria-label', `Row ${Math.floor(at / size.side) + 1}, column ${(at % size.side) + 1}`);
      cell.addEventListener('contextmenu', (e) => {
        e.preventDefault?.();
        mark(at);
      });
      return cell;
    });
    grid.setAttribute('style', `--side: ${size.side}`);
    grid.replaceChildren(...cells);
    room.said.textContent = 'Open any square to begin.';
    room.draw();
  }

  function mark(at: number): void {
    if (over || open[at]) return;
    if (!flags.delete(at)) flags.add(at);
    cells[at]!.classList.toggle('flag', flags.has(at));
    plant(flags.has(at));
    room.draw();
  }

  function press(at: number): void {
    if (over) return;
    if (open[at]) return chord(at);
    if (flagging) return mark(at);
    if (flags.has(at)) return;
    field ??= layField(size.side, size.mines, at, Math.random);
    show(sweep(field, open, flags, at));
  }

  function chord(at: number): void {
    const next = around(size.side, at);
    if (!field || field.counts[at] !== next.filter((i) => flags.has(i)).length) return;
    show(next.flatMap((i) => sweep(field!, open, flags, i)));
  }

  function show(places: number[]): void {
    if (!field || !places.length) return;
    let hit = false;
    const before = opened;
    for (const at of places) {
      const cell = cells[at]!;
      cell.classList.add('open');
      if (field.mines[at]) {
        hit = true;
        cell.classList.add('mine', 'boom');
        continue;
      }
      opened += 1;
      const count = field.counts[at]!;
      if (count) {
        cell.textContent = String(count);
        cell.classList.add(`n${count}`);
      }
    }
    if (hit) return end(false);
    room.said.textContent = '';
    if (opened > before) dig(opened - before);
    if (opened === size.side * size.side - size.mines) end(true);
  }

  function end(won: boolean): void {
    over = true;
    field!.mines.forEach((mine, at) => {
      if (mine && !open[at]) cells[at]!.classList.add(won ? 'flag' : 'mine');
    });
    room.said.textContent = won ? `Cleared! You won ${size.pays} Pizza Rolls.` : 'Boom! That was a mine.';
    if (won) jingle(size.id !== 'beginner');
    else {
      explosion();
      setTimeout(womp, 700);
    }
    void act({ k: 'mines', size: size.id, won }).then((answer) => {
      if (!answer.ok) room.said.textContent = answer.reason ?? 'That did not go through.';
      else if (won) blip();
      room.draw();
    });
  }

  start(size.id);
}
