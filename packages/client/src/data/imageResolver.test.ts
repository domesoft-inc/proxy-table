import { describe, expect, it, vi } from 'vitest';
import type { DirHandleLike, EntryHandle } from '../fs/cockatriceFolder.js';
import { cardsXml, fakeDir, type FakeTree } from '../testing/fakeFs.js';
import { loadIndex } from './cardIndex.js';
import { createImageStore, imageUrl, knowsPrinting, scryfallImageUrl, withPrinting } from './imageResolver.js';
import { createMemoryStore } from './kvStore.js';
import type { RemoteImageCache } from './scryfallCache.js';
import { createInlineParser } from './workerParser.js';

const THICKET = cardsXml([
  { name: 'Sol Ring', type: 'Artifact', sets: [['Thicket', '232']] },
  { name: 'Buzzer Beater_ Final Possession', sets: [['Thicket', '51']] },
  { name: 'Spacey Card  ', sets: [['Thicket', '60']] },
  { name: 'Tidy Card', sets: [['Thicket', '61']] },
  { name: 'Tagged As Loom', sets: [['Loom', '7']] },
  { name: 'No Art Card', sets: [['Thicket', '99']] },
]);
const REAL = cardsXml([
  { name: 'Sol Ring', type: 'Artifact', sets: [['TRC', '232']] },
  { name: 'Plains', type: 'Basic Land', sets: [['10E', '365'], ['M21', '260']] },
  { name: 'Delver of Secrets', layout: 'transform', sets: [['ISD', '51']] },
  { name: 'Insectile Aberration', layout: 'transform', side: 'back', sets: [['ISD', '51']] },
  { name: 'Padded Real Card', sets: [['LEA', '0017']] },
]);

const JPG = 'jpeg bytes';
const scry = (path: string, query = '') => `https://api.scryfall.com/cards/${path}?format=image&version=normal${query}`;
const SOL_RING = { name: 'Sol Ring', set: 'Thicket', num: '232' };
const NESTED = { name: 'Nested Art Card', set: 'Cinder', num: '3' };

/** A Cockatrice folder; `pics` null means no pics folder at all. */
function tree(pics: FakeTree | null = {}): FakeTree {
  const folder: FakeTree = {
    'cards.xml': REAL,
    'tokens.xml': cardsXml([{ name: 'Treasure', token: true, sets: [['ACR', '19']] }]),
    customsets: { 'Thicket.xml': THICKET, 'Cinder.xml': cardsXml([{ name: 'Nested Art Card', sets: [['Cinder', '3']] }]) },
  };
  if (pics) folder.pics = { CUSTOM: pics };
  return folder;
}

const STANDARD_PICS: FakeTree = {
  Thicket: {
    'Sol Ring.jpg': JPG,
    'Buzzer Beater_ Final Possession.jpg': JPG,
    'Tidy Card  .jpg': JPG, // the card is "Tidy Card"; the file name has trailing spaces
    'Spacey Card.png': JPG, // the card is "Spacey Card  "; the file has none
    'Tagged As Loom.jpg': JPG, // set tag says Loom, art sits in Thicket's folder
  },
  Cinder: { Cinder: { 'Nested Art Card.png': JPG } },
};
const thicketPlus = (extra: FakeTree): FakeTree => ({ Thicket: { ...(STANDARD_PICS.Thicket as FakeTree), ...extra } });

/** Hooks a test sets after the index loads to make reads fail by throwing. */
interface Faults {
  listing?: (directory: string) => void;
  open?: (file: string) => void;
  makeUrl?: () => void;
}

/** Wraps a directory so the fault hooks run on every listing and file read below it. */
function faulty(dir: DirHandleLike, faults: Faults): DirHandleLike {
  return {
    kind: 'directory',
    name: dir.name,
    async *entries(): AsyncGenerator<[string, EntryHandle]> {
      faults.listing?.(dir.name);
      for await (const [name, entry] of dir.entries()) {
        if (entry.kind === 'directory') yield [name, faulty(entry, faults)];
        else {
          const getFile = async () => {
            faults.open?.(entry.name);
            return entry.getFile();
          };
          yield [name, { kind: 'file', name: entry.name, getFile }];
        }
      }
    },
  };
}

/** A hook that throws once, for the first call (or the first for `only`), like a locked file. */
const notReadable = (): never => {
  throw new DOMException('The file is locked.', 'NotReadableError');
};
const failOnce = (only?: string) => {
  let failed = false;
  return (name?: string) => {
    if (failed || (only !== undefined && name !== only)) return;
    failed = true;
    notReadable();
  };
};

