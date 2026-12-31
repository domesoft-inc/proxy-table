// Access to the player's Cockatrice data folder through the File System Access API (Chrome, Edge).
//
// Everything above this layer works on the small `DirHandleLike` / `FileHandleLike` subset below,
// which the real `FileSystemDirectoryHandle` satisfies, so tests can pass in-memory fakes. Only
// `pickCockatriceFolder` and `reopenCockatriceFolder` touch browser globals, and they take them as
// injectable dependencies too.
import { defaultStore, type KeyValueStore } from '../data/kvStore.js';
import type { PictureSize } from '../data/shrinkImage.js';

export interface FileHandleLike {
  readonly kind: 'file';
  readonly name: string;
  getFile(): Promise<File>;
  /** For a picture, in the desktop app only: addresses of small copies made outside the page (desktop/shellPictures.ts). Rejects when there are none to be had; the file itself can then still be read. */
  copies?(): Promise<Readonly<Record<PictureSize, string>>>;
}

export interface DirHandleLike {
  readonly kind: 'directory';
  readonly name: string;
  entries(): AsyncIterable<[string, FileHandleLike | DirHandleLike]>;
}

export type EntryHandle = FileHandleLike | DirHandleLike;

/** The names in one directory, as the file system spells them. */
export type DirListing = ReadonlyMap<string, EntryHandle>;

/** Reads every entry of a directory. Cheap: no file contents are read. */
export async function listDirectory(dir: DirHandleLike): Promise<Map<string, EntryHandle>> {
  const listing = new Map<string, EntryHandle>();
  for await (const [name, handle] of dir.entries()) listing.set(name, handle);
  return listing;
}

/** An entry by name: exact spelling first, then ignoring letter case (Windows does not care). */
export function findEntry(listing: DirListing, name: string): EntryHandle | undefined {
  const exact = listing.get(name);
  if (exact) return exact;
  const lower = name.toLowerCase();
  for (const [candidate, handle] of listing) {
    if (candidate.toLowerCase() === lower) return handle;
  }
  return undefined;
}

/** Walks down through named sub-directories; null when any of them is missing. */
export async function findDirectory(dir: DirHandleLike, ...names: string[]): Promise<DirHandleLike | null> {
  let current = dir;
  for (const name of names) {
    const entry = findEntry(await listDirectory(current), name);
    if (!entry || entry.kind !== 'directory') return null;
    current = entry;
  }
  return current;
}

/** A file inside `dir` (the last name) after walking the directory names before it. */
export async function findFile(dir: DirHandleLike, ...names: string[]): Promise<FileHandleLike | null> {
  const fileName = names[names.length - 1];
  const parent = await findDirectory(dir, ...names.slice(0, -1));
  if (!parent || fileName === undefined) return null;
  const entry = findEntry(await listDirectory(parent), fileName);
  return entry && entry.kind === 'file' ? entry : null;
}

/** Thrown when a folder is not (and does not contain) a Cockatrice data folder. */
export class NotCockatriceFolderError extends Error {
  constructor(folderName: string) {
    super(
      `"${folderName}" does not look like a Cockatrice data folder. Pick the folder that holds cards.xml, ` +
        `customsets and decks (usually C:\\Users\\<you>\\AppData\\Local\\Cockatrice\\Cockatrice).`,
    );
    this.name = 'NotCockatriceFolderError';
  }
}

/** Names a Cockatrice data folder always has some of. */
const MARKERS = ['cards.xml', 'customsets', 'decks', 'pics'];

function looksLikeCockatrice(listing: DirListing): boolean {
  return MARKERS.some((marker) => findEntry(listing, marker) !== undefined);
}

/**
 * The Cockatrice data folder for a picked folder: the folder itself, or, when the outer
 * `...\Local\Cockatrice` was picked, its `Cockatrice` child. Throws `NotCockatriceFolderError` otherwise.
 */
export async function resolveCockatriceRoot(picked: DirHandleLike): Promise<DirHandleLike> {
  const listing = await listDirectory(picked);
  if (looksLikeCockatrice(listing)) return picked;
  const child = findEntry(listing, 'Cockatrice');
  if (child?.kind === 'directory' && looksLikeCockatrice(await listDirectory(child))) return child;
  throw new NotCockatriceFolderError(picked.name);
}

// ---- Picking and remembering the folder (browser only) ----

/** The key the folder handle is remembered under in the key-value store. */
const HANDLE_KEY = 'cockatrice-folder';

type PermissionedHandle = FileSystemDirectoryHandle & {
  queryPermission?(descriptor: { mode: 'read' }): Promise<PermissionState>;
  requestPermission?(descriptor: { mode: 'read' }): Promise<PermissionState>;
};

export interface FolderDeps {
  /** Where the folder handle is remembered. Default: IndexedDB. */
  store?: KeyValueStore;
  /** Default: `window.showDirectoryPicker`. */
  showDirectoryPicker?: (options: { id: string; mode: 'read' }) => Promise<FileSystemDirectoryHandle>;
}

function browserPicker(): NonNullable<FolderDeps['showDirectoryPicker']> {
  const picker = (globalThis as { showDirectoryPicker?: NonNullable<FolderDeps['showDirectoryPicker']> }).showDirectoryPicker;
  if (typeof picker !== 'function') {
    throw new Error('This browser cannot open folders. Use Chrome or Edge.');
  }
  return (options) => picker.call(globalThis, options);
}

/**
 * Shows the folder picker (call from a click), checks that the folder is Cockatrice data, and
 * remembers the handle in IndexedDB for the next visit. Rejects with an `AbortError` DOMException
 * if the player cancels, and with `NotCockatriceFolderError` for the wrong folder.
 */
export async function pickCockatriceFolder(deps: FolderDeps = {}): Promise<FileSystemDirectoryHandle> {
  const show = deps.showDirectoryPicker ?? browserPicker();
  const handle = await show({ id: 'cockatrice', mode: 'read' });
  await resolveCockatriceRoot(handle);
  await (deps.store ?? defaultStore()).set(HANDLE_KEY, handle);
  return handle;
}

/**
 * The remembered folder, if there is one and the browser still lets this page read it. A handle
 * from an earlier visit usually needs `requestPermission`, which only works inside a click: call
 * this from a click handler, or pass `prompt: false` to just check silently on page load.
 * Resolves null when nothing is remembered or permission is not granted.
 */
export async function reopenCockatriceFolder(
  options: FolderDeps & { prompt?: boolean } = {},
): Promise<FileSystemDirectoryHandle | null> {
  const handle = await (options.store ?? defaultStore()).get<PermissionedHandle>(HANDLE_KEY);
  if (!handle) return null;
  const descriptor = { mode: 'read' } as const;
  try {
    let state = (await handle.queryPermission?.(descriptor)) ?? 'granted';
    if (state === 'prompt' && options.prompt !== false) {
      state = (await handle.requestPermission?.(descriptor)) ?? 'denied';
    }
    return state === 'granted' ? handle : null;
  } catch {
    // requestPermission outside a user gesture, or a handle whose folder is gone.
    return null;
  }
}

/** True when an earlier visit left a folder to reopen (it may still need permission). */
export async function hasRememberedFolder(deps: Pick<FolderDeps, 'store'> = {}): Promise<boolean> {
  return (await (deps.store ?? defaultStore()).get(HANDLE_KEY)) !== undefined;
}

/** Drops the remembered folder. */
export async function forgetCockatriceFolder(deps: Pick<FolderDeps, 'store'> = {}): Promise<void> {
  await (deps.store ?? defaultStore()).del(HANDLE_KEY);
}
