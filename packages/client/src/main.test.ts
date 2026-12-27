import { afterEach, describe, expect, it, vi } from 'vitest';
import { fakeGlobals, FakeElement } from './testing/fakeDom.js';

const did = vi.hoisted(() => [] as string[]);
vi.mock('./store/apply.js', () => ({
  startCosmetics: () => {
    did.push('cosmetics');
    throw new Error('a theme that cannot be drawn');
  },
}));
vi.mock('./desktop/update.js', () => ({ shellUpdateDeps: async () => ({}), updateBar: () => ({}), offerUpdate: async () => void did.push('update check') }));
vi.mock('./desktop/profileFile.js', () => ({ profileFile: async () => ({ read: async () => (did.push('profile'), null), write: async () => {} }) }));
vi.mock('./desktop/startScreen.js', () => ({ prepareLibrary: () => (did.push('start screen'), new Promise(() => {})), savedHosts: () => [], libraryRow: () => null }));
vi.mock('./data/kvStore.js', async (original) => ({ ...(await original<object>()), defaultStore: () => ({ get: async () => undefined, set: async () => {}, delete: async () => {}, keys: async () => [], entries: async () => [] }) }));

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('starting the desktop app', () => {
  it('looks for an update before anything a broken theme could stop, and still gets to the start screen', async () => {
    const globals = fakeGlobals();
    Object.assign(globals.document, { getElementById: () => new FakeElement('div') });
    for (const [name, value] of Object.entries(globals)) vi.stubGlobal(name, value);
    vi.stubGlobal('location', { search: '', protocol: 'http:', host: 'tauri.localhost' });
    vi.stubGlobal('__TAURI_INTERNALS__', {});
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    await import('./main.js');
    await vi.waitFor(() => expect(did).toContain('start screen'));
    expect(did).toContain('update check');
    expect(did.indexOf('update check')).toBeLessThan(did.indexOf('cosmetics'));
    expect(errors).toHaveBeenCalledTimes(1);
  });
});
