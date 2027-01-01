// A thousand more obstacles for the marble course, made by crossing 20 shapes with 10 ways of moving
// and 5 hazards. And forks: a wall down the middle with a different obstacle each side, one of which
// may hide a shortcut far down the course.
import type { Tools } from './marbleMore.js';
import type { Disc } from './marbleCourse.js';

const TURN = Math.PI * 2;
const each = (n: number): number[] => Array.from({ length: n }, (_, i) => i);
const UP = Math.PI / 2;

/** A shape is bars and dots, placed by shares of the strip across and by pixels down. */
interface Kit {
  /** A bar centred `x` of the way across, `y` down, `half` of the strip long each way. */
  bar(x: number, y: number, half: number, angle: number): void;
  dot(x: number, y: number, r: number): void;
}

interface Shape {
  name: string;
  height: number;
  draw(k: Kit, t: Tools): void;
}

/** A circle of short bars with a gap in it, to fall into and find the way out of. */
function ring(k: Kit, t: Tools, x: number, y: number, r: number, gap: number): void {
  const parts = 12;
  for (const i of each(parts)) {
    const a = (i / parts) * TURN;
    if (Math.abs(Math.atan2(Math.sin(a - gap), Math.cos(a - gap))) < 0.75) continue;
    k.bar(x + (Math.cos(a) * r) / t.wide, y + Math.sin(a) * r, (r * 0.24) / t.wide, a + UP);
  }
}

