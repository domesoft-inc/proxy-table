import { describe, expect, it } from 'vitest';
import { path } from './dsp.js';

describe('path', () => {
  const line = path([1, 10], [2, 20], [4, 0]);

  it('goes straight from point to point, and holds its ends', () => {
    expect([0, 1, 1.5, 2, 3, 4, 9].map(line)).toEqual([10, 10, 15, 20, 10, 0, 0]);
  });

  it('jumps where two points share a moment', () => {
    const step = path([0, 1], [1, 1], [1, 5], [2, 5]);
    expect([0.5, 1, 1.5].map(step)).toEqual([1, 1, 5]);
  });

  it('is level with a single point', () => {
    expect([-1, 0, 7].map(path([0, 3]))).toEqual([3, 3, 3]);
  });
});
