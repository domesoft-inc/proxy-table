// What proves to a game table that whoever comes back for a seat is who sat in it. The player id is
// seen by the others; this never leaves the app but to the server, and is kept over a restart.
const KEY = 'proxytable:tableKey';
let passing = '';

export function tableKey(): string {
  if (passing) return passing;
  try {
    passing = localStorage.getItem(KEY) ?? '';
  } catch {
    // Kept for as long as the page is open.
  }
  if (!passing) {
    passing = crypto.getRandomValues(new Uint32Array(4)).join('-');
    try {
      localStorage.setItem(KEY, passing);
    } catch {
      // As above.
    }
  }
  return passing;
}
