import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CardIndex } from '../data/cardIndex.js';
import { asElement, fakeGlobals, FakeElement } from '../testing/fakeDom.js';
import type { Manifest } from './cardSync.js';
import type { memoryDisk } from './disk.js';
import type { SyncProgress, SyncState } from './syncRun.js';

const world = vi.hoisted(() => ({
  disk: null as unknown as ReturnType<typeof memoryDisk>,
  /** The shell's answer to each command. */
  shell: {} as Record<string, (args: { agreed: string[]; onProgress: { onmessage(p: unknown): void } }) => unknown>,
  asked: [] as { command: string; url: string; folder: string | null }[],
  /** Files the page itself fetched, by address. */
  fetched: [] as string[],
  files: {} as Record<string, Uint8Array>,
}));
vi.mock('@tauri-apps/api/core', () => ({
  Channel: class {
    onmessage = () => {};
  },
  invoke: async (command: string, args: { url: string; folder: string | null; agreed: string[]; onProgress: { onmessage(p: unknown): void } }) => {
    world.asked.push({ command, url: args.url, folder: args.folder });
    const answer = world.shell[command];
    if (!answer) throw new Error(`Command ${command} not found`);
    return answer(args);
  },
}));
vi.mock('@tauri-apps/plugin-http', () => ({
  fetch: async (url: string) => {
    world.fetched.push(url);
    const bytes = world.files[new URL(url).searchParams.get('id')!];
    return { ok: !!bytes, status: bytes ? 200 : 404, arrayBuffer: async () => bytes!.slice().buffer };
  },
}));
vi.mock('./config.js', () => ({ MANIFEST_URL: 'https://list.example/exec' }));
vi.mock('./library.js', () => ({ chosenLibrary: () => 'C:\\Cards', libraryLocation: async () => 'C:\\Cards', chooseLibrary: async () => null, rememberLibrary: () => {} }));
vi.mock('./disk.js', async (original) => ({ ...(await original<object>()), appDisk: async () => world.disk }));
vi.mock('../data/cardIndex.js', () => ({ loadIndex: async () => ({}) as CardIndex }));
import { memoryDisk as makeDisk } from './disk.js';
import { md5 } from './md5.js';
import { desktopRescan } from './rescan.js';
import { shellSync } from './shellSync.js';
import { prepareLibrary } from './startScreen.js';
import { STATE_FILE } from './syncRun.js';

const bytes = (text: string) => new TextEncoder().encode(text);
const XML = 'customsets/Alpha.xml';
const WOLF = 'pics/CUSTOM/Alpha/Ash Wolf.png';
const file = (name: string, id: string) => ({ name, id, md5: md5(world.files[id]!), size: world.files[id]!.length });
const manifest = (): Manifest => ({ version: 1, sets: { Alpha: { xml: file('Alpha.xml', 'id-alpha-00'), cards: [file('Ash Wolf.png', 'id-wolf-000')] } }, extra: [] });
const right = (): SyncState => ({ [XML]: { md5: md5(world.files['id-alpha-00']!) }, [WOLF]: { md5: md5(world.files['id-wolf-000']!) } });
/** The record as it was before the wolf was painted. */
const before = (): SyncState => ({ [XML]: right()[XML]! });

