// The folder with a file for each of the player's decks: "decks" in the app's own data folder, or one the
// player chose instead (deckCopies.ts). Every saved deck is written there as a .cod file, and a .cod file put there by hand becomes one
// of My decks. Deleting a deck removes its file. A file the player put there is never written over or
// removed, and a change made by hand to any file is read into its deck before the app writes to it again.
import { codFileName, numberedCodName, parseCod, writeCod } from '@proxytable/shared';
import type { KeyValueStore } from '../data/kvStore.js';
import { createMyDecks, deckListToStored, freeName, deckReplaced, flushDecks, onDeckSaved, storedToDeckList, type StoredDeck } from '../data/myDecks.js';
import { chosenDeckFolder, rememberDeckFolder } from './deckCopies.js';
import { libraryLocation, pathIn, pickFolder } from './library.js';

/** File names inside the folder. */
export interface DeckFolder {
  /** The files in the folder; fails when it cannot be read, so that a missing drive is not taken for empty. */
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
  /** The app's own file of a deck that is gone or has another one now: to be removed. */
  stale?: boolean;
  /** What was about to be written there: still here when the app was closed in the middle of it. */
  next?: string;
}

/** What is known of the files in Documents\Proxy Table Decks, where versions up to 0.1.23 kept copies unasked. */
const FILES_KEY = 'mydecks:files';
const textOf = (deck: StoredDeck): string => writeCod(storedToDeckList(deck));

/** Whether a deck file is there to its end. */
const whole = (text: string): boolean => /<\/cockatrice_deck\s*>|<cockatrice_deck\b[^>]*\/>/.test(text);

