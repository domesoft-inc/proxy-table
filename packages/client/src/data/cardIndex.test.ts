import { parseCod, type Card } from '@proxytable/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cardsXml, codXml, fakeDir, FakeFile, recordingParser, type FakeTree } from '../testing/fakeFs.js';
import { CACHE_VERSION, cacheKey, cardRefForEntry, cardSharer, DeckLoadError, loadIndex, setNumKey, type LoadIndexDeps } from './cardIndex.js';
import { imageUrl } from './imageResolver.js';
import { createMemoryStore } from './kvStore.js';

const SOL_RING = { name: 'Sol Ring', type: 'Artifact', text: '{T}: Add {C}{C}.' };
const THICKET_XML = cardsXml([
  { ...SOL_RING, sets: [['Thicket', '232']] },
  { name: 'Spacey Card  ', sets: [['Thicket', '60']] },
]);
const LOOM_XML = cardsXml([
  { name: 'General Tullius', sets: [['Loom', '100']] },
  { name: 'Soldier', token: true, sets: [['Loom', '8']] },
]);
const REAL_XML = cardsXml([
  { ...SOL_RING, sets: [['TRC', '232'], ['C21', '263']] },
  { name: 'Plains', type: 'Basic Land', sets: [['10E', '365']] },
  { name: 'Delver of Secrets', layout: 'transform', sets: [['ISD', '51']] },
  { name: 'Insectile Aberration', layout: 'transform', side: 'back', sets: [['ISD', '51']] },
]);
const TOKENS_XML = cardsXml([
  { name: 'Soldier', token: true, sets: [['TTRC', '2']] },
  { name: 'Treasure', token: true, sets: [['TACR', '19']] },
]);
const CUT_OFF_DECK = '<?xml version="1.0"?><cockatrice_deck version="1"><deckname>Cut off';

function cockatriceTree(): FakeTree {
  return {
    'cards.xml': new FakeFile(REAL_XML, 5_000),
    'tokens.xml': new FakeFile(TOKENS_XML, 5_001),
    customsets: {
      'Thicket.xml': new FakeFile(THICKET_XML, 6_000),
      'Loom.xml': new FakeFile(LOOM_XML, 6_001),
      'notes.txt': 'not a card file',
    },
    decks: {
      'SGA Deck.cod': codXml('SGA', [
        ['Sol Ring', 1, 'TRC', '232'],
        ['Plains', 4, '', ''],
      ]),
      'Empty.cod': CUT_OFF_DECK,
      'readme.txt': 'ignore me',
    },
  };
}

async function load(tree: FakeTree, deps: LoadIndexDeps = {}, progress: string[] = []) {
  const parser = recordingParser();
  const index = await loadIndex(fakeDir(tree), (line) => progress.push(line), { store: createMemoryStore(), parser, ...deps });
  return { index, parsed: parser.parsed };
}

const signature = { lastModified: 1_700_000_000_000, size: 60_077_350 };

describe('cacheKey and setNumKey', () => {
  it('cacheKey is stable for the same file and signature, and changes with time, size or file', () => {
    const key = cacheKey('cards.xml', signature);
    expect(cacheKey('cards.xml', { ...signature })).toBe(key);
    for (const other of [
      cacheKey('cards.xml', { ...signature, lastModified: signature.lastModified + 1 }),
      cacheKey('cards.xml', { ...signature, size: signature.size + 1 }),
      cacheKey('tokens.xml', signature),
    ]) {
      expect(other).not.toBe(key);
    }
  });

  it('setNumKey ignores case and leading zeros', () => {
    expect(setNumKey('TRC', '0232')).toBe(setNumKey('trc', '232'));
    expect(setNumKey('TRC', '232')).not.toBe(setNumKey('TRC', '233'));
  });
});

