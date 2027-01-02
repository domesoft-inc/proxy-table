// The editor's panels on the fake DOM: the database table builds only the rows in view and is
// worked by keyboard; the deck panel shows groups and counts and takes typed counts, buttons, keys
// and drops; the analytics and the sample hand show the right numbers; the editor mounts and unmounts.
import type { DeckList } from '@proxytable/shared';
import { beforeEach, describe, expect, it } from 'vitest';
import type { IndexCard } from '../../data/cardIndex.js';
import { createMemoryStore } from '../../data/kvStore.js';
import { createMyDecks } from '../../data/myDecks.js';
import { asFake, type FakeElement } from '../../testing/fakeDom.js';
import { indexCard, useFakeDom } from '../../testing/tableKit.js';
import { loadKeywordHelp } from '../keywordPanel.js';
import { AnalyticsView } from './analyticsView.js';
import { CardInfo } from './cardInfo.js';
import { DbView } from './dbView.js';
import { DeckDock } from './deckDock.js';
import { DeckView } from './deckView.js';
import { adoptDeck, importDeckFiles } from './dialogs.js';
import { openDeckEditor } from './index.js';
import { setDragged } from './kit.js';
import { MAIN, MAYBE, SIDE, addCard, commandersOf, entryKey, zoneCount } from './model.js';
import { oddsRows } from './sampleHand.js';
import { AUTOSAVE_MS } from './state.js';
import { makeCtx } from './ctxKit.js';
import { cardNamed, flush, manualTimers, testIndex } from './testKit.js';

useFakeDom();
// The card panel explains keywords once their dictionary is there; not after a test's page is gone.
beforeEach(async () => void (await loadKeywordHelp()));

const key = (k: string, extra: Record<string, unknown> = {}) => ({ key: k, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...extra });
const rowsOf = (root: FakeElement, cls: string): FakeElement[] => root.elements().filter((el) => el.classList.contains(cls));
const deckRows = (state: { deck: { entries: { zone: string; count: number; name: string }[] } }): string[] => state.deck.entries.map((e) => e.zone + ':' + e.count + ' ' + e.name);

/** Thousands of invented cards: "Card 0001"... */
function bigIndex(n: number) {
  const cards: IndexCard[] = Array.from({ length: n }, (_, i) =>
    indexCard('Card ' + String(i).padStart(5, '0'), i % 3 === 0 ? 'Creature — Golem' : 'Instant', '{' + (i % 7) + '}', 'Text ' + i, { cmc: i % 7, printings: [{ set: 'BIG', num: String(i) }] }),
  );
  return testIndex(cards);
}

function tableView(index = testIndex()) {
  const made = makeCtx(index);
  made.state.setPref('dbView', 'Table');
  const view = new DbView(made.ctx, { viewportHeight: () => 280 });
  const el = asFake(view.element);
  const list = el.find('list', (x) => x.classList.contains('de-db-list'));
  const search = asFake(view.search);
  const type = (text: string): void => {
    view.search.value = text;
    search.dispatch('input');
  };
  return { ...made, view, el, list, search, type, names: () => rowsOf(el, 'de-row').map((r) => r.dataset.name) };
}

