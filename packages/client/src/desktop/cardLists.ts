// The app's cards, read and parsed by its shell (packages/desktop/src-tauri/src/cards.rs), so the
// page never holds the XML. A file the shell does not read is read by the page, as in the browser.
import { loadIndex, type CardIndex } from '../data/cardIndex.js';
import { dirHandle, type Disk } from './disk.js';
import { chosenLibrary } from './library.js';

/** Asks the shell for one file of the card folder; `folder` null is the app's own. */
function shellReader(folder: string | null): (path: string) => Promise<ArrayBuffer> {
  return async (path) => {
    const { invoke } = await import('@tauri-apps/api/core');
    const answer = await invoke<ArrayBuffer | number[]>('read_card_list', { folder, file: path });
    // Bytes come as a list of numbers where the shell's fast way to the page is not to be had.
    return answer instanceof ArrayBuffer ? answer : (new Uint8Array(answer).buffer as ArrayBuffer);
  };
}

/** Loads the cards of the app's card folder. */
export function loadAppCards(disk: Disk, say: (line: string) => void): Promise<CardIndex> {
  return loadIndex(dirHandle(disk), say, { readPacked: shellReader(chosenLibrary()) });
}
