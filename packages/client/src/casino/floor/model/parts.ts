// The machine parts all players are built from: joints, hands, guns, pistons, hoses and small works.
// Those at the end of a limb are laid out for the left (+x), as everywhere (plates.ts).
import type { P } from '../human/sculpt.js';
import type { Build } from './models.js';
import type { Fixed, Outline, Paint, Plates } from './plates.js';

export interface Tin { main: Paint; second: Paint; trim: Paint; metal: Paint; dark: Paint; light: Paint }
const QUARTER = Math.PI / 2;

/** A sleeve at `a` and the bright rod that slides out of it to `b`. */
export function piston(k: Plates, on: Fixed, { metal, dark }: Tin, a: P, b: P, r: number): void {
  const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]] as const;
  const long = Math.hypot(...d);
  // Turned from upright to lie along `d`.
  const tilt: P = [Math.atan2(d[2], Math.hypot(d[0], d[1])), 0, 0];
  const roll: P = [0, 0, Math.atan2(-d[0], d[1])];
  k.from(a, roll, () => k.from([0, 0, 0], tilt, () => {
    k.rod(on, dark, r, r, long * 0.55, [0, long * 0.3, 0], undefined, 10);
    for (const at of [0.06, 0.55]) k.rod(on, metal, r * 1.25, r * 1.25, r * 0.9, [0, long * at, 0], undefined, 10);
    k.rod(on, metal, r * 0.55, r * 0.55, long * 0.45, [0, long * 0.77, 0], undefined, 8);
    for (const at of [0, long]) k.rod(on, metal, r * 1.1, r * 1.1, r * 1.5, [0, at, 0], [0, 0, QUARTER], 10);
  }));
}

/** The round end of a joint's pin: a hub in rings, with bolts round it and a light in the middle. */
export function hub(k: Plates, on: Fixed, { metal, dark, light }: Tin, r: number, at: P, turn: P = [0, 0, -QUARTER], lit = false): void {
  k.from(at, turn, () => {
    k.rod(on, metal, r * 0.94, r, r * 0.3, [0, 0, 0], undefined, 18);
    k.rod(on, dark, r * 0.72, r * 0.72, r * 0.34, [0, 0, 0], undefined, 16);
    k.rod(on, metal, r * 0.4, r * 0.5, r * 0.5, [0, 0, 0], undefined, 12);
    k.rod(on, lit ? light : dark, r * 0.22, r * 0.22, r * 0.54, [0, 0, 0], undefined, 10);
    for (let i = 0; i < 6; i++) k.rod(on, metal, r * 0.085, r * 0.085, r * 0.42, [Math.sin(i * 1.047) * r * 0.6, 0, Math.cos(i * 1.047) * r * 0.6], undefined, 6);
  });
}

/** A barrel from 0 up to `long`, open at its end, with rings and cooling slots. */
export function barrel(k: Plates, on: Fixed, { metal, dark, trim, light }: Tin, r: number, long: number, at: P, turn: P = [0, 0, 0], lit = false): void {
  k.from(at, turn, () => {
    k.rod(on, dark, r * 1.25, r * 1.35, long * 0.34, [0, long * 0.17, 0], undefined, 14);
    k.rod(on, metal, r * 0.9, r, long * 0.66, [0, long * 0.62, 0], undefined, 14);
    for (let i = 0; i < 4; i++) k.hoop(on, i % 2 ? dark : metal, r * 1.05, r * 0.17, [0, long * (0.4 + i * 0.09), 0], [QUARTER, 0, 0], 14);
    k.rod(on, trim, r * 1.3, r * 1.12, long * 0.1, [0, long * 0.88, 0], undefined, 14);
    k.hoop(on, metal, r * 1.02, r * 0.3, [0, long * 0.94, 0], [QUARTER, 0, 0], 16);
    k.rod(on, lit ? light : dark, r * 0.8, r * 0.8, r * 0.1, [0, long * 0.93 + r * 0.06, 0], undefined, 14);
    for (let i = 0; i < 6; i++) k.block(on, dark, [r * 0.16, long * 0.1, r * 0.16], [Math.sin(i * 1.047) * r * 1.2, long * 0.79, Math.cos(i * 1.047) * r * 1.2], { plain: true });
  });
}

