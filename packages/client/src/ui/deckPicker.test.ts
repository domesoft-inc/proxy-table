// The deck picker: the searchable list of decks, what each row tells about its deck, the chosen
// deck, and what the player is told when a deck cannot be read.
import type { DeckList } from '@proxytable/shared';
import { describe, expect, it, vi } from 'vitest';
import { DeckLoadError, type CardIndex } from '../data/cardIndex.js';
import { asFake, type FakeElement } from '../testing/fakeDom.js';
import { byClass, deckIndex, indexCard, lookup, SOLDIERS, settle, useFakeDom } from '../testing/tableKit.js';
import { createMemoryStore } from '../data/kvStore.js';
import { withMyDecks } from '../data/cardIndex.js';
import { createMyDecks, emptyDeck, myDeckFile } from '../data/myDecks.js';
import { DeckPicker } from './deckPicker.js';
import type { DeckSelection } from './lobbyModel.js';

useFakeDom();

/** The row (button) of a deck file. */
const row = (root: FakeElement, file: string): FakeElement => root.find(`deck row ${file}`, (el) => el.tagName === 'button' && el.dataset.file === file);
const rows = (root: FakeElement): FakeElement[] => root.elements().filter((el) => el.tagName === 'li' && el.childNodes.some((c) => (c as FakeElement).dataset?.file !== undefined));
const shownFiles = (root: FakeElement): string[] => rows(root).filter((li) => !li.hidden).map((li) => (li.childNodes[0] as FakeElement).dataset.file!);

/** The picker's text after the player picks Soldiers.cod and `load` runs. */
async function textAfterPicking(load: () => Promise<typeof SOLDIERS>): Promise<string> {
  const picker = new DeckPicker(deckIndex(load), () => {});
  const element = asFake(picker.element);
  await picker.open();
  row(element, 'Soldiers.cod').click();
  await settle();
  return byClass(element, 'deck-info').textContent;
}
const fails = (error: unknown) => () => {
  throw error;
};
const AGAIN = 'Choose your Cockatrice folder again';

it('says how evil each deck is, to the player choosing one', async () => {
  const picker = new DeckPicker(deckIndex(async () => SOLDIERS), () => {});
  await picker.open();
  await vi.waitFor(() => expect(row(asFake(picker.element), 'Soldiers.cod').textContent).toMatch(/ · \d+\.\d\d Evil Score/));
});

it('says it also of the deck already in force when the picker is made again', async () => {
  let chosen: DeckSelection | null = null;
  const first = new DeckPicker(deckIndex(async () => SOLDIERS), (selection) => (chosen = selection));
  await first.open();
  row(asFake(first.element), 'Soldiers.cod').click();
  await settle();
  const again = new DeckPicker(deckIndex(async () => SOLDIERS), () => {});
  await again.show(chosen!);
  await vi.waitFor(() => expect(row(asFake(again.element), 'Soldiers.cod').textContent).toMatch(/Evil Score/));
});

it('goes by the commanders chosen for the deck in force, as the waiting room is told', async () => {
  const evil = lookup([indexCard('Dread Queen', 'Legendary Creature — Demon', '{B}', 'Each opponent discards their hand.'), indexCard('Plains', 'Basic Land — Plains', '', '')]);
  const index = { ...deckIndex(async () => ({ name: 'Soldiers', comments: '', format: 'commander', entries: [{ zone: 'main', count: 1, name: 'Dread Queen', set: '', num: '' }, { zone: 'main', count: 9, name: 'Plains', set: '', num: '' }] }) as never), ...evil } as CardIndex;
  const picker = new DeckPicker(index, () => {});
  await picker.open();
  const score = (): number => Number(/([\d.]+) Evil Score/.exec(row(asFake(picker.element), 'Soldiers.cod').textContent)?.[1]);
  await vi.waitFor(() => expect(score()).toBeGreaterThan(0));
  const before = score();
  row(asFake(picker.element), 'Soldiers.cod').click();
  await settle();
  const { inForce } = picker;
  const queen = inForce!.summary.distinct.find((d) => d.ref.name === 'Dread Queen')!.ref;
  (picker as unknown as { setCommanders(c: unknown[]): void }).setCommanders([queen]);
  await vi.waitFor(() => expect(score()).toBeGreaterThan(before));
  (picker as unknown as { setCommanders(c: unknown[]): void }).setCommanders([]);
  await vi.waitFor(() => expect(score()).toBe(before));
});

