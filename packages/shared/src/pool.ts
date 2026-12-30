// Eight-ball pool: the table's physics and the rules. Pure, and only +, -, *, / and square roots, so
// the server and every screen work out the same shot. The server's answer is the one that counts.

export const TABLE = { width: 200, height: 100 } as const;
export const BALL_R = 2.4;
/** Where the pockets are, and how near a ball's centre has to come to drop. */
export const POCKETS = [
  { x: 0, y: 0, r: 5.6 }, { x: 100, y: -1, r: 4.6 }, { x: 200, y: 0, r: 5.6 },
  { x: 0, y: 100, r: 5.6 }, { x: 100, y: 101, r: 4.6 }, { x: 200, y: 100, r: 5.6 },
] as const;
/** The fastest the cue ball can be struck, in table units a second. */
export const MAX_SPEED = 420;
const STEP = 1 / 240;
/** Speed lost each second to the cloth: a part of the speed, and a flat amount that brings it to rest. */
const DRAG = 0.6;
const ROLL = 9;
const CUSHION = 0.8;
const CLACK = 0.96;
/** How often a place of every ball is kept for showing the shot. */
export const FRAME_S = 1 / 60;
const STEPS_PER_FRAME = 4;

export interface Ball {
  x: number;
  y: number;
  /** In a pocket. */
  down: boolean;
}

export type Group = 'solids' | 'stripes';

export interface PoolState {
  /** By number: 0 is the cue ball, 8 the black, 1 to 7 solids, 9 to 15 stripes. */
  balls: Ball[];
  turn: 0 | 1;
  /** Seat 0's group; null while the table is open. */
  group: Group | null;
  /** The player to shoot may put the cue ball anywhere first. */
  ballInHand: boolean;
  winner: 0 | 1 | null;
  /** What the last shot came to, in words with {p} for the player who took it. */
  said: string;
  shots: number;
}

export interface Shot {
  vx: number;
  vy: number;
  /** Where the cue ball is put first, when it is in hand. */
  x?: number;
  y?: number;
}

export interface Frame {
  /** x and y of each ball in turn; NaN once it is down. */
  at: number[];
  /** A ball struck another, or a ball dropped, since the frame before. */
  clack: boolean;
  drop: boolean;
}

/** Row by row from the tip of the triangle: the black in the middle, a solid and a stripe at the far corners. */
const RACK = [1, 9, 2, 10, 8, 3, 11, 4, 12, 5, 13, 6, 14, 7, 15];

export function rack(first: 0 | 1 = 0): PoolState {
  const balls: Ball[] = Array.from({ length: 16 }, () => ({ x: 50, y: 50, down: false }));
  let i = 0;
  for (let row = 0; row < 5; row++) {
    for (let k = 0; k <= row; k++) {
      balls[RACK[i++]!] = { x: 140 + row * BALL_R * 1.75, y: 50 + (k - row / 2) * BALL_R * 2.02, down: false };
    }
  }
  return { balls, turn: first, group: null, ballInHand: false, winner: null, said: '{p} to break.', shots: 0 };
}

export const groupOf = (ball: number): Group | null => (ball >= 1 && ball <= 7 ? 'solids' : ball >= 9 ? 'stripes' : null);
/** A seat's group, or null while the table is open. */
export const groupFor = (s: PoolState, seat: 0 | 1): Group | null => (s.group === null ? null : seat === 0 ? s.group : s.group === 'solids' ? 'stripes' : 'solids');
const left = (balls: Ball[], group: Group): number => balls.filter((b, i) => !b.down && groupOf(i) === group).length;

/** True where the cue ball may be put: on the cloth and touching no ball. */
export const freeSpot = (balls: Ball[], x: number, y: number): boolean =>
  x >= BALL_R && x <= TABLE.width - BALL_R && y >= BALL_R && y <= TABLE.height - BALL_R &&
  balls.every((b, i) => i === 0 || b.down || (b.x - x) * (b.x - x) + (b.y - y) * (b.y - y) >= 4 * BALL_R * BALL_R);

export interface Rolled {
  balls: Ball[];
  /** The first ball the cue ball touched, or null. */
  first: number | null;
  /** The balls that went down, in order. */
  pocketed: number[];
  frames: Frame[];
}

