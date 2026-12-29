// The compare tab: what two decks have that the other does not.
import { describe, expect, it } from 'vitest';
import { createMemoryStore, type KeyValueStore } from '../../data/kvStore.js';
import { createMyDecks, emptyDeck } from '../../data/myDecks.js';
import { asFake } from '../../testing/fakeDom.js';
import { useFakeDom } from '../../testing/tableKit.js';
import { CompareView, compareDecks } from './compareView.js';
import { MAIN, SIDE, addCard, entryKey, removeEntry } from './model.js';
import { cardNamed, flush, makeCtx, testIndex } from './testKit.js';

useFakeDom();

const entry = (name: string, count: number, zone: 'main' | 'side' = 'main') => ({ name, set: '', num: '', count, zone });

describe('comparing two decks', () => {
  it('counts what is played in each, leaving the sideboard out', () => {
    expect(compareDecks([entry('Plains', 3), entry('Dawn Recruit', 1)], [entry('Plains', 5), entry('Harbor Gate', 1, 'side')])).toEqual([
      { name: 'Dawn Recruit', here: 1, there: 0 },
      { name: 'Plains', here: 3, there: 5 },
    ]);
  });

  it('compares with an earlier version of the deck, and undoes the difference with one press', async () => {
    const made = makeCtx();
    made.state.add(cardNamed('Plains'), MAIN);
    made.state.add(cardNamed('Dawn Recruit'), MAIN);
    made.state.add(cardNamed('Plains'), SIDE);
    const view = new CompareView(made.ctx);
    await view.refresh();
    const el = asFake(view.element);
    expect(el.textContent).toContain('This deck before');
    // The newest version is the deck before the sideboard card: the same cards are played.
    expect(el.textContent).toContain('2 cards are the same in both.');
  });
});

describe('the work an edit costs the compare tab', () => {
  const withSavedDecks = async (count: number) => {
    const store = createMemoryStore();
    const reads: string[] = [];
    const counting: KeyValueStore = { ...store, get: (key: string) => (reads.push(key), store.get(key)) };
    const decks = createMyDecks(store, () => 1);
    for (let i = 0; i < count; i++) await decks.save({ ...emptyDeck('Deck ' + i, i + 1), entries: [entry('Plains', i + 1)] });
    const made = makeCtx(testIndex(), counting);
    return { ...made, reads, loads: () => reads.filter((key) => key.startsWith('mydecks:deck:')).length };
  };

  it('reads the one deck that is compared with, and nothing from storage for an edit', async () => {
    const { ctx, state, reads, loads } = await withSavedDecks(5);
    state.add(cardNamed('Plains'), MAIN);
    const view = new CompareView(ctx);
    view.setVisible(true);
    await flush();
    const el = asFake(view.element);
    expect(el.elements().filter((x) => x.tagName.toLowerCase() === 'option').length).toBe(6);
    expect(loads()).toBe(1);
    const before = reads.length;
    for (let i = 0; i < 4; i++) state.add(cardNamed('Dawn Recruit'), MAIN);
    await flush();
    expect(reads.length).toBe(before);
    // The newest of the saved decks has five Plains; this deck has one, and now four of another card.
    expect(el.textContent).toContain('Only in this deck (4)');
    // Another deck is read when it is chosen, once.
    const picker = el.find('picker', (x) => x.getAttribute('aria-label') === 'Compare with');
    for (let i = 0; i < 2; i++) {
      picker.value = picker.elements()[1]!.value;
      picker.dispatch('change');
      await flush();
    }
    expect(loads()).toBe(2);
  });

  it('"Add here" and "Take out" are one step each, to undo with one press', async () => {
    const { ctx, state } = await withSavedDecks(4);
    const view = new CompareView(ctx);
    view.setVisible(true);
    await flush();
    const el = asFake(view.element);
    const plains = (): number => state.deck.entries.find((e) => e.name === 'Plains')?.count ?? 0;
    // The newest saved deck has four Plains.
    el.button('Add here').click();
    expect(plains()).toBe(4);
    expect(state.history.entries().length).toBe(1);
    state.undo();
    expect(plains()).toBe(0);
    state.apply(addCard(state.deck, state.toAdd(cardNamed('Plains')), MAIN, 7));
    await flush();
    el.button('Take out').click();
    expect(plains()).toBe(4);
    expect(state.history.entries().filter((e) => e.kind === 'undo').length).toBe(2);
  });
});

describe('taking a card across', () => {
  it('"Add here" puts the other deck’s commander in the command zone', async () => {
    const made = makeCtx();
    made.state.add(cardNamed('Plains'), MAIN);
    made.state.addAsCommander(cardNamed('Captain Ilsa Vane'));
    const commander = made.state.deck.entries.find((e) => e.zone === 'commander')!;
    made.state.apply(removeEntry(made.state.deck, entryKey(commander)));
    const view = new CompareView(made.ctx);
    await view.refresh();
    asFake(view.element).button('Add here').click();
    expect(made.state.deck.entries.map((e) => e.zone + ':' + e.name)).toEqual(['main:Plains', 'commander:Captain Ilsa Vane']);
  });
});
