import type { Entry } from '../../workshop/doc.js';

export function filterEntries(entries: Entry[], query: string, onlyChanged: boolean): Entry[] {
  const wanted = query.trim().toLowerCase();
  return entries.filter((e) => (!onlyChanged || e.state !== 'same') && e.name.toLowerCase().includes(wanted));
}

/** What to tell the player after Files to upload; '' when the files speak for themselves. */
export function uploadMessage({ files, held, uncopied }: { files: string[]; held: string[]; uncopied?: boolean }): string {
  if (held.length > 0) return `Do not upload ${held.join(', ')} yet: the shared copy changed. Open the set and choose which to keep.`;
  if (files.length === 0) return 'Nothing to upload yet.';
  return uncopied ? 'The copies in Documents could not be written, so the app\'s own folder is shown.' : '';
}
