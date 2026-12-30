// Plinko: a ball falls under gravity and bounces off pegs into a slot. The slot it really lands in is
// what pays. Pure, and only +, -, *, / and square roots, so the same random numbers give the same fall.

export const PLINKO = { width: 90, height: 92, ballR: 2.3, pegR: 1 } as const;
export const PLINKO_SLOTS = 9;
/** Staggered rows: the bottom row's pegs stand on the lines between the slots. */
export const PEGS: readonly { x: number; y: number }[] = Array.from({ length: 8 }, (_, row) => {
  const across = row + 3;
  const first = PLINKO.width / 2 - ((across - 1) * 10) / 2;
  return Array.from({ length: across }, (__, k) => ({ x: first + k * 10, y: 11 + row * 10 }));
}).flat();
/** Times the bet, for each slot from left to right. */
export const PLINKO_PAYS = [2.5, 1.4, 0.8, 0.4, 0.3, 0.4, 0.8, 1.4, 2.5] as const;

const GRAVITY = 220;
const BOUNCE = 0.45;
/** How much of its sideways speed a ball keeps through a knock. */
const KEPT = 0.6;
const STEP = 1 / 480;
const STEPS_PER_FRAME = 8;
/** How much a bounce may be thrown off sideways: no two pegs are quite alike. */
const WOBBLE = 9;
export const PLINKO_FRAME_S = STEP * STEPS_PER_FRAME;

export interface BallAt {
  x: number;
  y: number;
  /** The peg struck since the frame before, or -1. */
  peg: number;
}

export interface Drop {
  path: BallAt[];
  slot: number;
  win: number;
}

export function dropBall(bet: number, random: () => number): Drop {
  const { width, height, ballR, pegR } = PLINKO;
  const reach = ballR + pegR;
  let x = width / 2 + (random() - 0.5) * 6;
  let y = ballR;
  let vx = (random() - 0.5) * 8;
  let vy = 0;
  let struck = -1;
  const path: BallAt[] = [{ x, y, peg: -1 }];
  // Bounded, though a ball is down long before this.
  for (let step = 1; y < height - ballR && step < 480 * 30; step++) {
    vy += GRAVITY * STEP;
    x += vx * STEP;
    y += vy * STEP;
    // The side walls slope in with the pegs, so a ball cannot slip past them all.
    const half = Math.max(6, Math.min(width / 2 - ballR, (y - 11) / 2 + 12));
    if (x < width / 2 - half) (x = width / 2 - half), (vx = Math.abs(vx) * BOUNCE + 3);
    if (x > width / 2 + half) (x = width / 2 + half), (vx = -Math.abs(vx) * BOUNCE - 3);
    for (let i = 0; i < PEGS.length; i++) {
      const dx = x - PEGS[i]!.x;
      const dy = y - PEGS[i]!.y;
      const d2 = dx * dx + dy * dy;
      if (d2 >= reach * reach || d2 === 0) continue;
      const d = Math.sqrt(d2);
      const nx = dx / d;
      const ny = dy / d;
      x = PEGS[i]!.x + nx * reach;
      y = PEGS[i]!.y + ny * reach;
      const into = vx * nx + vy * ny;
      if (into >= 0) continue;
      vx -= (1 + BOUNCE) * into * nx;
      vy -= (1 + BOUNCE) * into * ny;
      // A ball that has all but stopped on a peg is tipped off it.
      if (into >= -6 && Math.abs(vx) < 2) vx += (random() - 0.5) * 6;
      // Only a real knock is heard and seen, and thrown off a little.
      if (into < -6) {
        struck = i;
        vx = vx * KEPT + (random() - 0.5) * WOBBLE * 2;
      }
    }
    if (step % STEPS_PER_FRAME === 0) {
      path.push({ x, y, peg: struck });
      struck = -1;
    }
  }
  const slot = Math.min(PLINKO_SLOTS - 1, Math.max(0, Math.floor(x / (width / PLINKO_SLOTS))));
  path.push({ x, y: height - ballR, peg: struck });
  return { path, slot, win: Math.floor(bet * PLINKO_PAYS[slot]!) };
}
