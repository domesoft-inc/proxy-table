// A copy of the set files as the app has them now, for the player to edit by hand. Each copy gets a
// folder of its own, which the app never writes to again.
import type { Disk } from '../desktop/disk.js';

export const CURRENT = 'Current XMLs';

export async function copyCurrent(library: Disk, copies: Disk): Promise<{ folder: string; files: string[] }> {
  const files = (await library.list('customsets')).filter((e) => !e.dir && /\.xml$/i.test(e.name)).map((e) => e.name).sort((a, b) => a.localeCompare(b));
  if (files.length === 0) throw new Error('There are no set files in the card folder yet.');
  // Windows takes two names that differ only in case for one folder.
  const there = new Set((await copies.list('')).map((e) => e.name.toLowerCase()));
  let folder = CURRENT;
  for (let n = 2; there.has(folder.toLowerCase()); n++) folder = `${CURRENT} (${n})`;
  for (const file of files) await copies.write(`${folder}/${file}`, (await library.read(`customsets/${file}`)).bytes);
  return { folder, files };
}
