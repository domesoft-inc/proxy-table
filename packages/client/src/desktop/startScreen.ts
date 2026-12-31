// The desktop app's first screen, in place of "choose your Cockatrice folder": it brings the app's
// own card folder up to date with the group's shared folder, then loads the cards from it. The
// first time, when everything would have to be downloaded, the player may point at a Cockatrice
// folder they already have and only what differs is fetched.
import type { CardIndex } from '../data/cardIndex.js';
import type { Rescan } from '../data/rescan.js';
import { dirFromFileList } from '../fs/fileListFolder.js';
import { h, setText } from '../ui/dom.js';
import { loadFromFolder, type FolderOptions } from '../ui/folderScreen.js';
import { brand } from '../ui/lobbyKit.js';
import { setBotLinesSource } from '../ui/botLines.js';
import { loadAppCards } from './cardLists.js';
import { downloadUrl, needsYes, parseManifest, planSummary, planSync, removalQuestion, type Manifest } from './cardSync.js';
import { MANIFEST_URL } from './config.js';
import { appDisk, type Disk } from './disk.js';
import { hostCard } from './hostCard.js';
import { parseHosts } from './hosts.js';
import { chooseLibrary, chosenLibrary, libraryLocation, rememberLibrary } from './library.js';
import { migrateFrom } from './migrate.js';
import { ASK_ABOVE_BYTES, desktopRescan } from './rescan.js';
import { bringDown, shellSync } from './shellSync.js';
import { fetchBytes, fetchRange, keepFiles, readState, type SyncState } from './syncRun.js';

const HOSTS_KEY = 'proxytable:hosts';

const describe = (error: unknown): string => (error instanceof Error ? error.message : String(error));
const megabytes = (bytes: number): string => (bytes >= 2 ** 30 ? `${(bytes / 2 ** 30).toFixed(1)} GB` : `${Math.round(bytes / 2 ** 20)} MB`);

async function fetchManifest(): Promise<Manifest> {
  const response = await fetch(MANIFEST_URL);
  if (!response.ok) throw new Error(`the card folder's list answered ${response.status}`);
  const manifest = parseManifest(await response.json());
  if (!manifest) throw new Error("the card folder's list is not in a form this version understands");
  return manifest;
}

/** Where computer players get the group's own lines from: bot-lines.txt in the shared folder. Nothing is downloaded here. */
function noteBotLines(manifest: Manifest): void {
  const entry = manifest.extra?.find((f) => f.name.toLowerCase() === 'bot-lines.txt');
  setBotLinesSource(entry ? { size: entry.size, read: (from, to) => fetchRange(downloadUrl(entry.id), from, to) } : null);
}

/** The group's hosts, from the shared folder's hosts.txt, kept for the home screen (and for a day the folder cannot be reached). */
async function rememberHosts(manifest: Manifest): Promise<void> {
  noteBotLines(manifest);
  try {
    const entry = manifest.extra?.find((f) => f.name.toLowerCase() === 'hosts.txt');
    const hosts = entry ? parseHosts(new TextDecoder().decode(await fetchBytes(downloadUrl(entry.id)))).hosts : [];
    localStorage.setItem(HOSTS_KEY, JSON.stringify(hosts.map((host) => host.label)));
  } catch {
    // The list from last time stays; the player can still type an address on the home screen.
  }
}

/** The hosts as last read, in their listed order. */
export function savedHosts(): string[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(HOSTS_KEY) ?? '[]');
    return Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

/** Re-scanning the app's own card folder, from the home screen. */
function appRescan(): Rescan {
  return desktopRescan({
    disk: appDisk,
    shell: { ...shellSync, check: () => shellSync.check().then(async (found) => (found && (await rememberHosts(found.manifest)), found)) },
    manifest: async () => {
      const manifest = await fetchManifest();
      await rememberHosts(manifest);
      return manifest;
    },
    load: loadAppCards,
  });
}

