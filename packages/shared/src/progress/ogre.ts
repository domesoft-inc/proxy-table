// Ogre Stomp: a five-reel, three-row slot machine paying 243 ways, with a bonus wheel, three kinds of
// free games and jackpots. Pure: a whole round is made at once, and the screen only shows it.

export const OGRE_REELS = 5;
export const OGRE_ROWS = 3;
export const OGRE_CELLS = OGRE_REELS * OGRE_ROWS;
export const OGRE_FREE_SPINS = 6;

/** What can land, by index. `pays`: times the bet, for three, four and five reels in a row, per way. */
export const OGRE_SYMBOLS = [
  { id: 'chief', name: 'Goblin chief', pays: [4, 12, 32] },
  { id: 'tinker', name: 'Goblin tinker', pays: [3.2, 8, 20] },
  { id: 'cub', name: 'Goblin cub', pays: [2.4, 6, 16] },
  { id: 'chest', name: 'Tool chest', pays: [2, 4.8, 12] },
  { id: 'lantern', name: 'Lantern', pays: [1.6, 4, 10] },
  { id: 'a', name: 'Ace', pays: [0.8, 2.4, 6] },
  { id: 'k', name: 'King', pays: [0.8, 2, 4.8] },
  { id: 'q', name: 'Queen', pays: [0.4, 1.6, 4] },
  { id: 'j', name: 'Jack', pays: [0.4, 1.2, 3.2] },
  { id: 'ten', name: 'Ten', pays: [0.4, 1.2, 3.2] },
  { id: 'anvil', name: 'Golden anvil', pays: [0, 0, 0] },
  { id: 'wild', name: 'Boulder (wild)', pays: [0, 0, 0] },
] as const;
export const ANVIL = 10;
export const WILD = 11;
/** How often each of the first ten lands, against one another. */
const WEIGHTS = [3, 4, 5, 6, 7, 9, 9, 10, 11, 11];

/** Anvils on screen at once that spin the wheel. */
export const OGRE_TRIGGER = 6;

export type Jackpot = 'mini' | 'minor' | 'major' | 'grand';
export const JACKPOTS: Record<Jackpot, number> = { mini: 5, minor: 20, major: 80, grand: 500 };
export type Wedge = 'fort' | 'rockfall' | 'forge' | Jackpot;

/** The wheel, in the order its wedges go round; `weight` is how likely each is to be landed on. */
export const WHEEL: readonly { wedge: Wedge; weight: number }[] = [
  { wedge: 'fort', weight: 12 },
  { wedge: 'mini', weight: 5 },
  { wedge: 'rockfall', weight: 12 },
  { wedge: 'minor', weight: 2 },
  { wedge: 'fort', weight: 12 },
  { wedge: 'major', weight: 0.5 },
  { wedge: 'forge', weight: 12 },
  { wedge: 'grand', weight: 0.1 },
  { wedge: 'rockfall', weight: 10 },
  { wedge: 'mini', weight: 5 },
  { wedge: 'forge', weight: 10 },
  { wedge: 'minor', weight: 2 },
];

/** One turn of the reels. Cells run down the first reel, then the second: `reel * 3 + row`. */
export interface OgreSpin {
  grid: number[];
  /** Rolls this turn paid. */
  win: number;
  /** The cells that are part of a win. */
  hits: number[];
  /** Rockfall: the cells a boulder fell on. */
  boulders?: number[];
  /** Fort: how built up each cell is after this turn, 0 to 3. */
  levels?: number[];
  /** Forge: what each anvil struck paid, by cell. */
  struck?: { cell: number; win: number }[];
}

export interface Stomp {
  cell: number;
  level: number;
  win: number;
  jackpot?: Jackpot;
}

export interface OgreRound {
  stake: number;
  /** Everything the round paid. */
  win: number;
  base: OgreSpin;
  /** Where on WHEEL it stopped, when the anvils spun it. */
  wheel?: number;
  free?: OgreSpin[];
  /** Fort: what the ogre found under each building, in the order trodden. */
  stomps?: Stomp[];
}

const pick = <T>(list: readonly T[], weights: readonly number[], random: () => number): T => {
  let at = random() * weights.reduce((sum, w) => sum + w, 0);
  const found = list.findIndex((_, i) => (at -= weights[i]!) < 0);
  return list[found < 0 ? list.length - 1 : found]!;
};

const NUMBERS = WEIGHTS.map((_, i) => i);

function reels(anvils: number, random: () => number): number[] {
  return Array.from({ length: OGRE_CELLS }, () => (random() < anvils ? ANVIL : pick(NUMBERS, WEIGHTS, random)));
}

/** Rolls for `times` the bet; never a part of a roll. */
const rolls = (times: number, bet: number): number => Math.floor(times * bet + 1e-9);

