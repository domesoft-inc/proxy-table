import { describe, expect, it } from 'vitest';
import { MINE_SIZES, around, layField, sweep } from './mines.js';
import { applyAction, freshProfile } from './profile.js';

const seeded = (seed = 3) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

describe('minesweeper', () => {
  it('runs from the usual 9 by 9 paying 15 to 100 by 100 paying 1,000', () => {
    expect(MINE_SIZES.map((s) => [s.side, s.pays])).toEqual([[9, 15], [16, 100], [30, 250], [50, 750], [100, 1000]]);
  });
  it('lays its mines away from the first opening', () => {
    const random = seeded();
    for (let i = 0; i < 50; i++) {
      const field = layField(9, 10, 40, random);
      expect(field.mines.filter(Boolean)).toHaveLength(10);
      expect([40, ...around(9, 40)].some((at) => field.mines[at])).toBe(false);
      expect(field.counts[40]).toBe(0);
    }
  });
  it('opens outward from an empty place and stops at numbers and flags', () => {
    const field = layField(4, 0, 0, seeded());
    const open = Array<boolean>(16).fill(false);
    expect(sweep(field, open, new Set([15]), 0)).toHaveLength(15);
    expect(open[15]).toBe(false);
  });
  it('pays for a cleared field only, and counts both', () => {
    const p = freshProfile();
    applyAction(p, { k: 'mines', size: 'beginner', won: false }, 0, seeded());
    applyAction(p, { k: 'mines', size: 'colossal', won: true }, 0, seeded());
    expect(p.rolls).toBe(1000);
    expect(p.casinoStats?.mines).toEqual({ plays: 2, spent: 0, gained: 1000, money: 1 });
    expect(applyAction(p, { k: 'mines', size: 'nope', won: true }, 0, seeded()).ok).toBe(false);
  });
});
