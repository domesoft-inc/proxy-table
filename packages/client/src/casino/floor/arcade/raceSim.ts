// The arcade's races, without their pictures: eight drivers round a closed track, moved in the track's
// own measures: how far along it, and how far left or right of its middle.
import type { Round } from './cabin.js';
import { clamp } from './shapes.js';

export interface Course {
  /** The middle of the road, a point every STEP metres or so: x, height, z. */
  at: readonly (readonly [number, number, number])[];
  /** Unit vectors to the right of the way, flat: x and z. */
  right: readonly (readonly [number, number])[];
  /** How sharply it bends there: above 0 to the right. */
  bend: readonly number[];
  length: number;
  step: number;
  half: number;
}

/** A smooth closed course through `points` (x, z, height). */
export function course(points: readonly (readonly [number, number, number])[], half: number): Course {
  const n = points.length;
  const fine: [number, number, number][] = [];
  const spline = (a: number, b: number, c: number, d: number, t: number): number => 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);
  for (let i = 0; i < n; i++) for (let k = 0; k < 60; k++) {
    const p = [-1, 0, 1, 2].map((o) => points[(i + o + n) % n]!);
    const on = (axis: 0 | 1 | 2): number => spline(p[0]![axis], p[1]![axis], p[2]![axis], p[3]![axis], k / 60);
    fine.push([on(0), on(2), on(1)]);
  }
  const far = (a: readonly number[], b: readonly number[]): number => Math.hypot(b[0]! - a[0]!, b[2]! - a[2]!);
  const sums = [0];
  for (let i = 0; i < fine.length; i++) sums.push(sums[i]! + far(fine[i]!, fine[(i + 1) % fine.length]!));
  const length = sums.at(-1)!;
  const count = Math.round(length / 2);
  const step = length / count;
  const at: [number, number, number][] = [];
  let k = 0;
  for (let i = 0; i < count; i++) {
    while (sums[k + 1]! < i * step) k++;
    const part = (i * step - sums[k]!) / (sums[k + 1]! - sums[k]!);
    const a = fine[k]!;
    const b = fine[(k + 1) % fine.length]!;
    at.push([a[0] + (b[0] - a[0]) * part, a[1] + (b[1] - a[1]) * part, a[2] + (b[2] - a[2]) * part]);
  }
  const way = at.map((_, i) => {
    const a = at[(i - 1 + count) % count]!;
    const b = at[(i + 1) % count]!;
    const long = far(a, b) || 1;
    return [(b[0] - a[0]) / long, (b[2] - a[2]) / long] as const;
  });
  return {
    at, length, step, half,
    right: way.map(([x, z]) => [-z, x] as const),
    bend: way.map((_, i) => {
      const a = way[(i - 2 + count) % count]!;
      const b = way[(i + 2) % count]!;
      return (a[0] * b[1] - a[1] * b[0]) / (4 * step);
    }),
  };
}
const wrap = (v: number, by: number): number => ((v % by) + by) % by;
/** The place `s` metres along and `d` to the right, with the way ahead there. */
export function placeOn(c: Course, s: number, d: number): { x: number; y: number; z: number; ax: number; az: number; slope: number } {
  const f = wrap(s, c.length) / c.step;
  const i = Math.floor(f) % c.at.length;
  const k = (i + 1) % c.at.length;
  const t = f - Math.floor(f);
  const mix = (a: number, b: number): number => a + (b - a) * t;
  const rx = mix(c.right[i]![0], c.right[k]![0]);
  const rz = mix(c.right[i]![1], c.right[k]![1]);
  return { x: mix(c.at[i]![0], c.at[k]![0]) + rx * d, y: mix(c.at[i]![1], c.at[k]![1]), z: mix(c.at[i]![2], c.at[k]![2]) + rz * d, ax: rz, az: -rx, slope: (c.at[k]![1] - c.at[i]![1]) / c.step };
}
export const bendAt = (c: Course, s: number): number => c.bend[Math.floor(wrap(s, c.length) / c.step) % c.bend.length]!;

export const RACERS = 8;
export const LAPS = 3;
export const COUNTDOWN_S = 3.2;
const MOST_S = 170;
/** What a box may hold. */
export const ITEMS = ['', 'Hot sauce', 'Grease puddle', 'Meatball', 'Cheese shield'] as const;

export interface Rules {
  course: Course;
  /** Metres a second. */
  top: number;
  /** Boxes with something in them, instead of a tank of nitro. */
  boxes: boolean;
}

export type Kind = 'cars' | 'bikes' | 'karts';
export const RULES: Record<Kind, Rules> = {
  cars: { top: 47, boxes: false, course: course([[0, 120, 0], [0, 10, 0], [10, -110, 3], [80, -170, 7], [160, -130, 4], [150, -40, 0], [90, 0, 0], [110, 80, 0], [190, 110, 2], [200, 190, 6], [110, 225, 4], [30, 200, 0]], 7) },
  bikes: { top: 43, boxes: false, course: course([[0, 100, 4], [0, 0, 10], [-40, -90, 18], [20, -170, 12], [110, -150, 4], [120, -70, 0], [70, -20, 6], [90, 50, 14], [170, 70, 18], [190, 160, 8], [100, 200, 2], [20, 180, 0]], 6.2) },
  karts: { top: 29, boxes: true, course: course([[0, 70, 0], [0, 0, 0], [-30, -60, 3], [10, -110, 6], [70, -90, 3], [60, -35, 0], [100, 0, 0], [110, 70, 4], [55, 60, 1], [45, 110, 0], [12, 118, 0]], 6.4) },
};

