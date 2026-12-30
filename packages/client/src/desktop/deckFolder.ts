// The desktop app's "Proxy Table Decks" folder under the player's Documents folder. Every saved deck
// is written there as a .cod file, and a .cod file put there by hand becomes one of My decks. Deleting a
// deck removes its file. A file the player put there is never written over or removed, and a change made
// by hand to any file is read into its deck before the app writes to it again.
import { codFileName, parseCod, writeCod } from '@proxytable/shared';
import type { KeyValueStore } from '../data/kvStore.js';
import { createMyDecks, deckListToStored, freeName, deckReplaced, flushDecks, onDeckSaved, storedToDeckList, type StoredDeck } from '../data/myDecks.js';

export const DECK_FOLDER = 'Proxy Table Decks';

/** File names inside the folder. */
export interface DeckFolder {
  /** The files in the folder; none when there is no folder yet. */
  list(): Promise<string[]>;
  exists(name: string): Promise<boolean>;
  read(name: string): Promise<string>;
  write(name: string, text: string): Promise<void>;
  remove(name: string): Promise<void>;
}

/** What is known about a file in the folder, by file name. */
interface Known {
  /** The deck it belongs to; empty once that deck was deleted and the file was left. */
  id: string;
  /** The file's text as last written or read: anything else means the player changed it. */
  disk: string;
  /** The deck as it was then, written out: the same again needs no writing. */
  made: string;
  /** The player's own file: read, and never written or removed. */
  theirs?: boolean;
  /** The player gave the file its name: kept until the deck is renamed here. */
  named?: boolean;
}

const FILES_KEY = 'mydecks:files';
const textOf = (deck: StoredDeck): string => writeCod(storedToDeckList(deck));

export function deckFolder(folder: DeckFolder, store: KeyValueStore): { save(deck: StoredDeck): Promise<void>; remove(id: string): Promise<void>; scan(): Promise<void>; fill(): Promise<void> } {
  const cods = (names: readonly string[]): string[] => names.filter((name) => /\.cod$/i.test(name));

  /**
   * What is known of each file. A file that was renamed by hand is followed: one is gone and a new one
   * says exactly the same. It would be read as a second deck otherwise. Where more than one is gone or
   * new with that text, nobody can say which is the player's own: none is followed, and each new one is theirs.
   */
  const known = async (): Promise<Record<string, Known>> => {
    const files = (await store.get<Record<string, Known>>(FILES_KEY)) ?? {};
    const there = await folder.list();
    const gone = Object.entries(files).filter(([file]) => !there.includes(file));
    if (gone.every(([, about]) => about.id === '')) return files;
    const fresh: { file: string; text: string | null }[] = [];
    for (const file of cods(there)) if (!files[file]) fresh.push({ file, text: await folder.read(file).catch(() => null) });
    for (const [old, about] of gone) {
      const same = fresh.filter((f) => f.text === about.disk);
      if (about.id === '' || same.length !== 1 || gone.filter(([, other]) => other.disk === about.disk).length !== 1) continue;
      files[same[0]!.file] = { ...about, named: true };
      delete files[old];
    }
    return files;
  };

  const save = async (deck: StoredDeck): Promise<void> => {
    const files = await known();
    let old = Object.keys(files).find((file) => files[file]!.id === deck.id && !files[file]!.theirs);
    // Changed by hand while the deck changed here too: forgotten, so the next look reads it as a deck of its own.
    if (old !== undefined && (await folder.exists(old)) && (await folder.read(old)) !== files[old]!.disk) {
      delete files[old];
      old = undefined;
    }
    const made = textOf(deck);
    // The player's own file still says what the deck says: no copy is needed.
    if (old === undefined && Object.values(files).some((k) => k.theirs && k.id === deck.id && k.made === made)) return;
    if (old !== undefined && files[old]!.made === made && (await folder.exists(old))) return;
    const name = deck.name.trim() || 'Untitled deck';
    // Windows takes two names that differ only in case for one file.
    const same = (a: string, b: string | undefined): boolean => a.toLowerCase() === b?.toLowerCase();
    const taken = async (file: string): Promise<boolean> => !same(file, old) && (Object.keys(files).some((f) => same(f, file)) || (await folder.exists(file)));
    // The name the player gave the file stays while the deck keeps its own.
    const named = old !== undefined && files[old]!.named === true && parseCod(files[old]!.made).name === parseCod(made).name;
    let file = named ? old! : codFileName(name);
    const stem = file.slice(0, -'.cod'.length);
    // codFileName cuts at 80 characters, which would take the number off again.
    for (let n = 2; await taken(file); n++) {
      const suffix = ' (' + n + ')';
      file = codFileName(stem.slice(0, 80 - suffix.length).trimEnd() + suffix);
    }
    // Windows keeps the old capitals, so the old name stays the one to know it by.
    if (old !== undefined && same(old, file)) file = old;
    await folder.write(file, made);
    if (old !== undefined) {
      if (!same(old, file)) await folder.remove(old);
      delete files[old];
    }
    await store.set(FILES_KEY, { ...files, [file]: { id: deck.id, disk: made, made, ...(named ? { named } : {}) } });
  };

  const remove = async (id: string): Promise<void> => {
    const files = await known();
    for (const [file, about] of Object.entries(files)) {
      if (about.id !== id) continue;
      const text = (await folder.exists(file)) ? await folder.read(file) : undefined;
      if (text !== undefined && !about.theirs && text === about.disk) await folder.remove(file);
      // A file that stays is remembered without a deck, so that the deck does not come back from it.
      if (text !== undefined && (about.theirs || text !== about.disk)) files[file] = { id: '', disk: text, made: about.made, theirs: true };
      else delete files[file];
    }
    await store.set(FILES_KEY, files);
  };

  const scan = async (): Promise<void> => {
    const decks = createMyDecks(store);
    const there = await folder.list();
    const files = await known();
    // A file that is gone is forgotten, so that putting it back reads it again.
    for (const file of Object.keys(files)) if (!there.includes(file)) delete files[file];
    for (const file of cods(there)) {
      try {
        const text = await folder.read(file);
        const about = files[file];
        if (about?.disk === text) continue;
        const list = parseCod(text);
        if (list.entries.length === 0) continue;
        // An edit still waiting to be saved counts as a change made here.
        await flushDecks();
        const all = await decks.list();
        const linked = about?.id ? await decks.load(about.id) : undefined;
        // The deck takes the change unless it was changed here too: then the file is a deck of its own.
        let same = linked && textOf(linked) === about!.made ? linked : undefined;
        const names = all.filter((d) => d.id !== same?.id).map((d) => d.name);
        const read = deckListToStored(list, { name: freeName(list.name || same?.name || file.replace(/\.cod$/i, ''), names) });
        let deck = same ? { ...read, id: same.id, createdAt: same.createdAt } : read;
        // Saved here meanwhile: the file is a deck of its own after all.
        if (same && !(await decks.replace(deck, (stored) => textOf(stored) === about!.made))) {
          same = undefined;
          deck = { ...read, name: freeName(read.name, all.map((d) => d.name)) };
        }
        if (!same) await decks.save(deck);
        else deckReplaced(deck);
        // Recorded only once the deck is kept. The save's own request for a file is queued behind this look.
        files[file] = { id: deck.id, disk: text, made: textOf(deck), theirs: same ? about!.theirs === true : true, ...(same && about!.named ? { named: true } : {}) };
        await store.set(FILES_KEY, files);
      } catch (error) {
        // Half-copied or not a deck: looked at again next time.
        console.warn('Deck file not read: ' + file, error);
      }
    }
    await store.set(FILES_KEY, files);
  };

  /** Writes a file for every deck that has none: those made before the folder was. */
  const fill = async (): Promise<void> => {
    const decks = createMyDecks(store);
    for (const { id } of await decks.list()) {
      if (Object.values(await known()).some((k) => k.id === id)) continue;
      const deck = await decks.load(id);
      if (deck && deck.entries.length > 0) await save(deck);
    }
  };

  // One at a time: two at once could pick the same file name, or read a file twice.
  let last: Promise<unknown> = Promise.resolve();
  const queued = (job: () => Promise<void>): Promise<void> => {
    const next = last.then(job);
    last = next.catch(() => undefined);
    return next;
  };
  return { save: (deck) => queued(() => save(deck)), remove: (id) => queued(() => remove(id)), scan: () => queued(scan), fill: () => queued(fill) };
}

