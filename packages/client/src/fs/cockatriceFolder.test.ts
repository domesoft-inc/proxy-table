import { describe, expect, it, vi } from 'vitest';
import { createMemoryStore } from '../data/kvStore.js';
import { asRealHandle, fakeDir, type FakeTree } from '../testing/fakeFs.js';
import {
  findDirectory,
  findEntry,
  forgetCockatriceFolder,
  hasRememberedFolder,
  listDirectory,
  NotCockatriceFolderError,
  pickCockatriceFolder,
  reopenCockatriceFolder,
  resolveCockatriceRoot,
} from './cockatriceFolder.js';

const COCKATRICE: FakeTree = { 'cards.xml': '<x/>', customsets: {}, decks: {}, pics: { CUSTOM: { Thicket: {} } } };

describe('directory helpers', () => {
  it('lists by exact name and finds entries case-insensitively, preferring an exact-case match', async () => {
    const listing = await listDirectory(fakeDir({ 'Sol Ring  .jpg': 'x', Thicket: {}, a: 'lower', A: 'upper' }));
    expect([...listing.keys()].sort()).toEqual(['A', 'Sol Ring  .jpg', 'Thicket', 'a']);
    expect(findEntry(listing, 'thicket')?.kind).toBe('directory');
    expect(findEntry(listing, 'Sol Ring  .jpg')?.kind).toBe('file');
    expect(findEntry(listing, 'Sol Ring.jpg')).toBeUndefined();
    expect(findEntry(listing, 'A')?.name).toBe('A');
    expect(findEntry(listing, 'a')?.name).toBe('a');
  });

  it('walks nested directories and returns null for a missing one', async () => {
    const dir = fakeDir(COCKATRICE);
    expect((await findDirectory(dir, 'pics', 'custom', 'Thicket'))?.name).toBe('Thicket');
    expect(await findDirectory(dir, 'pics', 'Nope')).toBeNull();
    expect(await findDirectory(dir, 'cards.xml')).toBeNull();
  });
});

describe('resolveCockatriceRoot', () => {
  it('accepts a Cockatrice data folder as is, or descends into a child named Cockatrice', async () => {
    const dir = fakeDir(COCKATRICE);
    expect(await resolveCockatriceRoot(dir)).toBe(dir);
    expect((await resolveCockatriceRoot(fakeDir({ Cockatrice: COCKATRICE, 'other.log': 'x' }))).name).toBe('Cockatrice');
  });

  it('rejects any other folder', async () => {
    await expect(resolveCockatriceRoot(fakeDir({ 'photo.jpg': 'x' }))).rejects.toBeInstanceOf(NotCockatriceFolderError);
  });
});

describe('pickCockatriceFolder and reopenCockatriceFolder', () => {
  const permissionHandle = (initial: PermissionState, afterRequest: PermissionState = 'granted') =>
    Object.assign(fakeDir(COCKATRICE, 'Cockatrice'), {
      queryPermission: vi.fn(async () => initial),
      requestPermission: vi.fn(async () => afterRequest),
    });

  it('opens the picker in read mode with a stable id, and remembers the folder for a later visit', async () => {
    const store = createMemoryStore();
    const handle = asRealHandle(permissionHandle('granted'));
    const showDirectoryPicker = vi.fn(async () => handle);
    expect(await pickCockatriceFolder({ store, showDirectoryPicker })).toBe(handle);
    expect(showDirectoryPicker).toHaveBeenCalledWith({ id: 'cockatrice', mode: 'read' });
    expect(await reopenCockatriceFolder({ store })).toBe(handle);
  });

  it('refuses, and does not remember, a folder that is not Cockatrice data', async () => {
    const store = createMemoryStore();
    const showDirectoryPicker = async () => asRealHandle(fakeDir({ 'a.txt': 'x' }));
    await expect(pickCockatriceFolder({ store, showDirectoryPicker })).rejects.toBeInstanceOf(NotCockatriceFolderError);
    expect(await reopenCockatriceFolder({ store })).toBeNull();
  });

  it('lets a cancelled picker reject untouched', async () => {
    const cancelled = new DOMException('The user aborted a request.', 'AbortError');
    await expect(pickCockatriceFolder({ store: createMemoryStore(), showDirectoryPicker: () => Promise.reject(cancelled) })).rejects.toBe(cancelled);
  });

  it('returns null when nothing was remembered', async () => {
    expect(await reopenCockatriceFolder({ store: createMemoryStore() })).toBeNull();
  });

  it('asks for permission again when the remembered folder needs it, and returns null if refused', async () => {
    const store = createMemoryStore();
    const handle = permissionHandle('prompt', 'granted');
    await store.set('cockatrice-folder', handle);
    expect(await reopenCockatriceFolder({ store })).toBe(asRealHandle(handle));
    expect(handle.requestPermission).toHaveBeenCalledWith({ mode: 'read' });

    await store.set('cockatrice-folder', permissionHandle('prompt', 'denied'));
    expect(await reopenCockatriceFolder({ store })).toBeNull();
  });

  it('does not prompt when asked not to, and treats a prompt without a user gesture as not granted', async () => {
    const store = createMemoryStore();
    const handle = permissionHandle('prompt');
    await store.set('cockatrice-folder', handle);
    expect(await reopenCockatriceFolder({ store, prompt: false })).toBeNull();
    expect(handle.requestPermission).not.toHaveBeenCalled();

    handle.requestPermission.mockRejectedValueOnce(new DOMException('needs a user gesture', 'SecurityError'));
    expect(await reopenCockatriceFolder({ store })).toBeNull();
  });

  it('forgets the folder', async () => {
    const store = createMemoryStore();
    expect(await hasRememberedFolder({ store })).toBe(false);
    await store.set('cockatrice-folder', permissionHandle('granted'));
    expect(await hasRememberedFolder({ store })).toBe(true);
    await forgetCockatriceFolder({ store });
    expect(await hasRememberedFolder({ store })).toBe(false);
    expect(await reopenCockatriceFolder({ store })).toBeNull();
  });
});
