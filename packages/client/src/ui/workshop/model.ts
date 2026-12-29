import type { Entry } from '../../workshop/doc.js';

export function filterEntries(entries: Entry[], query: string, onlyChanged: boolean): Entry[] {
  const wanted = query.trim().toLowerCase();
  return entries.filter((e) => (!onlyChanged || e.state !== 'same') && e.name.toLowerCase().includes(wanted));
}
