// The wait the socket tests use must not depend on the time of day: a computer whose clock is being
// corrected can step it forward by seconds, which is not time the thing waited for was given.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { until } from './until.js';

afterEach(() => vi.restoreAllMocks());

describe('until', () => {
  it('is not timed out by the clock on the wall being put forward', async () => {
    const real = Date.now.bind(Date);
    let calls = 0;
    // From the second look on, the time of day is ten seconds later than it was.
    vi.spyOn(Date, 'now').mockImplementation(() => real() + (calls++ > 0 ? 10_000 : 0));
    let ready = false;
    setTimeout(() => (ready = true), 40);
    await expect(until(() => ready, 'the thing', 5000)).resolves.toBeUndefined();
  });

  it('still gives up when the time really passes, and says what it waited for', async () => {
    await expect(until(() => false, 'what never comes', 60)).rejects.toThrow('timed out waiting for what never comes');
  });

  it('takes a condition that throws as not yet true', async () => {
    let looks = 0;
    await until(() => {
      if (++looks < 3) throw new Error('no view yet');
      return true;
    }, 'the view');
    expect(looks).toBe(3);
  });
});
