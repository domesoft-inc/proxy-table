// The casino floor's plan: where everything stands, and how a walker moves among it. Pure, in metres:
// x runs from left to right as you come in, z towards the door you came in by.
import { TABLE_GAMES } from '@proxytable/shared/tables';

export const HALL = { width: 86, depth: 36, height: 8 };
/** How much room a walker takes up around them. */
const GIRTH = 0.32;
/** An empty chair gives way: so far into the room of an open table one may walk. */
const CHAIRS = 0.3;
/** How near you stand to use a thing. */
const REACH = 2.2;

export interface Station {
  /** The game's `kind` on the board, or 'exit', 'tv' or 'jukebox'. */
  kind: string;
  x: number;
  z: number;
  /** Which way its front looks, in quarter turns to the left from facing the door. */
  turn: 0 | 1 | 2 | 3;
  /** Its size on the floor, seen from its front. */
  w: number;
  d: number;
}

/**
 * How many can play at one machine; where nothing is said, one. `join`: they play one game together,
 * so there is only room beside someone who waits for others.
 */
const SEATS: Readonly<Record<string, { most: number; join?: boolean }>> = {
  battleship: { most: 2, join: true }, ttt: { most: 2, join: true }, airhockey: { most: 2, join: true },
  billiards: { most: 4, join: true }, blackjack: { most: 4 }, marbles: { most: 4, join: true },
  roulette: { most: 6 }, scratch: { most: 4 }, tv: { most: 99 }, jukebox: { most: 99 },
  // The open tables: a chair for everyone who can play, and some room to wait for one.
  ...Object.fromEntries(Object.values(TABLE_GAMES).map((g) => [g.kind, { most: g.seats.at(-1)! + 2 }])),
};
/** Where anyone may walk up and sit down beside who is there. */
export const OPEN: ReadonlySet<string> = new Set(['blackjack', 'roulette', ...Object.keys(TABLE_GAMES)]);
/** Whether another can sit down where `there` already play. */
export const hasRoom = (kind: string, there: number, waiting: boolean): boolean => there === 0 || (there < (SEATS[kind]?.most ?? 1) && (waiting || !SEATS[kind]!.join));
/** Where you sit rather than stand. */
export const SITS: ReadonlySet<string> = new Set(['battleship', 'ttt', 'blackjack', 'slots', 'ogre', 'poker', 'cars', 'bikes', 'karts', ...Object.keys(TABLE_GAMES).filter((k) => !['connect4', 'operation', 'hippos'].includes(k))]);

