import { ARCADE, arcadeStars } from '@proxytable/shared';
import { describe, expect, it } from 'vitest';
import { nextRise } from './knocks.js';
import { AIR_S, BALLS, LIT_S, RINGS, TOUCHDOWN, kickoff, pass, play, quarter, ringAt, type Passing } from './passing.js';

/** The same numbers every time. */
const dice = (seed: number) => (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
const gauss = (r: () => number): number => (r() + r() + r() - 1.5) * 1.15;
/** A whole game: `pick` names the ring, `off` is how far, in metres, the hand is out. */
function game(seed: number, pick: (s: Passing) => number, off: number): Passing {
  const r = dice(seed);
  const s = kickoff(r);
  for (let i = 0; i < 60 * 80 && !s.over; i++) {
    const ring = pick(s);
    const at = ringAt(Math.max(0, ring), s.time + AIR_S, quarter(s));
    s.aim = [at.x + gauss(r) * off, at.y + gauss(r) * off];
    if (ring >= 0) pass(s);
    play(s, 1 / 60, r);
    s.left = Math.max(0, s.left - 1 / 60);
  }
  return s;
}
const mean = (pick: (s: Passing) => number, off: number): number => {
  const all = Array.from({ length: 60 }, (_, i) => game(i + 3, pick, off).score);
  return all.reduce((a, b) => a + b, 0) / all.length;
};
/** Waits for a ring to flash, and takes as long as a person does to see it and aim. */
const doubles = (s: Passing): number => (s.hot >= 0 && s.glow < LIT_S - 0.45 ? s.hot : -1);
const fewest = (s: Passing): number => [3, 2, 1, 0].find((i) => !s.drive[i] && i !== s.last) ?? (s.last + 1) % 4;

describe('Hail Mary Heat', () => {
  it('ends when the footballs are thrown, twenty and no more', () => {
    const s = game(5, () => 2, 0.05);
    expect([s.over, s.stock, s.balls.length]).toEqual([true, 0, 0]);
    // However fast the button is pressed, a second ball is not there at once.
    const fast = kickoff(dice(1));
    expect([pass(fast), pass(fast), fast.stock]).toEqual([true, false, BALLS - 1]);
  });

  it('pays next to nothing for one ring over and over, and for only ever throwing at the double', () => {
    for (let ring = 0; ring < RINGS.length; ring++) expect(mean(() => ring, 0), `only ring ${ring}`).toBeLessThan(ARCADE.gridiron.goals[1]);
    expect(mean(doubles, 0.08)).toBeLessThan(ARCADE.gridiron.goals[0]);
    const both = (s: Passing): number => (doubles(s) < 0 ? fewest(s) : doubles(s));
    // A flash is for whoever can spare the ball: Platinum takes both, and a steady hand.
    expect(mean(both, 0.05)).toBeGreaterThan(ARCADE.gridiron.goals[3]);
    expect(mean(both, 0.13)).toBeLessThan(ARCADE.gridiron.goals[3]);
  });

  it('pays who goes round the rings, and Gold only a steady hand', () => {
    expect(mean(fewest, 0.3)).toBeLessThan(ARCADE.gridiron.goals[1]);
    expect(arcadeStars('gridiron', mean(fewest, 0.13))).toBeGreaterThanOrEqual(2);
    expect(mean(fewest, 0)).toBeGreaterThan(ARCADE.gridiron.goals[2]);
    const s = game(9, fewest, 0);
    expect(s.downs).toBeGreaterThan(1);
    expect(s.score).toBeGreaterThan(s.downs * TOUCHDOWN);
  });
});

describe("Ogre's Bell", () => {
  it('fills all the way at first, and turns back now and then later on', () => {
    const r = dice(4);
    const short = (swing: number): number => Array.from({ length: 400 }, () => nextRise(swing, r)).filter((p) => p.peak < 1).length;
    expect(short(0)).toBe(0);
    expect(short(1)).toBeGreaterThan(70);
    expect(short(2)).toBeGreaterThan(short(1));
  });
});
