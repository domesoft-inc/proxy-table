import { expect, test } from 'vitest';
import { FIRST_GROUP, ROULETTE_SPOTS } from '@proxytable/shared';
import { CAPSULE_R, CHUTE, PIT, capsLook, fillPit } from './claw.js';
import { CLOTH, clothSpot, spotAt } from './roulette.js';

test('every place on the roulette cloth has its own squares', () => {
  const taken = new Set<string>();
  ROULETTE_SPOTS.slice(0, FIRST_GROUP).forEach((_, i) => {
    const { x, y, w, h } = clothSpot(i);
    expect(spotAt(x + w / 2, y + h / 2)).toBe(i);
    expect(x + w <= CLOTH.w && y + h <= CLOTH.h).toBe(true);
    for (let a = x; a < x + w; a++) {
      for (let b = y; b < y + h; b++) {
        expect(taken.has(`${a},${b}`)).toBe(false);
        taken.add(`${a},${b}`);
      }
    }
  });
});

test('a chip on a line or a corner of the cloth lies on all the numbers there', () => {
  const at = (x: number, y: number): string => ROULETTE_SPOTS[spotAt(x, y)!]!.label;
  // 4 is in the second column of squares, 7 in the third, both in the lowest of the three rows.
  expect(at(2.5, 2.5)).toBe('4');
  expect(at(2.9, 2.5)).toBe('4 and 7');
  expect(at(3.1, 2.5)).toBe('4 and 7');
  expect(at(3.1, 2.1)).toBe('4, 5, 7 and 8');
  expect(at(2.5, 2.05)).toBe('4 and 5');
  expect(at(0.9, 0.5)).toBe('0 and 3');
  expect(at(12.9, 2.5)).toBe('34');
  expect(spotAt(0.5, 4.5)).toBeNull();
  ROULETTE_SPOTS.forEach((_, i) => {
    const { x, y, w, h } = clothSpot(i);
    if (i !== 0) expect(spotAt(x + w / 2, y + h / 2)).toBe(i);
  });
});

test('the claw machine is filled with capsules that neither overlap nor lie in the chute', () => {
  let seed = 7;
  const caps = fillPit(() => (seed = (seed * 16807) % 2147483647) / 2147483647);
  expect(caps.length).toBeGreaterThan(15);
  for (const [i, c] of caps.entries()) {
    expect(Math.abs(c.x)).toBeLessThanOrEqual(PIT.x);
    expect(Math.hypot(c.x - CHUTE.x, c.z - CHUTE.z)).toBeGreaterThan(CHUTE.r);
    for (const o of caps.slice(i + 1)) expect(Math.hypot(c.x - o.x, c.y - o.y, c.z - o.z)).toBeGreaterThan(CAPSULE_R * 2 - 0.001);
  }
  expect(capsLook(caps).every((c) => c.length === 4 && c.every(Number.isFinite))).toBe(true);
});