describe('a deck that cannot be read', () => {
  it('tells a stale file (a folder chosen as a snapshot) to choose the folder again, without the raw error', async () => {
    const stale = new DOMException('The requested file could not be read, typically due to permission problems.', 'NotReadableError');
    const text = await textAfterPicking(fails(stale));
    expect(text).toContain(AGAIN);
    expect(text).not.toContain('NotReadableError');
    expect(text).not.toContain('permission problems');
  });

  it('does the same for a deck that is gone from the folder it was copied from', async () => {
    expect(await textAfterPicking(fails(new DOMException('could not be found', 'NotFoundError')))).toContain(AGAIN);
  });

  it('keeps the plain message of a deck that is simply empty', async () => {
    const text = await textAfterPicking(fails(new DeckLoadError('The deck "Soldiers.cod" has no cards.')));
    expect(text).toContain('The deck "Soldiers.cod" has no cards.');
    expect(text).not.toContain(AGAIN);
  });

  it('reads a good deck', async () => {
    expect(await textAfterPicking(async () => SOLDIERS)).toContain('Playing Soldiers · 3 cards');
  });
});

// ---- the list ----------------------------------------------------------------------------------

const cards = lookup([
  indexCard('Captain Ilsa Vane', 'Legendary Creature — Soldier', '{1}{W}{U}', '', { colorIdentity: ['W', 'U'] }),
  indexCard('Old Rootmother', 'Legendary Creature — Treefolk', '{2}{G}', '', { colorIdentity: ['G'] }),
  indexCard('Plains', 'Basic Land — Plains'),
  indexCard('Forest', 'Basic Land — Forest'),
]);
const list = (name: string, lines: [string, number, ('main' | 'commander')?][]): DeckList => ({
  name,
  format: 'commander',
  entries: lines.map(([card, count, zone = 'main']) => ({ name: card, set: '', num: '', count, zone })),
});
const DECKS: Record<string, DeckList> = {
  'Rowan Soldiers.cod': list('Rowan Soldiers', [['Plains', 40], ['Captain Ilsa Vane', 1, 'commander'], ['Unheard Card', 2, 'main']]),
  'Birch Roots.cod': list('Birch Roots', [['Forest', 30], ['Old Rootmother', 1, 'commander']]),
  'Broken.cod': list('Broken', []),
};
function richIndex(): CardIndex {
  return {
    ...cards,
    warnings: [],
    listDecks: async () => Object.entries(DECKS).map(([file, d]) => ({ file, name: d.name })),
    loadDeck: async (file: string) => DECKS[file]!,
  } as unknown as CardIndex;
}
async function picker() {
  const changes: [DeckSelection | null, boolean][] = [];
  const p = new DeckPicker(richIndex(), (selection, byPlayer) => changes.push([selection, byPlayer]));
  const root = asFake(p.element);
  await p.open();
  await settle();
  return { p, root, changes };
}

describe('the deck list', () => {
  it('shows each deck with its commander, card count, colours and missing cards, read on this computer only', async () => {
    const { root } = await picker();
    const soldiers = row(root, 'Rowan Soldiers.cod');
    expect(soldiers.textContent).toContain('Rowan Soldiers');
    expect(soldiers.textContent).toContain('Captain Ilsa Vane');
    expect(soldiers.textContent).toContain('43 cards');
    expect(soldiers.textContent).toContain('1 missing');
    expect(soldiers.title).toBe('1 card is not in your card database: Unheard Card. It is still played, shown as plain text.');
    const pips = (r: FakeElement) => r.elements().filter((el) => el.className === 'ptl-pip').map((el) => el.dataset.c);
    expect(pips(soldiers)).toEqual(['W', 'U']);
    expect(pips(row(root, 'Birch Roots.cod'))).toEqual(['G']);
    expect(row(root, 'Broken.cod').textContent).toContain('Cannot be read');
    expect(byClass(root, 'ptl-deck-count').textContent).toBe('3 decks');
  });

  it('finds decks by name or commander as the player types', async () => {
    const { root } = await picker();
    const search = byClass(root, 'deck-search');
    for (const [typed, files] of [
      ['birch', ['Birch Roots.cod']],
      ['ilsa', ['Rowan Soldiers.cod']],
      ['ROOT mother', ['Birch Roots.cod']],
      ['', ['Rowan Soldiers.cod', 'Birch Roots.cod', 'Broken.cod']],
    ] as const) {
      search.value = typed;
      search.dispatch('input');
      expect(shownFiles(root)).toEqual(files);
    }
    search.value = 'nothing like it';
    search.dispatch('input');
    expect(shownFiles(root)).toEqual([]);
    expect(byClass(root, 'ptl-hint ptl-deck-none').hidden).toBe(false);
    expect(byClass(root, 'ptl-deck-count').textContent).toBe('0 of 3');
  });

  it('marks the chosen deck, makes it the one Tab reaches, and reports the choice as the player\'s', async () => {
    const { root, changes } = await picker();
    row(root, 'Birch Roots.cod').click();
    await settle();
    const chosen = row(root, 'Birch Roots.cod');
    expect(chosen.className).toContain('chosen');
    expect(chosen.attributes.get('aria-pressed')).toBe('true');
    expect(row(root, 'Rowan Soldiers.cod').attributes.get('aria-pressed')).toBe('false');
    expect((chosen as unknown as { tabIndex: number }).tabIndex).toBe(0);
    expect((row(root, 'Rowan Soldiers.cod') as unknown as { tabIndex: number }).tabIndex).toBe(-1);
    const [selection, byPlayer] = changes.at(-1)!;
    expect([selection?.file, selection?.commanders.map((c) => c.name), byPlayer]).toEqual(['Birch Roots.cod', ['Old Rootmother'], true]);
  });

  it('says in plain words which cards of the chosen deck are missing', async () => {
    const { root } = await picker();
    row(root, 'Rowan Soldiers.cod').click();
    await settle();
    expect(byClass(root, 'deck-info').textContent).toContain('1 card is not in your card database: Unheard Card. It is still played, shown as plain text.');
  });

  it('keeps the deck in force when another cannot be read, and says why', async () => {
    const { root, changes } = await picker();
    row(root, 'Birch Roots.cod').click();
    await settle();
    row(root, 'Broken.cod').click();
    await settle();
    expect(byClass(root, 'deck-info').textContent).toContain('Still using "Birch Roots".');
    expect(row(root, 'Birch Roots.cod').className).toContain('chosen');
    expect(changes.at(-1)).toEqual([expect.objectContaining({ file: 'Birch Roots.cod' }), false]);
  });
});

