import { expect, it } from 'vitest';
import { keepKey, seatKey } from './tableKey.js';

it('keeps the key of the seat that was given when another was asked for meanwhile', () => {
  const first = seatKey('t-one');
  const second = seatKey('t-two');
  expect(second).not.toBe(first);
  keepKey('t-one');
  expect(seatKey('t-one')).toBe(first);
});
