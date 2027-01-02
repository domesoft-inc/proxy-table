// The compare tab: what two decks have that the other does not.
import { describe, expect, it } from 'vitest';
import { createMemoryStore, type KeyValueStore } from '../../data/kvStore.js';
import { createMyDecks, emptyDeck } from '../../data/myDecks.js';
import { asFake } from '../../testing/fakeDom.js';
import { indexCard, useFakeDom } from '../../testing/tableKit.js';
import { CompareView, compareDecks } from './compareView.js';
import { MAIN, SIDE, addCard, commandersOf, entryKey, removeEntry } from './model.js';
import { makeCtx } from './ctxKit.js';
import { CARDS, cardNamed, flush, testIndex } from './testKit.js';

useFakeDom();

const entry = (name: string, count: number, zone: 'main' | 'side' = 'main') => ({ name, set: '', num: '', count, zone });

describe('comparing two decks', () => {
  it('counts what is played in each, leaving the sideboard out', () => {
    expect(compareDecks([entry('Plains', 3), entry('Dawn Recruit', 1)], [entry('Plains', 5), entry('Harbor Gate', 1, 'side')])).toEqual([
      { name: 'Dawn Recruit', here: 1, there: 0 },
      { name: 'Plains', here: 3, there: 5 },
    ]);
  });

  it('takes the difference from an earlier version out again with one press', async () => {
    const made = makeCtx();
    made.state.add(cardNamed('Plains'), MAIN);
    made.state.add(cardNamed('Dawn Recruit'), MAIN);
    const view = new CompareView(made.ctx);
    await view.refresh();
    const el = asFake(view.element);
    // The newest version is the deck before the Recruit came in.
    expect(el.textContent).toContain('Only in this deck (1)');
    el.button('Take out').click();
    expect(made.state.deck.entries.map((e) => [e.name, e.count])).toEqual([['Plains', 1]]);
    // One press is one step to undo.
    made.state.undo();
    expect(made.state.deck.entries.map((e) => e.name)).toEqual(['Plains', 'Dawn Recruit']);
  });

  it('leaves a card added to the sideboard out of the difference from an earlier version', async () => {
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
    // Two cards of mana value 0 and 1 in each: a bar for either deck at every mana value.
    const bars = (side: string) => el.elements().filter((x) => x.classList.contains('de-cmp-bar') && x.classList.contains(side)).length;
    expect([bars('here'), bars('there')]).toEqual([8, 8]);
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

  /** Two saved decks, "Deck 0" (one Plains) and "Deck 1" (two), with the reading of some keys held up until it is let go or fails. */
  const withSlowStorage = async () => {
    const store = createMemoryStore();
    let slow = '';
    const waiting: { go: () => void; fail: () => void }[] = [];
    const held: KeyValueStore = {
      ...store,
      get: <T>(key: string) =>
        slow !== '' && key.startsWith(slow)
          ? new Promise<T | undefined>((resolve, reject) => waiting.push({ go: () => resolve(store.get<T>(key)), fail: () => reject(new Error('unreadable')) }))
          : store.get<T>(key),
    };
    const decks = createMyDecks(store, () => 1);
    for (let i = 0; i < 2; i++) await decks.save({ ...emptyDeck('Deck ' + i, i + 1), entries: [entry('Plains', i + 1)] });
    const { ctx, state } = makeCtx(testIndex(), held);
    const view = new CompareView(ctx);
    view.setVisible(true);
    await flush();
    const el = asFake(view.element);
    const picker = el.find('picker', (x) => x.getAttribute('aria-label') === 'Compare with');
    const names = () => el.elements().filter((x) => x.tagName.toLowerCase() === 'option').map((x) => x.textContent);
    const choose = (name: string): void => {
      picker.value = picker.elements().find((x) => x.textContent === name)!.value;
      picker.dispatch('change');
    };
    const buttons = () => el.elements().filter((x) => x.textContent === 'Add here' && x.tagName.toLowerCase() === 'button').length;
    return { view, state, el, decks, names, choose, buttons, waiting, slowDown: (prefix: string) => void (slow = prefix) };
  };

  it('choosing a deck while the list is being read does not lose the new list', async () => {
    const { view, decks, names, choose, waiting, slowDown } = await withSlowStorage();
    await decks.save({ ...emptyDeck('Deck 2', 3), entries: [entry('Plains', 3)] });
    slowDown('mydecks:index');
    const listing = view.refresh();
    await flush();
    choose('Deck 0');
    await flush();
    for (const w of waiting) w.go();
    await listing;
    expect(names()).toEqual(['Deck 2', 'Deck 1', 'Deck 0']);
  });

  it('takes the buttons of the last comparison away while another deck is read, and when it cannot be', async () => {
    const { el, choose, buttons, waiting, slowDown } = await withSlowStorage();
    expect(buttons()).toBe(1);
    slowDown('mydecks:deck:');
    choose('Deck 0');
    await flush();
    expect(buttons()).toBe(0);
    waiting[0]!.fail();
    await flush();
    expect(buttons()).toBe(0);
    expect(el.textContent).toContain('could not be read');
    // A deck that was read before is there at once, whatever became of the other.
    choose('Deck 1');
    expect(buttons()).toBe(1);
  });

  it('edits made while the other deck is being read wait for that one reading; one that failed is tried again', async () => {
    const { view, state, el, choose, buttons, waiting, slowDown } = await withSlowStorage();
    slowDown('mydecks:deck:');
    choose('Deck 0');
    for (let i = 0; i < 2; i++) state.add(cardNamed('Dawn Recruit'), MAIN);
    await flush();
    expect(waiting).toHaveLength(1);
    waiting[0]!.fail();
    await flush();
    expect(el.textContent).toContain('could not be read');
    state.add(cardNamed('Dawn Recruit'), MAIN);
    await flush();
    expect(waiting).toHaveLength(2);
    // The tab shown anew reads anew: the deck may have been saved since.
    await Promise.race([view.refresh(), flush()]);
    expect(waiting).toHaveLength(3);
    waiting[1]!.go();
    await flush();
    state.add(cardNamed('Dawn Recruit'), MAIN);
    await flush();
    expect(waiting).toHaveLength(3);
    waiting[2]!.go();
    await flush();
    expect(buttons()).toBe(1);
    expect(el.textContent).toContain('Only in this deck (4)');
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

describe('what is compared, and with what', () => {
  it('keeps comparing with the same version after another change', async () => {
    const made = makeCtx();
    made.state.add(cardNamed('Plains'), MAIN);
    made.state.add(cardNamed('Dawn Recruit'), MAIN);
    const view = new CompareView(made.ctx);
    await view.refresh();
    const picker = asFake(view.element).find('picker', (x) => x.tagName === 'select');
    const chosen = () => picker.elements().find((o) => o.tagName === 'option' && (o as unknown as { value: string }).value === (picker as unknown as { value: string }).value)?.textContent;
    const before = chosen();
    made.state.add(cardNamed('Island'), MAIN);
    await view.refresh();
    expect(chosen()).toBe(before);
  });

  it('counts commander-color mana as ramp when comparing', async () => {
    const signet = indexCard('Zz Signet', 'Artifact', '{2}', "{T}: Add one mana of any color in your commander's color identity.", {});
    const made = makeCtx(testIndex([...CARDS, signet]));
    made.state.addAsCommander(cardNamed('Captain Ilsa Vane'));
    made.state.add(signet, MAIN);
    const view = new CompareView(made.ctx);
    await view.refresh();
    const ramp = asFake(view.element).elements().find((e) => e.tagName === 'tr' && e.textContent.startsWith('Ramp'));
    expect(ramp?.textContent).toBe('Ramp10+1');
  });

  it('takes out a commander the other deck does not have', async () => {
    const made = makeCtx();
    made.state.add(cardNamed('Plains'), MAIN);
    made.state.addAsCommander(cardNamed('Captain Ilsa Vane'));
    const view = new CompareView(made.ctx);
    await view.refresh();
    asFake(view.element).button('Take out').click();
    expect(commandersOf(made.state.deck)).toEqual([]);
  });
});