describe('the database table', () => {
  it('builds only the rows in view of twenty thousand cards', () => {
    const { el, view, list } = tableView(bigIndex(20000));
    expect(view.results.length).toBe(20000);
    expect(rowsOf(el, 'de-row').length).toBeLessThan(20);
    expect(rowsOf(el, 'de-row')[0]?.dataset.name).toBe('Card 00000');
    list.scrollTop = 28 * 10000;
    list.dispatch('scroll');
    const shown = rowsOf(el, 'de-row');
    expect(shown.length).toBeLessThan(26);
    expect(shown.map((r) => r.dataset.name)).toContain('Card 10000');
    expect(shown.map((r) => r.dataset.name)).not.toContain('Card 00000');
  });

  it('shows Cockatrice\'s columns and sorts by a heading, flipping on a second press', () => {
    const { el, view } = tableView();
    const heads = rowsOf(el, 'de-th');
    expect(heads.map((h) => h.textContent.replace(/ [▲▼]$/, ''))).toEqual(['Name', 'Sets', 'Mana cost', 'P/T', 'Card type', 'Color(s)']);
    expect(view.results[0]?.name).toBe('Amber Idol');
    heads[2]!.click();
    expect(view.results.at(-1)?.name).toBe('Copper Warden 10');
    rowsOf(el, 'de-th')[2]!.click();
    expect(view.results[0]?.name).toBe('Copper Warden 10');
    expect(rowsOf(el, 'de-th')[2]!.getAttribute('aria-sort')).toBe('descending');
  });

  it('searches as you type, makes the first hit current and shows it in the card panel', () => {
    const { type, names, view, state, el } = tableView();
    type('t:soldier');
    expect(names()).toEqual(['Captain Ilsa Vane', 'Dawn Recruit']);
    expect(view.current).toBe(0);
    expect(state.shown?.name).toBe('Captain Ilsa Vane');
    expect(el.find('count', (x) => x.classList.contains('de-db-count')).textContent).toBe('2 of 20 cards');
    type('t:soldier (');
    expect(names()).toEqual([]);
    expect(el.find('error', (x) => x.classList.contains('de-search-error')).hidden).toBe(false);
  });

  it('keyboard: arrows move, Enter adds to the deck, Ctrl or Shift+Enter to the sideboard', () => {
    const { type, search, state } = tableView();
    type('warden');
    search.dispatch('keydown', key('Enter'));
    search.dispatch('keydown', key('ArrowDown'));
    search.dispatch('keydown', key('Enter'));
    search.dispatch('keydown', key('Enter'));
    search.dispatch('keydown', key('Enter', { ctrlKey: true }));
    search.dispatch('keydown', key('ArrowUp'));
    search.dispatch('keydown', key('Enter', { shiftKey: true }));
    expect(deckRows(state)).toEqual(['main:1 Copper Warden 2', 'main:2 Copper Warden 10', 'side:1 Copper Warden 10', 'side:1 Copper Warden 2']);
    expect(state.shown?.name).toBe('Copper Warden 2');
  });

  it('keyboard: Cockatrice\'s Ctrl+Alt keys, and plain + and - on the list', () => {
    const { type, search, list, state } = tableView();
    type('plains');
    search.dispatch('keydown', key('=', { ctrlKey: true, altKey: true }));
    search.dispatch('keydown', key('=', { ctrlKey: true, altKey: true }));
    search.dispatch('keydown', key(']', { ctrlKey: true, altKey: true }));
    search.dispatch('keydown', key('-', { ctrlKey: true, altKey: true }));
    expect(deckRows(state)).toEqual(['main:1 Plains', 'side:1 Plains']);
    search.dispatch('keydown', key('[', { ctrlKey: true, altKey: true }));
    list.dispatch('keydown', key('+'));
    list.dispatch('keydown', key('+'));
    list.dispatch('keydown', key('-'));
    expect(deckRows(state)).toEqual(['main:2 Plains']);
  });

  it('typing on the list goes to the search box; Home and End jump', () => {
    const { list, view, names } = tableView();
    list.dispatch('keydown', key('End'));
    expect(view.currentCard?.name).toBe('Twin Paths // Broken Vow');
    list.dispatch('keydown', key('Home'));
    expect(view.currentCard?.name).toBe('Amber Idol');
    for (const ch of 'gate') list.dispatch('keydown', key(ch));
    expect(view.search.value).toBe('gate');
    expect(names()).toEqual(['Harbor Gate']);
    list.dispatch('keydown', key('Backspace'));
    expect(view.search.value).toBe('gat');
  });

  it('a double click adds; the copies in the deck show on the row', () => {
    const { el, state, type } = tableView();
    type('amber');
    rowsOf(el, 'de-row')[0]!.dispatch('dblclick', { ctrlKey: false, metaKey: false });
    rowsOf(el, 'de-row')[0]!.dispatch('dblclick', { ctrlKey: true, metaKey: false });
    expect(deckRows(state)).toEqual(['main:1 Amber Idol', 'side:1 Amber Idol']);
    type('amber ');
    expect(rowsOf(el, 'de-row')[0]!.textContent).toContain('×2');
  });

  it('the colour buttons, the switches and "Clear all" change what is listed', () => {
    const { el, view, names } = tableView();
    el.find('red', (x) => x.classList.contains('de-color') && x.title === 'Red').click();
    expect(names()).toEqual(['Ember Volley', 'Stormcrown Titan']);
    el.button('Custom only').click();
    expect(names()).toEqual([]);
    el.button('Clear all').click();
    expect(view.results.length).toBe(20);
    el.button('No tokens').click();
    expect(view.results.some((c) => c.name === 'Spirit')).toBe(false);
    el.button('Custom only').click();
    expect(names()).toEqual(['Harbor Gate']);
  });

  it('in the filters box, Color and Color Identity offer the mana types and the rest is typed, Mana Value too', () => {
    const { el, names, view, layer } = tableView();
    el.button('Filters').click();
    const pick = (label: string): FakeElement => layer.find(label, (x) => x.getAttribute('aria-label') === label);
    const choose = (label: string, value: string): void => {
      (pick(label) as unknown as HTMLSelectElement).value = value;
      pick(label).dispatch('change');
    };
    const typing = (): boolean => layer.elements().some((x) => x.getAttribute('aria-label') === 'Filter term');
    expect(typing()).toBe(true);
    (pick('Filter term') as unknown as HTMLInputElement).value = '<=0';
    layer.button('Add').click();
    expect(view.results.length).toBe(6);
    layer.button('Clear all filters').click();
    el.button('Filters').click();
    choose('What to filter on', 'Color');
    expect(typing()).toBe(false);
    expect(pick('Mana type').childNodes.map((o) => (o as FakeElement).textContent)).toEqual(['White', 'Blue', 'Black', 'Red', 'Green', 'Colorless']);
    choose('Mana type', 'R');
    layer.button('Add').click();
    expect(names()).toEqual(['Ember Volley', 'Stormcrown Titan']);
    layer.button('Clear all filters').click();
    el.button('Filters').click();
    choose('What to filter on', 'Color Identity');
    expect(typing()).toBe(false);
    choose('Mana type', 'C');
    layer.button('Add').click();
    expect(names()).toContain('Amber Idol');
    expect(names()).not.toContain('Ember Volley');
    expect(layer.elements().some((x) => x.classList.contains('de-term-attr') && x.textContent === 'Color Identity')).toBe(true);
    layer.button('Clear all filters').click();
    el.button('Filters').click();
    choose('What to filter on', 'Name');
    expect(typing()).toBe(true);
    expect(view.results.length).toBe(20);
  });

  it('"Fits commander" follows the deck\'s commander', () => {
    const { el, view, state } = tableView();
    el.button('Fits commander').click();
    expect(view.results.length).toBe(20);
    state.addAsCommander(cardNamed('Captain Ilsa Vane'));
    view.deckChanged();
    expect(view.results.map((c) => c.name)).not.toContain('Ember Volley');
    expect(view.results.map((c) => c.name)).toContain('Harbor Gate');
    expect(view.results.map((c) => c.name)).toContain('Amber Idol');
  });

  it('the picture view lays the cards in rows and a click adds', () => {
    const made = makeCtx();
    const view = new DbView(made.ctx, { viewportHeight: () => 500, viewportWidth: () => 700 });
    const el = asFake(view.element);
    const tiles = rowsOf(el, 'de-tile');
    expect(rowsOf(el, 'de-tile-row')[0]!.childNodes.length).toBe(4);
    expect(tiles.length).toBeLessThanOrEqual(20);
    tiles[0]!.dispatch('click', { ctrlKey: false, metaKey: false, shiftKey: false });
    tiles[0]!.dispatch('click', { ctrlKey: false, metaKey: false, shiftKey: true });
    expect(deckRows(made.state)).toEqual(['main:1 Amber Idol', 'maybe:1 Amber Idol']);
    rowsOf(el, 'de-tile')[0]!.dispatch('contextmenu', { ctrlKey: false, metaKey: false, shiftKey: false });
    expect(deckRows(made.state)).toEqual(['maybe:1 Amber Idol']);
  });
});

function dock() {
  const made = makeCtx();
  const { state } = made;
  state.add(cardNamed('Plains'), MAIN);
  state.add(cardNamed('Dawn Recruit'), MAIN);
  state.add(cardNamed('Tidecaller Adept'), MAIN);
  state.add(cardNamed('Captain Ilsa Vane'), MAIN);
  state.add(cardNamed('Amber Idol'), SIDE);
  const view = new DeckDock(made.ctx);
  const el = asFake(view.element);
  const tree = el.find('tree', (x) => x.classList.contains('de-tree'));
  const row = (name: string): FakeElement => tree.find('row ' + name, (x) => x.classList.contains('de-deck-row') && x.dataset.name === name);
  const heads = (): string[] => tree.elements().filter((x) => x.classList.contains('de-zone-head') || x.classList.contains('de-group-head')).map((x) => x.textContent);
  const total = (): string => el.find('total', (x) => x.classList.contains('de-total')).textContent;
  return { ...made, view, el, tree, row, heads, total };
}