async function documentsFolder(): Promise<DeckFolder> {
  const fs = await import('@tauri-apps/plugin-fs');
  const base = { baseDir: fs.BaseDirectory.Document };
  const at = (name: string): string => DECK_FOLDER + '/' + name;
  const make = (): Promise<void> => fs.mkdir(DECK_FOLDER, { ...base, recursive: true });
  return {
    async list() {
      // Made at the first look, so that there is somewhere to put a file.
      await make();
      return (await fs.readDir(DECK_FOLDER, base)).filter((e) => !e.isDirectory).map((e) => e.name);
    },
    exists: (name) => fs.exists(at(name), base),
    read: (name) => fs.readTextFile(at(name), base),
    async write(name, text) {
      await make();
      await fs.writeTextFile(at(name), text, base);
    },
    async remove(name) {
      if (await fs.exists(at(name), base)) await fs.remove(at(name), base);
    },
  };
}

/** From now on decks and the Documents folder are kept together. */
export async function keepDeckCopies(store: KeyValueStore): Promise<void> {
  const both = deckFolder(await documentsFolder(), store);
  onDeckSaved(both.save, showProblem, both.remove);
  const look = (): void => void both.scan().catch((error: unknown) => console.warn('Deck folder not read', error));
  look();
  void both.fill().catch(showProblem);
  // A file is put there from another window, so coming back is when to look again.
  globalThis.addEventListener('focus', look);
}

let warning: HTMLElement | null = null;

/** A note on screen for a few seconds: the deck itself is saved, only the copy is missing. */
function showProblem(error: unknown): void {
  console.warn('Deck copy not written', error);
  if (warning) return;
  warning = document.createElement('div');
  warning.setAttribute('role', 'alert');
  warning.textContent = 'Your deck is saved, but a copy could not be written to Documents\\' + DECK_FOLDER + '.';
  warning.style.cssText = 'position:fixed;left:50%;bottom:16px;transform:translateX(-50%);z-index:1000;padding:10px 16px;border-radius:6px;background:#5a2a2a;color:#fff';
  document.body.append(warning);
  setTimeout(() => {
    warning?.remove();
    warning = null;
  }, 8000);
}
