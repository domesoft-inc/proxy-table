// Card pictures in the app: the shell (packages/desktop/src-tauri/src/pictures.rs) makes the small
// copies the screen shows and serves them at addresses of its own, so the page never reads an
// original. Whatever goes wrong here is thrown, and the page then makes the copies itself, as it does
// in a browser (data/imageResolver.ts).
import type { PictureSize } from '../data/shrinkImage.js';

type Copies = Readonly<Record<PictureSize, string>>;

export interface PictureShell {
  /** Has the copies of a picture made, if they are not there yet, and gives their names. `folder`: the card folder the player chose; null for the app's own. */
  prepare(folder: string | null, path: string): Promise<Copies>;
  /** Where a copy is, for an <img>. */
  address(name: string): string;
  /** Resolves once a picture has loaded from that address, and rejects if it does not. */
  loads(url: string): Promise<void>;
}

async function appShell(): Promise<PictureShell> {
  const { convertFileSrc, invoke } = await import('@tauri-apps/api/core');
  return {
    prepare: (folder, path) => invoke<Copies>('plugin:pictures|prepare', { folder, path }),
    address: (name) => convertFileSrc(name, 'cardpic'),
    loads: (url) =>
      new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve();
        img.onerror = () => reject(new Error('The window could not show a picture from the shell.'));
        img.src = url;
      }),
  };
}

/** After this many pictures that would not load, with none that did, the shell is not asked again. */
const GIVE_UP_AFTER = 3;

/** Gives the addresses of a picture's copies, by its path in the card folder. */
export function shellPictures(folder: string | null, open: () => Promise<PictureShell> = appShell): (path: string) => Promise<Copies> {
  let shell: Promise<PictureShell> | undefined;
  // Until one picture has loaded, each is tried first: a card must not stay blank because its address leads nowhere.
  let works = false;
  let failures = 0;
  return async (path) => {
    if (!works && failures >= GIVE_UP_AFTER) throw new Error("The shell's pictures do not load in this window.");
    const { prepare, address, loads } = await (shell ??= open());
    const names = await prepare(folder, path);
    const copies: Copies = { full: address(names.full), table: address(names.table) };
    if (!works) {
      try {
        await loads(copies.table);
        works = true;
      } catch (error) {
        failures++;
        throw error;
      }
    }
    return copies;
  };
}