const remoteOf = (resolve: RemoteImageCache['resolve']): RemoteImageCache => ({ resolve: vi.fn(resolve), dispose() {} });

async function harness(pics: FakeTree | null, remote: RemoteImageCache | null = null, faults: Faults = {}) {
  const created: Blob[] = [];
  const revoked: string[] = [];
  let armed = false; // faults start once the index is loaded
  const gated: Faults = {
    listing: (name) => armed && faults.listing?.(name),
    open: (name) => armed && faults.open?.(name),
  };
  const index = await loadIndex(faulty(fakeDir(tree(pics)), gated), () => {}, {
    store: createMemoryStore(),
    parser: createInlineParser(),
    remote,
    createObjectUrl: (blob) => {
      faults.makeUrl?.();
      created.push(blob);
      return `blob:test/${created.length - 1}`;
    },
    revokeObjectUrl: (url) => {
      revoked.push(url);
    },
  });
  armed = true;
  return { index, created, revoked };
}

describe('scryfallImageUrl', () => {
  it.each([
    ['lowercases the set', 'TRC', '232', undefined, scry('trc/232')],
    ['drops leading zeros', 'LEA', '0017', undefined, scry('lea/17')],
    ['keeps letters and can ask for the back face', 'SLD', '1234a', { back: true }, scry('sld/1234a', '&face=back')],
  ])('%s', (_name, set, num, options, expected) => {
    expect(scryfallImageUrl(set, num, options)).toBe(expected);
  });
});

