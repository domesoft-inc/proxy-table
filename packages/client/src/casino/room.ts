// What the smaller games' rooms share: the title, the purse, the bet buttons, the pay table and your
// stats at the sides, and the way back.
import './casino.css';
import { BETS, type CasinoGame } from '@proxytable/shared';
import { onProfile, profile, profileState } from '../progress/profile.js';
import { button, make } from '../progress/ui.js';
import { testRefill } from './refill.js';
import { statsPanel } from './stats.js';

export const n = (x: number): string => x.toLocaleString('en-US');

export interface Room {
  /** Closes the room: what the way back does. */
  leave(): void;
  /** It was left: what was still on its way is not shown any more. */
  readonly closed: boolean;
  /** Where the game goes. */
  play: HTMLElement;
  /** A line the game says things in, read out to screen readers. */
  said: HTMLElement;
  /**
   * The purse and the stats, then the game's own `draw`. `hidden` is a win already paid but not yet
   * shown: it is left out of the purse, and the stats wait, so neither gives the end away.
   */
  draw(): void;
  hidden: number;
  /** The stats wait too, though there is no win to hide: a result is still under way. */
  hold?: boolean;
  after(ms: number, then: () => void): void;
}

export interface RoomSetup {
  /** A card of the game's own at the head of the side panel. */
  side?: HTMLElement;
  game: CasinoGame;
  title: string;
  /** The pay table: what, and what it pays. */
  pays: readonly (readonly [string | HTMLElement[], string])[];
  footnote: string;
  /** The game's buttons and numbers. */
  draw(room: Room): void;
  /** Under the game: buttons for the test profile. */
  extras?: HTMLElement[];
}

export function openRoom(root: HTMLElement, onClose: () => void, setup: RoomSetup): Room {
  const page = make('div', `pg-page cs-scene cs-${setup.game}-room`);
  const timers: ReturnType<typeof setTimeout>[] = [];
  let closed = false;
  const stats = statsPanel(setup.game);
  const purse = make('b');
  const said = make('p', 'cs-said');
  said.setAttribute('aria-live', 'polite');
  const note = make('p', 'pg-dim');
  const play = make('div', 'cs-play');

  const room: Room = {
    play,
    said,
    hidden: 0,
    get closed() {
      return closed;
    },
    draw() {
      if (closed) return;
      purse.textContent = `${n(profile().rolls - room.hidden)} Pizza Rolls`;
      if (!room.hidden && !room.hold) stats.draw();
      const { problem } = profileState();
      note.textContent = problem ?? '';
      note.hidden = !problem;
      setup.draw(room);
    },
    leave() {
      closed = true;
      off();
      for (const t of timers) clearTimeout(t);
      page.remove();
      onClose();
    },
    after: (ms, then) => {
      if (!closed) timers.push(setTimeout(then, ms));
    },
  };

  const off = onProfile(() => room.draw());
  const head = make('div', 'pg-head');
  head.append(
    button('st-btn', '← Back', () => room.leave()),
    make('h1', 'cs-neon', setup.title),
    make('span'),
  );
  const pays = make('section', 'pg-card cs-pays');
  for (const [what, pay] of setup.pays) {
    const line = make('div', 'pg-line');
    const label = make('span');
    if (typeof what === 'string') label.textContent = what;
    else label.append(...what);
    line.append(label, make('b', '', pay));
    pays.append(line);
  }
  pays.append(make('p', 'pg-dim', setup.footnote));
  if (setup.side) pays.prepend(setup.side);
  const meters = make('div', 'cs-meters');
  meters.append(purse);
  const table = make('section', 'cs-board');
  table.append(meters, play, said);
  const stage = make('div', 'cs-stage');
  stage.append(table, note, ...(setup.extras ?? []), ...testRefill());
  const floor = make('div', 'cs-floor');
  floor.append(pays, stage, stats.element);
  page.append(head, floor);
  root.append(page);
  return room;
}

/** The bet buttons. `changed` is called when another is picked. */
export function betRow(changed: () => void, amounts: readonly number[] = BETS): { element: HTMLElement; readonly bet: number; draw(shown?: number): void } {
  let bet: number = amounts[0] === BETS[0] ? BETS[1] : amounts[0]!;
  const bets = amounts.map((amount) => button('st-btn cs-bet', String(amount), () => {
    bet = amount;
    changed();
  }));
  const element = make('div', 'cs-controls');
  element.append(make('span', 'cs-label', 'BET'), ...bets);
  return {
    element,
    get bet() {
      return bet;
    },
    draw: (shown = bet) => bets.forEach((b, i) => b.setAttribute('aria-pressed', String(amounts[i] === shown))),
  };
}