const SHAPES: readonly Shape[] = [
  { name: 'RINGS', height: 420, draw: (k, t) => {
    ring(k, t, 0.3, 120, 75, UP + 0.3 * t.sign());
    ring(k, t, 0.7, 290, 75, UP + 0.3 * t.sign());
  } },
  { name: 'CUPS', height: 380, draw: (k, t) => {
    for (const [x, y] of [[0.26, 90], [0.72, 180], [0.4, 300]] as const) for (const i of each(5)) if (i !== 2) k.bar(x + (Math.cos(i * 0.7 + 0.15) * 70) / t.wide, y + Math.sin(i * 0.7 + 0.15) * 60, 22 / t.wide, i * 0.7 + 0.15 + UP);
  } },
  { name: 'CROSSES', height: 400, draw: (k) => {
    for (const row of each(3)) for (const i of each(3)) {
      const x = 0.2 + i * 0.3 + (row % 2) * 0.1 - 0.05;
      k.bar(x, 80 + row * 120, 0.055, Math.PI / 4);
      k.bar(x, 80 + row * 120, 0.055, -Math.PI / 4);
    }
  } },
  { name: 'GEARS', height: 420, draw: (k) => {
    for (const [x, y] of [[0.27, 110], [0.73, 210], [0.35, 330]] as const) {
      k.dot(x, y, 26);
      for (const i of each(4)) k.bar(x, y, 0.085, (i * Math.PI) / 4);
    }
  } },
  { name: 'LADDERS', height: 420, draw: (k) => {
    for (const i of each(6)) k.bar(0.3 + (i % 2) * 0.4, 60 + i * 65, 0.155, 0.2 * (i % 2 ? -1 : 1));
  } },
  { name: 'FENCES', height: 380, draw: (k) => {
    for (const row of each(2)) for (const i of each(6)) k.bar(0.09 + i * 0.164 + row * 0.05, 110 + row * 170, 0.07, UP + 0.12 * (row ? 1 : -1));
  } },
  { name: 'ARROWS', height: 400, draw: (k) => {
    for (const row of each(3)) for (const x of row % 2 ? [0.5] : [0.26, 0.74]) {
      k.bar(x - 0.07, 90 + row * 115, 0.09, -0.6);
      k.bar(x + 0.07, 90 + row * 115, 0.09, 0.6);
    }
  } },
  { name: 'DIAMONDS', height: 400, draw: (k) => {
    for (const [x, y] of [[0.3, 110], [0.7, 220], [0.34, 330]] as const) {
      for (const [dx, dy, a] of [[-1, -1, -0.78], [1, -1, 0.78], [-1, 1, 0.78], [1, 1, -0.78]] as const) k.bar(x + dx * 0.045, y + dy * 27, 0.065, a);
    }
  } },
  { name: 'FUNNELS', height: 440, draw: (k) => {
    for (const row of each(2)) {
      k.bar(0.18, 90 + row * 200, 0.2, 0.55);
      k.bar(0.82, 90 + row * 200, 0.2, -0.55);
      k.dot(0.5, 200 + row * 200, 20);
    }
  } },
  { name: 'ZIGZAGS', height: 440, draw: (k, t) => {
    for (const i of each(4)) k.bar(0.5 + (i % 2 ? 0.22 : -0.22) * t.side, 60 + i * 105, 0.23, (i % 2 ? -0.36 : 0.36) * t.side);
  } },
  { name: 'PILLARS', height: 420, draw: (k) => {
    for (const row of each(3)) for (const i of each(4)) {
      const x = 0.13 + i * 0.22 + (row % 2) * 0.09;
      k.bar(x, 80 + row * 125, 0.05, UP);
      k.dot(x, 80 + row * 125 - 0.05 * 600, 9);
    }
  } },
  { name: 'HONEYCOMB', height: 400, draw: (k) => {
    for (const row of each(5)) for (const i of each(5)) k.dot(0.12 + i * 0.18 + (row % 2) * 0.08, 60 + row * 74, 13);
  } },
  { name: 'SPIRALS', height: 420, draw: (k, t) => {
    for (const i of each(20)) {
      const a = i * 0.68 * t.side;
      k.dot(0.5 + (Math.cos(a) * (35 + i * 9)) / t.wide, 210 + Math.sin(a) * (25 + i * 7), 10);
    }
  } },
  { name: 'SPOKES', height: 440, draw: (k) => {
    for (const i of each(6)) k.bar(0.5 + Math.cos((i / 6) * TURN) * 0.2, 220 + Math.sin((i / 6) * TURN) * 120, 0.09, (i / 6) * TURN);
    k.dot(0.5, 220, 40);
  } },
  { name: 'CRADLES', height: 400, draw: (k) => {
    for (const [x, y] of [[0.3, 130], [0.68, 270]] as const) {
      k.bar(x - 0.14, y - 20, 0.08, 0.9);
      k.bar(x + 0.14, y - 20, 0.08, -0.9);
      k.bar(x - 0.075, y + 30, 0.045, 0.2);
      k.bar(x + 0.075, y + 30, 0.045, -0.2);
    }
  } },
  { name: 'TEETH', height: 420, draw: (k) => {
    for (const i of each(4)) {
      const left = i % 2 === 0;
      for (const j of each(3)) k.bar(left ? 0.07 + j * 0.12 : 0.93 - j * 0.12, 70 + i * 95 + j * 14, 0.06, left ? 0.45 : -0.45);
    }
  } },
  { name: 'STAIRS', height: 440, draw: (k, t) => {
    for (const i of each(6)) k.bar(t.side < 0 ? 0.1 + i * 0.15 : 0.9 - i * 0.15, 60 + i * 62, 0.085, 0.14 * t.side);
    for (const i of each(3)) k.dot(t.side < 0 ? 0.75 - i * 0.14 : 0.25 + i * 0.14, 80 + i * 40, 14);
  } },
  { name: 'SLITS', height: 380, draw: (k, t) => {
    for (const row of each(2)) {
      const hole = t.between(0.3, 0.7);
      k.bar((hole - 0.11) / 2, 120 + row * 170, (hole - 0.11) / 2, 0.06);
      k.bar((hole + 0.11 + 1) / 2, 120 + row * 170, (1 - hole - 0.11) / 2, -0.06);
    }
  } },
  { name: 'HOURGLASSES', height: 440, draw: (k) => {
    for (const x of [0.27, 0.73]) {
      k.bar(x - 0.11, 110, 0.1, 0.8);
      k.bar(x + 0.11, 110, 0.1, -0.8);
      k.bar(x - 0.11, 320, 0.1, -0.8);
      k.bar(x + 0.11, 320, 0.1, 0.8);
      k.dot(x, 215, 8);
    }
  } },
  { name: 'ORBITS', height: 420, draw: (k, t) => {
    for (const [x, y] of [[0.3, 130], [0.7, 290]] as const) {
      k.dot(x, y, 24);
      for (const i of each(6)) k.dot(x + (Math.cos((i / 6) * TURN) * 88) / t.wide, y + Math.sin((i / 6) * TURN) * 88, 10);
    }
  } },
];

