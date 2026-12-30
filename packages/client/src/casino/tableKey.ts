// What proves to a game table that whoever comes back for a seat is who sat in it. The player id is
// seen by the others. Each table gets a key of its own, so a server never learns the key to a seat on
// another one; it is kept over a restart, by the table's id, so the same table still knows its player
// when its server is reached at another address.
const KEY = 'proxytable:tableKeys';
/** How many tables are remembered; a table is forgotten by its server long before. */
const KEPT = 30;
let kept: [table: string, key: string][] | null = null;
/** Keys sent for seats not yet given, by table; '' is a table about to be opened. */
const asked = new Map<string, string>();

function keys(): [string, string][] {
  if (kept) return kept;
  try {
    const read: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    kept = Array.isArray(read) ? (read as [string, string][]) : [];
  } catch {
    // Kept for as long as the page is open.
    kept = [];
  }
  return kept;
}

/** The key to send for a seat at `table`, or at one about to be opened. */
export function seatKey(table?: string): string {
  const known = keys().find(([id]) => id === table)?.[1];
  if (known) return known;
  const key = asked.get(table ?? '') ?? crypto.getRandomValues(new Uint32Array(4)).join('-');
  asked.set(table ?? '', key);
  return key;
}

/** The server gave a seat at `table`: remember the key that got it. */
export function keepKey(table: string): void {
  // A key left over from a table that was never opened does not replace one already saved.
  if (!asked.has(table) && keys().some(([id]) => id === table)) return;
  const from = asked.has(table) ? table : '';
  const key = asked.get(from);
  if (key === undefined) return;
  asked.delete(from);
  kept = [...keys().filter(([id]) => id !== table), [table, key] as [string, string]].slice(-KEPT);
  try {
    localStorage.setItem(KEY, JSON.stringify(kept));
  } catch {
    // As above.
  }
}
