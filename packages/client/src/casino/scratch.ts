// Scratch cards: the ticket is bought and paid out at once; scratching only shows what it was.
import { SCRATCH_ICONS, SCRATCH_PRIZES, type Ticket } from '@proxytable/shared';
import { act } from '../progress/profile.js';
import { button, make } from '../progress/ui.js';
import { betRow, n, openRoom, type Room } from './room.js';
import { blip, jingle, thunk, tick } from './sound.js';

export function openScratch(root: HTMLElement, onClose: () => void): void {
  let ticket: Ticket | null = null;
  let price = 0;
  let buying = false;
  let covered = 0;

  const card = make('div', 'cs-ticket');
  const grid = make('div', 'cs-cells');
  const cells = Array.from({ length: 9 }, (_, i) => {
    const cell = button('cs-cell', '', () => scratch(i));
    // Holding the button down and sweeping across scratches them too.
    cell.addEventListener('pointerenter', (e) => {
      if ((e as PointerEvent).buttons) scratch(i);
    });
    return cell;
  });
  grid.append(...cells);
  card.append(make('b', 'cs-title', 'MATCH 3 TO WIN'), grid);

  const bets = betRow(() => room.draw());
  const buy = button('cs-spin cs-buy', 'Buy a card', () => void purchase());
  bets.element.append(buy);
  const all = button('cs-bet cs-all', 'Scratch all', () => cells.forEach((_, i) => scratch(i)));

  const room: Room = openRoom(root, onClose, {
    game: 'scratch',
    title: 'Scratch Cards',
    pays: SCRATCH_PRIZES.map((p) => [`${p.icon}${p.icon}${p.icon} ${p.name}`, `${p.pays}× price`] as const),
    footnote: 'The bet is the price of the card. Three alike anywhere wins.',
    draw() {
      bets.draw();
      bets.element.hidden = covered > 0;
      all.hidden = covered === 0;
    },
  });
  room.said.textContent = 'Buy a card and scratch it.';
  room.play.append(card, bets.element, all);
  cover();
  room.draw();

  /** Nine silver patches again. */
  function cover(): void {
    cells.forEach((cell, i) => {
      cell.textContent = '';
      cell.className = 'cs-cell';
      cell.disabled = !ticket;
      cell.setAttribute('aria-label', `Scratch place ${i + 1}`);
    });
  }

  function scratch(i: number): void {
    const cell = cells[i]!;
    if (!ticket || cell.classList.contains('open')) return;
    const icon = SCRATCH_ICONS[ticket.cells[i]!]!;
    cell.className = 'cs-cell open';
    cell.textContent = icon;
    cell.setAttribute('aria-label', icon);
    tick();
    if (--covered > 0) return;
    const { prize, win } = ticket;
    cells.forEach((c, k) => {
      if (ticket!.cells[k] === prize) c.classList.add('hit');
    });
    room.hidden = 0;
    room.said.textContent = prize < 0 ? 'No three alike. Try another.' : `Three ${SCRATCH_PRIZES[prize]!.name}! You won ${n(win)} Pizza Rolls.`;
    if (win > price) jingle(prize === 0);
    else if (win) blip();
    else thunk(0);
    room.draw();
  }

  async function purchase(): Promise<void> {
    if (buying || covered > 0) return;
    buying = true;
    const bet = bets.bet;
    const came = await act({ k: 'scratch', bet });
    buying = false;
    if (!came.ticket) {
      room.said.textContent = came.reason ?? 'That did not go through.';
      return;
    }
    ticket = came.ticket;
    price = bet;
    covered = 9;
    cover();
    room.hidden = ticket.win;
    room.said.textContent = 'Scratch away!';
    room.draw();
  }
}