export function deckFolder(folder: DeckFolder, store: KeyValueStore, record = FILES_KEY): { save(deck: StoredDeck): Promise<void>; remove(id: string): Promise<void>; scan(): Promise<void>; fill(): Promise<void>; close(): Promise<void> } {
  /** Set once the player chose another folder or none: what is still waiting is not done any more. */
  let closed = false;
  /** A copy could not be written: made up for at the next look that finds the folder there. */
  let behind = false;
  const cods = (names: readonly string[]): string[] => names.filter((name) => /\.cod$/i.test(name));

  /**
   * What is known of each file. A file that was renamed by hand is followed: one is gone and a new one
   * says exactly the same. It would be read as a second deck otherwise. Where more than one is gone or
   * new with that text, nobody can say which is the player's own: none is followed, and each new one is theirs.
   */
  const known = async (): Promise<Record<string, Known>> => {
    const files = (await store.get<Record<string, Known>>(record)) ?? {};
    const there = await folder.list();
    const gone = Object.entries(files).filter(([file]) => !there.includes(file));
    if (gone.every(([, about]) => about.id === '')) return files;
    const fresh: { file: string; text: string | null }[] = [];
    for (const file of cods(there)) if (!files[file]) fresh.push({ file, text: await folder.read(file).catch(() => null) });
    for (const [old, about] of gone) {
      // (One that was never written has no text to know it by: an empty file is the player's.)
      if (about.disk === '') continue;
      const same = fresh.filter((f) => f.text === about.disk);
      if (about.id === '' || same.length !== 1 || gone.filter(([, other]) => other.disk === about.disk).length !== 1) continue;
      files[same[0]!.file] = { ...about, named: true };
      delete files[old];
    }
    return files;
  };

  /** Removes the files that renamed decks left behind, unless the player changed them since; what can't go yet waits for the next time. */
  const tidy = async (files: Record<string, Known>): Promise<void> => {
    for (const [file, about] of Object.entries(files)) {
      if (!about.stale) continue;
      try {
        if (await folder.exists(file)) {
          if ((await folder.read(file)) !== about.disk) { delete files[file]; continue; }
          await folder.remove(file);
        }
        delete files[file];
      } catch (error) {
        console.warn('Old deck file not removed yet: ' + file, error);
      }
    }
    await store.set(record, files);
  };

  /** Finishes the record of files that were being written when the app was closed: they are its own, not the player's. */
  const settle = async (files: Record<string, Known>): Promise<void> => {
    for (const [file, about] of Object.entries(files)) {
      if (about.next === undefined) continue;
      const { next, ...before } = about;
      let text: string | undefined;
      try {
        text = (await folder.exists(file)) ? await folder.read(file) : undefined;
      } catch (error) {
        // Looked at again next time; the other decks do not wait for it.
        console.warn('Deck file out of reach: ' + file, error);
        continue;
      }
      // Written, or cut off in the middle of it (then it is written again). Half a file that says anything else is the player's.
      if (text !== undefined && (text === next || (!whole(text) && next.startsWith(text)))) {
        // (made is the deck it was to say, so that nothing reads the name out of half a file.)
        files[file] = { ...before, disk: text, made: next };
        for (const [old, its] of Object.entries(files)) if (old !== file && its.id === about.id && !its.theirs) files[old] = { id: '', disk: its.disk, made: its.made, stale: true };
      } else if (before.disk === '') delete files[file];
      else files[file] = before;
    }
  };

  const save = async (deck: StoredDeck): Promise<void> => {
    const files = await known();
    await settle(files);
    if (Object.values(files).some((about) => about.id === deck.id && about.next !== undefined)) throw new Error('The file of this deck cannot be read right now.');
    let old = Object.keys(files).find((file) => files[file]!.id === deck.id && !files[file]!.theirs);
    // Changed by hand while the deck changed here too: forgotten, so the next look reads it as a deck of its own.
    if (old !== undefined && (await folder.exists(old)) && (await folder.read(old)) !== files[old]!.disk) {
      delete files[old];
      old = undefined;
    }
    const made = textOf(deck);
    // The player's own file still says what the deck says: no copy is needed.
    if (old === undefined && Object.values(files).some((k) => k.theirs && k.id === deck.id && k.made === made)) return;
    if (old !== undefined && files[old]!.made === made && whole(files[old]!.disk) && (await folder.exists(old))) return;
    const name = deck.name.trim() || 'Untitled deck';
    // Windows takes two names that differ only in case for one file.
    const same = (a: string, b: string | undefined): boolean => a.toLowerCase() === b?.toLowerCase();
    const taken = async (file: string): Promise<boolean> => !same(file, old) && (Object.keys(files).some((f) => same(f, file)) || (await folder.exists(file)));
    // The name the player gave the file stays while the deck keeps its own.
    const named = old !== undefined && files[old]!.named === true && parseCod(files[old]!.made).name === parseCod(made).name;
    let file = named ? old! : codFileName(name);
    const first = file;
    for (let n = 2; await taken(file); n++) file = numberedCodName(first, n);
    // Windows keeps the old capitals, so the old name stays the one to know it by.
    if (old !== undefined && same(old, file)) file = old;
    const was = old === undefined ? undefined : files[old];
    await store.set(record, { ...files, [file]: { ...(file === old ? was! : { id: deck.id, disk: '', made: '' }), next: made } });
    await folder.write(file, made);
    if (old !== undefined) delete files[old];
    files[file] = { id: deck.id, disk: made, made, ...(named ? { named } : {}) };
    // Noted before the old file goes: where it can't (something holds it open), neither file is taken for a new deck.
    if (old !== undefined && !same(old, file)) files[old] = { id: '', disk: was!.disk, made: was!.made, stale: true };
    await store.set(record, files);
    if (Object.values(files).some((about) => about.stale)) await tidy(files);
  };

  const remove = async (id: string): Promise<void> => {
    const files = await known();
    await settle(files).catch((error: unknown) => console.warn('Deck folder out of reach', error));
    for (const [file, about] of Object.entries(files)) {
      if (about.id !== id) continue;
      let text: string | undefined = about.disk;
      try {
        text = (await folder.exists(file)) ? await folder.read(file) : undefined;
      } catch (error) {
        console.warn('Deck file out of reach: ' + file, error);
      }
      // A file that stays is remembered without a deck, so that the deck does not come back from it.
      if (text === undefined) delete files[file];
      else if (about.theirs || text !== about.disk) files[file] = { id: '', disk: text, made: about.made, theirs: true };
      else files[file] = { id: '', disk: text, made: about.made, stale: true };
    }
    await store.set(record, files);
    if (Object.values(files).some((about) => about.stale)) await tidy(files);
  };

  const scan = async (): Promise<void> => {
    const decks = createMyDecks(store);
    const there = await folder.list();
    const files = await known();
    await settle(files);
    // A file that is gone is forgotten, so that putting it back reads it again.
    for (const file of Object.keys(files)) if (!there.includes(file)) delete files[file];
    if (Object.values(files).some((about) => about.stale)) await tidy(files);
    for (const file of cods(there)) {
      if (closed) break;
      if (files[file]?.stale || files[file]?.next !== undefined) continue;
      try {
        const text = await folder.read(file);
        const about = files[file];
        if (about?.disk === text) continue;
        // Cut off in the middle, as a copy still under way is: it would read as a smaller deck.
        if (!whole(text)) throw new Error('The file is not complete.');
        const list = parseCod(text);
        if (list.entries.length === 0) continue;
        // An edit still waiting to be saved counts as a change made here.
        await flushDecks();
        const all = await decks.list();
        // Exactly what a deck without a file here says: that deck's, from an export or from this folder
        // under another name, and no new deck. Who put it there is not known, so it counts as the player's.
        if (!about) {
          let its: StoredDeck | undefined;
          for (const { id } of all) {
            if (Object.values(files).some((k) => k.id === id)) continue;
            const deck = await decks.load(id);
            if (deck && textOf(deck) === text) {
              its = deck;
              break;
            }
          }
          if (its) {
            files[file] = { id: its.id, disk: text, made: text, theirs: true };
            await store.set(record, files);
            continue;
          }
        }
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
        await store.set(record, files);
      } catch (error) {
        // Half-copied or not a deck: looked at again next time.
        console.warn('Deck file not read: ' + file, error);
      }
    }
    await store.set(record, files);
  };

  /** Writes a file for every deck whose file is missing or older: those saved while no folder was chosen. */
  const fill = async (): Promise<void> => {
    const decks = createMyDecks(store);
    // Out of reach altogether: said once, not found out for every deck.
    await folder.list();
    const failed: unknown[] = [];
    for (const { id } of await decks.list()) {
      if (closed) return;
      const deck = await decks.load(id);
      // One that cannot be written does not keep the others from it.
      if (deck && deck.entries.length > 0) await save(deck).catch((error: unknown) => void failed.push(error));
    }
    if (failed.length > 0) throw failed[0];
  };

  // One at a time: two at once could pick the same file name, or read a file twice.
  let last: Promise<unknown> = Promise.resolve();
  const queued = (job: () => Promise<void>): Promise<void> => {
    const next = last.then(() => (closed ? undefined : job()));
    last = next.catch(() => undefined);
    return next;
  };
  const noting = (job: () => Promise<void>) => async (): Promise<void> => {
    try {
      await job();
    } catch (error) {
      behind = true;
      throw error;
    }
  };
  const look = async (): Promise<void> => {
    await scan();
    if (!behind) return;
    behind = false;
    await noting(fill)();
  };
  return {
    save: (deck) => queued(noting(() => save(deck))),
    remove: (id) => queued(() => remove(id)),
    scan: () => queued(look),
    fill: () => queued(noting(fill)),
    /** Settles once what was being written is. */
    close() {
      closed = true;
      return last.then(() => undefined);
    },
  };
}

