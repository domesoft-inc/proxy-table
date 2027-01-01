// Battleship: place five ships, then take turns firing. Against the computer on this screen, or a
// friend through the game server, which holds both fleets.
import {
  FLEET, SEA, allSunk, botShot, fits, holds, randomFleet, shipCells, sunkShips, type Level, type Ship,
} from '@proxytable/shared';
import { button, make } from '../progress/ui.js';
import { openDuel, type DuelGameScreen } from './duel.js';
import type { Machine } from './machine.js';
import { bell, berth, deny, salvo, swivel, tick } from './sound.js';

const THINK_MS = 550;
/** The squares of your own sea, among the places of the machine; those of the enemy's come before. */
export const OWN = SEA * SEA;

/** One fleet's sea as all may see it: the shots fired into it, and the ships that went down. */
export interface SeaLook { shots: { cell: number; hit: boolean }[]; sunk: Ship[] }
/** What the table in the hall shows: seat 0's sea and seat 1's. */
export interface BattleLook {
  table?: string;
  /** The computer sits opposite. */
  foe?: boolean;
  seat: 0 | 1;
  seas: [SeaLook, SeaLook];
  /** Only on your own screen: your ships, and where the one in hand would go. */
  ships?: readonly Ship[];
  ghost?: { cells: readonly number[]; fits: boolean };
}
const CALM: SeaLook = { shots: [], sunk: [] };
/** Columns go by letter and rows by number, as printed round each sea. */
const LETTERS = 'ABCDEFGHIJ';
const where = (cell: number): string => `${LETTERS[cell % SEA]}${Math.floor(cell / SEA) + 1}`;

function labels(kind: 'letters' | 'numbers'): HTMLElement {
  const strip = make('div', `cs-sea-${kind}`);
  strip.setAttribute('aria-hidden', 'true');
  strip.append(...Array.from({ length: SEA }, (_, i) => make('span', '', kind === 'letters' ? LETTERS[i]! : String(i + 1))));
  return strip;
}

const NAMES = ['Carrier', 'Battleship', 'Cruiser', 'Submarine', 'Destroyer'] as const;

/**
 * The enemy's ships, each afloat or blown up. A sunk ship is known only by its length, so of the two
 * three-square ships the cruiser is crossed off first.
 */
function armada(): { element: HTMLElement; draw(sunk: readonly Ship[]): void } {
  const rows = FLEET.map((length, i) => {
    const row = make('li', 'cs-foe');
    const art = make('span', `cs-foe-art cs-foe-${NAMES[i]!.toLowerCase()}`);
    art.setAttribute('aria-hidden', 'true');
    const squares = make('span', 'cs-foe-size');
    squares.append(...Array.from({ length }, () => make('i')));
    const name = make('span', 'cs-foe-name');
    name.append(make('b', '', NAMES[i]!), squares);
    const state = make('span', 'cs-foe-state');
    row.append(art, name, state);
    return { row, state, length };
  });
  const title = make('b', 'cs-foe-title');
  const list = make('ul');
  list.append(...rows.map((r) => r.row));
  const element = make('div', 'cs-armada');
  element.append(title, list);
  return {
    element,
    draw(sunk) {
      const down = sunk.map((s) => s.length);
      let left = 0;
      for (const { row, state, length } of rows) {
        const at = down.indexOf(length);
        if (at >= 0) down.splice(at, 1);
        else left += 1;
        row.classList.toggle('gone', at >= 0);
        state.textContent = at >= 0 ? 'Sunk!' : 'Afloat';
      }
      title.textContent = left ? `Enemy fleet: ${left} of ${FLEET.length} still afloat` : 'Enemy fleet: all sunk!';
    },
  };
}

interface Marks {
  /** Where the ship in hand would lie, and whether it may. */
  ghost?: { cells: readonly number[]; fits: boolean };
  ships?: readonly Ship[];
  sunk?: readonly Ship[];
  shots?: readonly { cell: number; hit: boolean }[];
}

interface Pointing {
  /** The pointer is over a square, or has left the sea. */
  over(cell: number | null): void;
  /** A right click. */
  turn(): void;
}