/** Small works that cover `w` by `h` and face the front: boxes, pipes and caps, never the same twice. */
export function works(k: Plates, on: Fixed, { metal, dark, second }: Tin, w: number, h: number, at: P, turn: P, seed: number): void {
  let n = seed * 7919 + 13;
  const r = (): number => {
    n = (n * 16807) % 2147483647;
    return n / 2147483647;
  };
  k.from(at, turn, () => {
    k.block(on, dark, [w, h, 0.012], [0, 0, 0], { plain: true });
    const [across, up] = [Math.max(2, Math.round(w / 0.03)), Math.max(2, Math.round(h / 0.03))];
    for (let i = 0; i < across; i++) for (let j = 0; j < up; j++) {
      const [x, y] = [((i + 0.5) / across - 0.5) * w, ((j + 0.5) / up - 0.5) * h];
      const [cw, ch, kind] = [(w / across) * 0.84, (h / up) * 0.84, r()];
      const paint = r() < 0.45 ? metal : r() < 0.5 ? second : dark;
      if (kind < 0.45) k.block(on, paint, [cw, ch, 0.01 + r() * 0.016], [x, y, 0.01], { plain: true });
      else if (kind < 0.7) for (const s of [-0.28, 0, 0.28]) k.rod(on, paint, cw * 0.11, cw * 0.11, ch, [x + s * cw, y, 0.012], undefined, 6);
      else if (kind < 0.88) k.rod(on, paint, cw * 0.4, cw * 0.46, 0.022, [x, y, 0.01], [QUARTER, 0, 0], 10);
      else for (const s of [-0.3, 0, 0.3]) k.block(on, paint, [cw, ch * 0.18, 0.016], [x, y + s * ch, 0.01], { plain: true });
    }
  });
}

