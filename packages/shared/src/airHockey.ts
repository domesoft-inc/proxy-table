// Air hockey: a puck and two mallets on a table that stands upright, seat 0 at the bottom and seat 1
// at the top. Pure: the server runs it between friends, the screen against the computer.
import type { Level } from './battleship.js';

export const RINK = { width: 400, height: 700, goal: 170, puck: 17, mallet: 30, to: 7 } as const;
const STEP = 1 / 240;
const FASTEST = 1500;
/** How fast a player's mallet can follow their pointer. */
export const HAND_SPEED = 2600;
const SERVE_WAIT = 0.9;

export interface Body { x: number; y: number; vx: number; vy: number }
export interface Rink {
  puck: Body;
  mallets: [Body, Body];
  score: [number, number];
  /** Seconds before the puck is live again. */
  wait: number;
}
export type Point = { x: number; y: number };

const rest = (x: number, y: number): Body => ({ x, y, vx: 0, vy: 0 });

export const newRink = (): Rink => ({
  puck: rest(RINK.width / 2, RINK.height / 2),
  mallets: [rest(RINK.width / 2, RINK.height - 80), rest(RINK.width / 2, 80)],
  score: [0, 0],
  wait: SERVE_WAIT,
});

/** Who has won, if anyone yet. */
export const rinkWinner = (r: Rink): 0 | 1 | null => (r.score[0] >= RINK.to ? 0 : r.score[1] >= RINK.to ? 1 : null);

const clamp = (v: number, low: number, high: number): number => Math.max(low, Math.min(high, v));

/** Where a mallet of `seat` may be: its own half. */
export const reach = (seat: 0 | 1, p: Point): Point => ({
  x: clamp(p.x, RINK.mallet, RINK.width - RINK.mallet),
  y: seat === 0 ? clamp(p.y, RINK.height / 2 + RINK.mallet, RINK.height - RINK.mallet) : clamp(p.y, RINK.mallet, RINK.height / 2 - RINK.mallet),
});

function moveMallet(m: Body, to: Point, fastest: number): void {
  const dx = to.x - m.x;
  const dy = to.y - m.y;
  const far = Math.hypot(dx, dy);
  const go = Math.min(far, fastest * STEP);
  const nx = far ? (dx / far) * go : 0;
  const ny = far ? (dy / far) * go : 0;
  m.x += nx;
  m.y += ny;
  m.vx = nx / STEP;
  m.vy = ny / STEP;
}

function tick(r: Rink, targets: readonly [Point, Point], speeds: readonly [number, number]): void {
  for (const seat of [0, 1] as const) moveMallet(r.mallets[seat], reach(seat, targets[seat]), speeds[seat]);
  if (r.wait > 0) {
    r.wait -= STEP;
    return;
  }
  const p = r.puck;
  p.x += p.vx * STEP;
  p.y += p.vy * STEP;
  p.vx *= 1 - 0.25 * STEP;
  p.vy *= 1 - 0.25 * STEP;
  for (const m of r.mallets) {
    const dx = p.x - m.x;
    const dy = p.y - m.y;
    const near = RINK.puck + RINK.mallet;
    const d = Math.hypot(dx, dy);
    if (d >= near) continue;
    const nx = d ? dx / d : 0;
    const ny = d ? dy / d : 1;
    p.x = m.x + nx * near;
    p.y = m.y + ny * near;
    const into = (p.vx - m.vx) * nx + (p.vy - m.vy) * ny;
    if (into < 0) {
      p.vx -= 1.9 * into * nx;
      p.vy -= 1.9 * into * ny;
    }
  }
  const speed = Math.hypot(p.vx, p.vy);
  if (speed > FASTEST) {
    p.vx *= FASTEST / speed;
    p.vy *= FASTEST / speed;
  }
  if (p.x < RINK.puck || p.x > RINK.width - RINK.puck) {
    p.x = clamp(p.x, RINK.puck, RINK.width - RINK.puck);
    p.vx = -p.vx * 0.92;
  }
  const inGoal = Math.abs(p.x - RINK.width / 2) < RINK.goal / 2 - RINK.puck / 2;
  if (!inGoal && (p.y < RINK.puck || p.y > RINK.height - RINK.puck)) {
    p.y = clamp(p.y, RINK.puck, RINK.height - RINK.puck);
    p.vy = -p.vy * 0.92;
  } else if (p.y < -RINK.puck || p.y > RINK.height + RINK.puck) {
    // Into the top goal is a point for the bottom seat, and the other way about. Whoever let it in serves.
    const scorer = p.y < 0 ? 0 : 1;
    r.score[scorer] += 1;
    r.puck = rest(RINK.width / 2, RINK.height / 2 + (scorer === 0 ? -90 : 90));
    r.wait = SERVE_WAIT;
  }
}

/** Plays `seconds` of the game, each mallet making for its target. */
export function runRink(r: Rink, seconds: number, targets: readonly [Point, Point], speeds: readonly [number, number] = [HAND_SPEED, HAND_SPEED]): void {
  for (let t = 0; t < seconds - STEP / 2 && rinkWinner(r) === null; t += STEP) tick(r, targets, speeds);
}

/** How fast the computer's mallet is, and how well it aims (units it may be off by). */
export const BOTS: Record<Level, { speed: number; off: number }> = {
  easy: { speed: 260, off: 60 },
  medium: { speed: 520, off: 24 },
  hard: { speed: 1000, off: 4 },
};

/** Where the computer, at the top, wants its mallet. */
export function botAim(r: Rink, level: Level, time: number): Point {
  const { off } = BOTS[level];
  const { puck, mallets } = r;
  const wobble = Math.sin(time * 2.3) * off;
  if (puck.y < RINK.height / 2 && Math.hypot(puck.vx, puck.vy) < 700) {
    // Behind the puck first, then through it, so that it is never knocked into its own goal.
    const behind = mallets[1].y < puck.y - 20;
    if (behind) return { x: puck.x + wobble, y: puck.y + 60 };
    const side = puck.x < RINK.width / 2 ? 55 : -55;
    return { x: puck.x + side, y: puck.y - 70 };
  }
  const x = RINK.width / 2 + (puck.x - RINK.width / 2) * (level === 'easy' ? 0.4 : 0.7);
  return { x: x + wobble, y: 70 };
}