export const STATIONS: readonly Station[] = [
  // The far wall, left to right: what you throw, pull and spin, on either side of the Wheel.
  { kind: 'fishing', x: -21.8, z: -17.1, turn: 0, w: 3.7, d: 1.4 },
  { kind: 'alley', x: -18, z: -15.8, turn: 0, w: 1.5, d: 4.1 },
  { kind: 'claw', x: -15, z: -16.6, turn: 0, w: 2.4, d: 1.8 },
  { kind: 'hoops', x: -12, z: -16.1, turn: 0, w: 1.8, d: 3.2 },
  { kind: 'plinko', x: -8.2, z: -16.8, turn: 0, w: 3.6, d: 1.4 },
  { kind: 'wheel', x: 0, z: -15.6, turn: 0, w: 9.8, d: 2.6 },
  { kind: 'marbles', x: 9, z: -16.8, turn: 0, w: 5.4, d: 1.4 },
  { kind: 'gridiron', x: 14, z: -15.9, turn: 0, w: 2.5, d: 3.8 },
  { kind: 'steps', x: 17.4, z: -16.2, turn: 0, w: 2.6, d: 2.8 },
  { kind: 'hammer', x: 20.5, z: -16.9, turn: 0, w: 1.9, d: 1.9 },
  // The left wall.
  { kind: 'scratch', x: -41.2, z: -11, turn: 1, w: 5, d: 1.2 },
  { kind: 'ogre', x: -41.5, z: 0.1, turn: 1, w: 2.3, d: 1.5 },
  { kind: 'ogre', x: -41.5, z: 3.3, turn: 1, w: 2.3, d: 1.5 },
  { kind: 'slots', x: -41.6, z: 6.05, turn: 1, w: 1.5, d: 1.3 },
  { kind: 'slots', x: -41.6, z: 8.4, turn: 1, w: 1.5, d: 1.3 },
  { kind: 'slots', x: -41.6, z: 10.75, turn: 1, w: 1.5, d: 1.3 },
  { kind: 'karts', x: -41.5, z: 13.4, turn: 1, w: 2, d: 2.7 },
  { kind: 'karts', x: -41.5, z: 16.3, turn: 1, w: 2, d: 2.7 },
  // The right wall.
  { kind: 'cars', x: 41.5, z: -13, turn: 3, w: 2, d: 2.7 },
  { kind: 'cars', x: 41.5, z: -10.1, turn: 3, w: 2, d: 2.7 },
  { kind: 'bikes', x: 41.5, z: -0.6, turn: 3, w: 2, d: 2.7 },
  { kind: 'bikes', x: 41.5, z: 2.3, turn: 3, w: 2, d: 2.7 },
  { kind: 'horses', x: 42.4, z: 7.2, turn: 3, w: 6, d: 1.2 },
  { kind: 'mines', x: 41.7, z: 11.8, turn: 3, w: 1.4, d: 1.3 },
  { kind: 'poker', x: 41.7, z: 14.1, turn: 3, w: 1.5, d: 1.3 },
  { kind: 'poker', x: 41.7, z: 16.5, turn: 3, w: 1.5, d: 1.3 },
  // The near wall: the cabinets, on either side of the door.
  { kind: 'crossing', x: -10, z: 17.1, turn: 2, w: 1.7, d: 1.4 },
  { kind: 'swarm', x: -7, z: 17.1, turn: 2, w: 1.7, d: 1.4 },
  { kind: 'tower', x: 9, z: 17.1, turn: 2, w: 1.7, d: 1.4 },
  { kind: 'crypt', x: 12, z: 17.1, turn: 2, w: 1.7, d: 1.4 },
  // The middle, left of the fountain and right of it.
  { kind: 'blackjack', x: -8, z: -8.2, turn: 0, w: 4.6, d: 2.8 },
  { kind: 'halo', x: -8, z: -0.5, turn: 0, w: 2.4, d: 2.4 },
  { kind: 'roulette', x: -8, z: 7.5, turn: 0, w: 4.4, d: 2.4 },
  { kind: 'pusher', x: -14, z: -9, turn: 0, w: 1.9, d: 1.8 },
  { kind: 'battleship', x: -14, z: -3.5, turn: 0, w: 1.8, d: 2.9 },
  { kind: 'hilo', x: -14, z: 8.5, turn: 0, w: 2.6, d: 2.6 },
  { kind: 'billiards', x: 8.3, z: -7.2, turn: 0, w: 3.4, d: 5.8 },
  { kind: 'airhockey', x: 8.3, z: 6.5, turn: 0, w: 2.5, d: 4.4 },
  { kind: 'bonk', x: 14, z: -9, turn: 0, w: 2.1, d: 1.5 },
  { kind: 'ttt', x: 14, z: -3, turn: 0, w: 1.5, d: 2.7 },
  // Banks of machines by the way in.
  { kind: 'slots', x: -6, z: 12, turn: 0, w: 1.5, d: 1.3 },
  { kind: 'slots', x: -8.4, z: 12, turn: 0, w: 1.5, d: 1.3 },
  { kind: 'slots', x: -10.8, z: 12, turn: 0, w: 1.5, d: 1.3 },
  { kind: 'slots', x: -13.2, z: 12, turn: 0, w: 1.5, d: 1.3 },
  { kind: 'ogre', x: 6.4, z: 12, turn: 0, w: 2.3, d: 1.5 },
  { kind: 'ogre', x: 9.6, z: 12, turn: 0, w: 2.3, d: 1.5 },
  { kind: 'poker', x: 12.4, z: 12, turn: 0, w: 1.5, d: 1.3 },
  { kind: 'poker', x: 14.8, z: 12, turn: 0, w: 1.5, d: 1.3 },
  // Left of it all the cards and the family games, right of it the boards: open tables, two by two.
  { kind: 'holdem', x: -20.9, z: -11, turn: 0, w: 3.8, d: 3.2 },
  { kind: 'omaha', x: -27.4, z: -11, turn: 0, w: 3.8, d: 3.2 },
  { kind: 'stud', x: -20.9, z: -6.5, turn: 0, w: 3.8, d: 3.2 },
  { kind: 'draw', x: -27.4, z: -6.5, turn: 0, w: 3.8, d: 3.2 },
  { kind: 'uno', x: -20.9, z: -2, turn: 0, w: 3.5, d: 3.5 },
  { kind: 'phase10', x: -27.4, z: -2, turn: 0, w: 3.6, d: 3.6 },
  { kind: 'monopoly', x: -20.9, z: 2.5, turn: 0, w: 3.6, d: 3.6 },
  { kind: 'yahtzee', x: -27.4, z: 2.5, turn: 0, w: 3.3, d: 3.3 },
  { kind: 'candyland', x: -20.9, z: 7, turn: 0, w: 2.1, d: 2.8 },
  { kind: 'trouble', x: -27.4, z: 7, turn: 0, w: 2.5, d: 2.5 },
  { kind: 'ispy', x: -20.9, z: 11.5, turn: 0, w: 2.8, d: 2.6 },
  { kind: 'operation', x: -27.4, z: 11.5, turn: 0, w: 3.3, d: 3.3 },
  { kind: 'chess', x: 20.9, z: -11, turn: 0, w: 1.5, d: 2.4 },
  { kind: 'checkers', x: 27.4, z: -11, turn: 0, w: 1.5, d: 2.4 },
  { kind: 'go', x: 20.9, z: -6.5, turn: 0, w: 1.7, d: 2.5 },
  { kind: 'othello', x: 27.4, z: -6.5, turn: 0, w: 1.5, d: 2.4 },
  { kind: 'backgammon', x: 20.9, z: -2, turn: 0, w: 1.9, d: 2.6 },
  { kind: 'dominoes', x: 27.4, z: -2, turn: 0, w: 3.3, d: 3.3 },
  { kind: 'chinese', x: 20.9, z: 2.5, turn: 0, w: 3, d: 3 },
  { kind: 'connect4', x: 27.4, z: 2.5, turn: 0, w: 1.5, d: 2.2 },
  { kind: 'jenga', x: 20.9, z: 7, turn: 0, w: 2.5, d: 2.5 },
  { kind: 'icebreak', x: 27.4, z: 7, turn: 0, w: 2.4, d: 2.4 },
  { kind: 'hippos', x: 20.9, z: 11.5, turn: 0, w: 2.5, d: 2.5 },
  // The parlour, on either side: the newer games, with room between them and the walls.
  { kind: 'guests', x: -33.9, z: -6.5, turn: 0, w: 2, d: 3 },
  { kind: 'gizmo', x: -33.9, z: -2, turn: 0, w: 3.4, d: 3.4 },
  { kind: 'isles', x: 33.9, z: 0, turn: 0, w: 4.1, d: 4.1 },
  { kind: 'life', x: -33.9, z: 11.8, turn: 0, w: 4.1, d: 4.1 },
  { kind: 'rails', x: 33.9, z: 7, turn: 0, w: 4.1, d: 4.1 },
  { kind: 'words', x: -33.9, z: 2.5, turn: 0, w: 3.1, d: 3.1 },
  { kind: 'quiz', x: -33.9, z: 7, turn: 0, w: 3.7, d: 3.7 },
  { kind: 'mancala', x: 33.9, z: -11, turn: 0, w: 2, d: 2.5 },
  { kind: 'corners', x: 33.9, z: -6.5, turn: 0, w: 3.1, d: 3.1 },
  // More machines at the ends of the far and the near wall.
  { kind: 'slots', x: -25.4, z: -17.1, turn: 0, w: 1.5, d: 1.3 },
  { kind: 'slots', x: -27.8, z: -17.1, turn: 0, w: 1.5, d: 1.3 },
  { kind: 'slots', x: -30.2, z: -17.1, turn: 0, w: 1.5, d: 1.3 },
  { kind: 'ogre', x: 25, z: -17, turn: 0, w: 2.3, d: 1.5 },
  { kind: 'ogre', x: 28.2, z: -17, turn: 0, w: 2.3, d: 1.5 },
  { kind: 'slots', x: 21, z: 17.1, turn: 2, w: 1.5, d: 1.3 },
  { kind: 'slots', x: 23.4, z: 17.1, turn: 2, w: 1.5, d: 1.3 },
  { kind: 'slots', x: 25.8, z: 17.1, turn: 2, w: 1.5, d: 1.3 },
  { kind: 'poker', x: -21, z: 17.1, turn: 2, w: 1.5, d: 1.3 },
  { kind: 'poker', x: -23.4, z: 17.1, turn: 2, w: 1.5, d: 1.3 },
  // No games: what they do is in tv.ts and jukebox.ts.
  { kind: 'tv', x: 42.7, z: -5.3, turn: 3, w: 5.7, d: 0.5 },
  { kind: 'tv', x: -42.7, z: -4.8, turn: 1, w: 5.7, d: 0.5 },
  { kind: 'jukebox', x: 5.4, z: 17.4, turn: 2, w: 1.4, d: 0.9 },
  { kind: 'exit', x: 0, z: 17.8, turn: 2, w: 4, d: 0.4 },
];

