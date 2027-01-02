import { onDeckReplaced } from '../data/myDecks.js';
import { describe, expect, it } from 'vitest';
import { createMemoryStore as memoryStore } from '../data/kvStore.js';
import { writeCod } from '@proxytable/shared';
import { createMyDecks, emptyDeck, onDeckSaved, storedToDeckList } from '../data/myDecks.js';
import { deckFolder, type DeckFolder } from './deckFolder.js';

function folder(files: Record<string, string> = {}): DeckFolder & { files: Map<string, string> } {
  const kept = new Map(Object.entries(files));
  return {
    files: kept,
    list: async () => [...kept.keys()],
    read: async (name) => kept.get(name)!,
    exists: async (name) => kept.has(name),
    write: async (name, text) => void kept.set(name, text),
    remove: async (name) => void kept.delete(name),
  };
}
const named = (name: string) => ({ ...emptyDeck(name, 1), entries: [{ zone: 'main' as const, count: 2, name: 'Plains', set: '', num: '' }] });

describe('the folder for deck copies', () => {
  it('writes a .cod file for each saved deck', async () => {
    const at = folder();
    await deckFolder(at, memoryStore()).save(named('Harbor'));
    expect([...at.files.keys()]).toEqual(['Harbor.cod']);
    expect(at.files.get('Harbor.cod')).toContain('Plains');
  });

  it('follows a rename, without leaving the old file', async () => {
    const at = folder();
    const save = deckFolder(at, memoryStore()).save;
    const deck = named('Harbor');
    await save(deck);
    await save({ ...deck, name: 'Hearth' });
    expect([...at.files.keys()]).toEqual(['Hearth.cod']);
  });

  it('never writes over a file that is not this deck’s', async () => {
    const at = folder({ 'Harbor.cod': 'mine' });
    const save = deckFolder(at, memoryStore()).save;
    const deck = named('Harbor');
    await Promise.all([save(deck), save(deck), save(named('Harbor'))]);
    expect(at.files.get('Harbor.cod')).toBe('mine');
    expect([...at.files.keys()].sort()).toEqual(['Harbor (2).cod', 'Harbor (3).cod', 'Harbor.cod']);
  });

  const cod = (name: string, card: string) => writeCod(storedToDeckList({ ...named(name), entries: [{ zone: 'main', count: 1, name: card, set: '', num: '' }] }));

  it('takes in a .cod file put there by hand, once, and leaves it as it is', async () => {
    const at = folder({ 'From a friend.cod': cod('', 'Forest'), 'notes.txt': 'x', 'broken.cod': 'not xml <' });
    const store = memoryStore();
    const decks = createMyDecks(store);
    const both = deckFolder(at, store);
    const off = onDeckSaved(both.save, () => {});
    await both.scan();
    await both.scan();
    off();
    expect((await decks.list()).map((d) => d.name)).toEqual(['From a friend']);
    expect(at.files.get('From a friend.cod')).toBe(cod('', 'Forest'));
    expect(at.files.size).toBe(3);
  });

  it('keeps a file the player has replaced, and reads it as another deck', async () => {
    const at = folder();
    const store = memoryStore();
    const decks = createMyDecks(store);
    const both = deckFolder(at, store);
    const deck = named('Harbor');
    await decks.save(deck);
    await both.save(deck);
    at.files.set('Harbor.cod', cod('Harbor', 'Forest'));
    await both.save(deck);
    expect(at.files.get('Harbor.cod')).toBe(cod('Harbor', 'Forest'));
    expect(at.files.has('Harbor (2).cod')).toBe(true);
    await both.scan();
    expect((await decks.list()).map((d) => d.name).sort()).toEqual(['Harbor', 'Harbor (2)']);
  });

  it('removes the file of a deleted deck, unless the player changed it', async () => {
    const at = folder();
    const store = memoryStore();
    const decks = createMyDecks(store);
    const both = deckFolder(at, store);
    const deck = named('Harbor');
    const other = named('Hearth');
    const off = onDeckSaved(both.save, () => {}, both.remove);
    await decks.save(deck);
    await decks.save(other);
    await both.scan();
    at.files.set('Hearth.cod', cod('Hearth', 'Forest'));
    await decks.remove(deck.id);
    await decks.remove(other.id);
    await both.scan();
    off();
    expect([...at.files.keys()]).toEqual(['Hearth.cod']);
    expect((await decks.list()).map((d) => d.name)).toEqual([]);
  });

  it('never removes or writes over a file the player put there', async () => {
    const mine = cod('Cool Deck', 'Forest');
    const at = folder({ 'my list v2.cod': mine });
    const store = memoryStore();
    const decks = createMyDecks(store);
    const both = deckFolder(at, store);
    await both.scan();
    const [info] = await decks.list();
    const deck = (await decks.load(info!.id))!;
    await both.save(deck);
    expect([...at.files.keys()]).toEqual(['my list v2.cod']);
    await both.save({ ...deck, name: 'Cooler Deck' });
    expect(at.files.get('my list v2.cod')).toBe(mine);
    expect(at.files.has('Cooler Deck.cod')).toBe(true);
    await both.scan();
    expect(await decks.list()).toHaveLength(1);
  });

  it('brings a hand edit into the same deck, however often', async () => {
    const at = folder();
    const store = memoryStore();
    const decks = createMyDecks(store);
    const both = deckFolder(at, store);
    const deck = named('Harbor');
    await decks.save(deck);
    await both.save(deck);
    for (const card of ['Forest', 'Island']) {
      at.files.set('Harbor.cod', cod('Harbor', card));
      await both.scan();
    }
    expect(await decks.list()).toHaveLength(1);
    expect((await decks.load(deck.id))!.entries.map((e) => e.name)).toEqual(['Island']);
  });

  describe('a file renamed by hand', () => {
    const rename = (at: ReturnType<typeof folder>, from: string, to: string): void => {
      at.files.set(to, at.files.get(from)!);
      at.files.delete(from);
    };
    const setUp = async () => {
      const at = folder();
      const store = memoryStore();
      const decks = createMyDecks(store);
      const both = deckFolder(at, store);
      const deck = named('Harbor');
      await decks.save(deck);
      await both.save(deck);
      return { at, decks, both, deck };
    };

    it('is still the file of the same deck, and keeps its new name', async () => {
      const { at, decks, both, deck } = await setUp();
      rename(at, 'Harbor.cod', 'old list.cod');
      await both.scan();
      await both.scan();
      expect((await decks.list()).map((d) => d.name)).toEqual(['Harbor']);
      const more = { ...deck, comments: 'more' };
      await decks.save(more);
      await both.save(more);
      expect([...at.files.keys()]).toEqual(['old list.cod']);
      expect(at.files.get('old list.cod')).toContain('more');
      // An edit by hand is still read into it.
      at.files.set('old list.cod', cod('Harbor', 'Forest'));
      await both.scan();
      expect((await decks.load(deck.id))!.entries.map((e) => e.name)).toEqual(['Forest']);
      // Renamed here, the file follows as any other does.
      await both.save({ ...(await decks.load(deck.id))!, name: 'Hearth' });
      expect([...at.files.keys()]).toEqual(['Hearth.cod']);
    });

    it('is found again when the deck changes, or is deleted, before the folder is looked at', async () => {
      const changed = await setUp();
      rename(changed.at, 'Harbor.cod', 'harbor.cod');
      await changed.both.save({ ...changed.deck, comments: 'more' });
      expect([...changed.at.files.keys()]).toEqual(['harbor.cod']);
      const deleted = await setUp();
      rename(deleted.at, 'Harbor.cod', 'old list.cod');
      await deleted.decks.remove(deleted.deck.id);
      await deleted.both.remove(deleted.deck.id);
      await deleted.both.scan();
      expect([deleted.at.files.size, (await deleted.decks.list()).length]).toEqual([0, 0]);
    });

    it('is the player\'s own still when it was before', async () => {
      const at = folder({ 'my list.cod': cod('Cool Deck', 'Forest') });
      const store = memoryStore();
      const both = deckFolder(at, store);
      await both.scan();
      rename(at, 'my list.cod', 'my list v2.cod');
      await both.scan();
      const decks = await createMyDecks(store).list();
      expect(decks).toHaveLength(1);
      await both.remove(decks[0]!.id);
      expect([...at.files.keys()]).toEqual(['my list v2.cod']);
    });

    describe('while the player has a file of their own that says the same', () => {
      /** The app's Harbor.cod and the player's copy of it, both known. */
      const withCopy = async () => {
        const all = await setUp();
        all.at.files.set('backup.cod', all.at.files.get('Harbor.cod')!);
        await all.both.scan();
        return all;
      };

      for (const order of ['the copy', 'the app’s file']) {
        it('is nobody’s but the player’s when both were renamed, with ' + order + ' listed first', async () => {
          const { at, decks, both } = await withCopy();
          const renames: [string, string][] = [['backup.cod', 'backup v2.cod'], ['Harbor.cod', 'Harbor v2.cod']];
          for (const [from, to] of order === 'the copy' ? renames : renames.reverse()) rename(at, from, to);
          await both.scan();
          for (const { id } of await decks.list()) {
            await decks.remove(id);
            await both.remove(id);
          }
          expect([...at.files.keys()].sort()).toEqual(['Harbor v2.cod', 'backup v2.cod']);
          // Nor do the deleted decks come back from them.
          await both.scan();
          expect(await decks.list()).toEqual([]);
        });
      }

      it('is the player’s when it could be either of two that are gone', async () => {
        const { at, both, deck } = await withCopy();
        rename(at, 'backup.cod', 'backup v2.cod');
        at.files.delete('Harbor.cod');
        await both.remove(deck.id);
        expect([...at.files.keys()]).toEqual(['backup v2.cod']);
      });

      it('is the player’s also when the copy’s own deck was deleted before', async () => {
        const { at, decks, both, deck } = await withCopy();
        const copy = (await decks.list()).find((d) => d.id !== deck.id)!;
        await decks.remove(copy.id);
        await both.remove(copy.id);
        rename(at, 'backup.cod', 'backup v2.cod');
        at.files.delete('Harbor.cod');
        await both.remove(deck.id);
        expect([...at.files.keys()]).toEqual(['backup v2.cod']);
      });

      it('is followed when only one of the two was renamed', async () => {
        const { at, decks, both, deck } = await withCopy();
        rename(at, 'Harbor.cod', 'Harbor v2.cod');
        await both.scan();
        expect(await decks.list()).toHaveLength(2);
        await both.remove(deck.id);
        expect([...at.files.keys()]).toEqual(['backup.cod']);
      });
    });

    it('is the player’s when one file is gone and two new ones say the same', async () => {
      const { at, both, deck } = await setUp();
      const text = at.files.get('Harbor.cod')!;
      at.files.delete('Harbor.cod');
      at.files.set('one.cod', text);
      at.files.set('two.cod', text);
      await both.remove(deck.id);
      expect([...at.files.keys()]).toEqual(['one.cod', 'two.cod']);
    });

    it('is followed for each of two decks renamed at once', async () => {
      const { at, decks, both } = await setUp();
      const other = named('Hearth');
      await decks.save(other);
      await both.save(other);
      rename(at, 'Harbor.cod', 'a.cod');
      rename(at, 'Hearth.cod', 'b.cod');
      await both.scan();
      expect(await decks.list()).toHaveLength(2);
      await both.remove(other.id);
      expect([...at.files.keys()]).toEqual(['a.cod']);
    });

    it('is another deck when it is a copy, or says something else', async () => {
      const copied = await setUp();
      copied.at.files.set('Copy.cod', copied.at.files.get('Harbor.cod')!);
      await copied.both.scan();
      expect(await copied.decks.list()).toHaveLength(2);
      const edited = await setUp();
      edited.at.files.delete('Harbor.cod');
      edited.at.files.set('Other.cod', cod('Harbor', 'Forest'));
      await edited.both.scan();
      expect(await edited.decks.list()).toHaveLength(2);
    });
  });

  it('knows the decks in a folder they were exported to, and makes no second ones of them', async () => {
    const store = memoryStore();
    const decks = createMyDecks(store);
    const [harbor, hearth] = [named('Harbor'), named('Hearth')];
    for (const d of [harbor, hearth]) await decks.save(d);
    const exported = { 'Harbor.cod': writeCod(storedToDeckList(harbor)), 'my hearth.cod': writeCod(storedToDeckList(hearth)) };
    const at = folder(exported);
    const both = deckFolder(at, store);
    await both.scan();
    await both.fill();
    await both.scan();
    expect((await decks.list()).map((d) => d.name).sort()).toEqual(['Harbor', 'Hearth']);
    expect(Object.fromEntries(at.files)).toEqual(exported);
    // They are still the player's own files: neither written over nor removed.
    await both.save({ ...harbor, comments: 'later' });
    await both.remove(hearth.id);
    expect(at.files.get('Harbor.cod')).toBe(exported['Harbor.cod']);
    expect([...at.files.keys()].sort()).toEqual(['Harbor (2).cod', 'Harbor.cod', 'my hearth.cod']);
  });

  it('writes the other decks when one cannot be written, and says so', async () => {
    const at = folder();
    const store = memoryStore();
    for (const name of ['Harbor', 'Hearth', 'Mill']) await createMyDecks(store).save(named(name));
    const write = at.write;
    at.write = async (name, text) => {
      if (name === 'Hearth.cod') throw new Error('denied');
      return write(name, text);
    };
    await expect(deckFolder(at, store).fill()).rejects.toThrow('denied');
    expect([...at.files.keys()].sort()).toEqual(['Harbor.cod', 'Mill.cod']);
  });

  it('makes up for a copy it missed once the folder is back', async () => {
    const at = folder();
    const store = memoryStore();
    const decks = createMyDecks(store);
    const both = deckFolder(at, store);
    const list = at.list;
    at.list = async () => {
      throw new Error('no such drive');
    };
    const deck = named('Harbor');
    await decks.save(deck);
    await expect(both.save(deck)).rejects.toThrow('no such drive');
    await expect(both.scan()).rejects.toThrow('no such drive');
    at.list = list;
    await both.scan();
    expect([...at.files.keys()]).toEqual(['Harbor.cod']);
  });

  it('gives a file to every deck that has none', async () => {
    const at = folder();
    const store = memoryStore();
    const decks = createMyDecks(store);
    await decks.save(named('Harbor'));
    await decks.save(named('Hearth'));
    const both = deckFolder(at, store);
    await both.scan();
    await both.fill();
    await both.fill();
    expect([...at.files.keys()].sort()).toEqual(['Harbor.cod', 'Hearth.cod']);
  });

  it('brings a file up to date with a deck saved while no copies were kept', async () => {
    const at = folder();
    const store = memoryStore();
    const decks = createMyDecks(store);
    const deck = named('Harbor');
    await decks.save(deck);
    await deckFolder(at, store).fill();
    await decks.save({ ...deck, comments: 'later' });
    const again = deckFolder(at, store);
    await again.scan();
    await again.fill();
    expect([...at.files.keys()]).toEqual(['Harbor.cod']);
    expect(at.files.get('Harbor.cod')).toContain('later');
  });

  it('takes no empty file of the player’s for one it could not write', async () => {
    const at = folder({ 'Mine.cod': '' });
    const write = at.write;
    at.write = async () => { throw new Error('no room'); };
    const both = deckFolder(at, memoryStore());
    await expect(both.save(named('Harbor'))).rejects.toThrow('no room');
    at.write = write;
    await both.save(named('Harbor'));
    expect([at.files.get('Mine.cod'), at.files.has('Harbor.cod')]).toEqual(['', true]);
  });

  it('never cuts an emoji in half to make a name fit', async () => {
    const at = folder();
    const save = deckFolder(at, memoryStore()).save;
    for (const n of [75, 79]) for (let i = 0; i < 2; i++) await save(named('x'.repeat(n) + '\u{1F525}'.repeat(4)));
    expect(at.files.size).toBe(4);
    for (const name of at.files.keys()) expect(encodeURIComponent(name)).toContain('.cod');
  });

  it('numbers a second file for a very long name', async () => {
    const at = folder();
    const save = deckFolder(at, memoryStore()).save;
    await save(named('x'.repeat(120)));
    await save(named('x'.repeat(120)));
    expect(at.files.size).toBe(2);
  });

  it('keeps the file name when only the capitals change', async () => {
    const at = folder();
    const save = deckFolder(at, memoryStore()).save;
    const deck = named('Harbor');
    await save(deck);
    await save({ ...deck, name: 'harbor' });
    expect([...at.files.keys()]).toEqual(['Harbor.cod']);
  });

  it('reads a file again when keeping its deck failed', async () => {
    const at = folder({ 'Harbor.cod': cod('Harbor', 'Forest') });
    const store = memoryStore();
    const set = store.set.bind(store);
    let fail = true;
    store.set = async (key, value) => {
      if (fail && key.startsWith('mydecks:deck:')) {
        fail = false;
        throw new Error('no room');
      }
      return set(key, value);
    };
    const both = deckFolder(at, store);
    await both.scan();
    await both.scan();
    expect(await createMyDecks(store).list()).toHaveLength(1);
  });

  it('keeps a save made while the folder was being read', async () => {
    const at = folder();
    const store = memoryStore();
    const decks = createMyDecks(store);
    const both = deckFolder(at, store);
    const deck = named('Harbor');
    await decks.save(deck);
    await both.save(deck);
    at.files.set('Harbor.cod', cod('Harbor', 'Forest'));
    const get = store.get.bind(store);
    let once = true;
    store.get = async <T,>(key: string) => {
      if (once && key === 'mydecks:index') {
        once = false;
        await decks.save({ ...deck, comments: 'just saved' });
      }
      return get<T>(key);
    };
    await both.scan();
    expect((await decks.load(deck.id))!.comments).toBe('just saved');
    expect(await decks.list()).toHaveLength(2);
  });

  it('keeps counting past four digits for a long name', async () => {
    const at = folder();
    let looks = 0;
    at.exists = async (name) => {
      if (++looks > 20000) throw new Error('the numbers repeat');
      return !name.includes('(10000)');
    };
    await deckFolder(at, memoryStore()).save(named('x'.repeat(120)));
    expect([...at.files.keys()][0]).toContain('(10000).cod');
  });

  it('keeps a save made while the stored deck was being read', async () => {
    const at = folder();
    const store = memoryStore();
    const decks = createMyDecks(store);
    const both = deckFolder(at, store);
    const deck = named('Harbor');
    await decks.save(deck);
    await both.save(deck);
    at.files.set('Harbor.cod', cod('Harbor', 'Forest'));
    const get = store.get.bind(store);
    let once = true;
    store.get = async <T,>(key: string) => {
      const value = await get<T>(key);
      if (once && key === 'mydecks:deck:' + deck.id) {
        once = false;
        await decks.save({ ...deck, comments: 'just saved' });
      }
      return value;
    };
    await both.scan();
    expect((await decks.load(deck.id))!.comments).toBe('just saved');
    expect(await decks.list()).toHaveLength(2);
  });

  it('tells the editor even when the record of the file cannot be written', async () => {
    const at = folder();
    const store = memoryStore();
    const decks = createMyDecks(store);
    const both = deckFolder(at, store);
    const deck = named('Harbor');
    await decks.save(deck);
    await both.save(deck);
    at.files.set('Harbor.cod', cod('Harbor', 'Forest'));
    const set = store.set.bind(store);
    let fail = true;
    store.set = async (key, value) => {
      if (fail && key === 'mydecks:files') {
        fail = false;
        throw new Error('no room');
      }
      return set(key, value);
    };
    const told: string[] = [];
    const off = onDeckReplaced((d) => told.push(d.id));
    await both.scan();
    off();
    expect(told).toEqual([deck.id]);
  });

  it('takes a change once when the list of decks cannot be written', async () => {
    const at = folder();
    const store = memoryStore();
    const decks = createMyDecks(store);
    const both = deckFolder(at, store);
    const deck = named('Harbor');
    await decks.save(deck);
    await both.save(deck);
    at.files.set('Harbor.cod', cod('Harbor', 'Forest'));
    const set = store.set.bind(store);
    store.set = async (key, value) => {
      if (key === 'mydecks:index') throw new Error('no room');
      return set(key, value);
    };
    let told = 0;
    const off = onDeckReplaced(() => told++);
    await both.scan();
    expect((await decks.load(deck.id))!.entries.map((e) => e.name)).toEqual(['Forest']);
    store.set = set;
    await both.scan();
    off();
    expect(told).toBe(1);
    expect(await decks.list()).toHaveLength(1);
  });

  it('keeps the newer save in the list when the write before it has to be tried again', async () => {
    const store = memoryStore();
    const decks = createMyDecks(store);
    const deck = named('Harbor');
    await decks.save(deck);
    const set = store.set.bind(store);
    let newer: Promise<void> | undefined;
    store.set = async (key, value) => {
      if (key === 'mydecks:index' && !newer) {
        newer = decks.save({ ...deck, name: 'New Harbor' });
        await Promise.resolve();
        throw new Error('no room');
      }
      return set(key, value);
    };
    await decks.replace({ ...deck, comments: 'from the file' }, () => true);
    await newer;
    expect((await decks.list()).map((d) => d.name)).toEqual(['New Harbor']);
  });

  it('is told of every save of My decks, and a failing copy does not fail the save', async () => {
    const seen: string[] = [];
    const failed: unknown[] = [];
    const off = onDeckSaved(
      async (d) => {
        seen.push(d.name);
        throw new Error('disk full');
      },
      (e) => failed.push(e),
    );
    const decks = createMyDecks(memoryStore());
    const deck = named('Harbor');
    await decks.save(deck);
    await Promise.resolve();
    off();
    expect(seen).toEqual(['Harbor']);
    expect(failed).toHaveLength(1);
    expect(await decks.load(deck.id)).toBeDefined();
  });
});