describe('the deck panel', () => {
  it('lists the deck in zones and groups with a count on each, and the large total', () => {
    const { heads, total, tree } = dock();
    expect(heads()).toEqual(['Maindeck4', 'Creature3', 'Land1', 'Sideboard1', 'Artifact1', 'Maybeboard0']);
    expect(total()).toBe('4 / 1001 sideboard');
    expect(rowsOf(tree, 'de-deck-row').map((r) => r.dataset.name)).toEqual(['Captain Ilsa Vane', 'Dawn Recruit', 'Tidecaller Adept', 'Plains', 'Amber Idol']);
  });

  it('a typed count sets the copies; nonsense is put back', () => {
    const { row, state, total } = dock();
    const count = row('Plains').find('count', (x) => x.classList.contains('de-row-count'));
    count.value = '36';
    count.dispatch('change');
    expect(state.deck.entries.find((e) => e.name === 'Plains')?.count).toBe(36);
    expect(total()).toBe('39 / 1001 sideboard');
    const again = row('Plains').find('count', (x) => x.classList.contains('de-row-count'));
    again.value = 'many';
    again.dispatch('change');
    expect(again.value).toBe('36');
  });

  it('the + and - on a row, and the buttons for the selected row', () => {
    const { row, state, el } = dock();
    row('Dawn Recruit').find('plus', (x) => x.title === 'One more').click();
    row('Dawn Recruit').find('plus', (x) => x.title === 'One more').click();
    row('Dawn Recruit').find('minus', (x) => x.title === 'One fewer').click();
    expect(state.deck.entries.find((e) => e.name === 'Dawn Recruit')?.count).toBe(2);
    row('Tidecaller Adept').click();
    el.byTitle('Swap card to/from sideboard').click();
    expect(state.deck.entries.find((e) => e.name === 'Tidecaller Adept')?.zone).toBe('side');
    el.byTitle('Remove row').click();
    expect(state.deck.entries.some((e) => e.name === 'Tidecaller Adept')).toBe(false);
  });

  it('"Set as commander" fills the slot, and the cross sends the commander back', () => {
    const { row, state, el, total } = dock();
    row('Captain Ilsa Vane').click();
    el.byTitle('Set as commander').click();
    expect(commandersOf(state.deck).map((e) => e.name)).toEqual(['Captain Ilsa Vane']);
    const slot = el.find('slot', (x) => x.classList.contains('de-slot') && x.classList.contains('filled'));
    expect(slot.textContent).toContain('Captain Ilsa Vane');
    expect(total()).toBe('4 / 1001 sideboard');
    expect(rowsOf(el, 'de-slot').length).toBe(2);
    slot.byTitle('Back to the main deck').click();
    expect(commandersOf(state.deck)).toEqual([]);
  });

  it('a database card dragged onto the commander slot, a row dragged onto a zone heading', () => {
    const { el, state, tree } = dock();
    const empty = el.find('empty slot', (x) => x.classList.contains('de-slot'));
    setDragged({ kind: 'card', ref: { name: 'Old Rootmother', set: 'DM2', num: '9' } });
    empty.dispatch('dragover');
    empty.dispatch('drop');
    expect(commandersOf(state.deck).map((e) => [e.name, e.set])).toEqual([['Old Rootmother', 'DM2']]);
    const plains = state.deck.entries.find((e) => e.name === 'Plains')!;
    setDragged({ kind: 'row', key: entryKey(plains) });
    const maybe = tree.find('maybe head', (x) => x.classList.contains('de-zone-head') && x.textContent.startsWith('Maybeboard'));
    maybe.dispatch('dragover');
    maybe.dispatch('drop');
    expect(state.deck.entries.find((e) => e.name === 'Plains')?.zone).toBe('maybe');
    setDragged({ kind: 'card', ref: { name: 'Island', set: '', num: '' } });
    tree.dispatch('dragover');
    tree.dispatch('drop');
    expect(state.deck.entries.find((e) => e.name === 'Island')?.zone).toBe('main');
  });

  it('keys on the list: arrows move, + - Enter count, Shift+S swaps, Delete removes', () => {
    const { tree, state } = dock();
    for (let i = 0; i < 6; i++) tree.dispatch('keydown', key('ArrowUp'));
    expect(state.shown?.name).toBe('Captain Ilsa Vane');
    tree.dispatch('keydown', key('ArrowDown'));
    tree.dispatch('keydown', key('Enter'));
    tree.dispatch('keydown', key('+'));
    tree.dispatch('keydown', key('ArrowLeft', { shiftKey: true }));
    expect(state.deck.entries.find((e) => e.name === 'Dawn Recruit')?.count).toBe(2);
    tree.dispatch('keydown', key('S', { shiftKey: true }));
    // One copy goes to the sideboard and stays selected; Delete removes that row.
    expect(deckRows(state)).toContain('side:1 Dawn Recruit');
    expect(deckRows(state)).toContain('main:1 Dawn Recruit');
    tree.dispatch('keydown', key('Delete'));
    expect(deckRows(state)).not.toContain('side:1 Dawn Recruit');
    expect(deckRows(state)).toContain('main:1 Dawn Recruit');
    expect(state.shown?.name).toBe('Amber Idol');
  });

  it('name, comments and format are deck changes that can be undone', () => {
    const { el, state } = dock();
    const name = el.find('name', (x) => x.classList.contains('de-deck-name'));
    name.value = 'Harbor';
    name.dispatch('change');
    expect(state.deck.name).toBe('Harbor');
    el.button('Undo').click();
    expect(state.deck.name).toBe('');
    expect(name.value).toBe('');
    el.button('Redo').click();
    expect(name.value).toBe('Harbor');
  });

  it('the picture view shows every copy and a double click swaps one', () => {
    const made = makeCtx();
    made.state.add(cardNamed('Plains'), MAIN);
    made.state.add(cardNamed('Plains'), MAIN);
    made.state.add(cardNamed('Dawn Recruit'), MAIN);
    const view = new DeckView(made.ctx);
    const el = asFake(view.element);
    expect(rowsOf(el, 'de-stack-card').length).toBe(3);
    expect(rowsOf(el, 'de-zone-banner').map((b) => b.textContent)).toEqual(['Maindeck (3)']);
    expect(rowsOf(el, 'de-group-banner').map((b) => b.textContent)).toEqual(['Creature (1)', 'Land (2)']);
    rowsOf(el, 'de-stack-card')[1]!.dispatch('dblclick');
    expect(deckRows(made.state)).toEqual(['main:1 Plains', 'main:1 Dawn Recruit', 'side:1 Plains']);
    expect(rowsOf(el, 'de-zone-banner').map((b) => b.textContent)).toEqual(['Maindeck (2)', 'Sideboard (1)']);
  });
});

describe('the card panel', () => {
  it('shows the card, its other face, its printings with the copies in the deck, and how the game reads it', () => {
    const made = makeCtx();
    const view = new CardInfo(made.ctx);
    const el = asFake(view.element);
    expect(el.textContent).toContain('Select a card to view its available printings');
    made.state.add(cardNamed('Tidecaller Adept'), MAIN);
    made.state.show({ name: 'Tidecaller Adept', set: 'DMO', num: '16' });
    expect(el.textContent).toContain('Creature — Merfolk Wizard');
    expect(el.textContent).toContain('In a rules game');
    const printings = rowsOf(el, 'de-printing');
    expect(printings.map((p) => rowsOf(p, 'de-printing-name')[0]!.textContent)).toEqual(['DMO · 16 · uncommon', 'DM2 · 4 · rare']);
    expect(rowsOf(printings[0]!, 'de-printing-count').map((c) => c.textContent)).toEqual(['1', '0']);
    printings[1]!.find('plus', (x) => x.getAttribute('aria-label') === 'One more in the sideboard').click();
    expect(deckRows(made.state)).toEqual(['main:1 Tidecaller Adept', 'side:1 Tidecaller Adept']);
    expect(made.state.deck.entries[1]).toMatchObject({ set: 'DM2', num: '4' });
    made.state.show({ name: 'Moon Hermit', set: '', num: '' });
    el.button('View transformation').click();
    expect(made.state.shown?.name).toBe('Night Howler');
    made.state.show({ name: 'Lost Relic of Aoten', set: '', num: '' });
    expect(el.textContent).toContain('Unknown card: Lost Relic of Aoten');
  });
});

