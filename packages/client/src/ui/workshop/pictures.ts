// Where a card's picture is, without reading it.
import { customImageCandidates } from '@proxytable/shared';
import type { Disk } from '../../desktop/disk.js';

/** `find` lists each folder once, until told to `forget`: the arrow keys ask for a card at every press. */
export function pictureFinder(library: Disk): { find(card: string, set: string): Promise<string | null>; forget(): void } {
  const folders = new Map<string, Promise<Set<string>>>();
  const namesIn = (dir: string): Promise<Set<string>> => {
    let names = folders.get(dir);
    if (!names) folders.set(dir, (names = library.list(dir).then((entries) => new Set(entries.map((e) => e.name)))));
    return names;
  };
  return {
    async find(card, set) {
      for (const candidate of customImageCandidates(card, set)) {
        const path = `pics/CUSTOM/${candidate}`;
        const at = path.lastIndexOf('/');
        if ((await namesIn(path.slice(0, at))).has(path.slice(at + 1))) return path;
      }
      return null;
    },
    forget: () => folders.clear(),
  };
}