describe('deck files that are in use', () => {
  const big = (name: string, n: number) => ({ ...emptyDeck(name, 1), entries: Array.from({ length: n }, (_, i) => ({ zone: 'main' as const, count: 1, name: 'Invented Card ' + i, set: '', num: '' })) });
  function kept() {
    const at = folder();
    const store = memoryStore();
    const decks = createMyDecks(store);
    const copies = deckFolder(at, store);
    return { at, decks, copies, off: onDeckSaved(copies.save, () => {}, copies.remove) };
  }

  it('makes no second deck of a renamed one whose old file could not be removed, and removes it later', async () => {
    const { at, decks, copies, off } = kept();
    const remove = at.remove;
    const deck = named('Harbor');
    await decks.save(deck);
    await copies.scan();
    at.remove = async () => { throw new Error('in use'); };
    await decks.rename(deck.id, 'Hearth');
    for (let i = 0; i < 3; i++) await copies.scan();
    expect((await decks.list()).map((d) => d.name)).toEqual(['Hearth']);
    expect([...at.files.keys()].sort()).toEqual(['Harbor.cod', 'Hearth.cod']);
    at.remove = remove;
    await copies.scan();
    expect([...at.files.keys()]).toEqual(['Hearth.cod']);
    expect((await decks.list()).map((d) => d.name)).toEqual(['Hearth']);
    off();
  });

  it('keeps such an old file once the player has changed it, as a deck of its own', async () => {
    const { at, decks, copies, off } = kept();
    const remove = at.remove;
    const deck = named('Harbor');
    await decks.save(deck);
    await copies.scan();
    at.remove = async () => { throw new Error('in use'); };
    await decks.rename(deck.id, 'Hearth');
    at.remove = remove;
    at.files.set('Harbor.cod', writeCod(storedToDeckList(big('Harbor', 5))));
    await copies.scan();
    expect([...at.files.keys()].sort()).toEqual(['Harbor.cod', 'Hearth.cod']);
    expect((await decks.list()).length).toBe(2);
    off();
  });

  it('does not take a file still being copied for a smaller deck', async () => {
    const { at, decks, copies, off } = kept();
    await decks.save(big('Harbor', 100));
    await copies.scan();
    const whole = at.files.get('Harbor.cod')!;
    at.files.set('Harbor.cod', whole.slice(0, whole.lastIndexOf('<card', whole.indexOf('Invented Card 40'))));
    await copies.scan().catch(() => {});
    expect((await decks.list()).map((d) => d.cards)).toEqual([100]);
    at.files.set('Harbor.cod', whole);
    await copies.scan();
    expect((await decks.list()).map((d) => d.cards)).toEqual([100]);
    off();
  });
});

