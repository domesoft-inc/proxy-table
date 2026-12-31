import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMemoryStore } from '../data/kvStore.js';
import { createMyDecks, emptyDeck } from '../data/myDecks.js';
import { chosenDeckFolder } from './deckCopies.js';
import { chooseDeckFolder, keepDeckCopies, stopDeckCopies } from './deckFolder.js';
import { memoryDisk } from './disk.js';
import { putAll } from './exportDecks.js';

const shell = vi.hoisted(() => ({ files: new Map<string, string>(), calls: 0, pick: null as string | null, slow: false }));
vi.mock('@tauri-apps/plugin-dialog', () => ({ open: async () => shell.pick }));
vi.mock('@tauri-apps/api/path', () => ({ documentDir: async () => 'C:\\Users\\Ann\\Documents' }));
vi.mock('@tauri-apps/plugin-fs', () => {
  const use = <T>(value: T): Promise<T> => (shell.calls++, Promise.resolve(value));
  return {
    readDir: (dir: string) => use([...shell.files.keys()].filter((f) => f.startsWith(dir + '\\')).map((f) => ({ name: f.slice(dir.length + 1), isDirectory: false }))),
    exists: (path: string) => use(shell.files.has(path)),
    readTextFile: (path: string) => use(shell.files.get(path)!),
    writeTextFile: async (path: string, text: string) => {
      // There at once, and said to be written only later, as on a slow drive.
      await use(void shell.files.set(path, text));
      if (shell.slow) await new Promise((resolve) => setTimeout(resolve, 40));
    },
    remove: (path: string) => use(void shell.files.delete(path)),
  };
});

const deck = (name: string) => ({ ...emptyDeck(name, 1), entries: [{ zone: 'main' as const, count: 2, name: 'Plains', set: '', num: '' }] });
const settled = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 20));

describe('copies of decks', () => {
  const store = createMemoryStore();
  beforeEach(() => {
    const kept = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) });
    vi.stubGlobal('addEventListener', () => {});
    vi.stubGlobal('removeEventListener', () => {});
    shell.files.clear();
    shell.calls = 0;
  });
  afterEach(async () => {
    await stopDeckCopies(store);
    vi.unstubAllGlobals();
  });

  it('touch no folder until the player chooses one', async () => {
    await keepDeckCopies(store);
    await createMyDecks(store).save(deck('Harbor'));
    await settled();
    expect(shell.calls).toBe(0);
    shell.pick = null;
    expect(await chooseDeckFolder(store)).toBe(false);
    await settled();
    expect(shell.calls).toBe(0);
  });

  it('go to the chosen folder, then to another, and stop when told', async () => {
    const mine = createMemoryStore();
    const decks = createMyDecks(mine);
    await decks.save(deck('Harbor'));
    shell.pick = 'D:\\Decks';
    expect(await chooseDeckFolder(mine)).toBe(true);
    await settled();
    expect([...shell.files.keys()]).toEqual(['D:\\Decks\\Harbor.cod']);
    // A file of the same name in the other folder is somebody else's: kept, and not taken for an edit of the deck.
    shell.files.set('E:\\Other\\Harbor.cod', shell.files.get('D:\\Decks\\Harbor.cod')!.replace('number="2"', 'number="9"'));
    const theirs = shell.files.get('E:\\Other\\Harbor.cod')!;
    shell.pick = 'E:\\Other';
    await chooseDeckFolder(mine);
    await settled();
    expect(shell.files.get('E:\\Other\\Harbor.cod')).toBe(theirs);
    expect(shell.files.has('E:\\Other\\Harbor (2).cod')).toBe(true);
    expect((await decks.list()).length).toBe(2);
    await stopDeckCopies(mine);
    expect(chosenDeckFolder()).toBeNull();
    const before = shell.files.size;
    await decks.save(deck('Hearth'));
    await settled();
    expect(shell.files.size).toBe(before);
  });

  it('stop at once, also with decks still waiting to be written', async () => {
    const mine = createMemoryStore();
    const decks = createMyDecks(mine);
    for (let n = 0; n < 30; n++) await decks.save(deck('Deck ' + n));
    shell.pick = 'D:\\Many';
    await chooseDeckFolder(mine);
    await stopDeckCopies(mine);
    const written = shell.files.size;
    expect(written).toBeLessThan(30);
    await settled();
    // The one being written may still finish.
    expect(shell.files.size).toBeLessThanOrEqual(written + 1);
  });

  it('are written once when the same folder is picked again', async () => {
    const mine = createMemoryStore();
    await createMyDecks(mine).save(deck('Harbor'));
    shell.pick = 'D:\\Same';
    await Promise.all([chooseDeckFolder(mine), chooseDeckFolder(mine)]);
    await chooseDeckFolder(mine);
    await settled();
    expect([...shell.files.keys()]).toEqual(['D:\\Same\\Harbor.cod']);
  });

  it('are brought up to date when the same folder is picked again', async () => {
    const mine = createMemoryStore();
    await createMyDecks(mine).save(deck('Harbor'));
    shell.pick = 'D:\\Same';
    await chooseDeckFolder(mine);
    await settled();
    shell.files.clear();
    await chooseDeckFolder(mine);
    expect([...shell.files.keys()]).toEqual(['D:\\Same\\Harbor.cod']);
  });

  it('are not made twice when they are stopped and started again during a write', async () => {
    const mine = createMemoryStore();
    const decks = createMyDecks(mine);
    await decks.save(deck('Harbor'));
    shell.pick = 'D:\\Slow';
    shell.slow = true;
    await chooseDeckFolder(mine);
    await new Promise((resolve) => setTimeout(resolve, 5));
    await stopDeckCopies(mine);
    await chooseDeckFolder(mine);
    await new Promise((resolve) => setTimeout(resolve, 100));
    shell.slow = false;
    expect([...shell.files.keys()]).toEqual(['D:\\Slow\\Harbor.cod']);
    expect(await decks.list()).toHaveLength(1);
  });

  it('are never kept in a Cockatrice folder', async () => {
    for (const pick of ['C:\\Users\\Ann\\AppData\\Local\\Cockatrice\\Cockatrice\\decks', 'D:\\Cockatrice Portable\\data\\decks', 'D:/games/cockatrice-2.10/decks']) {
      shell.pick = pick;
      await expect(chooseDeckFolder(store)).rejects.toThrow('Cockatrice');
      expect(chosenDeckFolder()).toBeNull();
    }
    expect(shell.calls).toBe(0);
  });
});

describe('Export all', () => {
  it('writes over nothing, and makes no second file that says the same', async () => {
    const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);
    const disk = memoryDisk({ 'harbor.cod': bytes('older'), 'Hearth.cod': bytes('hearth') });
    const files = [{ name: 'Harbor.cod', text: 'harbor' }, { name: 'Hearth.cod', text: 'hearth' }];
    await putAll(disk, files);
    await putAll(disk, files);
    expect([...disk.files].map(([name, b]) => [name, new TextDecoder().decode(b)])).toEqual([['harbor.cod', 'older'], ['Hearth.cod', 'hearth'], ['Harbor (2).cod', 'harbor']]);
  });
});
