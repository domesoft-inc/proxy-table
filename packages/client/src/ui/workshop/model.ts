import type { Entry } from '../../workshop/doc.js';

export function filterEntries(entries: Entry[], query: string, onlyChanged: boolean): Entry[] {
  const wanted = query.trim().toLowerCase();
  return entries.filter((e) => (!onlyChanged || e.state !== 'same') && e.name.toLowerCase().includes(wanted));
}

/** What to tell the player after Files to upload; '' when the files speak for themselves. */
export function uploadMessage({ files, held }: { files: string[]; held: string[] }): string {
  if (held.length > 0) return `Do not upload ${held.join(', ')} yet: the shared copy changed. Open the set and choose which to keep.`;
  return files.length === 0 ? 'Nothing to upload yet.' : '';
}
