// Which folder the player chose for the .cod files of their decks. Until they choose one the files are in
// the app's own data folder: it writes to no folder of theirs unasked. deckFolder.ts does the copying.
import { strings, type Strings } from './library.js';

const KEY = 'proxytable:deck-folder';

export function chosenDeckFolder(storage: Strings | null = strings()): string | null {
  try {
    return storage?.getItem(KEY) || null;
  } catch {
    return null;
  }
}

export function rememberDeckFolder(path: string | null, storage: Strings | null = strings()): void {
  try {
    if (path === null) storage?.removeItem(KEY);
    else storage?.setItem(KEY, path);
  } catch {
    // Not remembered, so no copies are made: the dialog goes on saying so.
  }
}
