// "Re-scan cards" in the desktop app: what its start screen does, done again while the app is open.
// The app's card folder is brought up to date with the group's shared one, then read again. With the
// shared folder out of reach the cards on this computer are still read again.
import type { CardIndex } from '../data/cardIndex.js';
import { changeLines, diffCards, diffMaps, snapshotFolder, UP_TO_DATE, type Diff, type Rescan, type RescanUi } from '../data/rescan.js';
import type { DirHandleLike } from '../fs/cockatriceFolder.js';
import { needsYes, planSummary, planSync, removalQuestion, type Manifest, type SyncPlan } from './cardSync.js';
import { dirHandle, type Disk } from './disk.js';
import { become, bringDown, type ShellSync } from './shellSync.js';
import { keepFiles, readState, type SyncState } from './syncRun.js';

/** Below this, an update is simply fetched; above it the player is asked first. */
export const ASK_ABOVE_BYTES = 150 * 1024 * 1024;

export interface DesktopRescanDeps {
  disk(): Promise<Disk>;
  /** The shared folder's list. */
  manifest(): Promise<Manifest>;
  /** Does the comparing and fetching where it can; without it, or when it cannot, the page does. */
  shell?: ShellSync;
  /** How the page fetches. Default: through the shell's http plugin (syncRun.ts). */
  fetch?: (url: string) => Promise<Uint8Array>;
  load(disk: Disk, say: (line: string) => void): Promise<CardIndex>;
}

const describe = (error: unknown): string => (error instanceof Error ? error.message : String(error));
const isPicture = (path: string): boolean => path.startsWith('pics/');

/** The pictures a sync changed, from what the record held before it and holds after. */
function pictureChanges(before: SyncState, after: SyncState): Diff {
  const marks = (state: SyncState) => new Map(Object.entries(state).filter(([path]) => isPicture(path)).map(([path, { md5 }]) => [path, md5]));
  return diffMaps(marks(before), marks(after));
}

/** Fetches what the shared folder has that this computer lacks. Returns what to tell the player about it. */
async function bringUpToDate(deps: DesktopRescanDeps, disk: Disk, state: SyncState, ui: RescanUi): Promise<string[]> {
  ui.say("Checking the group's card folder…");
  let manifest: Manifest;
  let plan: SyncPlan;
  try {
    const found = await deps.shell?.check();
    // The shell looks at the files themselves; the record alone would call a damaged one right.
    if (found) become(state, found.state);
    manifest = found?.manifest ?? (await deps.manifest());
    plan = planSync(manifest, state);
  } catch (error) {
    return [`Could not check the group's card folder (${describe(error)}). Only the cards on this computer were read again.`];
  }
  if (plan.download.length === 0 && plan.remove.length === 0) return [];
  const kept: string[] = [];
  let agreed: string[] = [];
  const [gone, held] = [plan.remove.length, Object.keys(state).length];
  if (needsYes(plan.remove, state)) {
    if (await ui.ask(`${removalQuestion(gone, held)} Remove ${gone === 1 ? 'it' : 'them'} from this computer too?`, 'Remove')) agreed = plan.remove;
    else {
      kept.push(`Kept ${gone} card file${gone === 1 ? '' : 's'} that the group's card folder no longer lists.`);
      try {
        // Before anything is fetched: it must hold whoever does the fetching, and however that ends.
        await keepFiles(disk, state, plan.remove);
      } catch (error) {
        return [...kept, `Nothing was downloaded, because that could not be noted (${describe(error)}).`];
      }
      plan.remove = [];
      if (plan.download.length === 0) return kept;
    }
  }
  if (plan.bytes > ASK_ABOVE_BYTES && !(await ui.ask(`${planSummary(plan)} Download now?`, 'Download'))) {
    return [...kept, 'Not downloaded for now. Press Re-scan cards again when you are ready.'];
  }
  ui.say('Downloading cards…', 0);
  const result = await bringDown(plan, state, { ...deps, manifest, disk, agreed }, (p) =>
    ui.say(`Downloading cards… ${p.done} of ${p.total}`, p.bytesTotal === 0 ? 1 : p.bytesDone / p.bytesTotal),
  );
  if (result.failed.length === 0) return kept;
  return [...kept, `${result.failed.length} of ${plan.download.length} could not be downloaded. Press Re-scan cards to try them again. First: ${result.failed[0]}`];
}

export function desktopRescan(deps: DesktopRescanDeps): Rescan {
  // Decks are the player's own files; pictures are told apart by the sync's record instead, which saves reading them all.
  const decksIn = async (folder: DirHandleLike) => (await snapshotFolder(folder, { pictures: false }).catch(() => null))?.decks ?? null;
  let decks = deps.disk().then((disk) => decksIn(dirHandle(disk))).catch(() => null);
  return async (current, ui) => {
    const disk = await deps.disk();
    const was = await decks;
    const state = await readState(disk);
    const before = { ...state };
    const notes = await bringUpToDate(deps, disk, state, ui);
    ui.say('Reading your cards…');
    const index = await deps.load(disk, (line) => ui.say(line));
    const now = await decksIn(dirHandle(disk));
    const changes = changeLines({
      cards: diffCards(current, index),
      decks: was && now ? diffMaps(was, now) : { added: [], changed: [], removed: [] },
      pictures: pictureChanges(before, state),
    });
    decks = Promise.resolve(now);
    const lines = [...notes, ...changes];
    return { index, lines: lines.length > 0 ? lines : [UP_TO_DATE] };
  };
}
