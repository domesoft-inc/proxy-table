// Where the desktop app keeps its card folder. By default it is "library" under the app's local
// data folder; the player may choose any other folder (another drive, say). The choice is only an
// address: nothing is moved. A folder that already holds the app's cards is simply used as it is,
// because the record of what was fetched (sync-state.json) lives in the folder itself.

const LIBRARY_KEY = 'proxytable:library';

export type Strings = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
export const strings = (): Strings | null => {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
};

/** The folder the player chose, as an absolute path; null for the app's own. */
export function chosenLibrary(storage: Strings | null = strings()): string | null {
  try {
    return storage?.getItem(LIBRARY_KEY) || null;
  } catch {
    return null;
  }
}

export function rememberLibrary(path: string | null, storage: Strings | null = strings()): void {
  try {
    if (path === null) storage?.removeItem(LIBRARY_KEY);
    else storage?.setItem(LIBRARY_KEY, path);
  } catch {
    // Kept for this run only; asked again next time.
  }
}

/** A path inside `root`, with the separator `root` itself uses ("C:\\Cards" on Windows, "/home/..." elsewhere). */
export function pathIn(root: string, relative: string): string {
  const sep = root.includes('\\') ? '\\' : '/';
  const base = root.replace(/[\\/]+$/, '');
  // "D:" alone is not the drive's top folder but wherever a program last was on it.
  if (relative === '') return /^[a-z]:$/i.test(base) ? base + sep : base;
  return `${base}${sep}${relative.split('/').join(sep)}`;
}

/** The card folder's full path, for showing. */
export async function libraryLocation(): Promise<string> {
  const chosen = chosenLibrary();
  if (chosen) return chosen;
  const { appLocalDataDir } = await import('@tauri-apps/api/path');
  return pathIn(await appLocalDataDir(), 'library');
}

/**
 * Asks the player for a folder with the system's own window and remembers it. Choosing it there is
 * also what allows the app to read and write it, now and after a restart. Null when they cancel.
 */
export async function chooseLibrary(): Promise<string | null> {
  const picked = await pickFolder('Where should Proxy Table keep its cards?');
  if (picked !== null) rememberLibrary(picked);
  return picked;
}

/** Asks for a folder with the system's own window; null when the player cancels. */
export async function pickFolder(title: string): Promise<string | null> {
  const { open } = await import('@tauri-apps/plugin-dialog');
  const picked = await open({ directory: true, recursive: true, multiple: false, title });
  return typeof picked === 'string' && picked !== '' ? picked : null;
}