/** Strikes the cue ball and lets everything come to rest. `frames` are kept only when asked for. */
export function roll(start: Ball[], vx: number, vy: number, keepFrames = false): Rolled {
  const balls = start.map((b) => ({ ...b }));
  const vel = balls.map(() => ({ x: 0, y: 0 }));
  vel[0] = { x: vx, y: vy };
  let first: number | null = null;
  const pocketed: number[] = [];
  const frames: Frame[] = [];
  let clack = false;
  let drop = false;
  const snap = (): void => {
    if (!keepFrames) return;
    frames.push({ at: balls.flatMap((b) => (b.down ? [NaN, NaN] : [b.x, b.y])), clack, drop });
    clack = drop = false;
  };
  snap();
  // Bounded: with the drag above, even the hardest shot is at rest well before this.
  for (let step = 1; step <= 240 * 30; step++) {
    let moving = false;
    for (let i = 0; i < balls.length; i++) {
      const b = balls[i]!;
      const v = vel[i]!;
      if (b.down || (v.x === 0 && v.y === 0)) continue;
      const speed = Math.sqrt(v.x * v.x + v.y * v.y);
      const slower = speed - (speed * DRAG + ROLL) * STEP;
      if (slower <= 0) {
        v.x = v.y = 0;
        continue;
      }
      moving = true;
      v.x *= slower / speed;
      v.y *= slower / speed;
      b.x += v.x * STEP;
      b.y += v.y * STEP;
    }
    for (let i = 0; i < balls.length; i++) {
      const b = balls[i]!;
      if (b.down) continue;
      if (POCKETS.some((p) => (b.x - p.x) * (b.x - p.x) + (b.y - p.y) * (b.y - p.y) < p.r * p.r)) {
        b.down = true;
        vel[i] = { x: 0, y: 0 };
        pocketed.push(i);
        drop = true;
        continue;
      }
      const v = vel[i]!;
      if (b.x < BALL_R) (b.x = BALL_R), (v.x = Math.abs(v.x) * CUSHION);
      if (b.x > TABLE.width - BALL_R) (b.x = TABLE.width - BALL_R), (v.x = -Math.abs(v.x) * CUSHION);
      if (b.y < BALL_R) (b.y = BALL_R), (v.y = Math.abs(v.y) * CUSHION);
      if (b.y > TABLE.height - BALL_R) (b.y = TABLE.height - BALL_R), (v.y = -Math.abs(v.y) * CUSHION);
    }
    for (let i = 0; i < balls.length; i++) {
      for (let j = i + 1; j < balls.length; j++) {
        const a = balls[i]!;
        const b = balls[j]!;
        if (a.down || b.down) continue;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const d2 = dx * dx + dy * dy;
        if (d2 >= 4 * BALL_R * BALL_R || d2 === 0) continue;
        const d = Math.sqrt(d2);
        const nx = dx / d;
        const ny = dy / d;
        const push = (2 * BALL_R - d) / 2;
        a.x -= nx * push;
        a.y -= ny * push;
        b.x += nx * push;
        b.y += ny * push;
        const va = vel[i]!;
        const vb = vel[j]!;
        const closing = (va.x - vb.x) * nx + (va.y - vb.y) * ny;
        if (closing <= 0) continue;
        const hit = (closing * (1 + CLACK)) / 2;
        va.x -= nx * hit;
        va.y -= ny * hit;
        vb.x += nx * hit;
        vb.y += ny * hit;
        moving = true;
        if (closing > 8) clack = true;
        if (i === 0 && first === null) first = j;
      }
    }
    if (step % STEPS_PER_FRAME === 0) snap();
    if (!moving) break;
  }
  snap();
  return { balls, first, pocketed, frames };
}

/** The first free place along the middle line from `x`. */
function spot(balls: Ball[], x: number): { x: number; y: number } {
  for (let dx = 0; dx < TABLE.width; dx += BALL_R) {
    for (const at of [x + dx, x - dx]) if (freeSpot(balls, at, 50)) return { x: at, y: 50 };
  }
  return { x, y: 50 };
}

/** The table after a shot, or null when the shot cannot be made. */
export function shoot(s: PoolState, shot: Shot): PoolState | null {
  const { vx, vy, x, y } = shot;
  if (s.winner !== null || !Number.isFinite(vx) || !Number.isFinite(vy)) return null;
  const speed = Math.sqrt(vx * vx + vy * vy);
  if (speed < 1 || speed > MAX_SPEED + 0.001) return null;
  const balls = s.balls.map((b) => ({ ...b }));
  if (x !== undefined || y !== undefined) {
    if (!s.ballInHand || typeof x !== 'number' || typeof y !== 'number' || !freeSpot(balls, x, y)) return null;
    balls[0] = { x, y, down: false };
  }
  const me = s.turn;
  const other: 0 | 1 = me === 0 ? 1 : 0;
  const mine = groupFor(s, me);
  const rolled = roll(balls, vx, vy);
  const after = rolled.balls;
  const scratched = after[0]!.down;
  const need: Group | 'black' | null = mine === null ? null : left(balls, mine) === 0 ? 'black' : mine;
  const wrong = rolled.first === null ? true : need === 'black' ? rolled.first !== 8 : need === null ? rolled.first === 8 : groupOf(rolled.first) !== need;
  // On the break the rack is one lump: whatever is touched first is fair.
  const foul = scratched || (s.shots === 0 ? rolled.first === null : wrong);
  const next: PoolState = { ...s, balls: after, shots: s.shots + 1, ballInHand: false, said: '' };

  if (scratched) after[0] = { ...spot(after, 50), down: false };
  if (rolled.pocketed.includes(8)) {
    if (s.shots === 0) after[8] = { ...spot(after, 150), down: false };
    else {
      const won = need === 'black' && !foul;
      return { ...next, winner: won ? me : other, said: won ? '{p} sinks the black and wins!' : '{p} sinks the black too soon and loses.' };
    }
  }

  let group = s.group;
  const scored = rolled.pocketed.filter((i) => groupOf(i) !== null);
  if (group === null && !foul && s.shots > 0 && scored.length) {
    const got = groupOf(scored[0]!)!;
    group = me === 0 ? got : got === 'solids' ? 'stripes' : 'solids';
    next.group = group;
  }
  const own = groupFor(next, me);
  const again = !foul && scored.some((i) => own === null || groupOf(i) === own);
  next.turn = again ? me : other;
  next.ballInHand = foul;
  next.said = foul ? `Foul by {p}${scratched ? ': the cue ball went down' : rolled.first === null ? ': nothing was hit' : ': wrong ball first'}.` : again ? '{p} sinks one and shoots again.' : '{p} misses.';
  return next;
}