/**
 * The ways a grid pays: a symbol on each reel from the left, three reels or more, counted once for
 * every way of choosing one cell on each. Boulders stand in for any of them.
 */
export function ways(grid: readonly number[], bet: number): { win: number; hits: number[] } {
  let times = 0;
  const hits = new Set<number>();
  for (let symbol = 0; symbol < ANVIL; symbol++) {
    const found: number[][] = [];
    for (let reel = 0; reel < OGRE_REELS; reel++) {
      const cells = [0, 1, 2].map((row) => reel * OGRE_ROWS + row).filter((c) => grid[c] === symbol || grid[c] === WILD);
      if (!cells.length) break;
      found.push(cells);
    }
    // Boulders alone are not a win of anything.
    if (found.length < 3 || !found.some((cells) => cells.some((c) => grid[c] === symbol))) continue;
    times += OGRE_SYMBOLS[symbol]!.pays[found.length - 3]! * found.reduce((product, cells) => product * cells.length, 1);
    for (const c of found.flat()) hits.add(c);
  }
  return { win: rolls(times, bet), hits: [...hits] };
}

const turn = (grid: number[], bet: number): OgreSpin => ({ grid, ...ways(grid, bet) });

function fort(bet: number, random: () => number): { free: OgreSpin[]; stomps: Stomp[] } {
  const levels = Array.from({ length: OGRE_CELLS }, () => 0);
  const free = Array.from({ length: OGRE_FREE_SPINS }, () => {
    const spin = turn(reels(0.2, random), bet);
    spin.grid.forEach((symbol, c) => {
      if (symbol === ANVIL) levels[c] = Math.min(3, levels[c]! + 1);
    });
    spin.levels = [...levels];
    return spin;
  });
  const stomps = levels.flatMap((level, cell): Stomp[] => {
    if (!level) return [];
    // Now and then a castle hides a jackpot.
    if (level === 3 && random() < 0.12) {
      const jackpot = pick<Jackpot>(['mini', 'minor', 'major'], [10, 3, 0.4], random);
      return [{ cell, level, jackpot, win: rolls(JACKPOTS[jackpot], bet) }];
    }
    const under = level === 1 ? [0.5, 1, 2] : level === 2 ? [2, 3, 5] : [5, 10, 25];
    return [{ cell, level, win: rolls(pick(under, [6, 3, 1], random), bet) }];
  });
  return { free, stomps };
}

function rockfall(bet: number, random: () => number): OgreSpin[] {
  return Array.from({ length: OGRE_FREE_SPINS }, () => {
    const grid = reels(0, random);
    // Never on the first reel, so that a win still has to start somewhere.
    const boulders = new Set<number>();
    const many = 2 + Math.floor(random() * 2);
    while (boulders.size < many) boulders.add(OGRE_ROWS + Math.floor(random() * (OGRE_CELLS - OGRE_ROWS)));
    for (const c of boulders) grid[c] = WILD;
    return { ...turn(grid, bet), boulders: [...boulders] };
  });
}

function forge(bet: number, random: () => number): OgreSpin[] {
  return Array.from({ length: OGRE_FREE_SPINS }, () => {
    const spin = turn(reels(0.24, random), bet);
    spin.struck = spin.grid.flatMap((symbol, cell) => (symbol === ANVIL ? [{ cell, win: rolls(pick([0.5, 1, 2, 5], [12, 6, 2, 0.5], random), bet) }] : []));
    spin.win += spin.struck.reduce((sum, s) => sum + s.win, 0);
    return spin;
  });
}

/** How likely a cell is to be an anvil in the ordinary game. */
const ANVILS = 0.156;

/** A round: the spin, and whatever the wheel gives if enough anvils land. */
export function ogreRound(bet: number, random: () => number): OgreRound {
  const base = turn(reels(ANVILS, random), bet);
  const round: OgreRound = { stake: bet, win: base.win, base };
  if (base.grid.filter((s) => s === ANVIL).length < OGRE_TRIGGER) return round;
  round.wheel = pick(WHEEL.map((_, i) => i), WHEEL.map((w) => w.weight), random);
  const { wedge } = WHEEL[round.wheel]!;
  if (wedge === 'fort') {
    const built = fort(bet, random);
    round.free = built.free;
    round.stomps = built.stomps;
  } else if (wedge === 'rockfall') round.free = rockfall(bet, random);
  else if (wedge === 'forge') round.free = forge(bet, random);
  else round.win += rolls(JACKPOTS[wedge], bet);
  round.win += (round.free ?? []).reduce((sum, s) => sum + s.win, 0) + (round.stomps ?? []).reduce((sum, s) => sum + s.win, 0);
  return round;
}