describe('choosing which printing a deck uses', () => {
  const opened = () => {
    const made = makeCtx();
    made.state.add(cardNamed('Tidecaller Adept'), MAIN);
    made.state.add(cardNamed('Tidecaller Adept'), MAIN);
    made.state.add(cardNamed('Tidecaller Adept'), SIDE);
    const view = new CardInfo(made.ctx);
    made.state.show({ name: 'Tidecaller Adept', set: 'DMO', num: '16' });
    const el = asFake(view.element);
    const use = (root: FakeElement, label: string): FakeElement => root.find(label, (x) => x.getAttribute('aria-label') === label);
    const prints = () => made.state.deck.entries.map((e) => e.zone + ':' + e.count + ' ' + e.set);
    return { ...made, view, el, use, prints };
  };

  it('switches every copy in the deck with one press, as one step to undo', () => {
    const { el, use, prints, state } = opened();
    use(el, 'Use DM2 · 4').click();
    expect(prints()).toEqual(['main:2 DM2', 'side:1 DM2']);
    state.undo();
    expect(prints()).toEqual(['main:2 DMO', 'side:1 DMO']);
  });

  it('gives later copies the chosen printing, and shows it', () => {
    const { el, use, state } = opened();
    use(el, 'Use DM2 · 4').click();
    expect(state.shown).toMatchObject({ set: 'DM2', num: '4' });
    expect(state.printingOf(cardNamed('Tidecaller Adept'))).toMatchObject({ set: 'DM2', num: '4' });
    state.add(cardNamed('Tidecaller Adept'), MAIN);
    expect(state.deck.entries.every((e) => e.set === 'DM2')).toBe(true);
  });

  it('keeps to the printing a deck already has when more copies are added', () => {
    const made = makeCtx();
    made.state.add(cardNamed('Tidecaller Adept'), MAIN, { name: 'Tidecaller Adept', set: 'DM2', num: '4' });
    made.state.add(cardNamed('Tidecaller Adept'), MAIN);
    expect(made.state.deck.entries).toMatchObject([{ set: 'DM2', count: 2 }]);
  });

  it('narrows a long list by set or number', () => {
    const { el } = opened();
    const find = el.find('find', (x) => x.getAttribute('aria-label') === 'Find a printing');
    find.value = 'dm2';
    find.dispatch('input');
    expect(rowsOf(el, 'de-printing-name').map((x) => x.textContent)).toEqual(['DM2 · 4 · rare']);
  });

  it('opens a large gallery to pick from', () => {
    const { el, use, layer, prints } = opened();
    el.button('Choose art…').click();
    expect(rowsOf(layer, 'de-printing').length).toBe(2);
    use(layer, 'Use DM2 · 4').click();
    expect(prints()).toEqual(['main:2 DM2', 'side:1 DM2']);
    use(layer, 'Close the gallery').click();
    expect(rowsOf(layer, 'de-printing').length).toBe(0);
  });
});

describe('the analytics', () => {
  it('shows the totals, the deck check and the rules coverage for a known deck', () => {
    const made = makeCtx();
    const { state } = made;
    for (let i = 0; i < 3; i++) state.add(cardNamed('Plains'), MAIN);
    state.add(cardNamed('Harbor Gate'), MAIN);
    state.add(cardNamed('Dawn Recruit'), MAIN);
    state.add(cardNamed('Dawn Recruit'), MAIN);
    state.add(cardNamed('Tidecaller Adept'), MAIN);
    state.add(cardNamed('Stormcrown Titan'), SIDE);
    state.addAsCommander(cardNamed('Captain Ilsa Vane'));
    const view = new AnalyticsView(made.ctx);
    view.setVisible(true);
    const el = asFake(view.element);
    const stats = rowsOf(el, 'de-stat').map((s) => s.textContent);
    // 8 cards, 4 lands; mana values 1+1+3+3 over the 4 nonlands, and over all 8.
    expect(stats.slice(0, 4)).toEqual(['8cards', '4lands50%', '2.00average mana valuewithout lands', '1.00average mana valuewith lands']);
    const check = el.find('check', (x) => x.classList.contains('de-check'));
    expect(check.textContent).toContain('100');
    expect(check.textContent).toContain('only advice');
    const coverage = el.find('coverage', (x) => x.classList.contains('de-coverage'));
    expect(coverage.textContent).toMatch(/\d+ done for you, \d+ partly by hand, \d+ by hand\./);
    const reading = made.ctx.reader.deck({ commanders: [{ name: 'Captain Ilsa Vane', set: '', num: '' }], cards: state.deck.entries.filter((e) => e.zone === 'main').map((e) => ({ name: e.name, set: e.set, num: e.num })) });
    expect(reading.counts.auto + reading.counts.part + reading.counts.hand).toBe(5);
    expect(reading.missing).toEqual([]);
    expect(rowsOf(el, 'de-an-section').map((p) => p.dataset.section)).toEqual(['overview', 'curve', 'mana', 'types', 'creatures', 'roles', 'evil', 'odds', 'check']);
    const before = el.find('curve', (x) => x.classList.contains('de-curve')).getAttribute('aria-label');
    expect(before).toBe('Mana curve: 0 at 0, 2 at 1, 0 at 2, 2 at 3, 0 at 4, 0 at 5, 0 at 6, 0 at 7+');
    // A block of the curve lists its cards.
    el.find('block', (x) => x.classList.contains('de-curve-seg')).click();
    const drill = el.find('drawer', (x) => x.classList.contains('de-drill'));
    expect(drill.hidden).toBe(false);
    expect(drill.textContent).toContain('Dawn Recruit');
    state.setPref('includeSideboard', true);
    view.draw();
    expect(rowsOf(el, 'de-stat')[0]!.textContent).toBe('9cards');
  });

  it('folds a section away from its heading, and keeps it folded', () => {
    const made = makeCtx();
    made.state.add(cardNamed('Dawn Recruit'), MAIN);
    const view = new AnalyticsView(made.ctx);
    view.setVisible(true);
    const el = asFake(view.element);
    const section = (id: string): FakeElement => el.find(id, (x) => x.classList.contains('de-an-section') && x.dataset.section === id);
    const head = (id: string): FakeElement => section(id).find('heading', (x) => x.classList.contains('de-an-fold'));
    const grid = (id: string): FakeElement => section(id).find('grid', (x) => x.classList.contains('de-an-grid'));
    expect(grid('curve').hidden).toBe(false);
    head('curve').click();
    expect(grid('curve').hidden).toBe(true);
    expect(head('curve').getAttribute('aria-expanded')).toBe('false');
    expect(grid('mana').hidden).toBe(false);
    view.draw();
    expect(grid('curve').hidden).toBe(true);
    // Jumping to a folded section opens it.
    el.find('chip', (x) => x.classList.contains('de-chip') && x.textContent === 'Mana curve').click();
    expect(grid('curve').hidden).toBe(false);
  });

  it('warns about colours outside the commander and about copies, in plain words', () => {
    const made = makeCtx();
    made.state.addAsCommander(cardNamed('Captain Ilsa Vane'));
    made.state.add(cardNamed('Ember Volley'), MAIN);
    made.state.add(cardNamed('Dawn Recruit'), MAIN);
    made.state.add(cardNamed('Dawn Recruit'), MAIN);
    const entries = made.state.deck.entries;
    const reading = made.ctx.reader.deck({
      commanders: commandersOf(made.state.deck).map((e) => ({ name: e.name, set: e.set, num: e.num })),
      cards: entries.filter((e) => e.zone === 'main').flatMap((e) => Array.from({ length: e.count }, () => ({ name: e.name, set: e.set, num: e.num }))),
    });
    const text = reading.warnings.join(' | ');
    expect(text).toContain('Ember Volley');
    expect(text).toContain('Dawn Recruit');
    expect(reading.warnings.length).toBeGreaterThanOrEqual(3);
  });

  it('reads one card for the card panel', () => {
    const { ctx } = makeCtx();
    expect(ctx.reader.card({ name: 'Plains', set: '', num: '' })?.name).toBe('Plains');
    expect(ctx.reader.card({ name: 'Dawn Recruit', set: '', num: '' })?.abilities.length).toBeGreaterThan(0);
    expect(ctx.reader.card({ name: 'Lost Relic of Aoten', set: '', num: '' })).toBeNull();
  });

  it('works out the draw odds per category', () => {
    const lib = [
      ...Array.from({ length: 4 }, () => ({ ref: { name: 'Dawn Recruit', set: '', num: '' }, card: cardNamed('Dawn Recruit') })),
      ...Array.from({ length: 56 }, () => ({ ref: { name: 'Plains', set: '', num: '' }, card: cardNamed('Plains') })),
    ];
    const byName = oddsRows(lib, 'Card Name', 1, 7, false);
    expect(byName.map((r) => [r.category, r.qty, r.odds.toFixed(2)])).toEqual([['Plains', 56, '100.00'], ['Dawn Recruit', 4, '39.95']]);
    expect(oddsRows(lib, 'Type', 1, 7, true).find((r) => r.category === 'Creature')?.odds.toFixed(2)).toBe('33.63');
    expect(oddsRows(lib, 'Subtype', 1, 7, false).map((r) => r.category).sort()).toEqual(['Human', 'Plains', 'Soldier']);
    expect(oddsRows(lib, 'Mana Value', 1, 7, false).map((r) => r.category)).toEqual(['0', '1']);
  });
});

