// Carries out a sync plan (cardSync.ts): fetches what is new or changed into the app's card folder,
// removes what the shared folder no longer has, and keeps a record of what was fetched so the next
// start only asks for the differences. Only files this record names are ever removed.
import { downloadUrl, inLayout, needsYes, type LocalFiles, type SyncPlan } from './cardSync.js';
import type { Disk } from './disk.js';
import { md5 } from './md5.js';

export const STATE_FILE = 'sync-state.json';
const AT_ONCE = 4;
const SAVE_EVERY = 25;

export type SyncState = Record<string, { md5: string; kept?: boolean }>;

export interface SyncProgress {
  done: number;
  total: number;
  bytesDone: number;
  bytesTotal: number;
}

export interface SyncResult {
  downloaded: number;
  removed: number;
  /** Paths that could not be fetched, each with the reason. */
  failed: string[];
}

/** The record of what is in the card folder, less anything that has since gone from the disk or is not a place the sync writes to. */
export async function readState(disk: Disk): Promise<SyncState> {
  let state: SyncState = {};
  try {
    const json: unknown = JSON.parse(new TextDecoder().decode((await disk.read(STATE_FILE)).bytes));
    if (typeof json === 'object' && json !== null) {
      for (const [path, value] of Object.entries(json as Record<string, unknown>)) {
        const { md5: sum, kept } = (value ?? {}) as { md5?: unknown; kept?: unknown };
        if (typeof sum === 'string' && inLayout(path)) state[path] = { md5: sum, ...(kept === true && { kept }) };
      }
    }
  } catch {
    state = {};
  }
  const listings = new Map<string, Set<string>>();
  const present: SyncState = {};
  for (const [path, value] of Object.entries(state)) {
    const cut = path.lastIndexOf('/');
    const dir = path.slice(0, Math.max(cut, 0));
    if (!listings.has(dir)) listings.set(dir, new Set((await disk.list(dir)).filter((e) => !e.dir).map((e) => e.name)));
    if (listings.get(dir)!.has(path.slice(cut + 1))) present[path] = value;
  }
  return present;
}

export async function writeState(disk: Disk, state: LocalFiles): Promise<void> {
  await disk.write(STATE_FILE, new TextEncoder().encode(JSON.stringify(state)));
}

/** Notes a file that was put in the folder. One the player kept stays so whatever it holds. */
export function landed(state: SyncState, path: string, sum: string): void {
  state[path] = { md5: sum, ...(state[path]?.kept && { kept: true }) };
}

/** Notes that these files stay although the list no longer has them: from now on only a yes removes them. */
export async function keepFiles(disk: Disk, state: SyncState, paths: readonly string[]): Promise<void> {
  for (const path of paths) if (state[path]) state[path] = { ...state[path], kept: true };
  await writeState(disk, state);
}

/**
 * Fetches one file of the shared folder, through the shell rather than the window: Google refuses
 * (403) a download asked for by a page of another site, which is what the window's own fetch is.
 */
export async function fetchBytes(url: string): Promise<Uint8Array> {
  const { fetch } = await import('@tauri-apps/plugin-http');
  const response = await fetch(url);
  if (!response.ok) throw new Error(`the download answered ${response.status}`);
  return new Uint8Array(await response.arrayBuffer());
}

/** A part of one file, both ends included. Refused unless only that part is sent. */
export async function fetchRange(url: string, from: number, to: number): Promise<Uint8Array> {
  const { fetch } = await import('@tauri-apps/plugin-http');
  const response = await fetch(url, { headers: { Range: `bytes=${from}-${to}` } });
  if (response.status !== 206) {
    // The whole file would follow: let it go.
    await response.body?.cancel();
    throw new Error(`the download answered ${response.status}`);
  }
  return new Uint8Array(await response.arrayBuffer());
}

/**
 * Does what the plan says. `state` is updated as files land, and saved along the way. `agreed` are
 * the files the player agreed to lose: a plan that needs their yes and removes any other removes none.
 */
export async function applyPlan(
  plan: SyncPlan,
  state: SyncState,
  deps: { disk: Disk; fetch?: (url: string) => Promise<Uint8Array>; agreed?: readonly string[] },
  onProgress: (progress: SyncProgress) => void = () => {},
): Promise<SyncResult> {
  const { disk } = deps;
  const get = deps.fetch ?? fetchBytes;
  const result: SyncResult = { downloaded: 0, removed: 0, failed: [] };
  const progress: SyncProgress = { done: 0, total: plan.download.length, bytesDone: 0, bytesTotal: plan.bytes };
  const agreed = new Set(deps.agreed);
  const held = needsYes(plan.remove, state) && !plan.remove.every((path) => agreed.has(path));
  if (held) await keepFiles(disk, state, plan.remove);
  const remove = held ? [] : plan.remove;
  for (const path of remove) {
    await disk.remove(path);
    delete state[path];
    result.removed++;
  }
  if (remove.length > 0) await writeState(disk, state);
  const queue = [...plan.download];
  let unsaved = 0;
  let saving: Promise<void> = Promise.resolve();
  const worker = async (): Promise<void> => {
    for (let item = queue.shift(); item !== undefined; item = queue.shift()) {
      let why = '';
      // A download cut short, or Google answering with a page instead of the file, shows as a wrong checksum: one more try.
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const bytes = await get(downloadUrl(item.id));
          if (md5(bytes) !== item.md5) {
            why = 'what arrived is not the file the folder lists';
            continue;
          }
          await disk.write(item.path, bytes);
          landed(state, item.path, item.md5);
          why = '';
          break;
        } catch (error) {
          why = error instanceof Error ? error.message : String(error);
        }
      }
      if (why === '') result.downloaded++;
      else result.failed.push(`${item.path}: ${why}`);
      progress.done++;
      progress.bytesDone += item.size;
      onProgress({ ...progress });
      if (++unsaved >= SAVE_EVERY) {
        unsaved = 0;
        saving = saving.then(() => writeState(disk, state));
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, queue.length) }, worker));
  await saving;
  await writeState(disk, state);
  return result;
}