/** How a shape's pieces move. Each changes what a bar or a dot is told about itself. */
interface Motion {
  name: string;
  bar?(t: Tools, i: number): Parameters<Tools['bar']>[5];
  dot?(t: Tools, i: number): Partial<Disc>;
}

const MOTIONS: readonly Motion[] = [
  { name: 'STILL' },
  { name: 'SPINNING', bar: () => ({ spin: 1.5 }), dot: (_, i) => ({ orbit: { r: 22, rate: 2, phase: i } }) },
  { name: 'WHIRLING', bar: (_, i) => ({ spin: i % 2 ? -3 : 3 }), dot: (_, i) => ({ orbit: { r: 34, rate: i % 2 ? -2.6 : 2.6, phase: i } }) },
  { name: 'SLIDING', bar: (_, i) => ({ slide: { reach: 45, rate: 1.6, phase: (i % 3) * 2 } }), dot: (_, i) => ({ slide: { reach: 45, rate: 1.6, phase: (i % 3) * 2 } }) },
  { name: 'BOBBING', bar: (_, i) => ({ bob: { reach: 30, rate: 2, phase: i } }), dot: (_, i) => ({ bob: { reach: 30, rate: 2, phase: i } }) },
  { name: 'FLAPPING', bar: (_, i) => ({ flap: { reach: 0.5, rate: 3, phase: i } }), dot: (_, i) => ({ grow: { by: 8, rate: 3, phase: i } }) },
  { name: 'BLINKING', bar: (_, i) => ({ blink: { period: 2.4, open: 0.9, phase: i * 0.4 } }), dot: (_, i) => ({ blink: { period: 2.4, open: 0.9, phase: i * 0.4 } }) },
  { name: 'PULSING', bar: (_, i) => ({ bob: { reach: 14, rate: 6, phase: i } }), dot: (_, i) => ({ grow: { by: 16, rate: 3.4, phase: i } }) },
  { name: 'SWAYING', bar: (_, i) => ({ slide: { reach: 25, rate: 2.6, phase: i * 0.5 }, flap: { reach: 0.18, rate: 2, phase: i } }), dot: (_, i) => ({ slide: { reach: 60, rate: 1.2, phase: i * 0.5 } }) },
  { name: 'SURGING', bar: (_, i) => ({ bob: { reach: 55, rate: 1.3, phase: i * 0.9 } }), dot: (_, i) => ({ bob: { reach: 55, rate: 1.3, phase: i * 0.9 } }) },
];

interface Hazard {
  name: string;
  hue: number;
  add(t: Tools, height: number): void;
}

const HAZARDS: readonly Hazard[] = [
  { name: 'BUMPER', hue: 320, add: (t, h) => {
    for (const i of [0, 1]) t.disc(t.left + t.wide * (i ? 0.82 : 0.18), t.y + h * (i ? 0.7 : 0.32), 22, 'bumper');
  } },
  { name: 'RAZOR', hue: 0, add: (t, h) => {
    t.disc(t.mid, t.y + h * 0.52, 20, 'saw', undefined, { slide: { reach: t.wide * 0.34, rate: 1.8, phase: t.any() } });
  } },
  { name: 'WINDY', hue: 188, add: (t, h) => {
    t.course.zones.push({ kind: 'fan', x: t.left + 15, y: t.y + h * 0.42, w: t.wide - 30, h: 80, fx: t.side * 800, fy: 0, beat: { period: 2.2, on: 1.1, phase: t.any() } });
  } },
  { name: 'TURBO', hue: 95, add: (t, h) => {
    t.course.zones.push({ kind: 'boost', x: t.left + t.wide * t.between(0.1, 0.68), y: t.y + h * 0.82, w: t.wide * 0.2, h: 36, fx: t.sign() * 420, fy: 420, struck: -9 });
  } },
  { name: 'SLIMY', hue: 115, add: (t, h) => {
    t.course.zones.push({ kind: 'goo', x: t.left + t.wide * t.between(0.05, 0.55), y: t.y + h * 0.56, w: t.wide * 0.4, h: 55 });
  } },
];

