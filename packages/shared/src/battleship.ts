// Battleship: a fleet hidden on a ten by ten sea, one shot each in turn. Pure, for the server's games
// between friends and the computer's on screen.

export const SEA = 10;
export const FLEET = [5, 4, 3, 3, 2] as const;

export interface Ship {
  /** Its top or left square. */
  at: number;
  length: number;
  down: boolean;
}

export type Level = 'easy' | 'medium' | 'hard';
/** What beating the computer pays. */
export const DUEL_PAYS: Record<Level, number> = { easy: 25, medium: 50, hard: 100 };

/** The squares a ship lies on, or nothing if it runs off the sea. */
export function shipCells({ at, length, down }: Ship): number[] {
  const row = Math.floor(at / SEA);
  const column = at % SEA;
  if (!Number.isInteger(at) || at < 0 || at >= SEA * SEA || (down ? row : column) + length > SEA) return [];
  return Array.from({ length }, (_, i) => at + i * (down ? SEA : 1));
}

/** Whether `ship` can join those already placed. */
export function fits(placed: readonly Ship[], ship: Ship): boolean {
  const taken = new Set(placed.flatMap(shipCells));
  const cells = shipCells(ship);
  return cells.length > 0 && cells.every((c) => !taken.has(c));
}

/** A whole fleet, from what may be anything at all. */
export function fleetOf(v: unknown): Ship[] | null {
  if (!Array.isArray(v) || v.length !== FLEET.length) return null;
  const ships: Ship[] = [];
  for (const [i, s] of (v as Partial<Ship>[]).entries()) {
    const ship = { at: Number(s?.at), length: FLEET[i]!, down: s?.down === true };
    if (s?.length !== FLEET[i] || !fits(ships, ship)) return null;
    ships.push(ship);
  }
  return ships;
}

/** Places the ships still to come on top of `placed`. */
export function randomFleet(random: () => number, placed: readonly Ship[] = []): Ship[] {
  const ships = [...placed];
  while (ships.length < FLEET.length) {
    const ship = { at: Math.floor(random() * SEA * SEA), length: FLEET[ships.length]!, down: random() < 0.5 };
    if (fits(ships, ship)) ships.push(ship);
  }
  return ships;
}

export const holds = (fleet: readonly Ship[], cell: number): boolean => fleet.some((s) => shipCells(s).includes(cell));
/** The ships with every square shot. */
export const sunkShips = (fleet: readonly Ship[], shots: readonly number[]): Ship[] => fleet.filter((s) => shipCells(s).every((c) => shots.includes(c)));
export const allSunk = (fleet: readonly Ship[], shots: readonly number[]): boolean => sunkShips(fleet, shots).length === fleet.length;

/** What a shooter knows: where they have shot, what hit, and which ships went down. */
export interface Sighting {
  shots: readonly { cell: number; hit: boolean }[];
  sunk: readonly Ship[];
}

const around = (cell: number): number[] => {
  const row = Math.floor(cell / SEA);
  const column = cell % SEA;
  return [row > 0 ? cell - SEA : -1, row < SEA - 1 ? cell + SEA : -1, column > 0 ? cell - 1 : -1, column < SEA - 1 ? cell + 1 : -1].filter((c) => c >= 0);
};

/**
 * The computer's shot. Easy fires anywhere; medium follows up its hits; hard counts every way the
 * ships still afloat could lie and fires where most of them would be.
 */
export function botShot(level: Level, { shots, sunk }: Sighting, random: () => number): number {
  const known = new Map(shots.map((s) => [s.cell, s.hit]));
  const open = Array.from({ length: SEA * SEA }, (_, i) => i).filter((c) => !known.has(c));
  const any = (list: readonly number[]): number => list[Math.floor(random() * list.length)] ?? open[0]!;
  if (level === 'easy') return any(open);
  const down = new Set(sunk.flatMap(shipCells));
  const live = shots.filter((s) => s.hit && !down.has(s.cell)).map((s) => s.cell);
  if (level === 'medium') {
    const next = live.flatMap(around).filter((c) => !known.has(c));
    return any(next.length ? next : open);
  }
  const left: number[] = [...FLEET];
  for (const s of sunk) left.splice(left.indexOf(s.length), 1);
  const weight = new Array<number>(SEA * SEA).fill(0);
  for (const length of left) {
    for (let at = 0; at < SEA * SEA; at++) {
      for (const way of [true, false]) {
        const cells = shipCells({ at, length, down: way });
        if (!cells.length || cells.some((c) => down.has(c) || known.get(c) === false)) continue;
        const through = cells.filter((c) => live.includes(c)).length;
        // A way of lying through a hit counts for far more than one through open water.
        for (const c of cells) if (!known.has(c)) weight[c]! += 1 + through * through * 40;
      }
    }
  }
  const best = Math.max(...open.map((c) => weight[c]!));
  return any(open.filter((c) => weight[c] === best));
}