/** What is under the armour: the joints, the bones between them, the pistons that move them and the cables. */
export function frame(k: Plates, b: Build, c: Tin, thick: number): void {
  const { metal, dark, second, light } = c;
  const [sx, sy] = b.shoulder;
  const [hx, hy] = b.hip;
  k.rod('hips', dark, 0.055, 0.055, hx * 2 + 0.06, [0, hy, 0], [0, 0, QUARTER]);
  // The waist: a bellows, a spine, and a piston at each corner.
  k.rod('waist', dark, 0.07 * thick, 0.08 * thick, 0.24, [0, b.waist + 0.03, 0]);
  for (let i = 0; i < 6; i++) k.hoop('waist', i % 2 ? dark : metal, 0.078 * thick, 0.011, [0, b.waist - 0.06 + i * 0.03, 0], [QUARTER, 0, 0], 16);
  for (let i = 0; i < 4; i++) k.block('waist', second, [0.05, 0.026, 0.045], [0, b.waist - 0.04 + i * 0.04, -0.1 * thick], { top: [0.7, 0.8], plain: true });
  for (const z of [0.07, -0.06]) piston(k, { both: 'waist' }, c, [0.1 * thick, b.waist - 0.06, z], [0.085 * thick, b.waist + 0.13, z * 0.9], 0.01);
  for (let i = 0; i < 2; i++) k.hose({ both: 'waist' }, i ? metal : dark, [[0.05, b.waist - 0.07, 0.075], [0.085 + i * 0.02, b.waist, 0.1], [0.05 + i * 0.03, b.waist + 0.15, 0.07]], 0.007);
  k.rod('chest', dark, 0.05, 0.05, sx * 2, [0, sy, -0.01], [0, 0, QUARTER]);
  // The neck: cables round a column.
  k.rod('head', dark, 0.034, 0.045, 0.11, [0, b.head - 0.02, 0]);
  for (let i = 0; i < 3; i++) k.hoop('head', metal, 0.043, 0.006, [0, b.head - 0.05 + i * 0.026, 0], [QUARTER, 0, 0], 12);
  k.hose({ both: 'head' }, metal, [[0.055, b.head - 0.07, 0.02], [0.062, b.head - 0.01, 0.03], [0.04, b.head + 0.05, 0.02]], 0.007);
  k.hose({ both: 'head' }, dark, [[0.04, b.head - 0.07, -0.045], [0.05, b.head, -0.06], [0.03, b.head + 0.06, -0.04]], 0.009);
  // Arms.
  k.rod('shoulder', dark, 0.055 * thick, 0.055 * thick, 0.1, [sx, sy, 0], [0, 0, QUARTER]);
  k.rod('shoulder', dark, 0.034 * thick, 0.03 * thick, sy - b.elbow, [sx, (sy + b.elbow) / 2, 0]);
  piston(k, 'shoulder', c, [sx - 0.01, sy - 0.09, -0.055 * thick], [sx, b.elbow + 0.03, -0.045 * thick], 0.011 * thick);
  k.hose('shoulder', dark, [[sx - 0.03, sy - 0.07, 0.05], [sx - 0.05 * thick, sy - 0.16, 0.055], [sx - 0.02, b.elbow + 0.03, 0.04]], 0.008);
  k.rod('elbow', dark, 0.036 * thick, 0.036 * thick, 0.1 * thick, [sx, b.elbow, 0], [0, 0, QUARTER]);
  hub(k, 'elbow', c, 0.046 * thick, [sx + 0.05 * thick, b.elbow, 0], undefined, true);
  hub(k, 'elbow', c, 0.042 * thick, [sx - 0.05 * thick, b.elbow, 0], [0, 0, QUARTER]);
  k.rod('elbow', dark, 0.03 * thick, 0.028, b.elbow - b.hand, [sx, (b.elbow + b.hand) / 2, 0]);
  for (const z of [0.03, -0.03]) piston(k, 'elbow', c, [sx - 0.035 * thick, b.elbow - 0.05, z], [sx - 0.02, b.hand + 0.01, z * 0.8], 0.008 * thick);
  for (let i = 0; i < 3; i++) k.hoop('elbow', metal, 0.031, 0.006, [sx, b.hand + 0.005 + i * 0.016, 0], [QUARTER, 0, 0], 12);
  // Legs.
  hub(k, 'hip', c, 0.058 * thick, [hx + 0.055 * thick, hy, 0]);
  k.rod('hip', dark, 0.043 * thick, 0.04 * thick, hy - b.knee, [hx, (hy + b.knee) / 2, 0]);
  for (const x of [-0.026, 0.026]) piston(k, 'hip', c, [hx + x * thick, hy - 0.05, -0.065 * thick], [hx + x * thick, b.knee + 0.035, -0.055 * thick], 0.011 * thick);
  k.rod('knee', dark, 0.042 * thick, 0.042 * thick, 0.11 * thick, [hx, b.knee, 0], [0, 0, QUARTER]);
  hub(k, 'knee', c, 0.053 * thick, [hx + 0.056 * thick, b.knee, 0], undefined, true);
  hub(k, 'knee', c, 0.05 * thick, [hx - 0.054 * thick, b.knee, 0], [0, 0, QUARTER]);
  k.rod('knee', dark, 0.038 * thick, 0.034 * thick, b.knee - b.foot, [hx, (b.knee + b.foot) / 2, 0]);
  for (const x of [-0.024, 0.024]) piston(k, 'knee', c, [hx + x * thick, b.knee - 0.04, -0.06 * thick], [hx + x * thick, b.foot + 0.03, -0.04 * thick], 0.011 * thick);
  k.hose('knee', metal, [[hx - 0.03, b.knee - 0.05, 0.04], [hx - 0.06 * thick, b.knee - 0.18, 0.03], [hx - 0.03, b.foot + 0.03, 0.02]], 0.007);
  k.rod('foot', dark, 0.036 * thick, 0.036 * thick, 0.1 * thick, [hx, b.foot, 0], [0, 0, QUARTER]);
  hub(k, 'foot', c, 0.038 * thick, [hx + 0.05 * thick, b.foot, 0]);
  piston(k, 'foot', c, [hx, b.foot - 0.05, 0.075], [hx, b.foot + 0.015, 0.02], 0.009);
  k.rod({ both: 'hips' }, light, 0.012, 0.012, 0.02, [hx * 0.55, hy + 0.045, 0.06 * thick + 0.03], [QUARTER, 0, 0], 8);
}

