// Export all in the desktop app: the player picks a folder and every deck is written into it.
import { pickedDisk, type Disk } from './disk.js';
import { pickFolder } from './library.js';

export interface TextFile {
  name: string;
  text: string;
}

/** Writes the files without touching any already there: one of the same name gets a number, unless it says the same. */
export async function putAll(disk: Disk, files: readonly TextFile[]): Promise<void> {
  const there = new Set((await disk.list('')).map((e) => e.name.toLowerCase()));
  for (const { name, text } of files) {
    const dot = name.lastIndexOf('.');
    let at = name;
    let written = false;
    for (let n = 2; there.has(at.toLowerCase()); n++) {
      written = await disk.read(at).then(({ bytes }) => new TextDecoder().decode(bytes) === text, () => false);
      if (written) break;
      at = `${name.slice(0, dot)} (${n})${name.slice(dot)}`;
    }
    if (!written) await disk.write(at, new TextEncoder().encode(text));
    there.add(at.toLowerCase());
  }
}

/** The folder they were written to; null when the player cancelled. */
export async function exportToFolder(files: readonly TextFile[]): Promise<string | null> {
  const root = await pickFolder('Where should your decks be exported to?');
  if (root === null) return null;
  await putAll(await pickedDisk(root), files);
  return root;
}
