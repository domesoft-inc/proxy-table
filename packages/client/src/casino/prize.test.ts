import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { asElement, fakeGlobals } from '../testing/fakeDom.js';

const frames: number[] = [];
vi.mock('../store/preview.js', () => ({
  preview: () => ({ element: document.createElement('div'), frame: (_now: number, dt: number) => void frames.push(dt) }),
}));

beforeEach(() => {
  frames.length = 0;
  vi.useFakeTimers();
  for (const [name, value] of Object.entries(fakeGlobals())) vi.stubGlobal(name, value);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('moves the featured prize at the speed the store does, and stops once it is off the page', async () => {
  const { prizeArt } = await import('./prize.js');
  const { ITEMS } = await import('../store/catalog.js');
  const box = prizeArt(ITEMS.find((i) => i.category === 'border')!.id, 100, 100);
  document.body.append(asElement(box as never));
  vi.advanceTimersByTime(400);
  // A preview counts in milliseconds: ten steps of 40, not of a twenty-fifth of one.
  expect(frames).toEqual(Array(10).fill(40));
  box.remove();
  vi.advanceTimersByTime(2000);
  expect(frames).toHaveLength(10);
  expect(vi.getTimerCount()).toBe(0);
});
