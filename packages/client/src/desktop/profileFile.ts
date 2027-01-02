// The player's profile on this computer: profile.json directly under the app's local data folder
// (on Windows, %LOCALAPPDATA%\com.proxytable.desktop). It sits beside the card folder, never inside
// it or a folder the player picked, so card sync cannot touch it. What the text says is the caller's
// business.
import { pathIn } from './library.js';

export interface ProfileFile {
  read(): Promise<string | null>;
  write(text: string): Promise<void>;
  /** Calls `fn` when another open copy of the app may have saved. */
  watch?(fn: () => void): void;
}

export const PROFILE_NAME = 'profile.json';
/** The profile as it was before the last write, for putting back by hand. */
const OLD_NAME = `${PROFILE_NAME}.bak`;
/** The profile as it was before the first write since the app was started, for the same. */
const START_NAME = `${PROFILE_NAME}.start`;
/** A profile.json that did not parse, kept when something is written over it. */
const BAD_NAME = `${PROFILE_NAME}.damaged`;

/** What the profile asks of the file system; paths are absolute. */
export interface ProfileFs {
  /** The names in a folder. */
  list(dir: string): Promise<string[]>;
  readTextFile(path: string): Promise<string>;
  writeTextFile(path: string, text: string): Promise<void>;
  copyFile(from: string, to: string): Promise<void>;
  /** Replaces `to` when it exists. */
  rename(from: string, to: string): Promise<void>;
}

/** The profile file in the folder `root`. */
export function profileFileIn(fs: ProfileFs, root: string): ProfileFile {
  const at = (name: string): string => pathIn(root, name);
  const readable = async (): Promise<boolean> => {
    try {
      JSON.parse((await fs.readTextFile(at(PROFILE_NAME))).replace(/^\uFEFF/, ''));
      return true;
    } catch {
      return false;
    }
  };
  const has = async (name: string): Promise<boolean> => (await fs.list(root)).includes(name);
  /** The copy being written; it becomes the profile by being renamed over it. Each open copy of the app has its own. */
  const NEW_NAME = `${PROFILE_NAME}.${Math.random().toString(36).slice(2, 10)}.tmp`;
  let started = false;
  /** Writes go one at a time: two at once would share the temporary file. */
  let last: Promise<void> = Promise.resolve();
  const replace = async (text: string): Promise<void> => {
    await fs.writeTextFile(at(NEW_NAME), text);
    // Copied, not moved: there is no moment without a profile.json for a crash to leave behind.
    // A damaged file is set aside under its own name, so that it never replaces the good copy.
    if (await has(PROFILE_NAME)) {
      const good = await readable();
      await fs.copyFile(at(PROFILE_NAME), at(good ? OLD_NAME : BAD_NAME));
      if (good && !started) await fs.copyFile(at(PROFILE_NAME), at(START_NAME));
    }
    await fs.rename(at(NEW_NAME), at(PROFILE_NAME));
    started = true;
  };
  return {
    async read() {
      try {
        return await fs.readTextFile(at(PROFILE_NAME));
      } catch (error) {
        // Only a file that is not there means "no profile yet": taking any other failure for that
        // would let a new, empty profile be written over the player's.
        if (await has(PROFILE_NAME)) throw error;
        return null;
      }
    },
    write(text) {
      const next = last.then(() => replace(text));
      last = next.catch(() => undefined);
      return next;
    },
  };
}

let file: Promise<ProfileFile> | null = null;

/** The one profile file of this computer. */
export function profileFile(): Promise<ProfileFile> {
  file ??= open().catch((error: unknown) => {
    file = null;
    throw error;
  });
  return file;
}

async function open(): Promise<ProfileFile> {
  const fs = await import('@tauri-apps/plugin-fs');
  const { appLocalDataDir } = await import('@tauri-apps/api/path');
  const root = await appLocalDataDir();
  await fs.mkdir(root, { recursive: true });
  const kept = profileFileIn(
    {
      list: async (dir) => (await fs.readDir(dir)).map((entry) => entry.name),
      readTextFile: (path) => fs.readTextFile(path),
      writeTextFile: (path, text) => fs.writeTextFile(path, text),
      copyFile: (from, to) => fs.copyFile(from, to),
      rename: (from, to) => fs.rename(from, to),
    },
    root,
  );
  // The file itself is not watched: whoever comes back to this window sees the newest profile.
  return { ...kept, watch: (fn) => globalThis.addEventListener?.('focus', fn) };
}

/** Asks where to save a copy; false when the player cancelled. */
export async function saveAs(text: string, name: string, words: { title: string; kind: string }): Promise<boolean> {
  const { save } = await import('@tauri-apps/plugin-dialog');
  // Choosing the path in the system's window is also what allows the app to write it.
  const picked = await save({ defaultPath: name, filters: [{ name: words.kind, extensions: [name.slice(name.lastIndexOf('.') + 1)] }], title: words.title });
  if (picked === null) return false;
  const { writeTextFile } = await import('@tauri-apps/plugin-fs');
  await writeTextFile(picked, text);
  return true;
}
