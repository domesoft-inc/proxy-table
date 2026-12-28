import { describe, expect, it } from 'vitest';
import { itemEntry, ITEM_ENTRIES } from './catalog.js';
import { backFor, chestsBy, emotesFor, kitFor, looksFor, MAX_BOT_LEVEL, pickLevel, rollsBy, xpBy } from './botKit.js';

const seeded = (seed: number) => {
  let s = seed;
  return () => {
    s = (s * 48271) % 2147483647;
    return s / 2147483647;
  };
};

describe('a computer player’s level', () => {
  it('stays between 1 and a million, with high ones much rarer', () => {
    const random = seeded(1);
    const all = Array.from({ length: 4000 }, () => pickLevel(null, random));
    expect(Math.min(...all)).toBeGreaterThanOrEqual(1);
    expect(Math.max(...all)).toBeLessThanOrEqual(MAX_BOT_LEVEL);
    const over = (n: number) => all.filter((l) => l > n).length;
    expect(over(100)).toBeLessThan(all.length / 2);
    expect(over(10_000)).toBeLessThan(over(100));
    expect(over(100_000)).toBeLessThan(all.length / 10);
  });

  it('is often near the players’ average', () => {
    const random = seeded(7);
    const near = Array.from({ length: 1000 }, () => pickLevel(40, random)).filter((l) => l >= 34 && l <= 46).length;
    expect(near).toBeGreaterThan(400);
  });
});

describe('what it has earned', () => {
  it('counts chests and XP from the levels', () => {
    expect([chestsBy(1), chestsBy(2), chestsBy(3), chestsBy(10)]).toEqual([1, 2, 2, 6]);
    expect([xpBy(1), xpBy(2), xpBy(3)]).toEqual([50, 150, 350]);
    expect(rollsBy(2)).toBe(135);
  });

  it('gives a beginner little and a veteran everything', () => {
    expect(kitFor(1, seeded(3)).items.length).toBe(1);
    const top = kitFor(MAX_BOT_LEVEL, seeded(3));
    expect(top.items.length).toBe(ITEM_ENTRIES.length);
    expect(itemEntry(backFor(top.items, seeded(4))!)?.category).toBe('back');
    expect(emotesFor(top.items, seeded(4))).toHaveLength(6);
    expect(Object.keys(looksFor(top.items, ['A', 'B'], ['C'], seeded(4)))).toContain('C');
  });
});
