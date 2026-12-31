// The sync of the group's cards done by the app's shell (packages/desktop/src-tauri/src/sync.rs):
// it reads the shared folder's list, compares it with the card folder, and fetches what is missing
// straight to files, so no picture passes through the page. It keeps the same record and the same
// rules as cardSync.ts and syncRun.ts, which do the work here in the page when the shell cannot.
import { isDesktopApp } from '../net/serverAddress.js';
import { parseManifest, planSync, type Manifest, type SyncPlan } from './cardSync.js';
import { MANIFEST_URL } from './config.js';
import type { Disk } from './disk.js';
import { chosenLibrary } from './library.js';
import { applyPlan, readState, type SyncProgress, type SyncResult, type SyncState } from './syncRun.js';

export interface ShellSync {
  /** The shared folder's list and what this computer has of it; null when the page must find out itself. */
  check(): Promise<{ manifest: Manifest; state: SyncState } | null>;
  /** Fetches and removes by the list as last checked; null when the page must do it itself. `mayRemove` as in `applyPlan`. */
  run(onProgress: (progress: SyncProgress) => void, mayRemove: number): Promise<(SyncResult & { state: SyncState }) | null>;
}

const where = (): { url: string; folder: string | null } => ({ url: MANIFEST_URL, folder: chosenLibrary() });

export const shellSync: ShellSync = {
  async check() {
    if (!isDesktopApp()) return null;
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      const found = await invoke<{ manifest: unknown; state: SyncState }>('sync_check', where());
      const manifest = parseManifest(found.manifest);
      return manifest && { manifest, state: found.state };
    } catch (error) {
      console.warn('The shell could not check the cards; the page does it.', error);
      return null;
    }
  },
  async run(onProgress, mayRemove) {
    if (!isDesktopApp()) return null;
    // A last word on the progress may arrive after the result: it must not be drawn over it.
    let running = true;
    try {
      const { Channel, invoke } = await import('@tauri-apps/api/core');
      const told = new Channel<SyncProgress>();
      told.onmessage = (progress) => {
        if (running) onProgress(progress);
      };
      return await invoke<SyncResult & { state: SyncState }>('sync_run', { ...where(), mayRemove, onProgress: told });
    } catch (error) {
      console.warn('The shell could not bring the cards up to date; the page does it.', error);
      return null;
    } finally {
      running = false;
    }
  },
};

/** Makes `state` say what `now` says. */
export function become(state: SyncState, now: SyncState): void {
  for (const path of Object.keys(state)) delete state[path];
  Object.assign(state, now);
}

/** Does what the plan says, by the shell where it can. `mayRemove` as in `applyPlan`. `state` is up to date afterwards. */
export async function bringDown(
  plan: SyncPlan,
  state: SyncState,
  deps: { manifest: Manifest; disk: Disk; shell?: ShellSync; fetch?: (url: string) => Promise<Uint8Array>; mayRemove?: number },
  onProgress: (progress: SyncProgress) => void,
): Promise<SyncResult> {
  const { manifest, disk, shell, fetch, mayRemove = 0 } = deps;
  if (shell) {
    const result = await shell.run(onProgress, mayRemove);
    if (result) {
      become(state, result.state);
      return result;
    }
    // It may have done a part before it gave up: only what is still missing is fetched here.
    become(state, await readState(disk));
    plan = planSync(manifest, state);
  }
  return applyPlan(plan, state, { disk, mayRemove, ...(fetch ? { fetch } : {}) }, onProgress);
}
