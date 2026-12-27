import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CHESTS } from '../store/chests/types.js';

const closers: (() => void)[] = [];
const openOverlay = vi.fn((_chest: unknown, _from: unknown, onClosed: () => void) => {
  closers.push(onClosed);
  return { frame: () => {}, close: onClosed };
});
vi.mock('../store/chests/opening.js', () => ({ openOverlay }));

const box = { x: 0, y: 0, width: 10, height: 10 };
const settle = async (): Promise<void> => {
  await vi.dynamicImportSettled();
  for (let i = 0; i < 5; i++) await Promise.resolve();
};

beforeEach(() => {
  vi.resetModules();
  openOverlay.mockClear();
  closers.length = 0;
  vi.stubGlobal('requestAnimationFrame', () => 0);
});
afterEach(() => vi.unstubAllGlobals());

describe('opening an earned chest', () => {
  it('opens once when the chest is pressed twice before the opening has loaded', async () => {
    const { openEarned } = await import('./ui.js');
    openEarned(CHESTS[0]!, box);
    openEarned(CHESTS[0]!, box);
    await settle();
    expect(openOverlay).toHaveBeenCalledTimes(1);
  });

  it('can open the next chest once the first opening is closed', async () => {
    const { openEarned } = await import('./ui.js');
    openEarned(CHESTS[0]!, box);
    await settle();
    openEarned(CHESTS[0]!, box);
    await settle();
    expect(openOverlay).toHaveBeenCalledTimes(1);
    closers[0]!();
    openEarned(CHESTS[0]!, box);
    await settle();
    expect(openOverlay).toHaveBeenCalledTimes(2);
  });
});
