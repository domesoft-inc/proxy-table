// What the desktop app must fetch from the group's shared card folder. The folder's owner runs a
// small script (tools/drive-manifest/Code.gs) that lists every picture and set file with its
// checksum; this compares that list with what is already on this computer. Nothing here touches
// the network or the disk: it only decides.
//
// The list comes from outside, so every name in it is checked before it may become a file name.

/** One file as the folder's script lists it. */
export interface RemoteFile {
  name: string;
  id: string;
  /** Null for things Google stores without one (its own document kinds): those are skipped. */
  md5: string | null;
  size: number;
}

export interface Manifest {
  version: number;
  sets: Record<string, { xml: RemoteFile | null; cards: RemoteFile[] }>;
  /** Other files in the folder, such as the list of hosts. */
  extra?: RemoteFile[];
}

/** What this computer holds, by path inside the app's card folder: the checksum each file had when it was fetched, and whether its removal was held back (`needsYes`). */
export type LocalFiles = Readonly<Record<string, { md5: string; kept?: boolean }>>;

export interface Download {
  /** Where it goes inside the app's card folder: "customsets/<set>.xml" or "pics/CUSTOM/<set>/<picture>", as Cockatrice lays them out. */
  path: string;
  id: string;
  md5: string;
  size: number;
}

export interface SyncPlan {
  /** New files, and files whose content changed. */
  download: Download[];
  /** Files this computer holds that the folder no longer lists. */
  remove: string[];
  /** How many files are already right. */
  unchanged: number;
  /** Bytes to fetch. */
  bytes: number;
  /** Entries left out, with the reason, for the player to pass on to the folder's owner. */
  skipped: string[];
}