describe('loadIndex', () => {
  it('indexes custom sets first (so a custom card wins its name), cards.xml and tokens.xml', async () => {
    const { index } = await load(cockatriceTree());
    expect(index.byName.get('General Tullius')?.isCustom).toBe(true);
    expect(index.byName.get('Sol Ring')?.isCustom).toBe(true);
    expect(index.byName.get('Soldier')?.isCustom).toBe(true);
    expect(index.byName.get('Plains')?.isCustom).toBe(false);
    expect(index.byName.get('Treasure')).toMatchObject({ isCustom: false, isToken: true });
    expect([...index.customSets].sort()).toEqual(['loom', 'thicket']);
  });

  it('resolves a deck entry by set and number, to the real printing even when a custom card has the same name', async () => {
    const { index } = await load(cockatriceTree());
    const real = index.findCard({ name: 'Sol Ring', set: 'TRC', num: '232' });
    expect(real?.isCustom).toBe(false);
    expect(real?.printings.map((p) => p.set)).toContain('TRC');
    expect(index.findCard({ name: 'Sol Ring', set: 'trc', num: '0232' })).toBe(real);
    expect(index.findCard({ name: 'Sol Ring', set: 'Thicket', num: '232' })?.isCustom).toBe(true);
    expect(index.bySetNum.get(setNumKey('C21', '263'))).toBe(real);
  });

  it('keeps the two faces of a double-faced card apart when they share a set and number', async () => {
    const { index } = await load(cockatriceTree());
    expect(index.findCard({ name: 'Delver of Secrets', set: 'ISD', num: '51' })?.side).toBe('front');
    expect(index.findCard({ name: 'Insectile Aberration', set: 'ISD', num: '51' })?.side).toBe('back');
  });

  it.each([
    ['exactly', { name: 'Plains', set: '', num: '' }, 'Plains'],
    ['with the deck line trimmed', { name: '  Plains ', set: '', num: '' }, 'Plains'],
    ['by set and number for a name with trailing spaces', { name: 'Spacey Card  ', set: 'Thicket', num: '60' }, 'Spacey Card  '],
    ['by a trimmed name for a name with trailing spaces', { name: 'Spacey Card', set: '', num: '' }, 'Spacey Card  '],
    ['as nothing for an unknown card', { name: 'Nonexistent', set: 'XXX', num: '1' }, undefined],
  ])('findCard falls back to the name: %s', async (_name, ref, expected) => {
    const { index } = await load(cockatriceTree());
    expect(index.findCard(ref)?.name).toBe(expected);
  });

  it('reuses parsed files from the store and re-parses only a file whose time or size changed', async () => {
    const store = createMemoryStore();
    const tree = cockatriceTree();
    const customsets = tree.customsets as FakeTree;
    const first = await load(tree, { store });
    expect(first.parsed.sort()).toEqual(['cards.xml', 'customsets/Loom.xml', 'customsets/Thicket.xml', 'tokens.xml']);

    const second = await load(tree, { store });
    expect(second.parsed).toEqual([]);
    expect(second.index.byName.size).toBe(first.index.byName.size);
    expect(second.index.byName.get('Sol Ring')?.isCustom).toBe(true);

    (customsets['Thicket.xml'] as FakeFile).lastModified = 7_000;
    expect((await load(tree, { store })).parsed).toEqual(['customsets/Thicket.xml']);
    (customsets['Loom.xml'] as FakeFile).content = LOOM_XML + '\n'; // same time, new size
    expect((await load(tree, { store })).parsed).toEqual(['customsets/Loom.xml']);
  });

  it('parses a file again when it was saved by a version that read cards otherwise', async () => {
    const store = createMemoryStore();
    const tree = cockatriceTree();
    await load(tree, { store });
    const path = 'tokens.xml';
    const saved = (await store.get<{ key: string; cards: Card[] }>('parsed:' + path))!;
    // The same file, untouched, but as version 1 left it: its tokens did not know what makes them.
    expect(saved.key.startsWith(`v${CACHE_VERSION}|`)).toBe(true);
    await store.set('parsed:' + path, { key: saved.key.replace(/^v\d+/, 'v1'), cards: [{ ...saved.cards[0]!, name: 'Out of date' }] });
    const again = await load(tree, { store });
    expect(again.parsed).toEqual([path]);
    expect([again.index.byName.has('Out of date'), again.index.byName.has('Treasure')]).toEqual([false, true]);
    // What was read is saved under this version.
    expect((await load(tree, { store })).parsed).toEqual([]);
  });

  it('survives a store that fails, with a warning', async () => {
    const down = async (): Promise<never> => {
      throw new Error('idb unavailable');
    };
    const { index } = await load(cockatriceTree(), { store: { get: down, set: down, del: async () => {}, update: down } });
    expect(index.byName.has('General Tullius')).toBe(true);
    expect(index.warnings.join('\n')).toMatch(/cache/i);
  });

  it('reports progress as plain strings', async () => {
    const progress: string[] = [];
    await load(cockatriceTree(), {}, progress);
    expect(progress.length).toBeGreaterThan(2);
    expect(progress.some((line) => line.includes('cards.xml'))).toBe(true);
    expect(progress.every((line) => line.length > 0)).toBe(true);
  });

  it('loads custom sets even when cards.xml is missing, and says so', async () => {
    const tree = cockatriceTree();
    delete tree['cards.xml'];
    const { index } = await load(tree);
    expect(index.byName.has('General Tullius')).toBe(true);
    expect(index.byName.has('Plains')).toBe(false);
    expect(index.warnings.some((w) => w.includes('cards.xml'))).toBe(true);
  });

  it('finds the data folder one level down when the outer Cockatrice folder was picked', async () => {
    const { index } = await load({ Cockatrice: cockatriceTree(), 'other.txt': 'x' });
    expect(index.byName.has('Plains')).toBe(true);
  });

  it.each([
    ['a folder with no Cockatrice data', { 'holiday.jpg': 'x', Documents: {} }, /Cockatrice/],
    ['a Cockatrice folder that yields no cards at all', { customsets: {}, decks: {} }, /no cards/i],
  ])('rejects %s', async (_name, tree, message) => {
    await expect(load(tree)).rejects.toThrow(message);
  });
});