/** A hand half closed, each finger in three pieces: `big` is its size, `claw` how long the tips are. */
export function hand(k: Plates, b: Build, { metal, dark, main, trim }: Tin, big: number, claw = 0, side?: -1 | 1): void {
  const on: Fixed = side ? ['hand', side] : 'hand';
  const point = claw > 0;
  k.from([b.shoulder[0], b.hand, 0], [0, 0, 0], () => {
    k.rod(on, metal, 0.026 * big, 0.03 * big, 0.02 * big, [0, -0.004, 0], undefined, 12);
    k.block(on, dark, [0.042 * big, 0.078 * big, 0.086 * big], [0, -0.05 * big, 0], { plain: true });
    k.block(on, main, [0.018 * big, 0.066 * big, 0.082 * big], [0.029 * big, -0.046 * big, 0], { top: [0.8, 0.8] });
    for (let i = 0; i < 4; i++) k.from([0.008 * big, -0.09 * big, (i - 1.5) * 0.0225 * big], [0, 0, -0.1], () => {
      const long = (i === 1 || i === 2 ? 1.08 : 0.94) * big;
      const piece = (length: number, wide: number, tip: boolean): void => {
        k.rod(on, metal, 0.0105 * big, 0.0105 * big, 0.02 * big, [0, 0, 0], [QUARTER, 0, 0], 8);
        k.block(on, dark, [0.014 * big, length, 0.014 * big], [0, -length / 2, 0], { plain: true });
        k.block(on, tip ? trim : metal, [0.011 * big, length * 0.8, wide], [0.008 * big, -length / 2, 0], { top: [1, 1], plain: true });
      };
      piece(0.036 * long, 0.019 * big, false);
      k.from([0, -0.036 * long, 0], [0, 0, -0.5], () => {
        piece(0.03 * long, 0.018 * big, false);
        k.from([0, -0.03 * long, 0], [0, 0, point ? -0.15 : -0.6], () => {
          if (point) k.slab(on, metal, [[-0.008 * big, 0], [-0.006 * big, -0.02 * big], [-0.018 * big, -(0.03 + claw) * big], [0.009 * big, -0.02 * big], [0.009 * big, 0]], 0.014 * big, [0, 0, 0]);
          else piece(0.024 * long, 0.017 * big, true);
        });
      });
    });
    k.from([0.004 * big, -0.04 * big, 0.045 * big], [-0.75, 0, -0.35], () => {
      k.rod(on, metal, 0.013 * big, 0.013 * big, 0.026 * big, [0, 0, 0], [0, 0, QUARTER], 8);
      k.block(on, dark, [0.02 * big, 0.036 * big, 0.018 * big], [0, -0.018 * big, 0], { plain: true });
      k.from([0, -0.036 * big, 0], [0.45, 0, 0], () => k.block(on, trim, [0.018 * big, (0.03 + claw * 0.6) * big, 0.016 * big], [0, -(0.015 + claw * 0.3) * big, 0], { plain: true }));
    });
  });
}

/** Ammunition on a belt through the points, each round across it. */
export function belt(k: Plates, on: Fixed, { metal, dark }: Tin, points: readonly P[], r: number): void {
  for (let i = 0; i < points.length - 1; i++) {
    const [a, b] = [points[i]!, points[i + 1]!];
    const n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) / (r * 2.3)));
    for (let j = 0; j < n; j++) {
      const at = [0, 1, 2].map((axis) => a[axis]! + ((b[axis]! - a[axis]!) * j) / n) as unknown as P;
      k.rod(on, metal, r, r, r * 6, at, [QUARTER, 0, 0], 8);
      k.rod(on, dark, r * 1.15, r * 1.15, r * 1.6, at, [QUARTER, 0, 0], 8);
    }
  }
}

/** The cut of a player's armour plates, one wide and one long, hanging from 0. */
export const CUTS = {
  wedge: [[-0.5, 0], [-0.44, -0.62], [-0.14, -1], [0.28, -0.84], [0.5, -0.3], [0.36, 0.08], [-0.12, 0.14]],
  blade: [[-0.34, 0], [-0.48, -0.42], [0.12, -1], [0.44, -0.36], [0.3, 0.1]],
  hook: [[-0.42, 0.06], [-0.5, -0.36], [-0.14, -0.58], [0.34, -1], [0.28, -0.46], [0.5, 0.02]],
  scale: [[-0.5, 0.05], [-0.5, -0.58], [-0.2, -1], [0.2, -1], [0.5, -0.58], [0.5, 0.05]],
  lame: [[-0.5, 0], [-0.52, -0.55], [0, -1], [0.52, -0.55], [0.5, 0], [0.24, 0.13], [-0.24, 0.13]],
  torn: [[-0.45, 0.05], [-0.5, -0.6], [-0.27, -0.48], [-0.1, -1], [0.08, -0.6], [0.34, -0.86], [0.5, -0.2], [0.38, 0.1]],
} as const satisfies Record<string, Outline>;
export type Cut = keyof typeof CUTS;
const cutTo = (cut: Cut, wide: number, long: number, flip = false): Outline => {
  const out = CUTS[cut].map(([x, y]): [number, number] => [(flip ? -x : x) * wide, y * long]);
  return flip ? out.reverse() : out;
};

