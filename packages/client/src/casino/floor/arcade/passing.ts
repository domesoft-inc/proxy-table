// The rules of Hail Mary Heat, without a picture: twenty footballs in four quarters, rings that pay less
// when you keep to one of them, and defenders who get in the way. Pure; the machine is in throws.ts.
import type { Round } from './cabin.js';

export const BALLS = 20;
const QUARTER = BALLS / 4;
/** Seconds before the next ball is in your hand. */
export const SNAP_S = 0.85;
export const AIR_S = 0.62;
const CLOCK_S = 50;
/** A ring pays double only while it is lit as the ball arrives: for so long, and then none for so long. */
export const LIT_S = 1.5;
const DARK_S = 1.5;
export const PLANE = -1.35;
/** Where the defenders run, between you and the rings. */
export const LINE = -0.35;
export const G = 9.8 * 0.45;
const HAND = [0.12, 1.25, 1.35] as const;
export const RINGS = [{ x: -0.62, y: 1.55, r: 0.25, pay: 10 }, { x: 0.62, y: 1.62, r: 0.23, pay: 10 }, { x: 0, y: 2.1, r: 0.2, pay: 20 }, { x: 0, y: 2.74, r: 0.165, pay: 40 }] as const;
/** Every ring hit once since the last one. */
export const TOUCHDOWN = 75;
/** What a ring pays when it is hit again and again: they see it coming. */
export const COVERED = [1, 0.5, 0.2, 0] as const;
const BODY = { half: 0.15, high: 1.95 };

export interface Passing extends Round {
  /** x, y, z, dx, dy, dz, age, 1 past the line, 2 past the rings */
  balls: number[][];
  stock: number;
  /** Until the next throw. */
  snap: number;
  aim: number[];
  time: number;
  /** The ring that pays double now, or -1, and the seconds until that changes. */
  hot: number;
  glow: number;
  /** The ring hit last, and how often in a row. */
  last: number;
  same: number;
  /** For each ring whether it was hit since the last touchdown. */
  drive: number[];
  lit: number[];
  /** For each defender how lately they caught one. */
  caught: number[];
  /** Counts up with every touchdown. */
  downs: number;
}
export const kickoff = (random: () => number = Math.random): Passing => ({
  score: 0, left: CLOCK_S, over: false, say: '1st quarter: 20 balls', balls: [], stock: BALLS, snap: 0, aim: [0, 2], time: 0,
  hot: -1, glow: 1.5 + random(), last: -1, same: 0, drive: [0, 0, 0, 0], lit: [0, 0, 0, 0], caught: [0, 0], downs: 0,
});
/** 0 to 3. */
export const quarter = (s: Pick<Passing, 'stock'>): number => Math.min(3, Math.floor((BALLS - s.stock) / QUARTER));
/** Where a ring is: the later, the more of them move, and the farther. */
export function ringAt(i: number, time: number, q: number): { x: number; y: number } {
  const ring = RINGS[i]!;
  const pace = 1 + q * 0.16;
  if (i === 3) return { x: Math.sin(time * 1.2 * pace) * 0.68, y: ring.y };
  if (i === 2) return { x: Math.sin(time * 0.9 * pace + 1) * (0.35 + q * 0.09), y: ring.y };
  const far = q * 0.06;
  return { x: ring.x - Math.sign(ring.x) * far * (1 + Math.sin(time * 1.1 * pace + i)), y: ring.y + Math.sin(time * 1.5 * pace + i * 2) * far };
}
/** Where the defenders are: none at first, one in the second quarter, then two. */
export function defenders(time: number, q: number): number[] {
  const pace = 0.9 + q * 0.2;
  return [Math.sin(time * pace) * 0.72, -Math.sin(time * pace * 1.17 + 0.8) * 0.72].slice(0, [0, 1, 2, 2][q]);
}
export type Heard = 'throw' | 'hit' | 'double' | 'miss' | 'caught' | 'touchdown' | 'whistle';

