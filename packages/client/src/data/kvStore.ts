// A tiny async key-value store. Production uses IndexedDB through idb-keyval; tests (and any
// browser where IndexedDB is unavailable) use the in-memory one. The values we keep, such as
// directory handles and parsed card lists, are structured-cloneable.
import { createStore, del, get, set, update, type UseStore } from 'idb-keyval';

export interface KeyValueStore {
  get<T>(key: string): Promise<T | undefined>;
  set(key: string, value: unknown): Promise<void>;
  del(key: string): Promise<void>;
  /** Reads and writes in one step, so that another tab cannot write in between. */
  update<T>(key: string, change: (stored: T | undefined) => T): Promise<void>;
}

/** An IndexedDB-backed store. The database is opened on first use, not when this is called. */
export function createIdbStore(dbName = 'proxytable', storeName = 'keyval'): KeyValueStore {
  let store: UseStore | undefined;
  const open = (): UseStore => (store ??= createStore(dbName, storeName));
  return {
    get: <T>(key: string) => get<T>(key, open()),
    set: (key, value) => set(key, value, open()),
    del: (key) => del(key, open()),
    update: (key, change) => update(key, change, open()),
  };
}

/** A store that lives only as long as the page (or the test). */
export function createMemoryStore(): KeyValueStore {
  const values = new Map<string, unknown>();
  return {
    async get<T>(key: string) {
      return values.get(key) as T | undefined;
    },
    async set(key, value) {
      values.set(key, value);
    },
    async del(key) {
      values.delete(key);
    },
    async update<T>(key: string, change: (stored: T | undefined) => T) {
      values.set(key, change(values.get(key) as T | undefined));
    },
  };
}

let shared: KeyValueStore | undefined;

/** The app-wide store: IndexedDB when the browser has it, otherwise memory. */
export function defaultStore(): KeyValueStore {
  shared ??= typeof indexedDB === 'undefined' ? createMemoryStore() : createIdbStore();
  return shared;
}