export interface Shell {
  cut: Cut;
  /** One for each row, from the top. */
  paints: readonly Paint[];
  /** The middle of its upper edge, and how far the plates are from there to the side and to the front. */
  at: P; out: readonly [number, number];
  /** How long all of it is, in how many rows, each of how many plates. */
  long: number; rows: number; count: number;
  /** How far the lower ends stand off. */
  flare: number;
  /** The part of the way round that is covered, to each side of `facing` (0 is the front, a quarter turn the outside). */
  reach?: number; facing?: number;
  /** How much narrower it is at the bottom. */
  taper?: number;
}
/** Rows of plates round a limb, each row over the next one and set between its plates. */
export function shell(k: Plates, on: Fixed, { cut, paints, at, out, long, rows, count, flare, reach = Math.PI, facing = 0, taper = 1 }: Shell): void {
  const row = long / (rows * 0.72 + 0.28);
  for (let j = 0; j < rows; j++) for (let i = 0; i < count; i++) {
    const shift = j % 2 ? 0.28 : -0.28;
    const a = facing + (((i + 0.5 + shift) / count) * 2 - 1) * reach;
    const slim = 1 + (taper - 1) * (rows > 1 ? j / (rows - 1) : 0);
    const wide = ((reach * (out[0] + out[1])) / count) * 1.28 * slim;
    // Upper rows lie over lower ones.
    const off = slim + (rows - 1 - j) * 0.05;
    k.from([at[0] + Math.sin(a) * out[0] * off, at[1] - j * row * 0.72, at[2] + Math.cos(a) * out[1] * off], [0, a, 0], () =>
      k.slab(on, paints[j % paints.length]!, cutTo(cut, wide, row * (i % 2 ? 1.12 : 0.94), (i + j) % 2 === 1), 0.014, [0, 0, 0], [-flare * (i % 2 ? 1.35 : 0.8), 0, (i % 2 ? 1 : -1) * 0.1]));
  }
}

/** One plate after another, each moved and turned on from the last: a fan, a crest, a row of fins. */
export function fan(k: Plates, on: Fixed, { cut, paints, at, turn, wide, long, count, move, twist, shrink = 0.9 }: { cut: Cut; paints: readonly Paint[]; at: P; turn: P; wide: number; long: number; count: number; move: P; twist: P; shrink?: number }): void {
  for (let i = 0; i < count; i++) {
    const size = shrink ** i;
    k.slab(on, paints[i % paints.length]!, cutTo(cut, wide * size, long * size), 0.016, [at[0] + move[0] * i, at[1] + move[1] * i, at[2] + move[2] * i], [turn[0] + twist[0] * i, turn[1] + twist[1] * i, turn[2] + twist[2] * i]);
  }
}

