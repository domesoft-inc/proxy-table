// The desktop app's own card folder on this computer, laid out as Cockatrice lays out its data
// folder (customsets/, pics/CUSTOM/<set>/, decks/, cards.xml, tokens.xml), so the same loader reads
// it and Cockatrice itself could be pointed at it. Paths here use "/" and are inside that folder.
import type { DirHandleLike, FileHandleLike } from '../fs/cockatriceFolder.js';
import type { PictureSize } from '../data/shrinkImage.js';
import { chosenLibrary, pathIn } from './library.js';
import { shellPictures } from './shellPictures.js';

export interface Disk {
  /** The entries of a folder ('' is the card folder itself); none when it does not exist. */
  list(dir: string): Promise<{ name: string; dir: boolean }[]>;
  read(path: string): Promise<{ bytes: Uint8Array; modified: number }>;
  /** Writes a file, making the folders above it. */
  write(path: string, bytes: Uint8Array): Promise<void>;
  /** Removes a file; nothing happens when it is not there. */
  remove(path: string): Promise<void>;
  /** Addresses of small copies of a picture, made without reading it here. Absent, or rejects, where there are none. */
  copies?(path: string): Promise<Readonly<Record<PictureSize, string>>>;
}

const join = (dir: string, name: string): string => (dir === '' ? name : `${dir}/${name}`);

/** A folder of the disk as the card loader wants it. */
export function dirHandle(disk: Disk, path = '', name = 'Proxy Table cards'): DirHandleLike {
  return {
    kind: 'directory',
    name,
    async *entries() {
      for (const entry of await disk.list(path)) {
        const at = join(path, entry.name);
        const handle: FileHandleLike | DirHandleLike = entry.dir
          ? dirHandle(disk, at, entry.name)
          : {
              kind: 'file',
              name: entry.name,
              async getFile() {
                const { bytes, modified } = await disk.read(at);
                return new File([bytes as BlobPart], entry.name, { lastModified: modified });
              },
              ...(disk.copies && { copies: () => disk.copies!(at) }),
            };
        yield [entry.name, handle] as [string, FileHandleLike | DirHandleLike];
      }
    },
  };
}

/** A disk in memory, for tests. */
export function memoryDisk(files: Record<string, Uint8Array> = {}): Disk & { files: Map<string, Uint8Array> } {
  const kept = new Map(Object.entries(files));
  return {
    files: kept,
    async list(dir) {
      const prefix = dir === '' ? '' : `${dir}/`;
      const seen = new Map<string, boolean>();
      for (const path of kept.keys()) {
        if (!path.startsWith(prefix)) continue;
        const [first, ...more] = path.slice(prefix.length).split('/');
        if (first) seen.set(first, seen.get(first) === true || more.length > 0);
      }
      return [...seen].map(([name, isDir]) => ({ name, dir: isDir }));
    },
    async read(path) {
      const bytes = kept.get(path);
      if (!bytes) throw new Error(`No such file: ${path}`);
      return { bytes, modified: 1 };
    },
    async write(path, bytes) {
      kept.set(path, bytes);
    },
    async remove(path) {
      kept.delete(path);
    },
  };
}

/**
 * The real folder: the one the player chose (library.ts), or "library" under the app's local data
 * folder (on Windows, in %LOCALAPPDATA%).
 */
export async function appDisk(): Promise<Disk> {
  const chosen = chosenLibrary();
  const disk = await tauriDisk(chosen === null, (path) => (chosen === null ? join('library', path) : pathIn(chosen, path)));
  return { ...disk, copies: shellPictures(chosen) };
}

/** The card workshop's own folder: "workshop" under the app's local data, wherever the cards are kept. */
export async function workshopDisk(): Promise<Disk> {
  return tauriDisk(true, (path) => join('workshop', path), true);
}

/** A folder the player just picked in the system's window, which is what lets the app use it. */
export async function pickedDisk(root: string): Promise<Disk> {
  return tauriDisk(false, (path) => pathIn(root, path), true);
}

/**
 * A disk over the real file system; `at` turns a path of the disk into one for the shell. A `careful`
 * one holds the only copy of something: it says when a folder could not be listed, instead of
 * calling it empty, and writes beside a file before putting the new one in its place.
 */
async function tauriDisk(local: boolean, at: (path: string) => string, careful = false): Promise<Disk> {
  const fs = await import('@tauri-apps/plugin-fs');
  const base = local ? { baseDir: fs.BaseDirectory.AppLocalData } : {};
  return {
    async list(dir) {
      try {
        return (await fs.readDir(at(dir), base)).map((entry) => ({ name: entry.name, dir: entry.isDirectory }));
      } catch (error) {
        if (careful && (await fs.exists(at(dir), base))) throw error;
        return [];
      }
    },
    async read(path) {
      const [bytes, info] = await Promise.all([fs.readFile(at(path), base), fs.stat(at(path), base)]);
      return { bytes, modified: info.mtime?.getTime() ?? 0 };
    },
    async write(path, bytes) {
      // A drive's top folder keeps its separator (see pathIn).
      const parent = at(path).replace(/[\\/][^\\/]*$/, '').replace(/^([a-z]:)$/i, '$1\\');
      await fs.mkdir(parent, { ...base, recursive: true });
      if (!careful) return fs.writeFile(at(path), bytes, base);
      // A name nobody has: a file of the player's own may be called "<name>.tmp".
      const beside = at(`${path}.${Math.random().toString(36).slice(2, 10)}.tmp`);
      try {
        await fs.writeFile(beside, bytes, base);
        await fs.rename(beside, at(path), local ? { oldPathBaseDir: fs.BaseDirectory.AppLocalData, newPathBaseDir: fs.BaseDirectory.AppLocalData } : {});
      } catch (error) {
        await fs.remove(beside, base).catch(() => {});
        throw error;
      }
    },
    async remove(path) {
      try {
        await fs.remove(at(path), base);
      } catch (error) {
        // Already gone; a careful disk makes sure that is why.
        if (careful && (await fs.exists(at(path), base))) throw error;
      }
    },
  };
}
