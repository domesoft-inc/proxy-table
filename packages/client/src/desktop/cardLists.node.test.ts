import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CACHE_VERSION, loadIndex, type CardIndex } from '../data/cardIndex.js';
import { createMemoryStore, type KeyValueStore } from '../data/kvStore.js';
import { recordingParser } from '../testing/fakeFs.js';
import { loadAppCards } from './cardLists.js';
import { dirHandle, memoryDisk } from './disk.js';

type Ask = { folder: string | null; file: string };
const world = vi.hoisted(() => ({
  answer: (_ask: { folder: string | null; file: string }): unknown => undefined,
  asked: [] as { folder: string | null; file: string }[],
  chosen: null as string | null,
  store: undefined as unknown,
}));
vi.mock('@tauri-apps/api/core', () => ({
  invoke: async (command: string, ask: Ask) => {
    expect(command).toBe('read_card_list');
    world.asked.push(ask);
    return world.answer(ask);
  },
}));
vi.mock('./library.js', () => ({ chosenLibrary: () => world.chosen }));
vi.mock('../data/kvStore.js', async (original) => ({ ...(await original<object>()), defaultStore: () => world.store }));

const FIXTURES = new URL('../../../shared/fixtures/', import.meta.url);
const file = (path: string): Uint8Array => new Uint8Array(readFileSync(fileURLToPath(new URL(path, FIXTURES))));
/** Each file of the card folder: the fixture it is, and what the shell makes of it. */
const FOLDER: Record<string, { xml: string; pack: string }> = {
  'cards.xml': { xml: 'rules-text.xml', pack: 'rules-text.bin' },
  'tokens.xml': { xml: 'card-lists/read/links-and-printings.xml', pack: 'links-and-printings.bin' },
  'customsets/Mini.xml': { xml: 'mini-set.xml', pack: 'mini-set.bin' },
  'customsets/Quirk.xml': { xml: 'quirky-names.xml', pack: 'quirky-names.bin' },
};
const packed = (path: string): ArrayBuffer => file(`card-lists/read/${FOLDER[path]!.pack}`).buffer as ArrayBuffer;

/** The folder, and which of its files the page read itself. */
function folder() {
  const disk = memoryDisk(Object.fromEntries(Object.entries(FOLDER).map(([path, { xml }]) => [path, file(xml)])));
  const read: string[] = [];
  return { read, disk: { ...disk, read: (path: string) => (read.push(path), disk.read(path)) } };
}

const byPage = (): Promise<CardIndex> => loadIndex(dirHandle(folder().disk), () => {}, { store: createMemoryStore(), parser: recordingParser(), remote: null });
const everything = (index: CardIndex) => ({
  byName: [...index.byName],
  bySetNum: [...index.bySetNum].map(([key, card]) => [key, card.name, card.isCustom]),
  customSets: [...index.customSets],
  warnings: index.warnings,
});

let store: KeyValueStore;
beforeEach(() => {
  store = createMemoryStore();
  Object.assign(world, { asked: [], chosen: null, store, answer: ({ file: path }: Ask) => packed(path) });
});

describe('the app loads its cards through the shell', () => {
  it('into the same index the page builds by itself, without the page reading a card file', async () => {
    const { disk, read } = folder();
    const index = await loadAppCards(disk, () => {});
    expect(everything(index)).toStrictEqual(everything(await byPage()));
    // A re-scan compares cards as JSON.
    expect(JSON.stringify([...index.byName])).toBe(JSON.stringify([...(await byPage()).byName]));
    expect(read).toEqual([]);
    expect(world.asked).toEqual(['customsets/Mini.xml', 'customsets/Quirk.xml', 'cards.xml', 'tokens.xml'].map((path) => ({ folder: null, file: path })));
  });

  it('naming the folder the player chose', async () => {
    world.chosen = 'D:\\Cards';
    await loadAppCards(folder().disk, () => {});
    expect(new Set(world.asked.map((ask) => ask.folder))).toEqual(new Set(['D:\\Cards']));
  });

  it('also when the bytes come as a list of numbers', async () => {
    world.answer = ({ file: path }) => [...new Uint8Array(packed(path))];
    const { disk, read } = folder();
    expect(everything(await loadAppCards(disk, () => {}))).toStrictEqual(everything(await byPage()));
    expect(read).toEqual([]);
  });

  it.each<[string, () => unknown]>([
    ['refuses', () => Promise.reject(new Error('not UTF-8'))],
    ['answers with something cut off', () => packed('cards.xml').slice(0, 500)],
    ['answers with nothing', () => null],
  ])('and reads a file itself when the shell %s', async (_what, answer) => {
    world.answer = ({ file: path }) => (path === 'cards.xml' ? answer() : packed(path));
    const { disk, read } = folder();
    expect(everything(await loadAppCards(disk, () => {}))).toStrictEqual(everything(await byPage()));
    expect(read).toEqual(['cards.xml']);
  });

  it('and reads everything itself when the shell answers nothing at all', async () => {
    world.answer = () => Promise.reject(new Error('no such command'));
    const { disk, read } = folder();
    expect(everything(await loadAppCards(disk, () => {}))).toStrictEqual(everything(await byPage()));
    expect(read).toHaveLength(4);
  });

  it('and drops what the page had saved of the same files', async () => {
    await store.set('parsed:cards.xml', { key: `v${CACHE_VERSION}|x`, cards: [] });
    await loadAppCards(folder().disk, () => {});
    expect(await store.get('parsed:cards.xml')).toBeUndefined();
  });

  it('also when what the page had saved cannot be dropped', async () => {
    store.del = () => {
      throw new Error('the database cannot be opened');
    };
    expect(everything(await loadAppCards(folder().disk, () => {}))).toStrictEqual(everything(await byPage()));
  });
});

it('the shell is not asked for a data folder one further down', async () => {
  const disk = memoryDisk(Object.fromEntries(Object.entries(FOLDER).map(([path, { xml }]) => [`Cockatrice/${path}`, file(xml)])));
  expect((await loadAppCards(disk, () => {})).byName.size).toBeGreaterThan(0);
  expect(world.asked).toEqual([]);
});

it('PARSER_VERSION of the shell and CACHE_VERSION here are raised together', () => {
  // Both name the reading of a card file. If only one was meant to change, change the numbers here.
  const rust = readFileSync(fileURLToPath(new URL('../../../desktop/src-tauri/src/cards/parse.rs', import.meta.url)), 'utf8');
  expect([CACHE_VERSION, Number(/PARSER_VERSION: u32 = (\d+);/.exec(rust)?.[1])]).toEqual([2, 1]);
});