function sea(title: string, press: (cell: number) => void, pointing?: Pointing): { element: HTMLElement; draw(marks: Marks, open: boolean): void } {
  const cells = Array.from({ length: SEA * SEA }, (_, cell) => button('cs-sea-cell', '', () => press(cell)));
  const grid = make('div', 'cs-sea');
  if (pointing) {
    cells.forEach((cell, at) => cell.addEventListener('pointerenter', () => pointing.over(at)));
    grid.addEventListener('pointerleave', () => pointing.over(null));
    grid.addEventListener('contextmenu', (e) => {
      e.preventDefault?.();
      pointing.turn();
    });
  }
  grid.append(...cells);
  const element = make('div', 'cs-sea-box');
  const chart = make('div', 'cs-chart');
  chart.append(make('span'), labels('letters'), labels('numbers'), grid);
  element.append(make('b', '', title), chart);
  return {
    element,
    draw({ ships = [], sunk = [], shots = [], ghost }, open) {
      const own = new Set(ships.flatMap(shipCells));
      const down = new Set(sunk.flatMap(shipCells));
      const fired = new Map(shots.map((s) => [s.cell, s.hit]));
      const held = new Set(ghost?.cells);
      cells.forEach((cell, at) => {
        const hit = fired.get(at);
        cell.className = `cs-sea-cell ${own.has(at) ? 'ship' : ''} ${down.has(at) ? 'sunk' : ''} ${hit === true ? 'hit' : hit === false ? 'miss' : ''} ${held.has(at) ? (ghost!.fits ? 'ghost' : 'ghost bad') : ''}`;
        cell.disabled = !open || hit !== undefined;
        cell.setAttribute('aria-label', `${where(at)}: ${hit === true ? 'hit' : hit === false ? 'miss' : own.has(at) ? 'ship' : 'water'}`);
      });
    },
  };
}

/**
 * Putting one's own fleet down: pick a ship from the tray, see its whole outline on the sea, left
 * click to set it there and right click to turn it. A ship already down can be picked up again.
 */
function placing(changed: () => void, machine?: Machine, drawn?: (ships: Ship[], ghost?: { cells: number[]; fits: boolean }) => void) {
  let slots: (Ship | null)[] = FLEET.map(() => null);
  let held: number | null = 0;
  let down = false;
  let at: number | null = null;
  const placed = (): Ship[] => slots.filter((s): s is Ship => !!s);

  /** The squares the ship in hand would cover: what is on the sea of it, if it runs off. */
  function ghost(): { cells: number[]; fits: boolean } | undefined {
    if (held === null || at === null) return undefined;
    const length = FLEET[held]!;
    const whole = shipCells({ at, length, down });
    if (whole.length) return { cells: whole, fits: fits(placed(), { at, length, down }) };
    const room = SEA - (down ? Math.floor(at / SEA) : at % SEA);
    return { cells: Array.from({ length: room }, (_, i) => at! + i * (down ? SEA : 1)), fits: false };
  }

  const next = (): number | null => {
    const free = slots.indexOf(null);
    return free < 0 ? null : free;
  };

  const pressed = (cell: number): void => {
    at = cell;
    if (held === null) {
      // Nothing in hand: a ship on this square is picked up.
      const found = slots.findIndex((s) => !!s && shipCells(s).includes(cell));
      if (found >= 0) pick(found);
      return;
    }
    const ship = { at: cell, length: FLEET[held]!, down };
    if (!fits(placed(), ship)) return deny();
    slots[held] = ship;
    held = next();
    berth();
    draw();
    changed();
  };
  const pointing: Pointing = {
    over(cell) {
      at = cell;
      draw();
    },
    turn() {
      down = !down;
      swivel();
      draw();
    },
  };
  const board = sea('Your fleet', pressed, pointing);
  /** The machine's pointer places ships, not shots. */
  const take = (): void => {
    if (!machine) return;
    machine.press = (place, second) => void (second ? pointing.turn() : place >= OWN && pressed(place - OWN));
    machine.over = (place) => pointing.over(place !== null && place >= OWN ? place - OWN : null);
  };
  take();

  function pick(i: number): void {
    tick();
    const ship = slots[i];
    if (ship) down = ship.down;
    slots[i] = null;
    held = i;
    draw();
    changed();
  }

  const pieces = FLEET.map((length, i) => {
    const piece = button('cs-piece', '', () => pick(i));
    const hull = make('span', 'cs-hull');
    hull.append(...Array.from({ length }, () => make('i')));
    piece.append(make('span', '', NAMES[i]!), hull);
    piece.setAttribute('aria-label', `${NAMES[i]}, ${length} squares`);
    return piece;
  });
  const turn = button('cs-bet cs-all cs-rotate', '', () => {
    down = !down;
    swivel();
    draw();
  });
  const tray = make('div', 'cs-fleet-tray');
  tray.append(
    make('b', '', 'Your ships'),
    ...pieces,
    turn,
    button('cs-bet cs-all cs-random', 'Place them for me', () => {
      slots.forEach((ship, i) => {
        while (!slots[i]) {
          const tried = { at: Math.floor(Math.random() * SEA * SEA), length: FLEET[i]!, down: Math.random() < 0.5 };
          if (fits(placed(), tried)) slots[i] = tried;
        }
      });
      held = null;
      berth();
      draw();
      changed();
    }),
    button('cs-bet cs-all cs-clear', 'Clear', () => {
      slots = FLEET.map(() => null);
      held = 0;
      draw();
      changed();
    }),
    make('p', 'pg-dim', 'Right click to rotate, or press Rotate.'),
  );
  const hint = make('p', 'pg-dim');
  const row = make('div', 'cs-placing-row');
  row.append(tray, board.element);
  const element = make('div', 'cs-placing');
  element.append(hint, row);

  function draw(): void {
    turn.textContent = down ? 'Rotate (now down)' : 'Rotate (now across)';
    hint.textContent = held !== null
      ? `Placing your ${NAMES[held]}: left click to set it down, right click to rotate.`
      : 'Your fleet is ready. Click a ship to move it.';
    pieces.forEach((piece, i) => {
      piece.setAttribute('aria-pressed', String(held === i));
      piece.classList.toggle('down', !!slots[i]);
    });
    const shown = ghost();
    board.draw({ ships: placed(), ...(shown ? { ghost: shown } : {}) }, true);
    drawn?.(placed(), shown);
  }
  draw();
  return {
    element,
    take() {
      take();
      draw();
    },
    get ships() {
      return placed();
    },
    get done() {
      return placed().length === FLEET.length;
    },
  };
}