let lists = 0;
let root: FakeElement;
beforeEach(() => {
  lists = 0;
  Object.assign(world, { shell: {}, asked: [], fetched: [], files: { 'id-alpha-00': bytes('<set>Alpha</set>'), 'id-wolf-000': bytes('picture of a wolf') } });
  world.disk = makeDisk({ [XML]: world.files['id-alpha-00']!, [STATE_FILE]: bytes(JSON.stringify(before())) });
  for (const [name, value] of Object.entries(fakeGlobals())) vi.stubGlobal(name, value);
  vi.stubGlobal('__TAURI_INTERNALS__', {});
  vi.stubGlobal('fetch', async () => (lists++, { ok: true, json: async () => manifest() }));
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  root = new FakeElement('div');
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const progress = (done: number, total: number): SyncProgress => ({ done, total, bytesDone: done * 2 ** 20, bytesTotal: total * 2 ** 20 });

describe('the start screen in the app', () => {
  it('leaves the list, the comparing and the fetching to the shell, and shows its progress and failures as before', async () => {
    let finish = (): void => {};
    let late = (_: SyncProgress): void => {};
    world.shell.sync_check = () => ({ manifest: manifest(), state: before() });
    world.shell.sync_run = async ({ onProgress }) => {
      onProgress.onmessage(progress(1, 3));
      late = (p) => onProgress.onmessage(p);
      await new Promise<void>((resolve) => (finish = resolve));
      return { downloaded: 0, removed: 0, failed: [`${WOLF}: the download answered 404`], state: before() };
    };
    const loaded = prepareLibrary(asElement(root));
    await vi.waitFor(() => expect(root.textContent).toContain('1 of 3 · 1 MB of 3 MB'));
    expect(root.textContent).toContain('Downloading cards…');
    finish();
    await vi.waitFor(() => expect(root.textContent).toContain(`1 of 1 could not be downloaded.`));
    late(progress(3, 3));
    expect(root.textContent).toContain(`They will be tried again next time. First: ${WOLF}: the download answered 404`);
    world.shell.sync_run = () => ({ downloaded: 1, removed: 0, failed: [], state: right() });
    root.button('Try those again').click();
    await loaded;
    expect(world.asked).toEqual(['sync_check', 'sync_run', 'sync_run'].map((command) => ({ command, url: 'https://list.example/exec', folder: 'C:\\Cards' })));
    expect([lists, world.fetched]).toEqual([0, []]);
  });

  it('asks for no download when the shell finds everything right', async () => {
    world.shell.sync_check = () => ({ manifest: manifest(), state: right() });
    await prepareLibrary(asElement(root));
    expect(world.asked.map((a) => a.command)).toEqual(['sync_check']);
  });

  it('does it all in the page when the shell cannot', async () => {
    await prepareLibrary(asElement(root));
    expect(lists).toBe(1);
    expect(world.disk.files.get(WOLF)).toEqual(world.files['id-wolf-000']);
    expect(world.fetched).toHaveLength(1);
  });

  it('fetches in the page only what is still missing when the shell gives up half way', async () => {
    world.disk.files.delete(XML);
    world.shell.sync_check = () => ({ manifest: manifest(), state: {} });
    world.shell.sync_run = async () => {
      await world.disk.write(XML, world.files['id-alpha-00']!);
      await world.disk.write(STATE_FILE, bytes(JSON.stringify({ [XML]: { ...right()[XML], size: 16, modified: 5 } })));
      throw 'the disk went away';
    };
    void prepareLibrary(asElement(root));
    await vi.waitFor(() => expect(root.button('Download 0 MB').hidden).toBe(false));
    root.button('Download 0 MB').click();
    await vi.waitFor(() => expect(world.disk.files.get(WOLF)).toEqual(world.files['id-wolf-000']));
    expect(world.fetched.map((url) => new URL(url).searchParams.get('id'))).toEqual(['id-wolf-000']);
  });
});

describe('a list that would remove everything', () => {
  const empty = (): Manifest => ({ version: 1, sets: {}, extra: [] });
  const agreed: string[][] = [];
  beforeEach(() => {
    agreed.length = 0;
    world.disk = makeDisk({ [XML]: world.files['id-alpha-00']!, [WOLF]: world.files['id-wolf-000']!, [STATE_FILE]: bytes(JSON.stringify(right())) });
    vi.stubGlobal('fetch', async () => ({ ok: true, json: async () => empty() }));
  });
  const withShell = (): void => {
    world.shell.sync_check = () => ({ manifest: empty(), state: right() });
    world.shell.sync_run = ({ agreed: paths }) => (agreed.push(paths), { downloaded: 0, removed: paths.length, failed: [], state: {} });
  };
  const asked = async (): Promise<void> => {
    await vi.waitFor(() => expect(root.button('Keep them').hidden).toBe(false));
    expect(root.textContent).toContain("The group's card folder no longer lists any of the 2 card files it gave this computer.");
  };

  it.each([true, false])('is a question at the start, and "Keep them" loads the cards with nothing removed (shell: %s)', async (shell) => {
    if (shell) withShell();
    const loaded = prepareLibrary(asElement(root));
    await asked();
    root.button('Keep them').click();
    await loaded;
    expect(agreed).toEqual([]);
    expect(world.disk.files.has(WOLF)).toBe(true);
  });

  it('is carried out by the shell once the player agrees, for the files they were asked about', async () => {
    withShell();
    const loaded = prepareLibrary(asElement(root));
    await asked();
    root.button('Remove them').click();
    await loaded;
    expect(agreed).toEqual([[XML, WOLF]]);
  });

  it('is carried out by the page once the player agrees, when the shell cannot', async () => {
    const loaded = prepareLibrary(asElement(root));
    await asked();
    root.button('Remove them').click();
    await loaded;
    expect([...world.disk.files.keys()]).toEqual([STATE_FILE]);
  });

  it.each([true, false])('is a question on a re-scan too (answer: %s)', async (answer) => {
    withShell();
    const index = { byName: new Map(), listDecks: async () => [] } as unknown as CardIndex;
    const questions: string[] = [];
    const rescan = desktopRescan({ disk: async () => world.disk, shell: shellSync, manifest: async () => empty(), load: async () => index });
    const result = await rescan(index, { say: () => {}, ask: async (question) => (questions.push(question), answer) });
    expect(questions).toEqual(["The group's card folder no longer lists any of the 2 card files it gave this computer. Remove them from this computer too?"]);
    expect(agreed).toEqual(answer ? [[XML, WOLF]] : []);
    expect(result!.lines).toEqual(answer ? ['1 picture removed: Ash Wolf'] : ["Kept 2 card files that the group's card folder no longer lists."]);
  });
});

describe('files the player kept', () => {
  const old = Array.from({ length: 10 }, (_, n) => `pics/CUSTOM/Alpha/Old ${n}.png`);
  const same = Array.from({ length: 9 }, (_, n) => `New ${n}.png`);
  const at = (name: string) => `pics/CUSTOM/Alpha/${name}`;
  /** The shared folder without the old files, and with this many more than there were. */
  let more = 0;
  const list = (listed: string[] = []): Manifest => ({
    version: 1,
    sets: { Alpha: { xml: null, cards: [...same, ...listed, ...Array.from({ length: more }, (_, n) => `More ${n}.png`)].map((name) => file(name, 'id-wolf-000')) } },
    extra: [],
  });
  let listed: string[];
  const record = async (): Promise<SyncState> => JSON.parse(new TextDecoder().decode((await world.disk.read(STATE_FILE)).bytes)) as SyncState;
  const here = () => old.filter((path) => world.disk.files.has(path)).length;
  const index = { byName: new Map(), listDecks: async () => [] } as unknown as CardIndex;
  beforeEach(() => {
    more = 60;
    listed = [];
    const paths = [...old, ...same.map(at)];
    const sum = md5(world.files['id-wolf-000']!);
    world.disk = makeDisk({ ...Object.fromEntries(paths.map((path) => [path, world.files['id-wolf-000']!])), [STATE_FILE]: bytes(JSON.stringify(Object.fromEntries(paths.map((path) => [path, { md5: sum }])))) });
    vi.stubGlobal('fetch', async () => ({ ok: true, json: async () => list(listed) }));
  });
  /** A shell that fetches most of the new files, notes them, and then fails. */
  const failing = (): void => {
    world.shell.sync_check = async () => ({ manifest: list(listed), state: await record() });
    world.shell.sync_run = async () => {
      const state = await record();
      for (let n = 0; n < Math.min(50, more); n++) {
        await world.disk.write(at(`More ${n}.png`), world.files['id-wolf-000']!);
        state[at(`More ${n}.png`)] = { md5: md5(world.files['id-wolf-000']!) };
      }
      await world.disk.write(STATE_FILE, bytes(JSON.stringify(state)));
      throw 'the disk went away';
    };
  };
  const start = async (answer: 'Keep them' | 'Remove them'): Promise<void> => {
    root = new FakeElement('div');
    const loaded = prepareLibrary(asElement(root));
    await vi.waitFor(() => expect(root.button(answer).hidden).toBe(false));
    expect(here()).toBe(10);
    root.button(answer).click();
    await loaded;
  };
  const rescan = async (answer: boolean): Promise<string[]> => {
    const questions: string[] = [];
    await desktopRescan({ disk: async () => world.disk, shell: shellSync, manifest: async () => list(listed), load: async () => index })(index, {
      say: () => {},
      ask: async (question) => (questions.push(question), answer),
    });
    return questions;
  };

  it.each([true, false])('stay at the start and at every later one until a yes, also when the shell fails half way (shell: %s)', async (shell) => {
    if (shell) failing();
    await start('Keep them');
    expect([here(), Object.keys(await record()).length]).toEqual([10, 79]);
    // Ten of 79 would be ordinary upkeep; so would fewer.
    await start('Keep them');
    listed = ['Old 0.png', 'Old 1.png'];
    await start('Keep them');
    expect(here()).toBe(10);
    listed = [];
    await start('Remove them');
    expect(here()).toBe(0);
  });

  it.each([true, false])('stay on a re-scan and every later one until a yes, also when the shell fails half way (shell: %s)', async (shell) => {
    if (shell) failing();
    for (let n = 0; n < 2; n++) {
      expect(await rescan(false)).toHaveLength(1);
      expect(here()).toBe(10);
    }
    expect(await rescan(true)).toHaveLength(1);
    expect(here()).toBe(0);
  });

  it.each(['start', 're-scan'])('are remembered from the %s although there was nothing to fetch', async (where) => {
    more = 0;
    await (where === 'start' ? start('Keep them') : rescan(false));
    // One of them is listed again: nine are below the number that is asked about.
    listed = ['Old 0.png'];
    expect(await rescan(false)).toHaveLength(1);
    expect(here()).toBe(10);
  });

  it.each(['start', 're-scan'])('stay when the answer at the %s cannot be saved, and nothing is fetched then', async (where) => {
    world.disk.write = async () => {
      throw new Error('the disk is full');
    };
    await (where === 'start' ? start('Keep them') : rescan(false));
    expect([here(), world.fetched]).toEqual([10, []]);
  });
});

describe('re-scanning with the shell', () => {
  it('says which pictures came, and fetches none in the page', async () => {
    world.shell.sync_check = () => ({ manifest: manifest(), state: before() });
    world.shell.sync_run = ({ onProgress }) => {
      onProgress.onmessage(progress(1, 2));
      return { downloaded: 1, removed: 0, failed: [], state: right() };
    };
    const said: string[] = [];
    const index = { byName: new Map(), listDecks: async () => [] } as unknown as CardIndex;
    const rescan = desktopRescan({
      disk: async () => world.disk,
      shell: shellSync,
      manifest: async () => {
        throw new Error('the page was asked');
      },
      load: async () => index,
    });
    const result = await rescan(index, { say: (line) => void said.push(line), ask: async () => true });
    expect(said).toContain('Downloading cards… 1 of 2');
    expect(result!.lines).toEqual(['1 new picture: Ash Wolf']);
    expect(world.fetched).toEqual([]);
  });
});

describe('outside the app', () => {
  it('the shell is never asked', async () => {
    vi.unstubAllGlobals();
    expect(await shellSync.check()).toBeNull();
    expect(await shellSync.run(() => {}, [])).toBeNull();
    expect(world.asked).toEqual([]);
  });
});
