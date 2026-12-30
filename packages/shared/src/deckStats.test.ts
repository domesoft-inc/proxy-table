import { describe, expect, it } from 'vitest';
import { drawProbability, isLand, pipsOf } from './deckStats.js';

describe('drawProbability', () => {
  it('is the hypergeometric distribution', () => {
    // 4 copies in 60 cards, 7 drawn.
    expect(drawProbability(60, 4, 7, 1, false)).toBeCloseTo(0.3995, 3);
    expect(drawProbability(60, 4, 7, 1, true)).toBeCloseTo(0.3363, 3);
    expect(drawProbability(60, 4, 7, 0, true)).toBeCloseTo(0.6005, 3);
    expect(drawProbability(99, 1, 7, 1, false)).toBeCloseTo(7 / 99, 6);
  });
  it('is 0 for what cannot happen and 1 for what must', () => {
    expect(drawProbability(60, 2, 7, 3, false)).toBe(0);
    expect(drawProbability(0, 0, 7, 1, false)).toBe(0);
    expect(drawProbability(10, 10, 7, 7, false)).toBeCloseTo(1, 9);
    expect(drawProbability(5, 1, 60, 1, false)).toBeCloseTo(1, 9);
  });
});

describe('isLand and pipsOf', () => {
  it('knows a land by its front face, and counts hybrid pips for each colour', () => {
    expect(isLand({ typeLine: 'Artifact Land' })).toBe(true);
    expect(isLand({ typeLine: 'Creature — Elf // Land' })).toBe(false);
    expect(pipsOf('{W/U}{W}{C}')).toEqual({ W: 2, U: 1, B: 0, R: 0, G: 0, C: 1 });
  });
});
