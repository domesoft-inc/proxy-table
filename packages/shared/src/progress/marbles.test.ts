import { describe, expect, it } from 'vitest';
import { marblePays } from './marbles.js';
import { applyAction, freshProfile, normalizeProfile } from './profile.js';

const random = () => 0.5;

describe('marble race money', () => {
  it('pays more the more marbles and the longer the race', () => {
    expect(marblePays(100, 2, 'short')).toBe(180);
    expect(marblePays(100, 2, 'long')).toBe(196);
    expect(marblePays(10, 1_000_000, 'medium')).toBe(9_400_000);
  });
  it('takes the stake at the start and pays a win once, even after a reload', () => {
    let p = freshProfile();
    p.rolls = 100;
    expect(applyAction(p, { k: 'marbleStart', bet: 25, marbles: 10, length: 'short' }, 0, random).ok).toBe(true);
    expect(p.rolls).toBe(75);
    p = normalizeProfile(JSON.parse(JSON.stringify(p)));
    expect(applyAction(p, { k: 'marbleEnd', race: 1, won: true }, 0, random).ok).toBe(true);
    expect(p.rolls).toBe(300);
    expect(applyAction(p, { k: 'marbleEnd', race: 1, won: true }, 0, random).ok).toBe(false);
    expect(p.casinoStats?.marbles).toEqual({ plays: 1, spent: 25, gained: 225 });
  });
  it('refuses a race of one, a bet that is not a whole number of rolls and one not affordable', () => {
    const p = freshProfile();
    p.rolls = 20;
    for (const [bet, marbles] of [[10, 1], [10, 2.5], [0, 5], [2.5, 5], [25, 5]] as const) {
      expect(applyAction(p, { k: 'marbleStart', bet, marbles, length: 'short' }, 0, random).ok).toBe(false);
    }
    expect(p.rolls).toBe(20);
    expect(applyAction(p, { k: 'marbleStart', bet: 17, marbles: 5, length: 'short' }, 0, random).ok).toBe(true);
    expect(p.rolls).toBe(3);
  });
});

it('pays a percentage in whole numbers', () => {
  expect(marblePays(430, 5, 'medium')).toBe(2021);
});
