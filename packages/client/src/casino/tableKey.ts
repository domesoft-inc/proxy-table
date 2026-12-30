// What proves to a game table that whoever comes back for a seat is who sat in it. The player id is
// seen by the others. Each table gets a key of its own, so a server never learns the key to a seat on
// another one; it is kept over a restart, by the table's id, so the same table still knows its player
// when its server is reached at another address.
const KEY = 'proxytable:tableKeys';
/** How many tables are remembered; a table is forgotten by its server long before. */
const KEPT = 30;
let kept: [table: string, key: string][] | null = null;
/** The key sent with the last request for a seat, until the server says which table it got. */
let asked: { table: string | undefined; key: string } | null = null;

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
  const key = keys().find(([id]) => id === table)?.[1]
    ?? (asked && asked.table === table ? asked.key : crypto.getRandomValues(new Uint32Array(4)).join('-'));
  asked = { table, key };
  return key;
}

/** The server gave a seat at `table`: remember the key that got it. */
export function keepKey(table: string): void {
  if (!asked || (asked.table !== undefined && asked.table !== table)) return;
  kept = [...keys().filter(([id]) => id !== table), [table, asked.key] as [string, string]].slice(-KEPT);
  asked = null;
  try {
    localStorage.setItem(KEY, JSON.stringify(kept));
  } catch {
    // As above.
  }
}