describe('bringing a deck in', () => {
  it('a folder deck becomes an editable copy among My decks', async () => {
    const made = makeCtx();
    const list: DeckList = { name: 'Soldiers', format: '', entries: [{ name: 'plains', set: '', num: '', count: 3, zone: 'main' }, { name: 'Dawn Recrut', set: '', num: '', count: 1, zone: 'main' }] };
    await adoptDeck(made.ctx, list, 'Soldiers.cod');
    expect(made.state.deck.name).toBe('Soldiers');
    expect(made.state.deck.copiedFrom).toBe('Soldiers.cod');
    expect(deckRows(made.state)).toEqual(['main:3 Plains', 'main:1 Dawn Recrut']);
    expect((await made.state.decks.list()).length).toBe(1);
    // The misspelled name is reported with the card that was meant; picking it fixes the row.
    const dialog = made.layer.find('dialog', (x) => x.classList.contains('de-dialog'));
    expect(dialog.textContent).toContain('1 × Dawn Recrut');
    dialog.button('Dawn Recruit').click();
    expect(deckRows(made.state)).toEqual(['main:3 Plains', 'main:1 Dawn Recruit']);
    expect(made.layer.elements().some((x) => x.classList.contains('de-dialog'))).toBe(false);
    expect(list.entries[0]?.name).toBe('plains');
  });
});

describe('bringing in several deck files at once', () => {
  const cod = (name: string, ...cards: string[]): string =>
    '<?xml version="1.0"?><cockatrice_deck version="1"><deckname>' + name + '</deckname><zone name="main">' + cards.map((c) => '<card number="1" name="' + c + '"/>').join('') + '</zone></cockatrice_deck>';
  const file = (name: string, text: string) => ({ name, text: async () => text });

  it('saves each as a deck of yours and sums up what could not be read or matched', async () => {
    const made = makeCtx();
    await importDeckFiles(made.ctx, [file('a.cod', cod('Soldiers', 'Plains')), file('b.cod', cod('', 'Dawn Recrut')), file('notes.cod', ''), file('c.cod', cod('Soldiers', 'Plains'))]);
    expect((await made.state.decks.list()).map((d) => d.name).sort()).toEqual(['Soldiers', expect.stringContaining('Soldiers'), 'b']);
    const dialog = made.layer.find('dialog', (x) => x.classList.contains('de-dialog'));
    expect(dialog.textContent).toContain('3 decks');
    expect(dialog.textContent).toContain('notes.cod');
    expect(dialog.textContent).toContain('b: Dawn Recrut');
  });
});

describe('the evil score', () => {
  it('is said of the card shown, whichever tab of the card panel is open, and of the deck with its worst cards', () => {
    const nasty = indexCard('Bare Earth', 'Sorcery', '{3}{W}', 'Destroy all lands.');
    const made = makeCtx(testIndex([nasty, indexCard('Bear', 'Creature — Bear', '{1}{G}', '', { printings: [{ set: 'TST', num: '2' }] })]));
    const panel = asFake(new CardInfo(made.ctx).element);
    const line = () => panel.find('evil', (x) => x.classList.contains('de-evil-card'));
    expect(line().hidden).toBe(true);
    made.state.show({ name: 'Bare Earth', set: '', num: '' });
    for (const tab of ['Cosmetics', 'Image', 'Description', 'Both']) {
      panel.button(tab).click();
      expect(line().hidden).toBe(false);
      expect(line().textContent).toBe('Abyssal · 9.00 Evil ScoreDestroys all lands');
    }
    made.state.show({ name: 'Bear', set: '', num: '' });
    expect(line().textContent).toBe('Harmless · 0.00 Evil Score');
    made.state.add(nasty, MAIN);
    const view = new AnalyticsView(made.ctx);
    view.setVisible(true);
    const section = asFake(view.element).find('evil', (x) => x.dataset.section === 'evil');
    expect(section.textContent).toMatch(/12\.\d\d/);
    expect(section.textContent).toContain('Bare Earth Destroys all lands9.00');
  });
});