/**
 * Kept free for games to come. A new game takes a plot's place: take the plot out here, put a station
 * where it was, and give `buildMachine` (machines.ts) its shape. Until then something stands there
 * that nobody will miss (furniture.ts).
 */
export interface Plot extends Omit<Station, 'kind'> {
  kind: 'soon' | 'seat' | 'palm';
}
export const PLOTS: readonly Plot[] = [
  { kind: 'palm', x: -41.6, z: -14.9, turn: 1, w: 1, d: 1 },
  { kind: 'palm', x: 41.4, z: -16.6, turn: 3, w: 1, d: 1 },
  { kind: 'seat', x: 27.4, z: 11.5, turn: 0, w: 2.5, d: 2.5 },
  { kind: 'seat', x: -33.9, z: -11, turn: 0, w: 2.5, d: 2.5 },
  // On the open floor, each with room for a table.
  { kind: 'seat', x: -14, z: 2.5, turn: 0, w: 2.5, d: 2.5 },
  { kind: 'seat', x: 14, z: 2.5, turn: 0, w: 2.5, d: 2.5 },
  { kind: 'soon', x: 14, z: 8.5, turn: 0, w: 2.8, d: 2.6 },
];

export const COLUMNS: readonly (readonly [number, number])[] = [...[-17.1, 17.1].flatMap((x) => [-8.5, 7].map((z) => [x, z] as const)), ...[-30.65, -24.1, 24.1, 30.65].flatMap((x) => [-4.25, 4.75].map((z) => [x, z] as const))];
/** The fountain in the middle of the hall. */
export const STATUE = { x: 0, z: 0, size: 4.4 };

