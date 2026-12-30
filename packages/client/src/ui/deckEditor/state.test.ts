// The editor's state: applying changes, undo and redo, saving a moment after each change, and which
// deck is open. Storage is a memory store; time is moved by hand.
import type { DeckList } from '@proxytable/shared';
import { describe, expect, it } from 'vitest';
import { createMemoryStore } from '../../data/kvStore.js';
import { createMyDecks } from '../../data/myDecks.js';
import { tokenArt } from '../../data/tokenArt.js';
import { MAIN, SIDE, entryKey, setName, swapEntry } from './model.js';
import { AUTOSAVE_MS, EditorState } from './state.js';
import { cardNamed, flush, manualTimers, testIndex } from './testKit.js';

function setup() {
  const store = createMemoryStore();
  const timers = manualTimers();
  const state = new EditorState(testIndex(), store, timers);
  const saved: string[] = [];
  state.onSaved(() => saved.push(state.saved));
  return { store, timers, state, saved, decks: createMyDecks(store) };
}

describe('EditorState', () => {
  it('a new deck is not saved until it is changed', async () => {
    const { state, timers, decks } = setup();
    expect(state.saved).toBe('empty');
    timers.advance(AUTOSAVE_MS * 3);
    await flush();
    expect(await decks.list()).toEqual([]);
  });

  it('saves a moment after a change, and shows unsaved, saving, saved', async () => {
    const { state, timers, decks, saved } = setup();
    state.add(cardNamed('Plains'), MAIN);
    expect(state.saved).toBe('unsaved');
    timers.advance(AUTOSAVE_MS - 1);
    await flush();
    expect(await decks.list()).toEqual([]);
    timers.advance(1);
    await flush();
    expect(saved).toEqual(['unsaved', 'saving', 'saved']);
    expect((await decks.load(state.deck.id))?.entries).toEqual([{ name: 'Plains', set: 'DMO', num: '117', count: 1, zone: 'main' }]);
    expect(state.prefs.lastDeck).toBe(state.deck.id);
  });

  it('several quick changes are one save', async () => {
    const { state, timers, store } = setup();
    let writes = 0;
    const set = store.set.bind(store);
    store.set = async (key, value) => {
      if (key.startsWith('mydecks:deck:')) writes += 1;
      return set(key, value);
    };
    for (let i = 0; i < 5; i++) {
      state.add(cardNamed('Plains'), MAIN);
      timers.advance(100);
    }
    timers.advance(AUTOSAVE_MS);
    await flush();
    expect(writes).toBe(1);
    expect(state.deck.entries[0]?.count).toBe(5);
  });

  it('says so when saving fails, and tries again on the next change', async () => {
    const { state, timers, store } = setup();
    const set = store.set.bind(store);
    let broken = true;
    store.set = async (key, value) => {
      if (broken && key.startsWith('mydecks:')) throw new Error('disk full');
      return set(key, value);
    };
    state.add(cardNamed('Plains'), MAIN);
    timers.advance(AUTOSAVE_MS);
    await flush();
    expect(state.saved).toBe('failed');
    broken = false;
    state.add(cardNamed('Plains'), MAIN);
    timers.advance(AUTOSAVE_MS);
    await flush();
    expect(state.saved).toBe('saved');
  });

  it('undoes and redoes, saving each time', async () => {
    const { state, timers, decks } = setup();
    state.add(cardNamed('Plains'), MAIN);
    state.add(cardNamed('Island'), SIDE);
    state.apply(setName(state.deck, 'Harbor'));
    expect(state.undo()).toBe(true);
    expect(state.undo()).toBe(true);
    expect(state.deck.entries.map((e) => e.name)).toEqual(['Plains']);
    expect(state.redo()).toBe(true);
    expect(state.deck.entries.map((e) => e.name)).toEqual(['Plains', 'Island']);
    state.travel('undo', 5);
    expect(state.deck.entries).toEqual([]);
    expect(state.undo()).toBe(false);
    state.travel('redo', 3);
    timers.advance(AUTOSAVE_MS);
    await flush();
    expect((await decks.load(state.deck.id))?.name).toBe('Harbor');
  });

  it('tells its listeners, keeps the changed row current, and ignores a change that is none', () => {
    const { state } = setup();
    let draws = 0;
    const off = state.onDeck(() => (draws += 1));
    state.add(cardNamed('Amber Idol'), MAIN);
    const key = entryKey(state.deck.entries[0]!);
    expect(state.currentRow).toBe(key);
    state.apply(swapEntry(state.deck, key));
    expect(state.currentRow).toBe(entryKey(state.deck.entries[0]!));
    expect(state.apply(null)).toBe(false);
    expect(draws).toBe(2);
    off();
    state.add(cardNamed('Plains'), MAIN);
    expect(draws).toBe(2);
  });

  it('opening another deck saves the open one first and starts a fresh history', async () => {
    const { state, decks } = setup();
    state.add(cardNamed('Plains'), MAIN);
    const first = state.deck.id;
    await state.newDeck();
    expect((await decks.load(first))?.entries.length).toBe(1);
    expect([state.deck.entries.length, state.history.canUndo, state.saved]).toEqual([0, false, 'empty']);
    expect(await state.open(first)).toBe(true);
    expect([state.deck.id, state.saved]).toEqual([first, 'saved']);
    expect(await state.open('gone')).toBe(false);
  });

  it('a deck from outside becomes a new one of My decks under a free name, saved at once', async () => {
    const { state, decks } = setup();
    const list: DeckList = { name: 'Soldiers', format: '', entries: [{ name: 'Plains', set: '', num: '', count: 3, zone: 'main' }] };
    const one = await state.adopt(list, 'Soldiers.cod');
    const two = await state.adopt(list, 'Soldiers.cod');
    expect([one.name, two.name, two.copiedFrom]).toEqual(['Soldiers', 'Soldiers (2)', 'Soldiers.cod']);
    expect((await decks.list()).length).toBe(2);
    expect(state.deck.id).toBe(two.id);
    expect(list.entries[0]?.count).toBe(3);
  });

  it('deleting the open deck leaves a new empty one; a late save does not bring it back', async () => {
    const { state, timers, decks } = setup();
    state.add(cardNamed('Plains'), MAIN);
    const id = state.deck.id;
    await state.remove(id);
    timers.advance(AUTOSAVE_MS * 2);
    await flush();
    expect(await decks.list()).toEqual([]);
    expect(state.deck.id).not.toBe(id);
    expect(state.prefs.lastDeck).toBeNull();
  });

  it('duplicates the open deck with its latest changes', async () => {
    const { state, decks } = setup();
    state.apply(setName(state.deck, 'Harbor'));
    state.add(cardNamed('Plains'), MAIN);
    const copy = await state.duplicate(state.deck.id);
    expect([copy?.name, copy?.entries.length]).toEqual(['Harbor copy', 1]);
    expect((await decks.list()).length).toBe(2);
  });

  it('remembers settings', async () => {
    const { state, store, timers } = setup();
    state.setPref('dbView', 'Table');
    state.setPref('groupBy', 'Colors');
    await flush();
    const again = new EditorState(testIndex(), store, timers);
    await again.loadPrefs();
    expect([again.prefs.dbView, again.prefs.groupBy, again.prefs.deckCardSize]).toEqual(['Table', 'Colors', 100]);
  });

  it('shows a card once', () => {
    const { state } = setup();
    let shows = 0;
    state.onShown(() => (shows += 1));
    state.show({ name: 'Plains', set: '', num: '' });
    state.show({ name: 'Plains', set: '', num: '' });
    state.show(null);
    expect(shows).toBe(2);
  });
});

describe('what else the state keeps', () => {
  it('restores the chosen token art with the settings', async () => {
    const { store, state } = setup();
    await store.set('deckeditor:prefs', { tokenArt: { Spirit: { set: 'ZZB', num: '2' } } });
    await state.loadPrefs();
    expect(tokenArt('Spirit')).toEqual({ set: 'ZZB', num: '2' });
  });

  it('tells the views of a printing chosen for a card not in the deck', () => {
    const { state } = setup();
    let told = 0;
    state.onDeck(() => told++);
    state.choosePrinting(cardNamed('Tidecaller Adept'), { name: 'Tidecaller Adept', set: 'DM2', num: '4' });
    expect(told).toBe(1);
    expect(state.history.canUndo).toBe(false);
  });

  it('takes a sideboard copy out though the maindeck has another printing', () => {
    const { state } = setup();
    const card = cardNamed('Tidecaller Adept');
    state.add(card, MAIN, { name: card.name, set: 'DM2', num: '4' });
    state.add(card, SIDE, { name: card.name, set: 'DMO', num: '16' });
    expect(state.decrement(card, SIDE)).toBe(true);
    expect(state.deck.entries.map((e) => e.zone)).toEqual(['main']);
  });
});
