import { describe, expect, it } from 'vitest';
import { tableTurn } from './tableTurn.js';

describe('the turn of the whole table', () => {
  it('goes up once everyone has had a turn', () => {
    expect([1, 2, 3, 4, 5, 8, 9].map((n) => tableTurn(n, 4))).toEqual([1, 1, 1, 1, 2, 2, 3]);
  });

  it('allows for turns passed by and extra ones', () => {
    // Four seats, one gone: its passed-by turn still fills its place in the round.
    expect(tableTurn(4, 4, 1)).toBe(2);
    expect(tableTurn(5, 4, -1)).toBe(1);
  });
});
