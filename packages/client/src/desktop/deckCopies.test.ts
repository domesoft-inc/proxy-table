import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMemoryStore } from '../data/kvStore.js';
import { createMyDecks, emptyDeck } from '../data/myDecks.js';
import { chosenDeckFolder } from './deckCopies.js';
import { chooseDeckFolder, folderRead, keepDeckCopies, showDeckFile, showLibraryDecks, stopDeckCopies } from './deckFolder.js';
import { memoryDisk } from './disk.js';
import { putAll } from './exportDecks.js';

const shell = vi.hoisted(() => ({ files: new Map<string, string>(), calls: 0, pick: null as string | null, slow: false, own: null as string | null, shown: [] as string[] }));
vi.mock('@tauri-apps/plugin-dialog', () => ({ open: async () => shell.pick }));
vi.mock('@tauri-apps/api/path', () => ({
  documentDir: async () => 'C:\\Users\\Ann\\Documents',
  appLocalDataDir: async () => shell.own ?? Promise.reject(new Error('no folder')),
}));
vi.mock('@tauri-apps/plugin-opener', () => ({ revealItemInDir: async (path: string) => void shell.shown.push(path) }));
vi.mock('@tauri-apps/plugin-fs', () => {
  const use = <T>(value: T): Promise<T> => (shell.calls++, Promise.resolve(value));
  return {
    mkdir: async () => {},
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
    shell.own = null;
    shell.shown = [];
  });
  afterEach(async () => {
    await stopDeckCopies(store);
    await settled();
    vi.unstubAllGlobals();
  });

  it('are in the app’s own folder until the player chooses one, where they can be shown', async () => {
    shell.own = 'C:\\App';
    const mine = createMemoryStore();
    const decks = createMyDecks(mine);
    await keepDeckCopies(mine);
    const harbor = { ...deck('Harbor'), id: 'harbor' };
    await decks.save(deck('Anchor'));
    await decks.save(harbor);
    // Not waited for: showing a deck writes the file it still lacks.
    await showDeckFile(mine, 'harbor');
    expect([...shell.files.keys()].sort()).toEqual(['C:\\App\\decks\\Anchor.cod', 'C:\\App\\decks\\Harbor.cod']);
    await showDeckFile(mine);
    expect(shell.shown).toEqual(['C:\\App\\decks\\Harbor.cod', 'C:\\App\\decks\\Anchor.cod']);
    await expect(showDeckFile(mine, 'nobody')).rejects.toThrow('no file yet');
    // Another folder takes over, and leaving it comes back to the app's own.
    shell.pick = 'D:\\Decks';
    await chooseDeckFolder(mine);
    await showDeckFile(mine, 'harbor');
    expect(shell.shown.at(-1)).toBe('D:\\Decks\\Harbor.cod');
    await stopDeckCopies(mine);
    await showDeckFile(mine, 'harbor');
    expect(shell.shown.at(-1)).toBe('C:\\App\\decks\\Harbor.cod');
    expect((await decks.list()).length).toBe(2);
  });

  it('are shown in the card folder too, and an empty folder shows itself', async () => {
    shell.own = 'C:\\App';
    await showLibraryDecks();
    shell.files.set('C:\\App\\library\\decks\\Gale.cod', 'x');
    await showLibraryDecks();
    expect(shell.shown).toEqual(['C:\\App\\library\\decks', 'C:\\App\\library\\decks\\Gale.cod']);
  });

  it('touch no folder of the player’s until they choose one', async () => {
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

  it('are not made twice when another folder was chosen in between, during a write', async () => {
    const mine = createMemoryStore();
    const decks = createMyDecks(mine);
    await decks.save(deck('Harbor'));
    shell.pick = 'D:\\First';
    shell.slow = true;
    await chooseDeckFolder(mine);
    await new Promise((resolve) => setTimeout(resolve, 5));
    shell.slow = false;
    shell.pick = 'D:\\Second';
    await chooseDeckFolder(mine);
    shell.pick = 'D:\\First';
    await chooseDeckFolder(mine);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect([...shell.files.keys()].filter((f) => f.startsWith('D:\\First'))).toEqual(['D:\\First\\Harbor.cod']);
    expect(await decks.list()).toHaveLength(1);
  });

  it('are among My decks once the chosen folder was read, for the list to be drawn again', async () => {
    const other = createMemoryStore();
    shell.pick = 'D:\\Full';
    await createMyDecks(other).save(deck('Harbor'));
    await chooseDeckFolder(other);
    await settled();
    await stopDeckCopies(other);
    const mine = createMemoryStore();
    await chooseDeckFolder(mine);
    await folderRead();
    expect((await createMyDecks(mine).list()).map((d) => d.name)).toEqual(['Harbor']);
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