/** Whether a name from the list is safe as one file or folder name on Windows, macOS and Linux. The shell has the same rule (`safe_name` in sync.rs). */
export function safeName(name: string): boolean {
  if (name.length === 0 || name.length > 200 || name !== name.trim()) return false;
  if (/[\\/:*?"<>|\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069\ufeff]/.test(name)) return false;
  if (/^\.+$/.test(name) || name.endsWith('.')) return false;
  return !/^(con|prn|aux|nul|conin\$|conout\$|(com|lpt)[1-9¹²³])\s*(\.|$)/i.test(name);
}

/** Whether a path is one the sync may write or remove. The shell has the same rule (`in_layout` in sync.rs). */
export function inLayout(path: string): boolean {
  const [top, second, set, picture, ...more] = path.split('/');
  if (second === undefined) return top === 'cards.xml' || top === 'tokens.xml';
  if (top === 'customsets') return set === undefined && second.endsWith('.xml') && safeName(second.slice(0, -4));
  return top === 'pics' && second === 'CUSTOM' && set !== undefined && picture !== undefined && more.length === 0 && safeName(set) && safeName(picture);
}

/** Reads the script's answer; null when it is not a list this version understands. */
export function parseManifest(json: unknown): Manifest | null {
  if (typeof json !== 'object' || json === null) return null;
  const { version, sets, extra } = json as Record<string, unknown>;
  if (version !== 1 || typeof sets !== 'object' || sets === null) return null;
  const file = (f: unknown): RemoteFile | null => {
    if (typeof f !== 'object' || f === null) return null;
    const { name, id, md5, size } = f as Record<string, unknown>;
    if (typeof name !== 'string' || typeof id !== 'string' || !/^[\w-]{10,}$/.test(id)) return null;
    return { name, id, md5: typeof md5 === 'string' && /^[0-9a-f]{32}$/i.test(md5) ? md5.toLowerCase() : null, size: typeof size === 'number' && size >= 0 ? size : 0 };
  };
  const files = (list: unknown): RemoteFile[] => (Array.isArray(list) ? list.map(file).filter((f): f is RemoteFile => f !== null) : []);
  const out: Manifest = { version: 1, sets: {}, extra: files(extra) };
  for (const [name, value] of Object.entries(sets as Record<string, unknown>)) {
    if (typeof value !== 'object' || value === null) continue;
    const { xml, cards } = value as Record<string, unknown>;
    out.sets[name] = { xml: file(xml), cards: files(cards) };
  }
  return out;
}

/** Compares the folder's list with this computer's files. */
/** The stock card and token lists, as Cockatrice names them. */
const STOCK_LIST = /^(cards|tokens)\.xml$/i;

export function planSync(manifest: Manifest, local: LocalFiles): SyncPlan {
  const plan: SyncPlan = { download: [], remove: [], unchanged: 0, bytes: 0, skipped: [] };
  const wanted = new Set<string>();
  const want = (path: string, f: RemoteFile): void => {
    // Two entries that would be one file here (Windows does not tell "A.png" from "a.png"): the first is kept.
    const key = path.toLowerCase();
    if (wanted.has(key)) return void plan.skipped.push(`${path}: listed twice`);
    if (f.md5 === null) return void plan.skipped.push(`${path}: not an ordinary file`);
    wanted.add(key);
    if (local[path]?.md5 === f.md5) plan.unchanged++;
    else {
      plan.download.push({ path, id: f.id, md5: f.md5, size: f.size });
      plan.bytes += f.size;
    }
  };
  for (const [set, entry] of Object.entries(manifest.sets)) {
    if (!safeName(set)) {
      plan.skipped.push(`set "${set}": the name cannot be a folder name`);
      continue;
    }
    // cards.xml and tokens.xml put among the set files are the stock card lists, not sets of the group's own.
    if (STOCK_LIST.test(`${set}.xml`) && entry.cards.length === 0 && entry.xml !== null) {
      want(`${set.toLowerCase()}.xml`, entry.xml);
      continue;
    }
    if (entry.xml === null) plan.skipped.push(`set "${set}": has pictures but no ${set}.xml`);
    else want(`customsets/${set}.xml`, entry.xml);
    for (const card of entry.cards) {
      if (!safeName(card.name)) plan.skipped.push(`${set}/${card.name}: the name cannot be a file name`);
      else want(`pics/CUSTOM/${set}/${card.name}`, card);
    }
  }
  // The same two lists kept beside the folders instead.
  for (const f of manifest.extra ?? []) if (STOCK_LIST.test(f.name)) want(f.name.toLowerCase(), f);
  for (const path of Object.keys(local)) if (!wanted.has(path.toLowerCase())) plan.remove.push(path);
  plan.remove.sort();
  return plan;
}

/** From this many files on, losing more than half of what the sync brought is not taken for ordinary upkeep. */
const MANY = 10;

/**
 * Whether a list would take away so much that it is more likely broken than meant: every file the sync
 * brought, or, from `MANY` on, more than half of them. The shell has the same rule (`removes_too_much`
 * in sync.rs).
 */
export function removesTooMuch(remove: number, held: number): boolean {
  return remove > 0 && (remove >= held || (remove >= MANY && remove * 2 > held));
}

/**
 * Whether these may only be removed once the player has said yes to these very files: too many at once,
 * or any that stayed when that was the case before. The numbers alone would forget a refusal as soon as
 * other files come or go. The shell has the same rule (`needs_yes` in sync.rs).
 */
export function needsYes(remove: readonly string[], local: LocalFiles): boolean {
  return removesTooMuch(remove.length, Object.keys(local).length) || remove.some((path) => local[path]?.kept);
}

/** The question for the player before that many files are removed. */
export function removalQuestion(remove: number, held: number): string {
  return `The group's card folder no longer lists ${remove === held ? (held === 1 ? 'the one card file' : `any of the ${held} card files`) : `${remove} of the ${held} card files`} it gave this computer.`;
}

/** Where a file of the shared folder is downloaded from (works for pictures and set files alike). */
export function downloadUrl(id: string): string {
  return `https://drive.usercontent.google.com/download?id=${encodeURIComponent(id)}&export=download&confirm=t`;
}

/** One line for the player before anything is fetched. */
export function planSummary(plan: SyncPlan): string {
  if (plan.download.length === 0 && plan.remove.length === 0) return 'Your cards are up to date.';
  const parts: string[] = [];
  if (plan.download.length > 0) parts.push(`${plan.download.length} to download (${megabytes(plan.bytes)})`);
  if (plan.remove.length > 0) parts.push(`${plan.remove.length} to remove`);
  return `Cards: ${parts.join(', ')}.`;
}

function megabytes(bytes: number): string {
  const mb = bytes / (1024 * 1024);
  return mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB` : mb >= 10 ? `${Math.round(mb)} MB` : `${mb.toFixed(1)} MB`;
}
