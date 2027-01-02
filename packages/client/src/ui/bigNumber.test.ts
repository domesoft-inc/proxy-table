import { expect, it } from 'vitest';
import { bigNumber } from './bigNumber.js';

it('keeps ordinary numbers as they are and shortens those a loop makes', () => {
  expect([0, -7, 40, 99_999, 100_000, 1_500_000, 9e15].map(bigNumber)).toEqual(['0', '-7', '40', '99999', '100K', '1.5M', '9000T']);
});
