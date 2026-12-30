// The slot machine: a spin shows on the reels and in the totals.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FREE_SPINS } from '@proxytable/shared';
import { profile, resetLocal } from '../progress/profile.js';
import { asFake } from '../testing/fakeDom.js';
import { useFakeDom } from '../testing/tableKit.js';
import { openSlots } from './slots.js';

const heard = vi.hoisted(() => ({ lever: vi.fn(), tick: vi.fn(), thunk: vi.fn(), blip: vi.fn(), jingle: vi.fn() }));
vi.mock('./sound.js', () => heard);

useFakeDom();
const rolls = (el: ReturnType<typeof asFake>) => el.elements().filter((x) => x.classList.contains('cs-roll')).length;
/** What is on the pay line. */
const lines = (el: ReturnType<typeof asFake>) => el.elements().filter((x) => x.classList.contains('cs-reel')).map((x) => x.getAttribute('aria-label'));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

describe('the slot machine', () => {
  it('spins for free, shows the reels and pays a win', async () => {
    resetLocal();
    // No turning to wait for, and every reel on the last symbol.
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    vi.spyOn(Math, 'random').mockReturnValue(0.999);
    const root = document.createElement('div');
    openSlots(root, () => {});
    const el = asFake(root);
    const spin = el.find('spin', (x) => x.classList.contains('cs-spin'));
    expect(spin.textContent).toBe('Free spin');
    spin.click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(profile().rolls).toBe(150);
    expect(profile().casino?.used).toBe(1);
    expect(el.textContent).toContain('You won 150 Pizza Rolls.');
    expect(el.textContent).toContain('Times spun1');
    expect(el.textContent).toContain('Pizza Rolls gained150');
    // Motion off: the win is heard, and nothing flies.
    expect(heard.jingle).toHaveBeenCalledWith(false);
    expect(rolls(el)).toBe(0);
    expect(el.textContent).toContain(`Free spins today: ${FREE_SPINS - 1}`);
    expect(lines(el)).toEqual(['Cards', 'Cards', 'Cards']);
  });

  it('rolls the reels down and stops them one after another', async () => {
    resetLocal();
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    vi.spyOn(Math, 'random').mockReturnValue(0.999);
    vi.useFakeTimers();
    const root = document.createElement('div');
    openSlots(root, () => {});
    const el = asFake(root);
    el.find('lever', (x) => x.classList.contains('cs-lever')).click();
    await vi.advanceTimersByTimeAsync(1400);
    expect(lines(el)).toEqual(['Cards', expect.not.stringMatching('Cards'), expect.not.stringMatching('Cards')]);
    expect(el.textContent).toContain('Spinning…');
    await vi.advanceTimersByTimeAsync(1000);
    expect(lines(el)).toEqual(['Cards', 'Cards', 'Cards']);
    expect(el.textContent).toContain('You won 150 Pizza Rolls.');
    expect(heard.lever).toHaveBeenCalledTimes(1);
    expect(heard.thunk.mock.calls).toEqual([[0], [1], [2]]);
    expect(heard.jingle).toHaveBeenCalledWith(false);
    expect(rolls(el)).toBe(26);
    await vi.advanceTimersByTimeAsync(3200);
    expect(rolls(el)).toBe(0);
    const ticks = heard.tick.mock.calls.length;
    await vi.advanceTimersByTimeAsync(1000);
    expect(heard.tick).toHaveBeenCalledTimes(ticks);
    vi.useRealTimers();
  });

  it('spits nothing out for two alike', async () => {
    resetLocal();
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    const draws = [0.999, 0.999, 0];
    vi.spyOn(Math, 'random').mockImplementation(() => draws.shift() ?? 0.5);
    vi.useFakeTimers();
    const root = document.createElement('div');
    openSlots(root, () => {});
    const el = asFake(root);
    el.find('spin', (x) => x.classList.contains('cs-spin')).click();
    await vi.advanceTimersByTimeAsync(2500);
    expect(heard.blip).toHaveBeenCalledTimes(1);
    expect(heard.jingle).not.toHaveBeenCalled();
    expect(rolls(el)).toBe(0);
    vi.useRealTimers();
  });

  it('shows a win on the testing screen without spinning or saving anything', () => {
    resetLocal();
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    const root = document.createElement('div');
    openSlots(root, () => {});
    const el = asFake(root);
    const show = el.find('test', (x) => x.classList.contains('cs-test'));
    show.click();
    expect(lines(el)).toEqual(['Pizza roll', 'Pizza roll', 'Pizza roll']);
    show.click();
    expect(lines(el)).toEqual(['Crown', 'Crown', 'Crown']);
    expect(profile().rolls).toBe(0);
    expect(profile().casino).toBeUndefined();
    expect(heard.jingle.mock.calls).toEqual([[true], [false]]);
  });
});