interface Box {
  x: number;
  z: number;
  /** Half its width and depth. */
  hx: number;
  hz: number;
}

const boxOf = (s: Station | Plot): Box => (s.turn % 2 ? { x: s.x, z: s.z, hx: s.d / 2, hz: s.w / 2 } : { x: s.x, z: s.z, hx: s.w / 2, hz: s.d / 2 });
const BOXES = STATIONS.map(boxOf);
/** What a walker bumps into: a box whose corners are rounded off by `r`, all the way to a circle. */
interface Body extends Box {
  r: number;
}
const round = ({ x, z, hx, hz }: Box, less = 0): Body => ({ x, z, hx: hx - less, hz: hz - less, r: Math.min(hx, hz) - less });
/** What stands against a wall goes on into it: nobody is squeezed in behind it, or pushed out that way. */
function toWall({ x, z, hx, hz }: Box): Body {
  const grow = (at: number, half: number, wall: number): [number, number] => {
    const gap = wall - Math.abs(at) - half;
    return gap > GIRTH * 2.2 ? [at, half] : [at + (Math.sign(at) * (gap + 3)) / 2, half + (gap + 3) / 2];
  };
  const [[nx, w], [nz, d]] = [grow(x, hx, HALL.width / 2), grow(z, hz, HALL.depth / 2)];
  return { x: nx, z: nz, hx: w, hz: d, r: 0 };
}
export const SOLID: readonly Body[] = [
  ...STATIONS.map((s, i) => (s.kind in TABLE_GAMES ? round(BOXES[i]!, CHAIRS) : toWall(BOXES[i]!))),
  ...PLOTS.map((p) => (p.kind === 'soon' ? toWall(boxOf(p)) : round(boxOf(p)))),
  ...COLUMNS.map(([x, z]) => round({ x, z, hx: 0.52, hz: 0.52 })),
  round({ x: STATUE.x, z: STATUE.z, hx: STATUE.size / 2, hz: STATUE.size / 2 }),
];
/** How far a place is from a body; below 0 inside it. */
export function gapTo(b: Body, x: number, z: number): number {
  const [w, d] = [Math.abs(x - b.x) - b.hx + b.r, Math.abs(z - b.z) - b.hz + b.r];
  return Math.hypot(Math.max(0, w), Math.max(0, d)) + Math.min(0, Math.max(w, d)) - b.r;
}

export interface Spot {
  x: number;
  z: number;
  /** Which way they look: 0 is away from the door, growing to the left. */
  yaw: number;
}

/** Someone at a machine. `own`: the place is theirs by the rules of the game. */
export interface Placed {
  id: number;
  x: number;
  z: number;
  own: boolean;
}
/** Nearer than this, two figures are inside each other. */
export const APART = 0.9;