describe('imageUrl: real cards', () => {
  it.each([
    ['the Scryfall URL when there is no local art', { name: 'Sol Ring', set: 'TRC', num: '232' }, scry('trc/232')],
    ['the first printing when the deck line has no set or number', { name: 'Plains', set: '', num: '' }, scry('10e/365')],
    ['the number without leading zeros', { name: 'Padded Real Card', set: 'LEA', num: '0017' }, scry('lea/17')],
    ['the back face of a transforming card', { name: 'Insectile Aberration', set: 'ISD', num: '51' }, scry('isd/51', '&face=back')],
    ['the front face for the front card', { name: 'Delver of Secrets', set: 'ISD', num: '51' }, scry('isd/51')],
    ['a token set (t + set code) for a token', { name: 'Treasure', set: 'ACR', num: '19' }, scry('tacr/19')],
  ])('gives %s', async (_name, ref, expected) => {
    const { index } = await harness({});
    expect(await imageUrl(index, ref)).toBe(expected);
  });

  it('uses the real printing for a deck entry even though a custom card has the same name and art', async () => {
    const { index } = await harness(STANDARD_PICS);
    expect(await imageUrl(index, { name: 'Sol Ring', set: 'TRC', num: '232' })).toBe(scry('trc/232'));
    expect(await imageUrl(index, SOL_RING)).toBe('blob:test/0');
  });

  it.each([
    ['returns what the remote image cache gives back', async (url: string) => `blob:cached/${url.length}`, /^blob:cached\//],
    ['returns null when the remote cache has no image', async () => null, null],
    ['hands back the plain Scryfall URL when the remote cache throws', async () => Promise.reject(new Error('exploded')), scry('10e/365')],
  ])('asks the remote cache for the Scryfall URL and %s', async (_name, resolve, expected) => {
    const remote = remoteOf(resolve);
    const { index } = await harness({}, remote);
    const url = await imageUrl(index, { name: 'Plains', set: '10E', num: '365' });
    expect(remote.resolve).toHaveBeenCalledWith(scry('10e/365'), 'full');
    if (expected instanceof RegExp) expect(url).toMatch(expected);
    else expect(url).toBe(expected);
  });

  it.each([
    ['a card this index does not know', { name: 'Brand New Card', set: 'ZZZ', num: '12' }],
    ['a card from a custom set this index lacks', { name: 'Newer Thicket Card', set: 'Thicket', num: '300' }],
    ['a custom card with no art', { name: 'No Art Card', set: 'Thicket', num: '99' }],
  ])('never asks Scryfall for %s', async (_name, ref) => {
    const remote = remoteOf(async (url) => url);
    const { index } = await harness(STANDARD_PICS, remote);
    expect(await imageUrl(index, ref)).toBeNull();
    expect(remote.resolve).not.toHaveBeenCalled();
  });

  it('names the printing a player sees for a deck line that says none, and keeps one that does', async () => {
    const { index } = await harness({});
    expect(withPrinting(index, { name: 'Plains', set: '', num: '' })).toEqual({ name: 'Plains', set: '10E', num: '365' });
    expect(withPrinting(index, { name: 'Plains', set: 'ABC', num: '7' })).toEqual({ name: 'Plains', set: 'ABC', num: '7' });
    expect(withPrinting(index, { name: 'Brand New Card', set: '', num: '' })).toEqual({ name: 'Brand New Card', set: '', num: '' });
  });

  it('uses another player\'s printing only when this database has it', async () => {
    const { index } = await harness({});
    expect(knowsPrinting(index, 'Plains', { set: 'm21', num: '260' })).toBe(true);
    expect(knowsPrinting(index, 'Tidy Card', { set: 'Thicket', num: '61' })).toBe(true);
    expect(knowsPrinting(index, 'Plains', { set: 'HOMEMADE', num: '1' })).toBe(false);
    expect(knowsPrinting(index, 'Brand New Card', { set: 'M21', num: '1' })).toBe(false);
  });

  it('returns null when there is nothing to look up', async () => {
    const { index } = await harness({});
    expect(await imageUrl(index, { name: 'Brand New Card', set: '', num: '' })).toBeNull();
  });
});

describe('imageUrl: custom cards', () => {
  it('returns an object URL for local art, memoized per file and shared by refs to the same file', async () => {
    const { index, created } = await harness(STANDARD_PICS);
    const first = await imageUrl(index, SOL_RING);
    expect(first).toBe('blob:test/0');
    expect(await imageUrl(index, SOL_RING)).toBe(first);
    expect(await imageUrl(index, { name: 'Sol Ring', set: '', num: '' })).toBe(first);
    expect(created).toHaveLength(1);
    expect(created[0]?.size).toBe(JPG.length);
  });

  // Each lookup is [ref, expected object URL index]; indexes count the files opened so far.
  it.each<[string, FakeTree, [{ name: string; set: string; num: string }, number][]]>([
    ['another folder than the card set (Loom tag, Thicket folder)', STANDARD_PICS, [[{ name: 'Tagged As Loom', set: 'Loom', num: '7' }, 0]]],
    ["one folder deeper, as .png (Cinder's layout)", STANDARD_PICS, [[NESTED, 0]]],
    [
      'a file name that writes the apostrophe as _, or keeps it',
      thicketPlus({ 'Giant_s Camp.png': JPG, "Shaq's Ring.jpg": JPG }),
      [[{ name: "Giant's Camp", set: 'Thicket', num: '1' }, 0], [{ name: "Shaq's Ring", set: 'Thicket', num: '2' }, 1]],
    ],
    [
      'a name with an illegal character stored with an underscore',
      thicketPlus({ 'Colon Card_ Part Two.jpg': JPG }),
      [
        [{ name: 'Colon Card: Part Two', set: 'Thicket', num: '1' }, 0],
        [{ name: 'Buzzer Beater_ Final Possession', set: 'Thicket', num: '51' }, 1],
        [{ name: 'Buzzer Beater: Final Possession', set: 'Thicket', num: '51' }, 1],
      ],
    ],
    [
      'a trimmed name for a file with trailing spaces, and the reverse',
      STANDARD_PICS,
      [
        [{ name: 'Spacey Card  ', set: 'Thicket', num: '60' }, 0],
        [{ name: 'Spacey Card', set: 'Thicket', num: '60' }, 0],
        [{ name: 'Tidy Card  ', set: 'Thicket', num: '61' }, 1],
      ],
    ],
    ['letter case in file and folder names', { THICKET: { 'sol ring.JPG': JPG } }, [[SOL_RING, 0]]],
  ])('finds art in %s', async (_name, pics, lookups) => {
    const { index } = await harness(pics);
    for (const [ref, n] of lookups) expect(await imageUrl(index, ref)).toBe(`blob:test/${n}`);
  });

  it("tries the card's own folder before the others", async () => {
    const { index, created } = await harness({ Cinder: { 'Tidy Card.jpg': 'other' }, Thicket: { 'Tidy Card.jpg': JPG } });
    await imageUrl(index, { name: 'Tidy Card', set: 'Thicket', num: '61' });
    expect(created[0]?.size).toBe(JPG.length);
  });

  it('returns null, not an error, when the pics folder does not exist', async () => {
    const { index, created } = await harness(null);
    expect(await imageUrl(index, SOL_RING)).toBeNull();
    expect(created).toEqual([]);
  });

  it('notices art that appears after a refresh, but remembers a miss until then', async () => {
    const pics: FakeTree = { Thicket: {} };
    const { index } = await harness(pics);
    const ref = { name: 'Tidy Card', set: 'Thicket', num: '61' };
    expect(await imageUrl(index, ref)).toBeNull();
    (pics.Thicket as FakeTree)['Tidy Card.jpg'] = JPG;
    expect(await imageUrl(index, ref)).toBeNull();
    index.images.refresh();
    expect(await imageUrl(index, ref)).toBe('blob:test/0');
  });

  it('revokes every object URL it created, once, on dispose', async () => {
    const { index, revoked } = await harness(STANDARD_PICS);
    const a = await imageUrl(index, SOL_RING);
    const b = await imageUrl(index, NESTED);
    await imageUrl(index, SOL_RING);
    index.dispose();
    index.dispose();
    expect(revoked.sort()).toEqual([a, b].sort());
  });
});

describe('the two sizes of a custom card', () => {
  it('are made together from one reading of the file, given by size, and both revoked', async () => {
    let reads = 0;
    const revoked: string[] = [];
    let made = 0;
    const store = createImageStore({
      root: fakeDir({ pics: { CUSTOM: STANDARD_PICS } }),
      shrink: async () => (reads++, { full: new Blob(['full']), table: new Blob(['table']) }),
      createObjectUrl: () => `blob:test/${made++}`,
      revokeObjectUrl: (url) => void revoked.push(url),
    });
    const ask = (size?: 'full' | 'table') => store.customArt(['Sol Ring'], ['Thicket'], size);
    expect(await Promise.all([ask('table'), ask(), ask('full'), ask('table')])).toEqual(['blob:test/1', 'blob:test/0', 'blob:test/0', 'blob:test/1']);
    expect(reads).toBe(1);
    store.dispose();
    expect(revoked.sort()).toEqual(['blob:test/0', 'blob:test/1']);
  });
});

describe('imageUrl: read failures fall back to the text face', () => {
  it.each<[string, () => Faults, typeof SOL_RING]>([
    ['listing the art folders fails', () => ({ listing: failOnce() }), SOL_RING],
    ['listing one art folder fails', () => ({ listing: failOnce('Thicket') }), SOL_RING],
    ['listing a folder fails that may have held the art (no false miss)', () => ({ listing: failOnce('Thicket') }), { ...SOL_RING, set: 'Cinder' }],
    ['opening the art file fails', () => ({ open: failOnce() }), SOL_RING],
    ['making the object URL fails', () => ({ makeUrl: failOnce() }), SOL_RING],
  ])('returns null when %s, and tries again on the next call', async (_name, faults, ref) => {
    const { index, created } = await harness(STANDARD_PICS, null, faults());
    expect(await imageUrl(index, ref)).toBeNull();
    expect(created).toHaveLength(0);
    expect(await imageUrl(index, ref)).toBe('blob:test/0');
    expect(created).toHaveLength(1);
  });

  it('still finds art in another folder when one folder cannot be listed', async () => {
    const faults: Faults = {};
    const { index } = await harness(STANDARD_PICS, null, faults);
    faults.listing = (directory) => {
      if (directory === 'Thicket') notReadable();
    };
    // Thicket is searched first for this card and cannot be read; the art is in Cinder's folder.
    expect(await imageUrl(index, { ...NESTED, set: 'Thicket' })).toBe('blob:test/0');
  });

  it('returns null every time, without throwing, when the failure is permanent', async () => {
    let opens = 0;
    const remote = remoteOf(async (url) => url);
    const { index, created } = await harness(STANDARD_PICS, remote, {
      open: () => {
        opens++;
        notReadable();
      },
    });
    for (let attempt = 0; attempt < 3; attempt++) expect(await imageUrl(index, SOL_RING)).toBeNull();
    expect(opens).toBe(3);
    expect(created).toHaveLength(0);
    expect(remote.resolve).not.toHaveBeenCalled();
  });

  it('shares one failed lookup between concurrent callers, retries, and leaves other cards alone', async () => {
    const { index } = await harness(STANDARD_PICS, null, { open: failOnce() });
    expect(await Promise.all([imageUrl(index, SOL_RING), imageUrl(index, SOL_RING)])).toEqual([null, null]);
    expect(await imageUrl(index, SOL_RING)).toBe('blob:test/0');
    expect(await imageUrl(index, NESTED)).toBe('blob:test/1');
  });

  it('still remembers a true miss: a card with no art is not looked for again', async () => {
    let listings = 0;
    const { index } = await harness(STANDARD_PICS, null, { listing: () => void listings++ });
    const noArt = { name: 'No Art Card', set: 'Thicket', num: '99' };
    expect(await imageUrl(index, noArt)).toBeNull();
    const afterFirst = listings;
    expect(await imageUrl(index, noArt)).toBeNull();
    expect(listings).toBe(afterFirst);
  });
});
