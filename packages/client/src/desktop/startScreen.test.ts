import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CardIndex } from '../data/cardIndex.js';
import { asElement, fakeGlobals, FakeElement } from '../testing/fakeDom.js';

const world = vi.hoisted(() => ({ lists: 0, downloads: 0, failing: [] as string[], loads: [] as (Error | object)[] }));
vi.mock('../data/cardIndex.js', () => ({
  loadIndex: async () => {
    const next = world.loads.shift();
    if (next instanceof Error) throw next;
    return next;
  },
}));
vi.mock('./disk.js', () => ({ appDisk: async () => ({}), dirHandle: () => ({}) }));
vi.mock('./library.js', () => ({ chosenLibrary: () => null, libraryLocation: async () => 'C:\\Cards', chooseLibrary: async () => null, rememberLibrary: () => {} }));
vi.mock('./cardSync.js', async (original) => ({
  ...(await original<object>()),
  parseManifest: () => ({ files: [], extra: [] }),
  planSync: () => ({ download: [{}, {}], remove: [], bytes: 10 }),
}));
vi.mock('./syncRun.js', () => ({
  readState: async () => ({ 'a.jpg': 'sum' }),
  fetchBytes: async () => new Uint8Array(),
  applyPlan: async () => {
    world.downloads += 1;
    return { failed: world.failing };
  },
}));
import { prepareLibrary } from './startScreen.js';

let root: FakeElement;
beforeEach(() => {
  Object.assign(world, { lists: 0, downloads: 0, failing: [], loads: [] });
  for (const [name, value] of Object.entries(fakeGlobals())) vi.stubGlobal(name, value);
  vi.stubGlobal('fetch', async () => {
    world.lists += 1;
    return { ok: true, json: async () => ({}) };
  });
  root = new FakeElement('div');
});
afterEach(() => vi.unstubAllGlobals());

const press = async (label: string): Promise<void> => {
  await vi.waitFor(() => expect(root.button(label).hidden).toBe(false));
  root.button(label).click();
};

describe('the start screen\'s retry button', () => {
  it('downloads again after a failed download, and checks again after the cards would not load', async () => {
    world.failing = ['a.jpg'];
    const index = {} as CardIndex;
    world.loads = [new Error('a broken list'), index];
    const loaded = prepareLibrary(asElement(root));
    await press('Try those again');
    await vi.waitFor(() => expect(world.downloads).toBe(2));
    expect(world.lists).toBe(1);
    await press('Continue without them');
    await vi.waitFor(() => expect(root.textContent).toContain('could not be loaded'));
    world.failing = [];
    await press('Try again');
    expect(await loaded).toBe(index);
    expect(world.lists).toBe(2);
  });
});