/**
 * Which place at a machine you take: a number in `places`, and past their end one beside them, where you
 * stand. `places` begins with the one the game gives you. `last` is what you have now. Each player works
 * it out for themselves, so of two who clash only the one who came into the hall later gives way.
 */
export function placeFor(places: readonly Spot[], others: readonly Placed[], me: number, last: number | null): { at: number; spot: Spot } {
  const [want] = places as readonly [Spot];
  const beside = [1, -1, 2, -2, 3, -3].flatMap((side) => [0, 1].map((back): Spot => {
    const [sin, cos] = [Math.sin(want.yaw), Math.cos(want.yaw)];
    return { ...walk({ x: want.x + cos * side + sin * back, z: want.z - sin * side + cos * back }, 0, 0), yaw: want.yaw };
  }));
  const all = [...places, ...beside];
  const firm = others.filter((o) => o.own || o.id < me);
  const free = (spot: Spot, of: readonly Placed[]): boolean => of.every((o) => Math.hypot(o.x - spot.x, o.z - spot.z) >= APART);
  const first = (from: readonly Spot[], of: readonly Placed[]): number => from.findIndex((spot) => free(spot, of));
  // Whoever stands beside takes a real place as soon as there is one.
  let at = last !== null && last >= places.length ? first(places, others) : -1;
  if (at < 0 && last !== null && all[last] && free(all[last], firm)) at = last;
  if (at < 0) at = first(all, others);
  if (at < 0) at = Math.max(0, first(all, firm));
  return { at, spot: all[at]! };
}

export const DOORWAY: Readonly<Spot> = { x: 0, z: 14.5, yaw: 0 };

/** Moves by (dx, dz), sliding along whatever is in the way. */
export function walk(from: { x: number; z: number }, dx: number, dz: number): { x: number; z: number } {
  let { x, z } = from;
  // In short steps, so that a slow frame does not carry anyone through a machine.
  const steps = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 0.2));
  for (let i = 0; i < steps; i++) {
    x += dx / steps;
    z += dz / steps;
    for (let pass = 0; pass < 3; pass++) {
      x = Math.min(HALL.width / 2 - GIRTH, Math.max(-HALL.width / 2 + GIRTH, x));
      z = Math.min(HALL.depth / 2 - GIRTH, Math.max(-HALL.depth / 2 + GIRTH, z));
      let free = true;
      for (const b of SOLID) {
        if (gapTo(b, x, z) >= GIRTH - 1e-6) continue;
        free = false;
        // Straight away from the nearest point of it, which lets you slide round its corners.
        const [iw, id] = [Math.max(0, b.hx - b.r), Math.max(0, b.hz - b.r)];
        const [px, pz] = [b.x + Math.min(iw, Math.max(-iw, x - b.x)), b.z + Math.min(id, Math.max(-id, z - b.z))];
        const away = Math.hypot(x - px, z - pz);
        if (away > 1e-4) {
          const far = (b.r + GIRTH) / away;
          [x, z] = [px + (x - px) * far, pz + (z - pz) * far];
          continue;
        }
        // Right inside: the shortest way out.
        const [ox, oz] = [b.hx - Math.abs(x - b.x), b.hz - Math.abs(z - b.z)];
        if (ox < oz) x = b.x + (x < b.x ? -1 : 1) * (b.hx + GIRTH);
        else z = b.z + (z < b.z ? -1 : 1) * (b.hz + GIRTH);
      }
      if (free) break;
    }
  }
  return { x, z };
}

/** What a walker there would use: the nearest thing in reach that they are looking towards. */
export function facing(at: Spot): Station | null {
  const look = { x: -Math.sin(at.yaw), z: -Math.cos(at.yaw) };
  let best: Station | null = null;
  let least = Infinity;
  STATIONS.forEach((station, i) => {
    const b = BOXES[i]!;
    // To the nearest point of it, so that a long table can be used from anywhere along it.
    const nx = Math.min(b.x + b.hx, Math.max(b.x - b.hx, at.x)) - at.x;
    const nz = Math.min(b.z + b.hz, Math.max(b.z - b.hz, at.z)) - at.z;
    const away = Math.hypot(nx, nz);
    if (away > REACH) return;
    const straight = away < 0.01 ? 1 : (nx * look.x + nz * look.z) / away;
    if (straight < 0.55) return;
    const score = away + (1 - straight) * 2;
    if (score < least) {
      least = score;
      best = station;
    }
  });
  return best;
}
