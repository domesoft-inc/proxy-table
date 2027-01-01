import { expect, test } from 'vitest';
import { blocks } from './people.js';

test('only those between you and your machine are left out of the picture', () => {
  // The machine is 3 m ahead.
  expect(blocks(0.2, -1.5, 0, -3)).toBe(true);
  expect(blocks(0.1, 0.3, 0, -3)).toBe(true);
  expect(blocks(0, -3.8, 0, -3)).toBe(false);
  expect(blocks(1.6, -1.5, 0, -3)).toBe(false);
  expect(blocks(0.5, 2, 0, -3)).toBe(false);
});