async function folderAt(root: string): Promise<DeckFolder> {
  const fs = await import('@tauri-apps/plugin-fs');
  const at = (name: string): string => pathIn(root, name);
  return {
    list: async () => (await fs.readDir(root)).filter((e) => !e.isDirectory).map((e) => e.name),
    exists: (name) => fs.exists(at(name)),
    read: (name) => fs.readTextFile(at(name)),
    write: (name, text) => fs.writeTextFile(at(name), text),
    async remove(name) {
      if (await fs.exists(at(name))) await fs.remove(at(name));
    },
  };
}

/** Each folder has a record of its own: a file of the same name in another folder is not the app's. */
async function recordOf(root: string): Promise<string> {
  const { documentDir } = await import('@tauri-apps/api/path');
  const same = (a: string, b: string): boolean => pathIn(a, '').toLowerCase() === pathIn(b, '').toLowerCase();
  // Only the name of the old folder is worked out here; nothing in Documents is opened.
  const old = await documentDir().then((dir) => pathIn(dir, 'Proxy Table Decks'), () => null);
  return old !== null && same(root, old) ? FILES_KEY : FILES_KEY + ':' + pathIn(root, '').toLowerCase();
}

let stop = (): void => {};
let turn = 0;
/** Reads the folder in use and writes what is missing there, now. */
let again = async (): Promise<void> => {};
/** The folders that were left, and when the last write in each is over. */
const leaving = new Map<string, Promise<void>>();

/** The app's own folder for decks; null where there is none to be had. Never the card folder, which the card sync looks after. */
async function ownDeckFolder(): Promise<string | null> {
  try {
    const { appLocalDataDir } = await import('@tauri-apps/api/path');
    const own = pathIn(await appLocalDataDir(), 'decks');
    await (await import('@tauri-apps/plugin-fs')).mkdir(own, { recursive: true });
    return own;
  } catch (error) {
    console.warn('The app has no folder for decks', error);
    return null;
  }
}

/** Where the decks' files are: the player's choice, else the app's own folder. */
const folderInUse = async (): Promise<string | null> => chosenDeckFolder() ?? (await ownDeckFolder());