function build(t: Tools, shape: Shape, motion: Motion): void {
  let i = 0;
  shape.draw({
    bar: (x, y, half, angle) => {
      const more = motion.bar?.(t, i++);
      // A spinning or flapping long bar would sweep the whole strip: kept short.
      const long = more?.spin || more?.flap ? Math.min(half * t.wide, 70) : half * t.wide;
      t.bar(more?.spin ? 'blade' : more?.flap ? 'flipper' : more?.blink ? 'door' : 'ramp', t.left + x * t.wide, t.y + y, long, angle, more);
    },
    dot: (x, y, r) => t.disc(t.left + x * t.wide, t.y + y, r, r > 17 ? 'bumper' : 'peg', undefined, motion.dot?.(t, i++)),
  }, t);
}

export interface Forged {
  title: string;
  hue: number;
  height: number;
  lay(t: Tools): void;
}

/** The thousand: every shape, moving every way, with every hazard. */
export const FORGED: Readonly<Record<string, Forged>> = Object.fromEntries(SHAPES.flatMap((shape, s) => MOTIONS.flatMap((motion, m) => HAZARDS.map((hazard, h) => [
  `x${s}-${m}-${h}`,
  {
    title: `${hazard.name} ${motion.name} ${shape.name}`,
    hue: (hazard.hue + s * 11 + m * 7) % 360,
    height: shape.height,
    lay: (t: Tools) => {
      build(t, shape, motion);
      hazard.add(t, shape.height);
    },
  },
]))));

/** How much height a fork takes. */
export const FORK_HEIGHT = 620;

/**
 * A fork: a wall down the middle, each side its own obstacle, and often on one side a pad that
 * shoots a marble on down the course.
 */
export function layFork(t: Tools, random: () => number): void {
  const half = t.wide / 2;
  const top = t.y + 90;
  t.bar('ramp', t.mid, top + 230, 250, UP);
  t.disc(t.mid, top - 40, 16, 'bumper');
  const quick = random() < 0.5 ? 0 : 1;
  const pad = random() < 0.75;
  for (const side of [0, 1]) {
    const left = t.left + side * half;
    const lane: Tools = {
      ...t, left, wide: half, mid: left + half / 2, y: top,
      // Off the lane's own walls.
      shelf: (from, at, long, slope, what = 'ramp', more = {}) => t.bar(what, from < 0 ? left + long / 2 : left + half - long / 2, at, long / 2, from < 0 ? slope : -slope, more),
    };
    const middle = lane.mid;
    if (pad && side === quick) {
      // A blade and two bumpers stand before the pad: reaching it is luck.
      lane.bar('blade', middle, top + 150, 44, lane.any(), { spin: 2.4 * lane.sign() });
      lane.disc(middle - half * 0.28, top + 300, 14, 'bumper');
      lane.disc(middle + half * 0.28, top + 300, 14, 'bumper');
      t.course.zones.push({ kind: 'boost', x: middle - 45, y: top + 360, w: 90, h: 40, fx: 0, fy: 700, struck: -9 });
    } else {
      const shelves = Math.floor(random() * 3);
      if (shelves === 0) for (const i of each(3)) lane.shelf(i % 2 ? 1 : -1, top + 60 + i * 140, half * 0.6, 0.32);
      else if (shelves === 1) for (const row of each(5)) for (const i of each(3)) lane.disc(lane.left + half * (0.2 + i * 0.3 + (row % 2) * 0.08), top + 40 + row * 85, 9, 'peg');
      else for (const i of each(3)) lane.wheel(middle + (i % 2 ? 40 : -40), top + 80 + i * 150, 46);
    }
  }
}