describe('openDeckEditor', () => {
  it('mounts into the host, shows the database for a new deck, and unmounts', async () => {
    const host = document.createElement('div');
    const store = createMemoryStore();
    let closed = 0;
    const close = openDeckEditor(host, { index: testIndex(), store, onClose: () => (closed += 1), timers: manualTimers() });
    await flush();
    const root = asFake(host).find('editor', (x) => x.classList.contains('de'));
    expect(root.dataset.readyMs).toBeDefined();
    expect(root.elements().filter((x) => x.classList.contains('de-tab') && x.getAttribute('aria-selected') === 'true').map((x) => x.textContent)).toEqual(['Cards', 'Visual Database Display']);
    expect(root.textContent).toContain('Your decks are saved in this browser');
    root.button('← Back').click();
    expect(closed).toBe(1);
    expect(asFake(host).childNodes.length).toBe(0);
    close();
  });

  it('comes back to the deck that was open, saved by closing', async () => {
    const store = createMemoryStore();
    const timers = manualTimers();
    const host = document.createElement('div');
    const index = testIndex();
    const close = openDeckEditor(host, { index, store, onClose: () => {}, timers });
    await flush();
    const search = asFake(host).find('search', (x) => x.classList.contains('de-search'));
    search.value = 'plains';
    search.dispatch('input');
    search.dispatch('keydown', key('Enter'));
    search.dispatch('keydown', key('Enter'));
    expect(asFake(host).find('saved', (x) => x.classList.contains('de-saved')).textContent).toBe('Saving…');
    timers.advance(AUTOSAVE_MS);
    await flush();
    expect(asFake(host).find('saved', (x) => x.classList.contains('de-saved')).textContent).toBe('Saved in this browser');
    search.dispatch('keydown', key('Enter'));
    close();
    await flush();
    expect((await createMyDecks(store).list()).map((d) => d.cards)).toEqual([3]);

    const again = document.createElement('div');
    openDeckEditor(again, { index, store, onClose: () => {}, timers });
    await flush();
    const root = asFake(again);
    expect(root.find('total', (x) => x.classList.contains('de-total')).textContent).toBe('3 / 100');
    // A deck with cards opens on its pictures, as in Cockatrice.
    expect(root.elements().filter((x) => x.classList.contains('de-tab') && x.getAttribute('aria-selected') === 'true').map((x) => x.textContent)).toContain('Visual Deck View');
    expect(zoneCount((await createMyDecks(store).load((await createMyDecks(store).list())[0]!.id))!, 'main')).toBe(3);
  });
});

describe('the size of the card picture', () => {
  it('grows from the grip under it, and is remembered', async () => {
    const store = createMemoryStore();
    const host = document.createElement('div');
    const close = openDeckEditor(host, { index: testIndex(), store, onClose: () => {}, timers: manualTimers() });
    await flush();
    const search = asFake(host).find('search', (x) => x.classList.contains('de-search'));
    search.value = 'plains';
    search.dispatch('input');
    search.dispatch('keydown', key('Enter'));
    const grip = asFake(host).find('grip', (x) => x.classList.contains('de-info-grip'));
    grip.dispatch('keydown', key('ArrowDown'));
    grip.dispatch('keydown', key('ArrowDown'));
    grip.dispatch('keydown', key('ArrowUp'));
    close();
    await flush();
    expect(await store.get('deckeditor:prefs')).toMatchObject({ infoWidth: 320 });
  });
});

describe('the deck in pictures: selecting a card', () => {
  const opened = () => {
    const made = makeCtx();
    made.state.add(cardNamed('Plains'), MAIN);
    made.state.add(cardNamed('Dawn Recruit'), MAIN);
    // Adding a card selects it; start with nothing selected.
    made.state.setCurrentRow(null);
    const view = new DeckView(made.ctx);
    const dock = new DeckDock(made.ctx);
    const el = asFake(view.element);
    const tiles = () => rowsOf(el, 'de-stack-card');
    const marked = () => tiles().filter((t) => t.classList.contains('current')).length;
    const dockMarked = () => rowsOf(asFake(dock.element), 'de-deck-row').filter((r) => r.classList.contains('current')).length;
    return { ...made, tiles, marked, dockMarked, body: el.find('cards', (x) => x.classList.contains('de-stacks')) };
  };

  it('clicking the selected card again unselects it, here and in the deck list', () => {
    const { state, tiles, marked, dockMarked } = opened();
    tiles()[0]!.dispatch('click', { altKey: false });
    expect([marked(), dockMarked()]).toEqual([1, 1]);
    tiles()[0]!.dispatch('click', { altKey: false });
    expect(state.currentRow).toBeNull();
    expect([marked(), dockMarked()]).toEqual([0, 0]);
  });

  it('keeps the same tiles when the selection changes, so a double click and the keyboard focus survive', () => {
    const { tiles } = opened();
    const [first, second] = tiles();
    first!.dispatch('click', { altKey: false });
    second!.dispatch('click', { altKey: false });
    expect(tiles()[0]).toBe(first);
    expect(tiles()[1]).toBe(second);
    expect(first!.classList.contains('current')).toBe(false);
    expect(second!.classList.contains('current')).toBe(true);
  });

  it('a click on empty space unselects; a click that comes up from a card does not', () => {
    const { state, tiles, body } = opened();
    tiles()[0]!.dispatch('click', { altKey: false });
    body.dispatch('click', { target: tiles()[0] });
    expect(state.currentRow).not.toBeNull();
    body.dispatch('click');
    expect(state.currentRow).toBeNull();
  });
});

