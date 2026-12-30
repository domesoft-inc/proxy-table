import { describe, expect, it } from 'vitest';
import { BETS, SYMBOLS, payout, spinReels } from './casino.js';
import { applyAction, freshProfile } from './profile.js';

const NOON = new Date(2026, 0, 1, 12).getTime();
/** Draws that stop every reel on the last symbol, or each on another. */
const same = () => 0.999;
const differ = () => {
  const draws = [0, 0.1, 0.2];
  let i = 0;
  return () => draws[i++ % 3]!;
};

describe('the reels', () => {
  it('pay three alike by symbol, two alike the bet back, else nothing', () => {
    expect(payout([0, 0, 0], 10)).toBe(2500);
    expect(payout([5, 5, 5], 25)).toBe(150);
    expect(payout([1, 1, 3], 50)).toBe(50);
    expect(payout([2, 4, 2], 50)).toBe(50);
    expect(payout([0, 1, 2], 100)).toBe(0);
  });

  it('give back about 94% over every way they can stop', () => {
    const total = SYMBOLS.reduce((sum, s) => sum + s.weight, 0);
    let back = 0;
    SYMBOLS.forEach((a, i) => SYMBOLS.forEach((b, j) => SYMBOLS.forEach((c, k) => {
      back += ((a.weight * b.weight * c.weight) / total ** 3) * payout([i, j, k], 1);
    })));
    expect(back).toBeGreaterThan(0.93);
    expect(back).toBeLessThan(0.96);
  });

  it('stop by weight', () => {
    expect(spinReels(() => 0)).toEqual([0, 0, 0]);
    expect(spinReels(same)).toEqual([5, 5, 5]);
  });
});

describe('a spin', () => {
  it('takes the bet and pays the win', () => {
    const p = { ...freshProfile(), rolls: 100 };
    expect(applyAction(p, { k: 'spin', bet: 50 }, NOON, differ()).spin).toMatchObject({ stake: 50, win: 0 });
    expect(p.rolls).toBe(50);
    applyAction(p, { k: 'spin', bet: 50 }, NOON, same);
    expect(p.rolls).toBe(300);
  });

  it('is never free: with too few rolls, or a bet not offered, nothing changes', () => {
    const p = { ...freshProfile(), rolls: 40 };
    const before = structuredClone(p);
    expect(applyAction(p, { k: 'spin', bet: 50 }, NOON, same).ok).toBe(false);
    expect(applyAction(p, { k: 'spin', bet: -10 }, NOON, same).ok).toBe(false);
    expect(p).toEqual(before);
    expect(BETS).toEqual([10, 25, 50, 100]);
  });
});