/** Draws the screen in `root` and resolves with the loaded cards. */
export function prepareLibrary(root: HTMLElement, options: FolderOptions = {}): Promise<CardIndex> {
  return new Promise((resolve) => {
    const line = h('p.ptl-step-text');
    const detail = h('p.ptl-hint');
    const bar = h('span.ptl-bar-fill');
    const barBox = h('div.ptl-bar', { role: 'progressbar', hidden: true }, bar);
    const status = h('pre.load-status');
    const download = h('button.ptl-btn.primary.big', { type: 'button', hidden: true }, 'Download');
    const migrate = h('button.ptl-btn', { type: 'button', hidden: true }, 'I already have these in a Cockatrice folder');
    const skip = h('button.ptl-btn', { type: 'button', hidden: true }, 'Not now');
    const retry = h('button.ptl-btn.primary', { type: 'button', hidden: true }, 'Try again');
    const other = h('button.ptl-btn', { type: 'button', hidden: true }, 'Use a Cockatrice folder instead');
    const where = h('span');
    const move = h('button.ptl-btn', { type: 'button' }, 'Change folder…');
    const home = h('button.ptl-btn', { type: 'button', hidden: true }, "Use the app's own folder");
    const place = h('p.ptl-hint', { hidden: true }, 'Cards are kept in ', where, ' ', move, ' ', home);
    const input = h('input', { type: 'file', hidden: true, multiple: true });
    input.setAttribute('webkitdirectory', '');
    const keep = h('button.ptl-btn.primary.big', { type: 'button', hidden: true }, 'Keep them');
    const remove = h('button.ptl-btn', { type: 'button', hidden: true }, 'Remove them');
    const buttons = [keep, remove, download, migrate, skip, retry, other];
    // The folder can be changed while the screen is waiting for the player, never in the middle of a download.
    const show = (...shown: HTMLButtonElement[]): void => {
      buttons.forEach((b) => (b.hidden = !shown.includes(b)));
      place.hidden = shown.length === 0;
    };
    const say = (text: string, more = ''): void => {
      setText(line, text);
      setText(detail, more);
    };
    /** What the retry button does; set each time it is shown. */
    let again: 'check' | 'download' = 'check';
    const offerRetry = (what: typeof again, beside: HTMLButtonElement): void => {
      again = what;
      retry.textContent = what === 'check' ? 'Try again' : 'Try those again';
      show(retry, beside);
    };
    const progress = (done: number, total: number): void => {
      barBox.hidden = false;
      bar.style.width = `${total === 0 ? 100 : Math.max(3, Math.round((done / total) * 100))}%`;
    };

    root.replaceChildren(
      h(
        'div.ptl.ptl-center',
        null,
        h(
          'main.ptl-card.ptl-folder',
          null,
          brand('big'),
          h('p.ptl-lead', null, "Play your group's own cards together."),
          options.rejoining ? h('p.ptl-alert.warn', null, `You will be put back into room ${options.rejoining} once your cards are loaded.`) : null,
          line,
          barBox,
          detail,
          h('div.ptl-actions.stack', null, keep, remove, download, migrate, skip, retry, other),
          place,
          status,
          input,
        ),
      ),
    );

    let disk: Disk;
    let state: SyncState = {};
    let manifest: Manifest | null = null;
    /** The files the player is asked about, and those they agreed to lose, by the list as last checked. */
    let shown: string[] = [];
    let agreed: string[] = [];

    const load = async (): Promise<void> => {
      show();
      barBox.hidden = true;
      say('Loading your cards…');
      try {
        const index = await loadAppCards(disk, (text) => (status.textContent = `${status.textContent ?? ''}${text}\n`.split('\n').slice(-6).join('\n')));
        options.onRescan?.(appRescan());
        resolve(index);
      } catch (error) {
        say('Your cards could not be loaded.', describe(error));
        offerRetry('check', other);
      }
    };

    const run = async (): Promise<void> => {
      if (!manifest) return;
      show();
      const plan = planSync(manifest, state);
      say('Downloading cards…', `0 of ${plan.download.length}`);
      progress(0, 1);
      const result = await bringDown(plan, state, { manifest, disk, shell: shellSync, agreed }, (p) => {
        progress(p.bytesDone, p.bytesTotal);
        setText(detail, `${p.done} of ${p.total} · ${megabytes(p.bytesDone)} of ${megabytes(p.bytesTotal)}`);
      });
      if (result.failed.length === 0) return load();
      say(`${result.failed.length} of ${plan.download.length} could not be downloaded.`, `They will be tried again next time. First: ${result.failed[0]}`);
      barBox.hidden = true;
      skip.textContent = 'Continue without them';
      offerRetry('download', skip);
    };

    const check = async (): Promise<void> => {
      show();
      say("Checking the group's card folder…");
      home.hidden = chosenLibrary() === null;
      void libraryLocation().then(
        (path) => setText(where, path),
        () => setText(where, 'a folder that could not be named'),
      );
      const found = await shellSync.check();
      try {
        disk = await appDisk();
        state = found?.state ?? (await readState(disk));
      } catch (error) {
        say("The app's card folder could not be opened.", describe(error));
        return offerRetry('check', other);
      }
      const hasCards = Object.keys(state).length > 0;
      try {
        manifest = found?.manifest ?? (await fetchManifest());
      } catch (error) {
        if (hasCards) {
          status.textContent = `Could not check for new cards (${describe(error)}). Using the cards already here.\n`;
          return load();
        }
        say("The group's card folder could not be reached.", describe(error));
        return offerRetry('check', other);
      }
      await rememberHosts(manifest);
      agreed = [];
      shown = planSync(manifest, state).remove;
      if (!needsYes(shown, state)) return proceed(true);
      say(removalQuestion(shown.length, Object.keys(state).length), 'That may be a mistake in the shared folder. If you keep them, you are asked again next time.');
      show(keep, remove);
    };

    /** After the check, and the player's answer about removing files where one was needed. */
    const proceed = async (removing: boolean): Promise<void> => {
      if (!manifest) return;
      const hasCards = Object.keys(state).length > 0;
      const plan = planSync(manifest, state);
      if (!removing) plan.remove = [];
      if (plan.download.length === 0 && plan.remove.length === 0) return load();
      if (hasCards && plan.bytes <= ASK_ABOVE_BYTES) return run();
      say(planSummary(plan), hasCards ? 'You can play with the cards you have and download these later.' : 'This is a one-time download. If Cockatrice on this computer already has these cards, they can be copied from its folder instead, and only what differs is downloaded.');
      download.textContent = `Download ${megabytes(plan.bytes)}`;
      skip.textContent = 'Not now';
      show(...(hasCards ? [download, skip] : [download, migrate, other]));
    };

    move.addEventListener('click', () => {
      chooseLibrary().then(
        (picked) => (picked === null ? undefined : void check()),
        (error: unknown) => say('That folder could not be chosen.', describe(error)),
      );
    });
    home.addEventListener('click', () => {
      rememberLibrary(null);
      void check();
    });
    keep.addEventListener('click', () => {
      show();
      // Before anything is fetched: it must hold whoever does the fetching, and however that ends.
      keepFiles(disk, state, shown).then(
        () => proceed(false),
        (error: unknown) => {
          status.textContent = `Nothing was downloaded, because your answer could not be saved (${describe(error)}).\n`;
          return load();
        },
      );
    });
    remove.addEventListener('click', () => {
      agreed = shown;
      void proceed(true);
    });
    download.addEventListener('click', () => void run());
    skip.addEventListener('click', () => void load());
    retry.addEventListener('click', () => void (again === 'download' ? run() : check()));
    other.addEventListener('click', () => void loadFromFolder(root, options).then(resolve));
    migrate.addEventListener('click', () => input.click());
    input.addEventListener('change', () => {
      if (!input.files || input.files.length === 0 || !manifest) return;
      const picked = input.files;
      const list = manifest;
      void (async () => {
        show();
        say('Looking through your Cockatrice folder…', 'Pictures are compared by content, so this reads each one once.');
        try {
          const result = await migrateFrom(dirFromFileList(picked), list, state, disk, progress);
          input.value = '';
          const left = planSync(list, state);
          status.textContent = `Found ${result.matched} of the group's files in your Cockatrice folder${result.copied.length > 0 ? `, and copied ${result.copied.length} of your decks and card lists` : ''}.\n`;
          if (left.download.length === 0) return void load();
          barBox.hidden = true;
          say(planSummary(left), 'These are new or changed since your Cockatrice folder was last updated.');
          download.textContent = `Download ${megabytes(left.bytes)}`;
          show(download);
        } catch (error) {
          input.value = '';
          barBox.hidden = true;
          say('That folder could not be used.', describe(error));
          show(download, migrate, other);
        }
      })();
    });

    void check();
  });
}

/** For the home screen: the app's version, where the cards are kept, and a button to keep them somewhere else (the app then starts over from that folder). */
export function libraryRow(): HTMLElement {
  const where = h('span');
  const version = h('span');
  void import('@tauri-apps/api/app').then((app) => app.getVersion()).then(
    (v) => setText(version, `Proxy Table ${v} · `),
    () => undefined,
  );
  const change = h('button.ptl-btn', { type: 'button' }, 'Change folder…');
  void libraryLocation().then(
    (path) => setText(where, path),
    () => setText(where, 'a folder that could not be named'),
  );
  change.addEventListener('click', () => {
    chooseLibrary().then(
      (picked) => (picked === null ? undefined : location.reload()),
      () => undefined,
    );
  });
  return h('div.ptl-server-more', null, hostCard(savedHosts), h('p.ptl-head-note', null, version, 'Cards are kept in ', where, ' ', change));
}
