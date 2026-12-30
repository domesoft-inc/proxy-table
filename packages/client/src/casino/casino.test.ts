// The casino screen: a spin shows on the reels and in the totals.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FREE_SPINS } from '@proxytable/shared';
import { profile, resetLocal } from '../progress/profile.js';
import { asFake } from '../testing/fakeDom.js';
import { useFakeDom } from '../testing/tableKit.js';
import { openCasino } from './casino.js';

useFakeDom();
/** What is on the pay line. */
const lines = (el: ReturnType<typeof asFake>) => el.elements().filter((x) => x.classList.contains('cs-reel')).map((x) => x.getAttribute('aria-label'));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('the casino', () => {
  it('spins for free, shows the reels and pays a win', async () => {
    resetLocal();
    // No turning to wait for, and every reel on the last symbol.
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    vi.spyOn(Math, 'random').mockReturnValue(0.999);
    const root = document.createElement('div');
    openCasino(root, () => {});
    const el = asFake(root);
    const spin = el.find('spin', (x) => x.classList.contains('cs-spin'));
    expect(spin.textContent).toBe('Free spin');
    spin.click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(profile().rolls).toBe(150);
    expect(profile().casino?.used).toBe(1);
    expect(el.textContent).toContain('You won 150 Pizza Rolls.');
    expect(el.textContent).toContain(`Free spins today: ${FREE_SPINS - 1}`);
    expect(lines(el)).toEqual(['Cards', 'Cards', 'Cards']);
  });

  it('rolls the reels down and stops them one after another', async () => {
    resetLocal();
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    vi.spyOn(Math, 'random').mockReturnValue(0.999);
    vi.useFakeTimers();
    const root = document.createElement('div');
    openCasino(root, () => {});
    const el = asFake(root);
    el.find('lever', (x) => x.classList.contains('cs-lever')).click();
    await vi.advanceTimersByTimeAsync(1400);
    expect(lines(el)).toEqual(['Cards', expect.not.stringMatching('Cards'), expect.not.stringMatching('Cards')]);
    expect(el.textContent).toContain('Spinning…');
    await vi.advanceTimersByTimeAsync(1000);
    expect(lines(el)).toEqual(['Cards', 'Cards', 'Cards']);
    expect(el.textContent).toContain('You won 150 Pizza Rolls.');
    vi.useRealTimers();
  });
});
