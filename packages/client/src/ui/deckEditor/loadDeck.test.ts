import { flushDecks } from '../../data/myDecks.js';
// The "Load deck" menu: a picture row for every deck, a search box and a menu of actions.
import { MAIN } from './model.js';
import type { DeckList } from '@proxytable/shared';
import { describe, expect, it, vi } from 'vitest';
import { deckReplaced, emptyDeck } from '../../data/myDecks.js';
import type { FakeElement } from '../../testing/fakeDom.js';
import { useFakeDom } from '../../testing/tableKit.js';
import { openDeckDialog } from './dialogs.js';
import { closePopover } from './kit.js';
import { makeCtx } from './ctxKit.js';
import { cardNamed, flush, testIndex, CARDS } from './testKit.js';

useFakeDom();

const entry = (name: string, zone: 'main' | 'commander' = 'main') => ({ count: 1, name, set: '', num: '', zone });

const folder: Record<string, DeckList> = {
  'Grove.cod': { name: 'Grove', format: 'commander', entries: [entry('Old Rootmother', 'commander'), entry('Forest')] },
};

const rows = (layer: FakeElement): FakeElement[] => layer.elements().filter((el) => el.className.split(' ').includes('de-load-row'));
const row = (layer: FakeElement, name: string): FakeElement => layer.find('row ' + name, (el) => el.className.split(' ').includes('de-load-row') && el.dataset.name === name);
const art = (el: FakeElement): FakeElement => el.find('art', (x) => x.className.split(' ').includes('de-load-art'));

async function open() {
  const kit = makeCtx(testIndex(CARDS, folder));
  const soldiers = { ...emptyDeck('Soldiers'), entries: [entry('Captain Ilsa Vane', 'commander'), entry('Plains')], updatedAt: 3 };
  const bannered = { ...emptyDeck('Titans'), bannerCard: 'Stormcrown Titan', entries: [entry('Captain Ilsa Vane', 'commander'), entry('Stormcrown Titan')], updatedAt: 2 };
  const bare = { ...emptyDeck('Empty idea'), updatedAt: 1 };
  for (const deck of [soldiers, bannered, bare]) await kit.state.decks.save(deck);
  openDeckDialog(kit.ctx);
  await flush();
  return kit;
}

describe('the Load deck menu', () => {
  it('shows the banner card beside a deck, else its commander, else its initials', async () => {
    const { layer } = await open();
    expect(art(row(layer, 'Titans')).dataset.card).toBe('Stormcrown Titan');
    expect(art(row(layer, 'Soldiers')).dataset.card).toBe('Captain Ilsa Vane');
    expect(art(row(layer, 'Empty idea')).textContent).toBe('EI');
  });

  it('shows folder decks the same way', async () => {
    const { layer } = await open();
    expect(art(row(layer, 'Grove')).dataset.card).toBe('Old Rootmother');
    expect(row(layer, 'Grove').textContent).toContain('Old Rootmother');
    expect(row(layer, 'Grove').textContent).toContain('opens as a copy');
  });

  it('searches deck names and commanders', async () => {
    const { layer } = await open();
    const search = layer.find('search', (el) => el.className.split(' ').includes('de-load-search'));
    (search as unknown as { value: string }).value = 'rootmother';
    search.dispatch('input');
    expect(rows(layer).filter((el) => !(el as unknown as { hidden: boolean }).hidden).map((el) => el.dataset.name)).toEqual(['Grove']);
  });

  it('keeps Duplicate, Export and Delete behind one button', async () => {
    const { layer, downloads } = await open();
    const titans = row(layer, 'Titans');
    expect(titans.textContent).not.toContain('Delete');
    titans.byTitle('More for Titans').click();
    layer.button('Export').click();
    await flush();
    expect(downloads.map(([name]) => name)).toEqual(['Titans.cod']);
    row(layer, 'Titans').byTitle('More for Titans').click();
    layer.button('Duplicate').click();
    await flush();
    expect(rows(layer).map((el) => el.dataset.name)).toContain('Titans copy');
    closePopover();
  });
});

describe('a deck file edited while the deck is open', () => {
  it('is taken into the open deck, and Undo goes back', () => {
    const made = makeCtx();
    made.state.add(cardNamed('Plains'), MAIN);
    const before = made.state.deck;
    deckReplaced({ ...before, entries: [] });
    expect(made.state.deck.entries).toEqual([]);
    made.state.undo();
    expect(made.state.deck.entries).toHaveLength(1);
    made.state.dispose();
  });
});

