// "My decks": the decks built in the deck editor. They live in this browser (IndexedDB through the
// key-value store), never in the Cockatrice folder, which the app only reads. One key per deck plus
// a small list of them, so a tab that saves one deck cannot lose another tab's.
import type { DeckEntry, DeckList } from '@proxytable/shared';
import type { KeyValueStore } from './kvStore.js';

/** A deck as the editor keeps it: a Cockatrice deck's fields, plus when it was made and changed. */
export interface StoredDeck {
  id: string;
  name: string;
  comments: string;
  /** Cockatrice's format field ("commander"), written to the file as it is. */
  format: string;
  /** The card shown for the deck; empty for none. */
  bannerCard: string;
  tags: string[];
  /** Every zone together; an entry says which one it sits in. */
  entries: DeckEntry[];
  createdAt: number;
  updatedAt: number;
  /** The file in the Cockatrice decks folder this deck was copied from, if it was. */
  copiedFrom?: string;
}

/** What the lists of decks show without reading each deck. */
export interface MyDeckInfo {
  id: string;
  name: string;
  updatedAt: number;
  /** Cards that would be played: main deck and commanders, every copy. */
  cards: number;
  commanders: string[];
}

/** A deck picker "file" name for one of My decks. A colon cannot be in a Windows file name, so it never meets a real file. */
export const MY_DECK_PREFIX = 'my-deck:';
export const myDeckFile = (id: string): string => MY_DECK_PREFIX + id;
export const myDeckId = (file: string): string | null => (file.startsWith(MY_DECK_PREFIX) ? file.slice(MY_DECK_PREFIX.length) : null);

const INDEX_KEY = 'mydecks:index';
const deckKey = (id: string): string => 'mydecks:deck:' + id;

/** A new id. getRandomValues works over plain http, unlike randomUUID. */
export function newDeckId(): string {
  const bytes = new Uint8Array(9);
  if (typeof globalThis.crypto?.getRandomValues === 'function') globalThis.crypto.getRandomValues(bytes);
  else for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  return Date.now().toString(36) + '-' + Array.from(bytes, (b) => b.toString(36).padStart(2, '0')).join('');
}

export function emptyDeck(name = '', now = Date.now()): StoredDeck {
  return { id: newDeckId(), name, comments: '', format: 'commander', bannerCard: '', tags: [], entries: [], createdAt: now, updatedAt: now };
}

/** Cards that would be played: main deck and commanders. */
export function playedCount(entries: readonly DeckEntry[]): number {
  return entries.reduce((sum, e) => sum + (e.zone === 'main' || e.zone === 'commander' ? e.count : 0), 0);
}

export function infoOf(deck: StoredDeck): MyDeckInfo {
  return {
    id: deck.id,
    name: deck.name,
    updatedAt: deck.updatedAt,
    cards: playedCount(deck.entries),
    commanders: deck.entries.filter((e) => e.zone === 'commander').map((e) => e.name),
  };
}

/** The deck as a Cockatrice deck list: what the .cod writer writes and what the lobby reads. */
export function storedToDeckList(deck: StoredDeck): DeckList {
  const list: DeckList = { name: deck.name, format: deck.format, entries: deck.entries.map((e) => ({ ...e })) };
  if (deck.bannerCard.trim() !== '') list.bannerCard = deck.bannerCard;
  if (deck.comments.trim() !== '') list.comments = deck.comments;
  if (deck.tags.length > 0) list.tags = [...deck.tags];
  return list;
}

/** A deck list (a .cod that was read, a pasted list) as a new deck of the editor's. */
export function deckListToStored(list: DeckList, options: { now?: number; copiedFrom?: string; name?: string } = {}): StoredDeck {
  const deck = emptyDeck(options.name ?? list.name, options.now);
  deck.format = list.format;
  deck.comments = list.comments ?? '';
  deck.bannerCard = list.bannerCard ?? '';
  deck.tags = [...(list.tags ?? [])];
  deck.entries = list.entries.filter((e) => e.count >= 1 && e.name.trim() !== '').map((e) => ({ ...e }));
  if (options.copiedFrom !== undefined) deck.copiedFrom = options.copiedFrom;
  return deck;
}

/** A name no deck in names has yet: "Name", then "Name (2)", "Name (3)"... */
export function freeName(wanted: string, names: readonly string[]): string {
  const taken = new Set(names.map((n) => n.trim().toLowerCase()));
  const base = wanted.trim() === '' ? 'Untitled deck' : wanted.trim();
  if (!taken.has(base.toLowerCase())) return base;
  const stem = base.replace(/ \(\d+\)$/, '');
  for (let n = 2; ; n++) {
    const next = stem + ' (' + n + ')';
    if (!taken.has(next.toLowerCase())) return next;
  }
}