export interface Race extends Round {
  /** Along, across, speed, turn, boost, spinning, shield: seconds the last three. You are the first. */
  cars: number[][];
  time: number;
  place: number;
  /** Nitro, 0 to 1. */
  fuel: number;
  /** What you hold: a number of ITEMS. */
  item: number;
  /** along, across, what: 0 a puddle, 1 a meatball on its way; whose */
  things: number[][];
  /** When you last went through a row of boxes. */
  took: number;
}

const S = 0, D = 1, V = 2, TURN = 3, BOOST = 4, SPIN = 5, SHIELD = 6;
export const startRace = (): Race => ({
  score: 0, left: -1, over: false, say: 'Ready…',
  // You start at the back.
  cars: Array.from({ length: RACERS }, (_, i) => [-6 - (i ? i - 1 : RACERS - 1) * 6, i % 2 ? -2 : 2, 0, 0, 0, 0, 0]),
  time: 0, place: RACERS, fuel: 0.4, item: 0, things: [], took: -9,
});
/** Where the boost pads and the rows of boxes lie, as parts of a lap; the pads' sides too. */
export const PADS = [[0.17, -0.45], [0.46, 0.45], [0.8, 0]] as const;
export const ROWS = [0.1, 0.36, 0.62, 0.87] as const;
export const BOX_AT = [-0.66, -0.22, 0.22, 0.66] as const;

export const ordinal = (n: number): string => `${n}${['th', 'st', 'nd', 'rd'][n] ?? 'th'}`;
export interface Drive { steer: number; brake: boolean; use: boolean; burn: boolean }
export interface Heard { bump?: boolean; boost?: boolean; box?: boolean; hit?: boolean; go?: boolean; beep?: boolean }