describe('the deck in pictures: finding, folding and acting on cards', () => {
  const opened = () => {
    const made = makeCtx();
    made.state.add(cardNamed('Dawn Recruit'), MAIN);
    made.state.add(cardNamed('Dawn Recruit'), MAIN);
    made.state.add(cardNamed('Plains'), MAIN);
    made.state.setCurrentRow(null);
    const view = new DeckView(made.ctx);
    const el = asFake(view.element);
    const tiles = () => rowsOf(el, 'de-stack-card');
    const named = (label: string): FakeElement => el.find(label, (x) => x.getAttribute('aria-label') === label);
    return { ...made, view, el, tiles, named };
  };

  it('sums the deck up over the pictures', () => {
    const { el } = opened();
    expect(rowsOf(el, 'de-dv-stat').map((x) => x.textContent)).toEqual(['3cards', '1lands', '2creatures', '1average mana value']);
  });

  it('counts cards the card database does not have in the sum over the pictures', () => {
    const made = makeCtx();
    made.state.add(cardNamed('Plains'), MAIN);
    made.state.apply(addCard(made.state.deck, { name: 'Zz Not Synced', set: '', num: '' }, MAIN, 3));
    const el = asFake(new DeckView(made.ctx).element);
    expect(rowsOf(el, 'de-dv-stat').map((x) => x.textContent)).toEqual(['4cards', '1lands', '0creatures', '0average mana value', '3not in your card database']);
  });

  it('counts the colors of the cards that are played, as the numbers above them do', () => {
    const { state, el } = opened();
    const chips = () => rowsOf(el, 'de-dv-chip').map((x) => x.textContent);
    expect(chips()).toEqual(['W2', 'C1']);
    state.add(cardNamed('Dawn Recruit'), SIDE);
    state.add(cardNamed('Tidecaller Adept'), MAYBE);
    state.addAsCommander(cardNamed('Captain Ilsa Vane'));
    // Blue is the commander's too; a color only beside the deck still has its button.
    expect(chips()).toEqual(['W3', 'U1', 'C1']);
    state.apply(addCard(state.deck, state.toAdd(cardNamed('Stormcrown Titan')), SIDE));
    expect(chips()).toEqual(['W3', 'U1', 'R0', 'C1']);
  });

  it('dims the cards that do not match what is typed or the colors pressed', () => {
    const { view, tiles, named } = opened();
    const dimmed = () => tiles().map((t) => t.classList.contains('dim'));
    const find = named('Highlight cards in this deck');
    find.value = 'recruit';
    find.dispatch('input');
    expect(dimmed()).toEqual([false, false, true]);
    view.draw();
    expect(dimmed()).toEqual([false, false, true]);
    find.value = '';
    find.dispatch('input');
    named('Highlight colorless cards').click();
    expect(dimmed()).toEqual([true, true, false]);
    named('Highlight colorless cards').click();
    expect(dimmed()).toEqual([false, false, false]);
  });

  it('folds a zone or a group from its heading and keeps it folded', () => {
    const { view, el } = opened();
    const fold = (title: string): FakeElement => el.find(title, (x) => x.classList.contains('de-fold') && x.textContent === title);
    const groups = () => rowsOf(el, 'de-stack-cards').map((x) => x.hidden);
    fold('Creature (2)').click();
    expect(groups()).toEqual([true, false]);
    view.draw();
    expect(groups()).toEqual([true, false]);
    fold('Maindeck (3)').click();
    expect(rowsOf(el, 'de-stack-groups')[0]!.hidden).toBe(true);
  });

  it('folds a group in the deck that is open, not in every deck', async () => {
    const { state, view, el } = opened();
    const fold = (title: string): FakeElement => el.find(title, (x) => x.classList.contains('de-fold') && x.textContent === title);
    const groups = () => rowsOf(el, 'de-stack-cards').map((x) => x.hidden);
    fold('Creature (2)').click();
    const first = state.deck.id;
    await state.newDeck();
    state.add(cardNamed('Dawn Recruit'), MAIN);
    view.draw();
    expect(groups()).toEqual([false]);
    // The first deck is as it was left; an edit does not unfold it.
    await state.open(first);
    expect(groups()).toEqual([true, false]);
    state.add(cardNamed('Dawn Recruit'), MAIN);
    expect(groups()).toEqual([true, false]);
    fold('Creature (3)').click();
    view.draw();
    expect(groups()).toEqual([false, false]);
  });

  it('shows buttons for the selected card', () => {
    const { state, el, tiles, named } = opened();
    const bar = () => rowsOf(el, 'de-dv-bar')[0]!;
    expect(bar().hidden).toBe(true);
    tiles()[0]!.dispatch('click', { altKey: false });
    expect(bar().hidden).toBe(false);
    expect(bar().textContent).toContain('Dawn Recruit');
    named('Add one').click();
    expect(deckRows(state)).toContain('main:3 Dawn Recruit');
    named('Remove one').click();
    expect(deckRows(state)).toContain('main:2 Dawn Recruit');
    named('Move to sideboard').click();
    expect(deckRows(state)).toContain('side:1 Dawn Recruit');
  });

  it('opens a menu of the same actions on a right click', () => {
    const { tiles, layer } = opened();
    tiles()[0]!.dispatch('contextmenu', { altKey: false, clientX: 5, clientY: 5 });
    expect(layer.textContent).toContain('Add one');
    expect(layer.textContent).toContain('Set as commander');
  });
});

describe('the card database: copies, quick filters and the deck', () => {
  const labelled = (el: FakeElement, label: string): FakeElement => el.find(label, (x) => x.getAttribute('aria-label') === label);
  const chips = (el: FakeElement): string[] => rowsOf(el, 'de-db-chip').map((x) => x.textContent);

  it('adds and takes out copies from the row itself', () => {
    const { el, type, state, view } = tableView();
    type('amber');
    labelled(el, 'Add a copy of Amber Idol').click();
    view.deckChanged();
    labelled(el, 'Add a copy of Amber Idol').click();
    view.deckChanged();
    expect(deckRows(state)).toEqual(['main:2 Amber Idol']);
    labelled(el, 'Take out a copy of Amber Idol').click();
    expect(deckRows(state)).toEqual(['main:1 Amber Idol']);
  });

  it('names every filter in use, and takes one off from its chip', () => {
    const { el, view, type } = tableView();
    expect(chips(el)).toEqual([]);
    type('t:creature');
    el.button('Custom only').click();
    expect(chips(el)).toEqual(['Search: t:creature×', 'Custom only×']);
    labelled(el, 'Remove Search: t:creature').click();
    expect(view.search.value).toBe('');
    expect(chips(el)).toEqual(['Custom only×']);
    labelled(el, 'Remove Custom only').click();
    expect(view.results.length).toBe(20);
  });

  it('filters by mana value, type and job from the refine panel', () => {
    const { el, view, names } = tableView();
    el.button('Creature').click();
    expect(view.results.every((c) => c.card.typeLine.includes('Creature'))).toBe(true);
    expect(chips(el)).toEqual(['Creature×']);
    el.button('Creature').click();
    expect(view.results.length).toBe(20);
    labelled(el, 'Mana value 1').click();
    expect(names()).toContain('Dawn Recruit');
    expect(view.results.every((c) => c.cmc === 1)).toBe(true);
  });

  it('says "or more" of the highest mana value alone', () => {
    const { el } = tableView();
    labelled(el, 'Mana value 6').click();
    labelled(el, 'Mana value 7 or more').click();
    expect(chips(el)).toEqual(['Mana value 6×', 'Mana value 7+×']);
  });

  it('hides what the deck already has when asked', () => {
    const { el, view, state, names } = tableView();
    state.add(cardNamed('Amber Idol'), MAIN);
    el.button('Not in deck').click();
    expect(names()).not.toContain('Amber Idol');
    state.add(cardNamed('Plains'), MAIN);
    view.deckChanged();
    expect(names()).not.toContain('Plains');
  });

  it('keeps its place in the list when the current card leaves it', () => {
    const { el, view, type, search } = tableView();
    el.button('Not in deck').click();
    type('');
    search.dispatch('keydown', key('ArrowDown'));
    search.dispatch('keydown', key('ArrowDown'));
    const next = view.results[3]!.name;
    search.dispatch('keydown', key('Enter'));
    view.deckChanged();
    expect(view.current).toBe(2);
    expect(view.currentCard?.name).toBe(next);
  });

  it('lets "Clear all" undo the quick filters too', () => {
    const { el, view } = tableView();
    expect(el.button('Clear all').disabled).toBe(true);
    el.button('Creature').click();
    expect(el.button('Clear all').disabled).toBe(false);
    el.button('Clear all').click();
    expect(view.results.length).toBe(20);
  });

  it('offers the jobs the deck is short of', () => {
    const { el, view, state } = tableView();
    state.add(cardNamed('Plains'), MAIN);
    view.deckChanged();
    const need = rowsOf(el, 'de-db-need').find((x) => x.textContent.startsWith('Removal'))!;
    need.click();
    expect(chips(el)).toContain('Removal×');
  });

  it('says so when nothing matches, with a way back', () => {
    const { el, view, type } = tableView();
    type('zzzz');
    const none = rowsOf(el, 'de-db-none')[0]!;
    expect(none.hidden).toBe(false);
    el.button('Clear the filters').click();
    expect(none.hidden).toBe(true);
    expect(view.results.length).toBe(20);
  });
});