/** Opens the system's file window on the deck's file, or on the folder when no deck is named. */
export async function showDeckFile(store: KeyValueStore, id?: string): Promise<void> {
  const root = await folderInUse();
  if (root === null) throw new Error('There is no folder with your decks on this computer.');
  // A deck saved a moment ago may not have its file yet.
  await again();
  const folder = await folderAt(root);
  const files = (await store.get<Record<string, Known>>(await recordOf(root))) ?? {};
  const its = id === undefined ? undefined : Object.keys(files).find((file) => files[file]!.id === id);
  if (id !== undefined && its === undefined) throw new Error('This deck has no file yet: add a card to it first.');
  // Pointing at a file opens the folder itself; pointing at the folder opens the one it is in.
  await reveal(root, its ?? (await folder.list())[0]);
}

/** The same for the decks that came with the card folder. */
export async function showLibraryDecks(): Promise<void> {
  const root = pathIn(await libraryLocation(), 'decks');
  await reveal(root, (await (await folderAt(root)).list())[0]);
}

async function reveal(root: string, file: string | undefined): Promise<void> {
  const { revealItemInDir } = await import('@tauri-apps/plugin-opener');
  await revealItemInDir(file === undefined ? root : pathIn(root, file));
}

let reading: Promise<void> = Promise.resolve();
/** Once the folder in use has been read, so that the decks in it are among My decks. */
export const folderRead = (): Promise<void> => reading;

/** From now on decks and their files are kept together. */
export async function keepDeckCopies(store: KeyValueStore): Promise<void> {
  stop();
  stop = () => {};
  again = async () => {};
  const mine = ++turn;
  const root = await folderInUse();
  if (root === null || mine !== turn) return;
  // The same folder again: a write still under way would be taken for a file of the player's own.
  await leaving.get(root);
  const both = deckFolder(await folderAt(root), store, await recordOf(root));
  // Another folder was chosen meanwhile.
  if (mine !== turn) return;
  const problem = (error: unknown): void => showProblem(root, error);
  const off = onDeckSaved(both.save, problem, both.remove);
  const look = (): void => void (reading = both.scan().catch((error: unknown) => console.warn('Deck folder not read', error)));
  look();
  void both.fill().catch(problem);
  // A file is put there from another window, so coming back is when to look again.
  globalThis.addEventListener('focus', look);
  again = async () => {
    await both.scan();
    await both.fill();
  };
  stop = () => {
    off();
    // (Left before, too: what was being written then may not be done.)
    leaving.set(root, Promise.all([leaving.get(root), both.close()]).then(() => undefined));
    globalThis.removeEventListener('focus', look);
  };
}

/** Asks where to keep the copies, and starts keeping them there. False when the player cancels. */
export async function chooseDeckFolder(store: KeyValueStore): Promise<boolean> {
  const picked = await pickFolder('Where should copies of your decks be kept?');
  if (picked === null) return false;
  // Already kept there: a second round beside the first could write a deck twice.
  // It is brought up to date instead: it may have been away for a while.
  if (picked === chosenDeckFolder()) {
    await again();
    return true;
  }
  // The app writes and removes files in this folder by itself, and a Cockatrice folder is only ever read.
  // A portable or renamed one counts too: "Cockatrice Portable", "Cockatrice-2.10".
  if (/(^|[\\/])cockatrice/i.test(picked)) throw new Error('That folder looks like one of Cockatrice’s, and Proxy Table does not change those. Choose another one.');
  rememberDeckFolder(picked);
  await keepDeckCopies(store);
  return true;
}

/** Back to the app's own folder. The files in the other one stay. */
export async function stopDeckCopies(store: KeyValueStore): Promise<void> {
  rememberDeckFolder(null);
  await keepDeckCopies(store);
}

let warning: HTMLElement | null = null;

/** A note on screen for a few seconds: the deck itself is saved, only the copy is missing. */
function showProblem(root: string, error: unknown): void {
  console.warn('Deck copy not written', error);
  if (warning) return;
  warning = document.createElement('div');
  warning.setAttribute('role', 'alert');
  warning.textContent = 'Your deck is saved, but a copy could not be written to ' + root + '.';
  warning.style.cssText = 'position:fixed;left:50%;bottom:16px;transform:translateX(-50%);z-index:1000;padding:10px 16px;border-radius:6px;background:#5a2a2a;color:#fff';
  document.body.append(warning);
  setTimeout(() => {
    warning?.remove();
    warning = null;
  }, 8000);
}
