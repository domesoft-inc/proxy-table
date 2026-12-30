import { describe, expect, it } from 'vitest';
import { BALL_R, MAX_SPEED, TABLE, rack, roll, shoot, type Ball, type PoolState } from './pool.js';

/** A table with only the balls given; the rest are down. */
function table(places: Record<number, [number, number]>, more: Partial<PoolState> = {}): PoolState {
  const base = rack();
  const balls: Ball[] = base.balls.map((_, i) => (places[i] ? { x: places[i]![0], y: places[i]![1], down: false } : { x: 0, y: 0, down: true }));
  return { ...base, shots: 1, balls, ...more };
}

describe('pool physics', () => {
  it('breaks the rack, keeps every ball on the cloth and comes to rest the same way every time', () => {
    const a = roll(rack().balls, MAX_SPEED, 0, true);
    expect(a.first).not.toBeNull();
    for (const b of a.balls.filter((x) => !x.down)) {
      expect(b.x).toBeGreaterThanOrEqual(BALL_R - 1e-9);
      expect(b.x).toBeLessThanOrEqual(TABLE.width - BALL_R + 1e-9);
    }
    expect(a.frames.length).toBeGreaterThan(60);
    expect(a.frames.length).toBeLessThan(60 * 25);
    expect(roll(rack().balls, MAX_SPEED, 0).balls).toEqual(a.balls);
  });
});

describe('eight ball', () => {
  // The cue ball, a ball and the top left corner in one line.
  const straight = { 0: [30, 30], 1: [15, 15], 9: [150, 50], 8: [100, 50] } as const;
  const at = (places: object, more?: Partial<PoolState>) => table(places as Record<number, [number, number]>, more);

  it('gives the group of the first ball sunk and another go', () => {
    const s = shoot(at(straight), { vx: -100, vy: -100 })!;
    expect(s.balls[1]!.down).toBe(true);
    expect(s).toMatchObject({ group: 'solids', turn: 0, ballInHand: false });
  });
  it('gives the other player the cue ball in hand after a miss of everything', () => {
    const s = shoot(at(straight), { vx: 0, vy: 30 })!;
    expect(s).toMatchObject({ turn: 1, ballInHand: true });
    expect(shoot(s, { vx: 10, vy: 0, x: 60, y: 60 })).not.toBeNull();
    expect(shoot(s, { vx: 10, vy: 0, x: 100, y: 50 })).toBeNull(); // on top of the black
  });
  it('wins on the black after the group is cleared, and loses on it before', () => {
    const black = { 0: [30, 30], 8: [15, 15], 9: [150, 50] };
    expect(shoot(at(black, { group: 'solids' }), { vx: -100, vy: -100 })!.winner).toBe(0);
    expect(shoot(at({ ...black, 2: [100, 80] }, { group: 'solids' }), { vx: -100, vy: -100 })!.winner).toBe(1);
  });
  it('refuses a shot too hard, too soft or after the game', () => {
    expect(shoot(rack(), { vx: MAX_SPEED * 2, vy: 0 })).toBeNull();
    expect(shoot(rack(), { vx: 0, vy: 0 })).toBeNull();
    expect(shoot({ ...rack(), winner: 0 }, { vx: 100, vy: 0 })).toBeNull();
  });
});
