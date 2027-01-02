import { describe, expect, it } from 'vitest';
import { isReceipt } from './receipt.js';

const receipt = {
  score: 0, rolls: 0, baseXp: 0, streak: 0, multiplier: 1, matchXp: 0, welcomeXp: 0, totalXp: 0,
  placement: { players: 2, place: 1, rounds: 1, table: 1, length: 1, xp: 0, rolls: 0 },
  factors: [], challenges: [], levels: [],
};

describe('a shared receipt', () => {
  it('takes only a list of screens that exist as what it unlocked', () => {
    expect(isReceipt(receipt)).toBe(true);
    expect(isReceipt({ ...receipt, unlocks: ['casino'] })).toBe(true);
    expect(isReceipt({ ...receipt, unlocks: {} })).toBe(false);
    expect(isReceipt({ ...receipt, unlocks: ['other'] })).toBe(false);
    expect([1200, 'many'].map((reached) => isReceipt({ ...receipt, reached }))).toEqual([true, false]);
  });
});
