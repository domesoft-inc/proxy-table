import { describe, expect, it } from 'vitest';
import { range } from './game.js';

describe('range', () => {
  it('counts up from 0, and is empty for nothing or less', () => {
    expect(range(4)).toEqual([0, 1, 2, 3]);
    expect([range(0), range(-2), range(NaN)]).toEqual([[], [], []]);
  });

  it('leaves out a part of a step', () => {
    expect(range(2.5)).toEqual([0, 1]);
  });

  it('gives a list of its own each time', () => {
    range(3).pop();
    expect(range(3)).toEqual([0, 1, 2]);
  });
});