describe('decks', () => {
  it('lists .cod files by name, ignoring other files, and none without a decks folder', async () => {
    const { index } = await load(cockatriceTree());
    expect(await index.listDecks()).toEqual([
      { file: 'Empty.cod', name: 'Empty' },
      { file: 'SGA Deck.cod', name: 'SGA Deck' },
    ]);
    const tree = cockatriceTree();
    delete tree.decks;
    expect(await (await load(tree)).index.listDecks()).toEqual([]);
  });

  it('loads a deck with its entries in order, and builds CardRefs as written', async () => {
    const { index } = await load(cockatriceTree());
    const deck = await index.loadDeck('SGA Deck.cod');
    expect(deck.name).toBe('SGA');
    expect(deck.entries.map((e) => [e.name, e.count, e.set, e.num])).toEqual([
      ['Sol Ring', 1, 'TRC', '232'],
      ['Plains', 4, '', ''],
    ]);
    expect(cardRefForEntry(deck.entries[0]!)).toEqual({ name: 'Sol Ring', set: 'TRC', num: '232' });
    expect(cardRefForEntry({ name: 'Plains ', set: '', num: '', count: 4, zone: 'main' })).toEqual({ name: 'Plains ', set: '', num: '' });
  });

  it('turns a deck with zero cards, or a missing deck file, into an error', async () => {
    const { index } = await load(cockatriceTree());
    const failure = index.loadDeck('Empty.cod');
    await expect(failure).rejects.toBeInstanceOf(DeckLoadError);
    await expect(failure).rejects.toThrow(/Empty\.cod/);
    // parseCod itself stays silent on the same text, which is why the index must check.
    expect(parseCod(CUT_OFF_DECK).entries).toEqual([]);
    await expect(index.loadDeck('Missing.cod')).rejects.toBeInstanceOf(DeckLoadError);
  });
});

describe('real card art in a browser without Cache Storage (a plain http address)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('still fetches through the throttled cache, keeping the image for the session', async () => {
    const fetched: string[] = [];
    vi.stubGlobal('document', {});
    vi.stubGlobal('fetch', async (url: string) => {
      fetched.push(url);
      return new Response('jpg');
    });
    const { index } = await load(cockatriceTree(), { createObjectUrl: () => 'blob:art', revokeObjectUrl: () => {} });
    const ref = { name: 'Plains', set: '10E', num: '365' };
    expect(await imageUrl(index, ref)).toBe('blob:art');
    expect(await imageUrl(index, ref)).toBe('blob:art');
    expect(fetched).toEqual(['https://api.scryfall.com/cards/10e/365?format=image&version=normal']);
  });
});

describe('cards that say the same thing', () => {
  const card = (name: string, extra: Partial<Card> = {}): Card => ({
    name, text: '', typeLine: 'Creature', mainType: 'Creature', manaCost: '1G', cmc: 2, colors: ['G'], colorIdentity: ['G'],
    layout: 'normal', side: 'front', isToken: false, related: [], printings: [{ set: 'ONE', num: '1', rarity: 'rare' }], ...extra,
  });

  it('share their lists of colors, and are otherwise as they were read', () => {
    const share = cardSharer();
    const plain = card('First');
    const full = card('Second', { colors: ['G', 'W'], pt: '2/2', loyalty: '3', madeBy: ['First'], printings: [{ set: 'ONE', num: '' }] });
    const a = share(plain, false);
    const b = share(full, true);
    expect(a).toEqual({ ...plain, isCustom: false });
    expect(b).toEqual({ ...full, isCustom: true });
    expect(b.colorIdentity).toBe(a.colors);
    expect(b.colors).not.toBe(a.colors);
    expect(Object.isFrozen(a.colors)).toBe(true);
  });

  it('do so in a loaded index', async () => {
    const index = await loadIndex(fakeDir(cockatriceTree()), () => {}, { store: createMemoryStore(), parser: recordingParser(), remote: null });
    expect(index.byName.get('Plains')!.colors).toBe(index.byName.get('Delver of Secrets')!.colors);
  });
});