/** The machine no longer hears this game. */
function letGo(machine: Machine | undefined): void {
  delete machine?.press;
  delete machine?.over;
}

const screen: DuelGameScreen = {
  computer(level: Level, stage, said, won, again, machine) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const theirs = randomFleet(Math.random);
    const mine: number[] = [];
    const incoming: number[] = [];
    let turn = true;
    let over = false;
    const start = button('cs-spin cs-start', 'Start', () => begin());
    /** The others are never told where the ships lie. */
    const tell = (seas: [SeaLook, SeaLook], own: Pick<BattleLook, 'ships' | 'ghost'>): void => {
      const all: BattleLook = { foe: true, seat: 0, seas };
      machine?.show(all, { ...all, ...own });
    };
    const place = placing(() => void (start.hidden = !place.done), machine, (ships, ghost) => tell([CALM, CALM], { ships, ...(ghost ? { ghost } : {}) }));
    start.hidden = true;
    stage.append(place.element, start);
    said.textContent = 'Hide your ships.';

    function begin(): void {
      const target = sea('Enemy waters: click to fire', fire);
      const own = sea('Your fleet', () => {});
      const seas = make('div', 'cs-seas');
      const foes = armada();
      target.element.append(foes.element);
      seas.append(target.element, own.element);
      const rematch = button('cs-spin cs-again', 'Play again', again);
      stage.replaceChildren(seas, rematch);
      const marked = (fleet: readonly Ship[], shots: readonly number[]) => shots.map((cell) => ({ cell, hit: holds(fleet, cell) }));
      const draw = (): void => {
        target.draw({ shots: marked(theirs, mine), sunk: sunkShips(theirs, mine), ...(over ? { ships: theirs } : {}) }, turn && !over);
        own.draw({ ships: place.ships, sunk: sunkShips(place.ships, incoming), shots: marked(place.ships, incoming) }, false);
        foes.draw(sunkShips(theirs, mine));
        tell([{ shots: marked(place.ships, incoming), sunk: sunkShips(place.ships, incoming) }, { shots: marked(theirs, mine), sunk: over ? theirs : sunkShips(theirs, mine) }], { ships: place.ships });
        rematch.hidden = !over;
      };
      if (machine) {
        machine.press = (cell) => void (cell < OWN && !mine.includes(cell) && fire(cell));
        delete machine.over;
      }
      const words = (who: string, cell: number, fleet: readonly Ship[], shots: readonly number[]): string => {
        const sunk = sunkShips(fleet, shots).find((s) => shipCells(s).includes(cell));
        return `${who} fired at ${where(cell)}: ${sunk ? `sank a ship of ${sunk.length}!` : holds(fleet, cell) ? 'a hit!' : 'water.'}`;
      };
      function fire(cell: number): void {
        if (!turn || over) return;
        mine.push(cell);
        salvo(holds(theirs, cell), sunkShips(theirs, mine).some((s) => shipCells(s).includes(cell)));
        said.textContent = words('You', cell, theirs, mine);
        if (allSunk(theirs, mine)) {
          over = true;
          said.textContent = 'You sank their whole fleet. You win!';
          draw();
          return won();
        }
        turn = false;
        draw();
        timer = setTimeout(() => {
          const view = { shots: marked(place.ships, incoming), sunk: sunkShips(place.ships, incoming) };
          const shot = botShot(level, view, Math.random);
          incoming.push(shot);
          salvo(holds(place.ships, shot), sunkShips(place.ships, incoming).some((s) => shipCells(s).includes(shot)));
          said.textContent = words('The computer', shot, place.ships, incoming);
          if (allSunk(place.ships, incoming)) {
            over = true;
            said.textContent = 'Your fleet is at the bottom. The computer wins.';
          }
          turn = true;
          if (!over) setTimeout(bell, 900);
          draw();
        }, THINK_MS);
      }
      said.textContent = 'Your shot.';
      draw();
    }
    return () => {
      clearTimeout(timer);
      letGo(machine);
    };
  },

  friend(friend, stage, said, machine) {
    // A fleet changed after Ready is not the one the server holds: take the Ready back.
    const changed = (): void => {
      const t = friend.table;
      // Sent whether or not the table shows us ready yet: a Ready may still be on its way there.
      if (t) friend.say({ a: 'ready', ready: false, wager: t.wager });
    };
    const tell = (seas: [SeaLook, SeaLook], own: Pick<BattleLook, 'ships' | 'ghost'>): void => {
      if (!friend.table) return;
      const { id, seat } = friend.table;
      const all: BattleLook = { table: id, seat, seas };
      machine?.show(all, { ...all, ...own });
    };
    const fresh = () => placing(changed, machine, (ships, ghost) => tell([CALM, CALM], { ships, ...(ghost ? { ghost } : {}) }));
    let place = fresh();
    const target = sea('Enemy waters: click to fire', (cell) => friend.say({ a: 'shot', cell }));
    const own = sea('Your fleet', () => {});
    const seas = make('div', 'cs-seas');
    const foes = armada();
    target.element.append(foes.element);
    seas.append(target.element, own.element);
    let shown: 'setup' | 'game' | null = null;
    let last = '';
    return {
      ready: () => ({ fleet: place.ships }),
      show(table) {
        const seaNow = table.sea;
        if (table.phase === 'setup' || !seaNow) {
          if (shown !== 'setup') {
            shown = 'setup';
            last = '';
            stage.replaceChildren(place.element);
            place.take();
          }
          return;
        }
        // A new fleet being placed stays up until the next game starts.
        if (table.phase === 'over' && shown === 'setup') return;
        // The next game starts from an empty sea of one's own.
        if (shown !== 'game') {
          shown = 'game';
          stage.replaceChildren(seas);
        }
        const myTurn = table.phase === 'playing' && seaNow.turn === table.seat;
        target.draw({ shots: seaNow.outgoing, sunk: seaNow.theirs, ...(table.phase === 'over' ? { ships: seaNow.theirs } : {}) }, myTurn);
        const hits = seaNow.incoming.map((cell) => ({ cell, hit: holds(seaNow.mine, cell) }));
        own.draw({ ships: seaNow.mine, sunk: sunkShips(seaNow.mine, seaNow.incoming), shots: hits }, false);
        // A finished game shows every ship, sunk or not: only the sunk ones count here.
        foes.draw(sunkShips(seaNow.theirs, seaNow.outgoing.map((s) => s.cell)));
        const mySea: SeaLook = { shots: hits, sunk: sunkShips(seaNow.mine, seaNow.incoming) };
        const enemy: SeaLook = { shots: seaNow.outgoing, sunk: seaNow.theirs };
        tell(table.seat === 0 ? [mySea, enemy] : [enemy, mySea], { ships: seaNow.mine });
        if (machine) {
          machine.press = (cell) => void (cell < OWN && myTurn && !seaNow.outgoing.some((s) => s.cell === cell) && friend.say({ a: 'shot', cell }));
          delete machine.over;
        }
        const seen = `${table.match}:${seaNow.incoming.length}:${seaNow.outgoing.length}`;
        if (seen !== last && table.phase === 'playing') {
          last = seen;
          said.textContent = myTurn ? 'Your shot.' : 'Their shot…';
          // The last shot fired: theirs if it is now your turn, yours if not.
          if (myTurn) {
            const shot = seaNow.incoming.at(-1);
            if (shot !== undefined) salvo(holds(seaNow.mine, shot), false);
          } else {
            const shot = seaNow.outgoing.at(-1);
            if (shot) salvo(shot.hit, false);
          }
          if (myTurn) setTimeout(bell, 900);
        }
        if (table.phase === 'over' && !stage.querySelector('.cs-replace')) {
          // A new fleet for the next game.
          const renew = button('cs-bet cs-all cs-replace', 'Place a new fleet', () => {
            place = fresh();
            shown = 'setup';
            stage.replaceChildren(place.element);
          });
          stage.append(renew);
        }
      },
      stop: () => letGo(machine),
    };
  },
};

export function openBattleship(root: HTMLElement, onClose: () => void, machine?: Machine): () => void {
  return openDuel(root, onClose, 'battleship', 'Battleship', 'Hide five ships, then take turns firing. Sink all of theirs first.', screen, machine);
}