export function drive({ course: c, top, boxes }: Rules, s: Race, dt: number, hand: Drive, random: () => number = Math.random): Heard {
  const heard: Heard = {};
  const before = s.time;
  s.time += dt;
  if (s.time < COUNTDOWN_S) {
    if (Math.floor(before) !== Math.floor(s.time)) heard.beep = true;
    return heard;
  }
  if (before < COUNTDOWN_S) {
    heard.go = true;
    s.say = 'Go!';
  }
  const me = s.cars[0]!;
  const half = c.half;
  s.cars.forEach((car, i) => {
    for (const k of [BOOST, SPIN, SHIELD]) car[k] = Math.max(0, car[k]! - dt);
    const bend = bendAt(c, car[S]!);
    const off = Math.abs(car[D]!) > half;
    let most = top * (car[BOOST]! > 0 ? 1.23 : 1) * (off ? 0.55 : 1) * (car[SPIN]! > 0 ? 0.25 : 1);
    if (i) {
      // The rivals: each with a pace of their own, and none ever quite out of reach.
      const lead = car[S]! - me[S]!;
      most *= 1.084 - i * 0.016 - Math.min(0.12, Math.abs(bend) * 2.4) + clamp(-lead / 250, -0.06, 0.2);
      const lane = Math.sin(car[S]! * 0.011 + i * 2.1) * half * 0.62 + clamp(bend * 60, -1, 1) * half * 0.25;
      car[TURN] = clamp((lane - car[D]!) * 0.12, -0.5, 0.5);
      car[D]! += car[TURN]! * car[V]! * 0.22 * dt;
    } else {
      if (hand.brake) most *= 0.5;
      car[TURN]! += ((car[SPIN]! > 0 ? 0 : hand.steer) - car[TURN]!) * (1 - Math.exp(-dt * 8));
      // The bend carries you outwards, the faster the more.
      car[D]! += (car[TURN]! * Math.min(car[V]!, top) * 0.31 - bend * car[V]! ** 2 * 0.24) * dt;
    }
    car[V]! += (most - car[V]!) * (1 - Math.exp(-dt * (car[V]! < most ? (car[BOOST]! > 0 ? 1.8 : 0.75) : 1.9)));
    const wall = half + 2.6;
    if (Math.abs(car[D]!) > wall) {
      car[D] = Math.sign(car[D]!) * wall;
      if (!i && car[V]! > top * 0.4) {
        car[V]! *= 1 - 0.9 * dt;
        heard.bump = true;
      }
    }
    const was = car[S]!;
    car[S]! += car[V]! * dt;
    const crossed = (part: number): boolean => {
      const at = part * c.length;
      return Math.floor((was - at) / c.length) !== Math.floor((car[S]! - at) / c.length);
    };
    for (const [part, side] of PADS) if (crossed(part) && Math.abs(car[D]! - side * half) < 2) {
      car[BOOST] = Math.max(car[BOOST]!, 1.1);
      if (!i) heard.boost = true;
    }
    if (!boxes) return;
    if (ROWS.some(crossed)) {
      if (i) {
        if (random() < 0.1 && s.things.length < 12) s.things.push([car[S]! - 4, car[D]!, 0, i]);
        else if (random() < 0.16) car[BOOST] = 1.4;
      } else if (BOX_AT.some((b) => Math.abs(b * half - car[D]!) < 1.5)) {
        s.took = s.time;
        heard.box = true;
        // The further back, the better what is in it.
        if (!s.item) s.item = random() < 0.2 + s.place * 0.05 ? 1 : random() < 0.45 ? 3 : random() < 0.5 ? 2 : 4;
        s.say = ITEMS[s.item]!;
      }
    }
  });
  // Nose to tail and side by side.
  for (let i = 0; i < RACERS; i++) for (let k = i + 1; k < RACERS; k++) {
    const a = s.cars[i]!;
    const b = s.cars[k]!;
    const ds = b[S]! - a[S]!;
    const dd = b[D]! - a[D]!;
    if (Math.abs(ds) > 3.4 || Math.abs(dd) > 1.9) continue;
    const push = ((1.9 - Math.abs(dd)) / 2) * Math.min(1, dt * 12) * (dd < 0 ? -1 : 1);
    a[D]! -= push;
    b[D]! += push;
    if (Math.abs(dd) < 1.3) {
      const [behind, ahead] = ds > 0 ? [a, b] : [b, a];
      if (behind[V]! > ahead[V]!) {
        behind[V] = ahead[V]! * 0.94;
        ahead[V]! += 1.2;
        if (!i) heard.bump = true;
      }
    }
  }
  const spin = (car: number[], seconds: number): boolean => {
    if (car[SHIELD]! > 0 || car[SPIN]! > 0) return false;
    car[SPIN] = seconds;
    return true;
  };
  s.things = s.things.filter((t) => {
    if (t[2]) {
      // A meatball rolls on to whoever was next ahead.
      const to = s.cars[t[3]!];
      if (!to) return false;
      t[0]! += (top * 1.75) * dt;
      t[1]! += (to[D]! - t[1]!) * Math.min(1, dt * 3);
      if (t[0]! < to[S]! - 1) return true;
      if (spin(to, 1.3)) heard.hit = true;
      return false;
    }
    const hit = s.cars.findIndex((car, i) => i !== t[3] && Math.abs(car[S]! - t[0]!) < 2.2 && Math.abs(car[D]! - t[1]!) < 1.6);
    if (hit < 0) return t[0]! > Math.min(...s.cars.map((car) => car[S]!)) - 20;
    if (spin(s.cars[hit]!, 1) && !hit) {
      heard.hit = true;
      s.say = 'Greased!';
    }
    return false;
  });
  if (boxes && hand.use && s.item) {
    const item = s.item;
    s.item = 0;
    if (item === 1) {
      me[BOOST] = 2;
      heard.boost = true;
    } else if (item === 2) s.things.push([me[S]! - 4, me[D]!, 0, 0]);
    else if (item === 3) {
      const next = s.cars.map((car, i) => ({ i, on: car[S]! - me[S]! })).filter(({ on, i }) => i && on > 0).sort((a, b) => a.on - b.on)[0];
      if (next) s.things.push([me[S]! + 3, me[D]!, 1, next.i]);
      else me[BOOST] = 1.2;
    } else me[SHIELD] = 7;
  }
  if (!boxes) {
    const pulled = s.cars.some((car, i) => i && car[S]! - me[S]! > 3 && car[S]! - me[S]! < 20 && Math.abs(car[D]! - me[D]!) < 1.8);
    if (pulled) s.say = 'Slipstream!';
    s.fuel = clamp(s.fuel + dt * (hand.burn && s.fuel > 0 ? -0.5 : pulled ? 0.17 : 0.03));
    if (hand.burn && s.fuel > 0.02) {
      if (me[BOOST]! <= 0) heard.boost = true;
      me[BOOST] = Math.max(me[BOOST]!, 0.12);
    }
  }
  s.place = 1 + s.cars.filter((car) => car[S]! > me[S]!).length;
  const lap = Math.floor(me[S]! / c.length) + 1;
  if (Math.floor((me[S]! - me[V]! * dt) / c.length) + 1 !== lap && lap > 1) s.say = lap === LAPS ? 'Last lap!' : `Lap ${lap}`;
  if (me[S]! >= LAPS * c.length || s.time > MOST_S) {
    if (me[S]! < LAPS * c.length) s.place = RACERS;
    s.score = (RACERS + 1 - s.place) * 100;
    // The winner gets a point more for each metre between them and the next.
    if (s.place === 1) s.score += Math.floor(me[S]! - Math.max(...s.cars.slice(1).map((car) => car[S]!)));
    s.say = `${ordinal(s.place)} place`;
    s.over = true;
  }
  return heard;
}