describe('how much the Load deck window reads', () => {
  it('reads a deck once until it changes', async () => {
    const kit = await open();
    let reads = 0;
    const load = kit.state.decks.load.bind(kit.state.decks);
    kit.state.decks.load = (id) => ((reads += 1), load(id));
    openDeckDialog(kit.ctx);
    await flush();
    expect(reads).toBe(0);
  });
});

describe('a deck not yet saved when its file is compared', () => {
  it('is saved first', async () => {
    const made = makeCtx();
    made.state.add(cardNamed('Plains'), MAIN);
    await flushDecks();
    expect(await made.state.decks.load(made.state.deck.id)).toBeDefined();
    made.state.dispose();
  });
});

describe('a deck that cannot be saved when its file is compared', () => {
  it('stops the comparison', async () => {
    const made = makeCtx();
    made.state.add(cardNamed('Plains'), MAIN);
    const save = made.state.decks.save;
    made.state.decks.save = async () => {
      throw new Error('no room');
    };
    await expect(flushDecks()).rejects.toThrow();
    made.state.decks.save = save;
    made.state.dispose();
  });
});

describe('a deck deleted while a save is under way', () => {
  it('stays deleted when the folder looks at the same time', async () => {
    const made = makeCtx();
    made.state.add(cardNamed('Plains'), MAIN);
    const id = made.state.deck.id;
    const first = made.state.saveNow();
    made.state.add(cardNamed('Plains'), MAIN);
    const gone = made.state.remove(id);
    made.state.add(cardNamed('Plains'), MAIN);
    await Promise.allSettled([first, gone, flushDecks()]);
    await made.state.saveNow();
    expect(await made.state.decks.load(id)).toBeUndefined();
    made.state.dispose();
  });
});

describe('another deck opened while one is being deleted', () => {
  it('is saved and stays open', async () => {
    const made = makeCtx();
    made.state.add(cardNamed('Plains'), MAIN);
    await made.state.saveNow();
    const gone = made.state.remove(made.state.deck.id);
    await made.state.newDeck();
    made.state.add(cardNamed('Plains'), MAIN);
    const id = made.state.deck.id;
    await made.state.saveNow();
    await gone;
    expect(made.state.deck.id).toBe(id);
    expect(await made.state.decks.load(id)).toBeDefined();
    made.state.dispose();
  });
});

describe('an edit made while the changed file was being read', () => {
  it('is kept as a deck of its own', async () => {
    const made = makeCtx();
    made.state.add(cardNamed('Plains'), MAIN);
    await made.state.saveNow();
    const fromFile = { ...made.state.deck, comments: 'typed in the file' };
    made.state.add(cardNamed('Plains'), MAIN);
    deckReplaced(fromFile);
    await made.state.saveNow();
    expect(made.state.deck.comments).toBe('typed in the file');
    await vi.waitFor(async () => expect(await made.state.decks.list()).toHaveLength(2));
    const other = (await made.state.decks.list()).find((d) => d.id !== made.state.deck.id)!;
    const kept = (await made.state.decks.load(other.id))!;
    expect(kept.entries.map((e) => [e.name, e.count])).toEqual([['Plains', 2]]);
    expect(kept.comments).toBe('');
    made.state.dispose();
  });
});

describe('a deck that could not be deleted', () => {
  it('is saved with the edit made meanwhile', async () => {
    const made = makeCtx();
    made.state.add(cardNamed('Plains'), MAIN);
    await made.state.saveNow();
    const id = made.state.deck.id;
    made.state.decks.remove = async () => {
      made.state.add(cardNamed('Plains'), MAIN);
      await made.state.saveNow();
      throw new Error('no room');
    };
    await expect(made.state.remove(id)).rejects.toThrow();
    await vi.waitFor(async () => expect((await made.state.decks.load(id))!.entries[0]!.count).toBe(2));
    made.state.dispose();
  });
});

describe('an edit made while a deletion waits for an earlier save', () => {
  it('is saved when the deletion then fails', async () => {
    const made = makeCtx();
    made.state.add(cardNamed('Plains'), MAIN);
    const id = made.state.deck.id;
    const first = made.state.saveNow();
    made.state.decks.remove = async () => {
      throw new Error('no room');
    };
    const gone = made.state.remove(id);
    made.state.add(cardNamed('Plains'), MAIN);
    await expect(gone).rejects.toThrow();
    await first;
    await vi.waitFor(async () => expect((await made.state.decks.load(id))!.entries[0]!.count).toBe(2));
    made.state.dispose();
  });
});