describe('a deck file when the app is closed in the middle', () => {
  /** A store that keeps copies, as the real one does, and can stop taking in the record of the files. */
  function table() {
    const at = folder();
    const store = memoryStore();
    const get = store.get.bind(store);
    store.get = (async (k: string) => structuredClone(await get(k))) as typeof store.get;
    return { at, store, decks: createMyDecks(store) };
  }

  it.each([['edited', false, false], ['renamed', true, false], ['edited, the file cut off', false, true], ['renamed, the file cut off', true, true]])('is still that deck’s only one: %s', async (_name, renamed, cut) => {
    const { at, store, decks } = table();
    const deck = named('Harbor');
    await decks.save(deck);
    await deckFolder(at, store).save(deck);
    const next = renamed ? { ...deck, name: 'Hearth' } : { ...deck, entries: [{ ...deck.entries[0]!, name: 'Island' }] };
    await decks.save(next);
    const set = store.set.bind(store);
    const write = at.write;
    at.write = async (name, text) => {
      await write(name, cut ? text.slice(0, text.length / 2) : text);
      store.set = async () => { throw new Error('closed'); };
      if (cut) throw new Error('closed');
    };
    await deckFolder(at, store).save(next).catch(() => {});
    store.set = set;
    at.write = write;
    const later = deckFolder(at, store);
    await later.scan();
    await later.fill();
    await later.scan();
    expect((await decks.list()).map((d) => d.name)).toEqual([next.name]);
    expect([...at.files.keys()]).toEqual([next.name + '.cod']);
    expect(at.files.get(next.name + '.cod')).toBe(writeCod(storedToDeckList(next)));
  });

  it('keeps no other deck waiting while that file cannot be read, and finishes it once it can', async () => {
    const { at, store, decks } = table();
    const deck = named('Hearth');
    await decks.save(deck);
    const { write, read } = at;
    at.write = async (name, text) => { await write(name, text.slice(0, text.length / 2)); throw new Error('closed'); };
    await deckFolder(at, store).save(deck).catch(() => {});
    at.write = write;
    at.read = async (name) => { if (name === 'Hearth.cod') throw new Error('in use'); return read(name); };
    const other = named('Harbor');
    await decks.save(other);
    const copies = deckFolder(at, store);
    await copies.save(other);
    await copies.scan();
    expect(at.files.get('Harbor.cod')).toBe(writeCod(storedToDeckList(other)));
    await expect(copies.save(deck)).rejects.toThrow('cannot be read');
    at.read = read;
    await copies.save(deck);
    await copies.scan();
    expect([...at.files.keys()].sort()).toEqual(['Harbor.cod', 'Hearth.cod']);
    expect(at.files.get('Hearth.cod')).toBe(writeCod(storedToDeckList(deck)));
    expect((await decks.list()).map((d) => d.name).sort()).toEqual(['Harbor', 'Hearth']);
  });

  it('leaves half a file alone that is not what was being written', async () => {
    const { at, store, decks } = table();
    const deck = named('Harbor');
    await decks.save(deck);
    const theirs = '<?xml version="1.0"?><cockatrice_deck version="1"><deckname>Another';
    const write = at.write;
    at.write = async (name) => { await write(name, theirs); throw new Error('closed'); };
    await deckFolder(at, store).save(deck).catch(() => {});
    at.write = write;
    await deckFolder(at, store).save(deck);
    expect([...at.files]).toEqual([['Harbor.cod', theirs], ['Harbor (2).cod', writeCod(storedToDeckList(deck))]]);
  });

  it('keeps the name the player gave a file that was cut off, also when the deck then says what it said before', async () => {
    const { at, store, decks } = table();
    const deck = named('Harbor');
    await decks.save(deck);
    await deckFolder(at, store).save(deck);
    at.files.set('Mine.cod', at.files.get('Harbor.cod')!);
    at.files.delete('Harbor.cod');
    await deckFolder(at, store).scan();
    const edited = { ...deck, entries: [{ ...deck.entries[0]!, name: 'Island' }] };
    const write = at.write;
    at.write = async (name, text) => {
      await write(name, text.slice(0, text.indexOf('<deckname') + 11));
      throw new Error('closed');
    };
    await deckFolder(at, store).save(edited).catch(() => {});
    at.write = write;
    for (const now of [edited, deck]) {
      const cut = new Map(at.files);
      const record = await store.get('mydecks:files');
      await decks.save(now);
      await deckFolder(at, store).save(now);
      expect([...at.files]).toEqual([['Mine.cod', writeCod(storedToDeckList(now))]]);
      at.files.clear();
      for (const [name, text] of cut) at.files.set(name, text);
      await store.set('mydecks:files', record);
    }
  });

  it('is removed later when the deck was deleted while something held it open', async () => {
    const { at, store, decks } = table();
    const deck = named('Harbor');
    await decks.save(deck);
    const copies = deckFolder(at, store);
    await copies.save(deck);
    const remove = at.remove;
    at.remove = async () => { throw new Error('in use'); };
    await decks.remove(deck.id);
    await copies.remove(deck.id).catch(() => {});
    at.remove = remove;
    await copies.scan();
    expect(at.files.size).toBe(0);
    expect(await decks.list()).toEqual([]);
  });
});
