// The window over the home screen during a re-scan: there is always a way out of it.
import { describe, expect, it, vi } from 'vitest';
import type { CardIndex } from '../data/cardIndex.js';
import { folderRescan, type Rescan, type RescanResult } from '../data/rescan.js';
import { asFake, type FakeElement } from '../testing/fakeDom.js';
import { settle, useFakeDom } from '../testing/tableKit.js';
import { openRescan } from './rescanDialog.js';

useFakeDom();

const index = { byName: new Map(), warnings: [] } as unknown as CardIndex;
const layers = (): FakeElement[] => asFake(document.body).elements().filter((el) => el.className.includes('ptl-rescan') && !el.className.includes('changes'));
const buttons = (): string[] => layers()[0]!.elements().filter((el) => el.tagName === 'button' && el.parentNode?.hidden !== true).map((el) => el.textContent);

describe('the re-scan window', () => {
  it('can be cancelled while the folder window is open, and a folder chosen after that is not read', async () => {
    let choose = (_: unknown): void => {};
    const load = vi.fn(async () => index);
    const rescan = folderRescan({ folder: {} as never, live: false, pickAgain: () => new Promise((resolve) => (choose = resolve as never)), load });
    const loaded = vi.fn();
    openRescan(rescan, index, loaded);
    await settle();
    expect(buttons()).toEqual(['Cancel']);
    layers()[0]!.button('Cancel').click();
    expect(layers()).toEqual([]);
    choose({});
    await settle();
    expect(load).not.toHaveBeenCalled();
    expect(loaded).not.toHaveBeenCalled();
    expect(layers()).toEqual([]);
  });

  it('has no Cancel once the cards are being read', async () => {
    const rescan: Rescan = async (_, ui) => {
      await settle();
      ui.say('Reading your cards…');
      return new Promise(() => {});
    };
    openRescan(rescan, index, () => {});
    expect(buttons()).toEqual(['Cancel']);
    await settle();
    await settle();
    expect(buttons()).toEqual([]);
  });

  it('can be closed after reading the cards failed, or after showing them did', async () => {
    const result: RescanResult = { index, lines: ['1 new card: Brand New'] };
    const broken = (): never => {
      throw new Error('out of paint');
    };
    for (const [rescan, loaded] of [[async () => broken(), () => {}], [async () => result, broken]] as [Rescan, () => void][]) {
      openRescan(rescan, index, loaded);
      await settle();
      expect(layers()[0]!.textContent).toContain('out of paint');
      layers()[0]!.button('Done').click();
      expect(layers()).toEqual([]);
    }
  });
});