export interface MyDecks {
  /** Newest change first. */
  list(): Promise<MyDeckInfo[]>;
  load(id: string): Promise<StoredDeck | undefined>;
  /** Saves the deck as it is (updatedAt is the caller's). */
  save(deck: StoredDeck): Promise<void>;
  /** Saves only if the stored deck still passes `unchanged`, looked at in the same step. */
  replace(deck: StoredDeck, unchanged: (stored: StoredDeck) => boolean): Promise<boolean>;
  remove(id: string): Promise<void>;
  rename(id: string, name: string): Promise<StoredDeck | undefined>;
  /** A copy under a free name; resolves the copy. */
  duplicate(id: string): Promise<StoredDeck | undefined>;
}

type Saved = { copy: (deck: StoredDeck) => Promise<void>; failed: (error: unknown) => void; gone: (id: string) => Promise<void> };
const listeners = new Set<Saved>();

/** Told of every deck saved or deleted, however it was done. Neither waits for it, or fails with it. */
export function onDeckSaved(copy: Saved['copy'], failed: Saved['failed'], gone: Saved['gone'] = async () => {}): () => void {
  const listener = { copy, failed, gone };
  listeners.add(listener);
  return () => listeners.delete(listener);
}

type Replaced = (deck: StoredDeck) => void;
const replaced = new Set<Replaced>();

/** Told when a deck was changed from outside the editor (its file was edited), so an open copy follows. */
export function onDeckReplaced(listener: Replaced): () => void {
  replaced.add(listener);
  return () => replaced.delete(listener);
}
export function deckReplaced(deck: StoredDeck): void {
  for (const listener of replaced) listener(deck);
}

const flushers = new Set<() => Promise<void>>();

/** Told to save what it has not saved yet: the decks are about to be compared with their files. */
export function onDeckFlush(flush: () => Promise<void>): () => void {
  flushers.add(flush);
  return () => flushers.delete(flush);
}
export async function flushDecks(): Promise<void> {
  for (const flush of flushers) await flush();
}

/** One queue for each store, shared by everything that keeps decks in it. */
const queues = new WeakMap<KeyValueStore, Promise<unknown>>();

export function createMyDecks(store: KeyValueStore, now: () => number = () => Date.now()): MyDecks {
  const readIndex = async (): Promise<MyDeckInfo[]> => {
    const saved = await store.get<MyDeckInfo[]>(INDEX_KEY);
    return Array.isArray(saved) ? saved.filter((d) => d && typeof d.id === 'string') : [];
  };
  // One change to the list at a time, so two saves in a row cannot overwrite each other's entry.
  const changeIndex = (change: (list: MyDeckInfo[]) => MyDeckInfo[], again = false): Promise<void> => {
    const job = (queues.get(store) ?? Promise.resolve()).then(async () => {
      const write = async (): Promise<void> => store.set(INDEX_KEY, change(await readIndex()));
      // Tried again here, in its own turn: queued afresh it would follow, and undo, a newer save.
      await (again ? write().catch(write) : write());
    });
    queues.set(store, job.catch(() => undefined));
    return job;
  };
  /** Lists a deck just stored and tells those who keep copies. */
  const entered = (deck: StoredDeck, again = false): Promise<void> => changeIndex((list) => [...list.filter((d) => d.id !== deck.id), infoOf(deck)], again);
  const tell = (deck: StoredDeck): void => {
    for (const l of listeners) void l.copy(deck).catch(l.failed);
  };
  const decks: MyDecks = {
    async list() {
      return (await readIndex()).sort((a, b) => b.updatedAt - a.updatedAt || a.name.localeCompare(b.name, 'en'));
    },
    async load(id) {
      const deck = await store.get<StoredDeck>(deckKey(id));
      return deck && Array.isArray(deck.entries) ? deck : undefined;
    },
    async save(deck) {
      await store.set(deckKey(deck.id), deck);
      await entered(deck);
      tell(deck);
    },
    async replace(deck, unchanged) {
      let done = false;
      await store.update<StoredDeck | undefined>(deckKey(deck.id), (stored) => {
        done = stored !== undefined && unchanged(stored);
        return done ? deck : stored;
      });
      if (!done) return false;
      // The deck is stored: a list that cannot be written only shows its old name and date for now.
      await entered(deck, true).catch((error: unknown) => console.warn('List of decks not updated', error));
      tell(deck);
      return done;
    },
    async remove(id) {
      await store.del(deckKey(id));
      await changeIndex((list) => list.filter((d) => d.id !== id));
      for (const l of listeners) void l.gone(id).catch((error: unknown) => console.warn('Deck file not removed', error));
    },
    async rename(id, name) {
      const deck = await decks.load(id);
      if (!deck) return undefined;
      const renamed = { ...deck, name: name.trim(), updatedAt: now() };
      await decks.save(renamed);
      return renamed;
    },
    async duplicate(id) {
      const deck = await decks.load(id);
      if (!deck) return undefined;
      const names = (await readIndex()).map((d) => d.name);
      const stamp = now();
      const copy: StoredDeck = { ...deck, id: newDeckId(), name: freeName(deck.name + ' copy', names), entries: deck.entries.map((e) => ({ ...e })), tags: [...deck.tags], createdAt: stamp, updatedAt: stamp };
      await decks.save(copy);
      return copy;
    },
  };
  return decks;
}