describe('My decks beside the folder decks', () => {
  const cards = [indexCard('Plains', 'Basic Land — Plains'), indexCard('Captain Ilsa Vane', 'Legendary Creature — Human Soldier', '{1}{W}{U}')];
  const entries: DeckList['entries'] = [
    { name: 'Plains', set: 'TST', num: '1', count: 3, zone: 'main' },
    { name: 'Captain Ilsa Vane', set: 'TST', num: '1', count: 1, zone: 'commander', customZone: 'Commander' },
    { name: 'Plains', set: 'TST', num: '1', count: 2, zone: 'side' },
    { name: 'Plains', set: 'TST', num: '1', count: 4, zone: 'maybe' },
  ];
  const folderDeck: DeckList = { name: 'Harbor', format: 'commander', entries };

  async function setup() {
    const store = createMemoryStore();
    const mine = { ...emptyDeck('Harbor', 5), entries };
    await createMyDecks(store).save(mine);
    const base = { ...lookup(cards), warnings: [], listDecks: async () => [{ file: 'Harbor.cod', name: 'Harbor' }], loadDeck: async () => folderDeck } as unknown as CardIndex;
    const picked: (DeckSelection | null)[] = [];
    const picker = new DeckPicker(withMyDecks(base, store), (selection, byPlayer) => {
      if (byPlayer) picked.push(selection);
    });
    await picker.open();
    await settle();
    return { picker, element: asFake(picker.element), picked, mineFile: myDeckFile(mine.id) };
  }

  it('lists both, My decks first, each row saying where the deck lives', async () => {
    const { element, mineFile } = await setup();
    expect(shownFiles(element)).toEqual([mineFile, 'Harbor.cod']);
    expect(row(element, mineFile).textContent).toContain('My deck');
    expect(row(element, mineFile).textContent).not.toContain('Cockatrice folder');
    expect(row(element, 'Harbor.cod').textContent).toContain('Cockatrice folder');
    expect(row(element, mineFile).textContent).toContain('Captain Ilsa Vane');
    expect(row(element, mineFile).textContent).toContain('4 cards');
  });

  it('a folder-only list carries no labels', async () => {
    const picker = new DeckPicker(deckIndex(), () => {});
    await picker.open();
    await settle();
    expect(row(asFake(picker.element), 'Soldiers.cod').textContent).not.toContain('Cockatrice folder');
  });

  it('picking one of My decks gives the same cards and commanders as the same deck from the folder', async () => {
    const { element, picked, mineFile } = await setup();
    row(element, mineFile).click();
    await settle();
    row(element, 'Harbor.cod').click();
    await settle();
    expect(picked.length).toBe(2);
    const [mine, folder] = picked as [DeckSelection, DeckSelection];
    expect(mine.file).toBe(mineFile);
    expect(mine.commanders).toEqual(folder.commanders);
    expect(mine.commanders.map((c) => c.name)).toEqual(['Captain Ilsa Vane']);
    expect(mine.summary.cards).toEqual(folder.summary.cards);
    expect(mine.summary.cards.length).toBe(4);
    expect({ ...mine.summary, file: '' }).toEqual({ ...folder.summary, file: '' });
  });

  it('says what to do when there is no deck at all', async () => {
    const picker = new DeckPicker({ ...deckIndex(), listDecks: async () => [] } as unknown as CardIndex, () => {});
    await picker.open();
    expect(byClass(asFake(picker.element), 'deck-info').textContent).toContain('Build one in the deck editor');
  });
});