describe('the editor and Escape', () => {
  it('unselects the card', async () => {
    const host = document.createElement('div');
    openDeckEditor(host, { index: testIndex(), store: createMemoryStore(), onClose: () => {}, timers: manualTimers() });
    await flush();
    const root = asFake(host).find('editor', (x) => x.classList.contains('de'));
    const search = root.find('search', (x) => x.classList.contains('de-search'));
    search.value = 'plains';
    search.dispatch('input');
    search.dispatch('keydown', key('Enter'));
    root.button('Visual Deck View').click();
    const tile = rowsOf(root, 'de-stack-card')[0]!;
    // The card just added is the selected one.
    expect(tile.classList.contains('current')).toBe(true);
    root.dispatch('keydown', key('Escape'));
    expect(tile.classList.contains('current')).toBe(false);
  });
});

describe('hiding tabs from the View menu', () => {
  const tabs = (root: FakeElement): string[] => rowsOf(root, 'de-tab').filter((x) => !['Cards', 'Card', 'Deck'].includes(x.textContent)).map((x) => x.textContent);
  const entry = (root: FakeElement, name: string): FakeElement => rowsOf(root, 'de-menu-item').find((x) => x.textContent.endsWith(name))!;

  it('starts with Cut Helper, Flashcards and Combos off, and Reset layout goes back to that', async () => {
    const host = document.createElement('div');
    const close = openDeckEditor(host, { index: testIndex(), store: createMemoryStore(), onClose: () => {}, timers: manualTimers() });
    await flush();
    const root = asFake(host);
    const start = ['Visual Deck View', 'Visual Database Display', 'Deck Analytics', 'Sample Hand', 'Tokens', 'Compare', 'Record'];
    expect(tabs(root)).toEqual(start);
    root.button('View ▾').click();
    entry(root, 'Combos').click();
    expect(tabs(root)).toContain('Combos');
    root.button('View ▾').click();
    entry(root, 'Reset layout').click();
    expect(tabs(root)).toEqual(start);
    close();
  });

  it('takes a tab off the strip, remembers it, and keeps at least one', async () => {
    const store = createMemoryStore();
    const host = document.createElement('div');
    const close = openDeckEditor(host, { index: testIndex(), store, onClose: () => {}, timers: manualTimers() });
    await flush();
    const root = asFake(host);
    const flip = (name: string): void => {
      root.button('View ▾').click();
      entry(root, name).click();
    };
    flip('Flashcards');
    flip('Combos');
    expect(tabs(root)).toContain('Flashcards');
    flip('Flashcards');
    expect(tabs(root)).not.toContain('Flashcards');
    expect(tabs(root)).toContain('Combos');
    // Hiding the tab on screen moves to one that is left.
    flip('Visual Database Display');
    expect(rowsOf(root, 'de-tab').filter((x) => x.getAttribute('aria-selected') === 'true').map((x) => x.textContent)).toContain('Visual Deck View');
    for (const name of ['Visual Deck View', 'Deck Analytics', 'Sample Hand', 'Tokens', 'Compare', 'Record']) flip(name);
    expect(tabs(root)).toEqual(['Combos']);
    close();
    await flush();
    expect(await store.get('deckeditor:prefs')).toMatchObject({ hiddenTabs: expect.arrayContaining(['Flashcards', 'Record']) });
  });
});

describe('the card database and the cards beside the deck', () => {
  it('lets a maybeboard copy be taken out from the database', () => {
    const made = makeCtx();
    made.state.add(cardNamed('Plains'), MAYBE);
    made.state.setPref('dbView', 'Table');
    const view = new DbView(made.ctx, { viewportHeight: () => 2000 });
    const less = asFake(view.element).byTitle('Take out a copy of Plains');
    expect(less.disabled).toBe(false);
  });

  it('shows lands from the shortcut even with a mana value picked', () => {
    const made = makeCtx();
    made.state.setPref('dbRefine', true);
    made.state.add(cardNamed('Dawn Recruit'), MAIN);
    const view = new DbView(made.ctx, { viewportHeight: () => 2000 });
    const el = asFake(view.element);
    el.find('mana value 2', (x) => x.getAttribute('aria-label') === 'Mana value 2').click();
    el.find('lands', (x) => x.classList.contains('de-db-need') && x.textContent.startsWith('Lands')).click();
    expect(view.results.map((c) => c.name)).toContain('Plains');
  });
});

describe('the deck in pictures: other zones', () => {
  it('offers to move a maybeboard card to the maindeck', () => {
    const made = makeCtx();
    made.state.add(cardNamed('Plains'), MAYBE);
    const view = new DeckView(made.ctx);
    made.state.setCurrentRow(entryKey(made.state.deck.entries[0]!));
    view.draw();
    expect(asFake(view.element).button('Move to maindeck').disabled).toBe(false);
  });

  it('folds one of two zones that share a name', () => {
    const made = makeCtx();
    made.state.add(cardNamed('Plains'), { zone: 'main', customZone: 'Extras' });
    made.state.add(cardNamed('Island'), { zone: 'side', customZone: 'Extras' });
    const view = new DeckView(made.ctx);
    view.draw();
    asFake(view.element).find('a zone heading', (x) => x.classList.contains('de-fold') && x.textContent.startsWith('Extras')).click();
    view.draw();
    expect(rowsOf(asFake(view.element), 'de-stack-groups').map((g) => g.hidden)).toEqual([true, false]);
  });
});

describe('what bringing in several deck files does to the editor', () => {
  it('switches decks once for a bulk import, and reports a failed save as one', async () => {
    const made = makeCtx();
    const file = (name: string) => ({ name, text: async () => '1 Plains' });
    let switches = 0;
    made.state.onDeck(() => switches++);
    await importDeckFiles(made.ctx, [file('a.txt'), file('b.txt')]);
    await flush();
    expect(switches).toBe(1);
    made.state.decks.save = async () => {
      throw new Error('the disk is full');
    };
    await importDeckFiles(made.ctx, [file('c.txt')]);
    await flush();
    expect(made.layer.textContent).toContain('Decks that could not be savedc.txt: the disk is full');
  });
});

describe('the evil score beside the deck list', () => {
  it('follows the deck', () => {
    const made = makeCtx();
    const bar = () => asFake(dock.element).find('the evil score', (x) => x.classList.contains('de-evil-bar'));
    const dock = new DeckDock(made.ctx);
    expect(bar().textContent).toBe('Pure of Heart · 0.00 Evil Score');
    const nasty = indexCard('Bare Earth', 'Sorcery', '{3}{R}', 'Destroy all lands.', { printings: [{ set: 'TST', num: '1' }] });
    const other = makeCtx(testIndex([nasty]));
    const second = new DeckDock(other.ctx);
    other.state.add(nasty, MAIN);
    expect(asFake(second.element).find('the evil score', (x) => x.classList.contains('de-evil-bar')).textContent).not.toContain('0.00');
  });
});
