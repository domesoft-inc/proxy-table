// Minesweeper's rules. Pure: the screen keeps the field being played, and the profile only hears how
// it ended.

/** Smallest first. `pays`: Pizza Rolls for clearing it. */
export const MINE_SIZES = [
  { id: 'beginner', name: 'Beginner', side: 9, mines: 10, pays: 15 },
  { id: 'medium', name: 'Medium', side: 16, mines: 40, pays: 100 },
  { id: 'hard', name: 'Hard', side: 30, mines: 140, pays: 250 },
  { id: 'huge', name: 'Huge', side: 50, mines: 400, pays: 750 },
  { id: 'colossal', name: 'Colossal', side: 100, mines: 1500, pays: 1000 },
] as const;
export type MineSize = (typeof MINE_SIZES)[number]['id'];
export const mineSize = (id: string) => MINE_SIZES.find((s) => s.id === id);

export interface MineField {
  side: number;
  mines: boolean[];
  /** How many of each place's neighbours hold a mine. */
  counts: number[];
}

export function around(side: number, at: number): number[] {
  const x = at % side;
  const y = Math.floor(at / side);
  const out: number[] = [];
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      if ((dx || dy) && x + dx >= 0 && x + dx < side && y + dy >= 0 && y + dy < side) out.push((y + dy) * side + x + dx);
    }
  }
  return out;
}

/** Laid at the first opening, which is never a mine and has none beside it. */
export function layField(side: number, count: number, first: number, random: () => number): MineField {
  const clear = new Set([first, ...around(side, first)]);
  const free = Array.from({ length: side * side }, (_, i) => i).filter((i) => !clear.has(i));
  const mines = Array<boolean>(side * side).fill(false);
  for (let k = 0; k < count && free.length; k++) {
    const pick = Math.floor(random() * free.length);
    mines[free[pick]!] = true;
    free[pick] = free[free.length - 1]!;
    free.pop();
  }
  return { side, mines, counts: mines.map((_, i) => around(side, i).filter((n) => mines[n]).length) };
}

/**
 * Opens a place, and everything reached from a place with no mine beside it. `open` is changed; the
 * places newly opened are returned. A mine opened is returned alone; flagged places are left shut.
 */
export function sweep(field: MineField, open: boolean[], flags: ReadonlySet<number>, start: number): number[] {
  const out: number[] = [];
  const waiting = [start];
  while (waiting.length) {
    const at = waiting.pop()!;
    if (open[at] || flags.has(at)) continue;
    open[at] = true;
    out.push(at);
    if (!field.mines[at] && field.counts[at] === 0) waiting.push(...around(field.side, at));
  }
  return out;
}