/** The armour over a whole player, cut its own way: round each limb, over the shoulders, across the chest, round the neck and hips. */
export function armour(k: Plates, b: Build, c: Tin, cut: Cut, heavy: number, sharp: number): void {
  const { main, second, trim, metal } = c;
  const [sx, sy] = b.shoulder;
  const [hx, hy] = b.hip;
  const r = 0.062 * heavy;
  // Arms: open on the inner side, where the pistons are.
  shell(k, 'shoulder', { cut, paints: [second, metal], at: [sx, sy - 0.07, 0], out: [r * 0.95, r], long: sy - b.elbow - 0.09, rows: 2, count: 4, flare: 0.16 * sharp, reach: 2.3, facing: 1.1 });
  shell(k, 'elbow', { cut, paints: [main, main, second], at: [sx, b.elbow - 0.035, 0], out: [r * 1.05, r * 1.15], long: b.elbow - b.hand - 0.02, rows: 3, count: 4, flare: 0.2 * sharp, reach: 2.2, facing: 1.3, taper: 0.82 });
  // Shoulders: a stack that climbs from the arm up and out.
  fan(k, 'shoulder', { cut, paints: [main, second, main, second], at: [sx + 0.05 * heavy, sy + 0.1, 0.012], turn: [-0.05, 1.25, 0.1], wide: 0.25 * heavy, long: 0.2 * heavy, count: 4, move: [0.017, -0.018, 0], twist: [-0.17 * sharp, 0, 0.1], shrink: 0.88 });
  for (const z of [1, -1]) fan(k, 'shoulder', { cut, paints: [main, second, metal], at: [sx + 0.03, sy + 0.095, z * 0.06 * heavy], turn: [z > 0 ? -0.35 : 0.35, z > 0 ? 0.45 : -0.45, z * 0.2], wide: 0.16 * heavy, long: 0.17 * heavy, count: 3, move: [0.012, -0.022, z * 0.014], twist: [z * -0.12 * sharp, z * 0.12, 0.1] });
  fan(k, 'shoulder', { cut: 'blade', paints: [metal, trim], at: [sx + 0.04, sy + 0.08, -0.05], turn: [0, -QUARTER, Math.PI - 0.5], wide: 0.05, long: 0.085 * sharp + 0.03, count: 3, move: [0.026, -0.012, 0.03], twist: [0, 0.1, -0.16], shrink: 0.9 });
  // Legs: nothing underneath, to sit on.
  shell(k, 'hip', { cut, paints: [main, second, metal], at: [hx, hy - 0.035, 0], out: [r * 1.15, r * 1.25], long: hy - b.knee - 0.06, rows: 3, count: 5, flare: 0.15 * sharp, reach: 1.75, facing: 0.5, taper: 0.85 });
  shell(k, 'knee', { cut, paints: [second, main, main], at: [hx, b.knee - 0.05, 0], out: [r * 1.0, r * 1.15], long: b.knee - b.foot - 0.05, rows: 3, count: 5, flare: 0.13 * sharp, reach: 2.7, taper: 1.18 });
  // Knees: a guard of three with a point that stands up.
  fan(k, 'knee', { cut, paints: [trim, main, metal], at: [hx, b.knee + 0.06, 0.07 * heavy], turn: [-0.08, 0, 0], wide: 0.1 * heavy, long: 0.13, count: 3, move: [0, 0.006, 0.013], twist: [-0.12, 0, 0], shrink: 0.76 });
  k.slab('knee', metal, [[-0.016, 0], [0.016, 0], [0.004, 0.085 * sharp + 0.02], [-0.004, 0.085 * sharp + 0.02]], 0.014, [hx, b.knee + 0.04, 0.085 * heavy], [0.3, 0, 0]);
  fan(k, 'foot', { cut, paints: [main, second, main], at: [hx, b.foot + 0.03, 0.035], turn: [-0.95, 0, 0], wide: 0.13 * heavy, long: 0.13, count: 3, move: [0, -0.022, 0.032], twist: [-0.1, 0, 0], shrink: 0.92 });
  // Chest: plates that fan from the breastbone to the shoulders.
  for (const [y, long, z] of [[b.chest + 0.27, 0.25, 0.125], [b.chest + 0.14, 0.17, 0.11]] as const) {
    fan(k, { both: 'chest' }, { cut, paints: [main, second, main, second], at: [0.045 * heavy, y, z * (0.75 + heavy * 0.35)], turn: [-0.12, 0.2, 0.42], wide: 0.13 * heavy, long, count: 4, move: [0.042 * heavy, 0.011, -0.013], twist: [0.02, 0.17, 0.17 * sharp], shrink: 0.93 });
  }
  // Collar: points that stand up round the neck, lower in front.
  for (let i = 0; i < 4; i++) {
    const a = 0.75 + i * 0.62;
    k.from([Math.sin(a) * 0.13 * heavy, b.chest + 0.25, Math.cos(a) * 0.105 * heavy - 0.01], [0, a, 0], () =>
      k.slab({ both: 'chest' }, i % 2 ? main : second, cutTo(cut, 0.085 * heavy, 0.1 + i * 0.022), 0.013, [0, 0, 0], [Math.PI + 0.35, 0, (i % 2 ? 1 : -1) * 0.14]));
  }
  // Back: two rows of fins beside the spine, and ribs round the sides.
  for (const [x, out] of [[0.035, 0.25], [0.1, 0.7]] as const) fan(k, { both: 'chest' }, { cut: 'blade', paints: [main, second, main, metal], at: [x * heavy, b.chest + 0.25, -0.1 * heavy], turn: [0.55, Math.PI + out, 0], wide: 0.07, long: 0.14, count: 4, move: [0.004, -0.062, 0.006], twist: [0.06, 0, 0.05], shrink: 0.94 });
  fan(k, { both: 'chest' }, { cut, paints: [second, main, metal], at: [0.16 * heavy, b.chest + 0.16, 0.02], turn: [-0.2, QUARTER, 0.25], wide: 0.15, long: 0.11, count: 3, move: [-0.02, -0.05, 0], twist: [0, -0.1, 0.05], shrink: 0.86 });
  // Hips: a short skirt in front and at the sides.
  shell(k, 'hips', { cut, paints: [second, main], at: [0, b.waist - 0.02, 0], out: [0.125 * heavy, 0.1 * heavy], long: 0.17, rows: 2, count: 6, flare: 0.3 * sharp, reach: 1.9 });
}