/** Throws at `aim`; false when no ball is in hand. */
export function pass(s: Passing): boolean {
  if (s.left <= 0 || s.snap > 0 || s.stock <= 0) return false;
  const [x, y, z] = HAND;
  s.balls.push([x, y, z, (s.aim[0]! - x) / AIR_S, (s.aim[1]! - y + 0.5 * G * AIR_S * AIR_S) / AIR_S, (PLANE - z) / AIR_S, 0, 0]);
  s.stock -= 1;
  s.snap = SNAP_S;
  return true;
}
export function play(s: Passing, dt: number, random: () => number = Math.random): Heard[] {
  const heard: Heard[] = [];
  s.time += dt;
  s.snap = Math.max(0, s.snap - dt);
  s.glow -= dt;
  if (s.glow <= 0) {
    // Lit for a moment, then dark for longer, and only a ring this drive already has: it is the double
    // or the touchdown, never both with one ball.
    const free = [0, 1, 2, 3].filter((i) => i !== s.last && s.drive[i]);
    s.hot = s.hot < 0 && free.length ? free[Math.floor(random() * free.length)]! : -1;
    s.glow = s.hot < 0 ? DARK_S + random() * 0.8 : LIT_S;
  }
  s.lit = s.lit.map((v) => Math.max(0, v - dt * 2));
  s.caught = s.caught.map((v) => Math.max(0, v - dt * 1.4));
  const q = quarter(s);
  for (const b of s.balls) {
    const was = b[2]!;
    b[4]! -= G * dt;
    b[0]! += b[3]! * dt;
    b[1]! += b[4]! * dt;
    b[2]! += b[5]! * dt;
    b[6]! += dt;
    if (was > LINE && b[2]! <= LINE && !b[7]) {
      const who = defenders(s.time, q).findIndex((x) => Math.abs(b[0]! - x) < BODY.half && b[1]! < BODY.high);
      b[7] = 1;
      if (who >= 0) {
        b[7] = 2;
        b[3] = b[0]! * 0.4;
        b[4] = 0.6;
        b[5] = 0.5;
        s.caught[who] = 1;
        s.same = 0;
        s.last = -1;
        s.say = 'Knocked down!';
        heard.push('caught');
      }
    }
    if (was > PLANE && b[2]! <= PLANE && b[7] !== 2) {
      b[7] = 2;
      const at = RINGS.findIndex((r, i) => {
        const ring = ringAt(i, s.time, q);
        return Math.hypot(b[0]! - ring.x, b[1]! - ring.y) < r.r - 0.035;
      });
      if (at < 0) {
        s.say = 'Wide!';
        heard.push('miss');
        continue;
      }
      s.same = at === s.last ? s.same + 1 : 0;
      s.last = at;
      const twice = s.hot === at;
      const worth = Math.round(RINGS[at]!.pay * (twice ? 2 : 1) * (COVERED[s.same] ?? 0));
      s.score += worth;
      s.lit[at] = 1;
      s.drive[at] = 1;
      s.say = s.same ? `Same ring again: ${worth ? `only +${worth}` : 'nothing'}` : `${twice ? 'Double! ' : ''}+${worth}`;
      heard.push(twice && !s.same ? 'double' : 'hit');
      if (s.drive.every(Boolean)) {
        s.drive = [0, 0, 0, 0];
        s.downs += 1;
        s.score += TOUCHDOWN;
        s.say = `TOUCHDOWN! +${worth + TOUCHDOWN}`;
        heard.push('touchdown');
      }
    }
    if (b[2]! < -1.6) { b[2] = -1.6; b[5] = 0.7; b[3]! *= 0.3; b[4]! *= 0.2; }
    if (b[1]! < 0.82) { b[1] = 0.82; b[4]! *= -0.3; b[3]! *= 0.8; }
  }
  s.balls = s.balls.filter((b) => b[6]! < 1.7);
  if ((!s.stock || s.left <= 0) && !s.balls.length) s.over = true;
  return heard;
}
