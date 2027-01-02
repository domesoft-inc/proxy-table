import { addCard, entryKey } from './model.js';
import { emptyDeck } from '../../data/myDecks.js';
// The Cut Helper, Flashcards and Combos tabs.
import { describe, expect, it } from 'vitest';
import { asFake } from '../../testing/fakeDom.js';
import { useFakeDom } from '../../testing/tableKit.js';
import { CombosView, comboChances } from './combosView.js';
import { CutView } from './cutView.js';
import { FlashView } from './flashView.js';
import { MAIN, MAYBE, zoneCount } from './model.js';
import { makeCtx } from './ctxKit.js';
import { cardNamed } from './testKit.js';

useFakeDom();

const press = (el: ReturnType<typeof asFake>, text: string): void => el.elements().find((e) => String(e.tagName).toLowerCase() === 'button' && e.textContent === text)!.dispatch('click');

describe('Cut Helper', () => {
  it('moves one copy of the card not kept to the maybeboard, in one undo step', () => {
    const made = makeCtx();
    made.state.add(cardNamed('Dawn Recruit'), MAIN);
    made.state.add(cardNamed('Amber Idol'), MAIN);
    const view = new CutView(made.ctx, () => 0);
    view.setVisible(true);
    const el = asFake(view.element);
    expect(el.textContent).toContain('Nothing to cut');
    const target = el.find('target', (x) => x.getAttribute('aria-label') === 'Cards to keep');
    target.value = '1';
    target.dispatch('input');
    expect(el.textContent).toContain('1 card to cut');
    el.elements().find((e) => String(e.tagName).toLowerCase() === 'button' && e.textContent.startsWith('Keep '))!.dispatch('click');
    expect(zoneCount(made.state.deck, 'main')).toBe(1);
    expect(zoneCount(made.state.deck, 'maybe')).toBe(1);
    made.state.undo();
    expect(zoneCount(made.state.deck, 'main')).toBe(2);
    expect(zoneCount(made.state.deck, 'maybe')).toBe(0);
    expect(MAYBE.zone).toBe('maybe');
  });
});

describe('Cut Helper with two printings of one card', () => {
  const adept = (num: string, set: string) => ({ name: 'Tidecaller Adept', set, num });
  const keeps = (view: CutView) => asFake(view.element).elements().filter((e) => String(e.tagName).toLowerCase() === 'button' && e.textContent.startsWith('Keep ')).map((e) => e.textContent);
  const cutTo = (view: CutView, size: string) => {
    const target = asFake(view.element).find('target', (x) => x.getAttribute('aria-label') === 'Cards to keep');
    target.value = size;
    target.dispatch('input');
  };

  it('never offers a card against itself', () => {
    const { ctx, state } = makeCtx();
    state.add(cardNamed('Tidecaller Adept'), MAIN, adept('16', 'DMO'));
    state.add(cardNamed('Tidecaller Adept'), MAIN, adept('4', 'DM2'));
    const view = new CutView(ctx, () => 0);
    view.setVisible(true);
    cutTo(view, '1');
    expect(state.deck.entries).toHaveLength(2);
    expect(keeps(view)).toEqual([]);
    expect(asFake(view.element).textContent).toContain('not two different cards');
    // Another card beside them: it is the other half of the pair, whichever comes first.
    state.add(cardNamed('Amber Idol'), MAIN);
    for (const random of [0, 0.4, 0.99]) {
      const each = new CutView(ctx, () => random);
      each.setVisible(true);
      cutTo(each, '1');
      expect(keeps(each).sort()).toEqual(['Keep Amber Idol', 'Keep Tidecaller Adept']);
    }
  });

  it('goes on to the second printing when the first is cut', () => {
    const { ctx, state } = makeCtx();
    state.add(cardNamed('Tidecaller Adept'), MAIN, adept('16', 'DMO'));
    state.add(cardNamed('Tidecaller Adept'), MAIN, adept('4', 'DM2'));
    state.add(cardNamed('Amber Idol'), MAIN);
    const view = new CutView(ctx, () => 0);
    view.setVisible(true);
    cutTo(view, '1');
    press(asFake(view.element), 'Keep Amber Idol');
    expect(zoneCount(state.deck, 'maybe')).toBe(1);
    expect(keeps(view).sort()).toEqual(['Keep Amber Idol', 'Keep Tidecaller Adept']);
    press(asFake(view.element), 'Keep Amber Idol');
    expect(zoneCount(state.deck, 'maybe')).toBe(2);
  });
});

describe('Flashcards', () => {
  const asked = (view: FlashView) => asFake(view.element).elements().find((e) => String(e.tagName).toLowerCase() === 'h3')?.textContent;
  const quiz = (...names: string[]) => {
    const made = makeCtx();
    for (const name of names) made.state.add(cardNamed(name), MAIN);
    const view = new FlashView(made.ctx, () => 0);
    view.setVisible(true);
    return { ...made, view, el: asFake(view.element) };
  };

  it('keeps its place, answer showing, when another card is added or taken out', () => {
    const { state, view, el } = quiz('Dawn Recruit', 'Amber Idol', 'Ember Volley');
    press(el, 'Show answer');
    press(el, 'I knew it');
    const now = asked(view)!;
    press(el, 'Show answer');
    state.add(cardNamed('Gloom Tithe'), MAIN);
    expect(asked(view)).toBe(now);
    expect(el.textContent).toContain('I knew it');
    // The one already known is not asked again; the new one is.
    expect(el.textContent).toContain('3 cards to go');
    state.undo();
    expect(asked(view)).toBe(now);
    expect(el.textContent).toContain('2 cards to go');
  });

  it('goes on to the next card when the one on screen leaves the deck', () => {
    const { state, view, el } = quiz('Dawn Recruit', 'Amber Idol', 'Ember Volley');
    press(el, 'Show answer');
    const gone = asked(view)!;
    state.decrement(cardNamed(gone), MAIN);
    expect(asked(view)).not.toBe(gone);
    expect(el.textContent).toContain('2 cards to go');
    expect(el.textContent).toContain('Show answer');
    // Back by undo: it is asked after all, later on.
    state.undo();
    expect(asked(view)).not.toBe(gone);
    expect(el.textContent).toContain('3 cards to go');
  });

  it('starts over by its button and with another deck', async () => {
    const { state, el } = quiz('Dawn Recruit', 'Amber Idol');
    press(el, 'Show answer');
    press(el, 'I knew it');
    expect(el.textContent).toContain('1 card to go');
    press(el, 'Start over');
    expect(el.textContent).toContain('2 cards to go');
    press(el, 'Show answer');
    press(el, 'I knew it');
    await state.adopt({ name: 'Second', format: '', entries: state.deck.entries });
    expect(el.textContent).toContain('2 cards to go');
  });

  it('asks each card once, and asks again for one not known', () => {
    const made = makeCtx();
    made.state.add(cardNamed('Dawn Recruit'), MAIN);
    made.state.add(cardNamed('Dawn Recruit'), MAIN);
    made.state.add(cardNamed('Plains'), MAIN);
    const view = new FlashView(made.ctx, () => 0);
    view.setVisible(true);
    const el = asFake(view.element);
    expect(el.textContent).toContain('1 card to go');
    expect(el.textContent).not.toContain('Vigilance');
    press(el, 'Show answer');
    expect(el.textContent).toContain('Vigilance');
    press(el, 'Ask me again');
    expect(el.textContent).toContain('1 card to go');
    press(el, 'Show answer');
    press(el, 'I knew it');
    expect(el.textContent).toContain('All done');
    view.setVisible(false);
    view.setVisible(true);
    expect(el.textContent).toContain('1 card to go');
  });
});

describe('Combos', () => {
  it('works out the chance of having every piece', () => {
    // Two cards left in a two-card library: both are drawn.
    expect(comboChances(7, [1, 1])[0]).toBeCloseTo(1, 9);
    // One piece, one copy in 99: the chance it is among the cards seen.
    expect(comboChances(99, [1])[0]).toBeCloseTo(7 / 99, 9);
    expect(comboChances(99, [1, 1])[0]).toBeCloseTo((7 * 6) / (99 * 98), 9);
    // A commander is always there.
    expect(comboChances(99, [])[0]).toBe(1);
  });

  it('keeps a half-chosen combo through a deck edit, less the cards that left', () => {
    const made = makeCtx();
    for (const name of ['Dawn Recruit', 'Amber Idol', 'Ember Volley']) made.state.add(cardNamed(name), MAIN);
    const view = new CombosView(made.ctx);
    view.setVisible(true);
    const el = asFake(view.element);
    const picker = (label: string) => el.find(label, (x) => x.getAttribute('aria-label') === label);
    picker('First card').value = 'Dawn Recruit';
    picker('Third card').value = 'Amber Idol';
    made.state.add(cardNamed('Gloom Tithe'), MAIN);
    expect(['First card', 'Second card', 'Third card'].map((l) => picker(l).value)).toEqual(['Dawn Recruit', '', 'Amber Idol']);
    made.state.decrement(cardNamed('Amber Idol'), MAIN);
    expect(['First card', 'Second card', 'Third card'].map((l) => picker(l).value)).toEqual(['Dawn Recruit', '', '']);
    // Added: the pickers are empty again for the next one.
    picker('Second card').value = 'Ember Volley';
    press(el, 'Add combo');
    expect(['First card', 'Second card', 'Third card'].map((l) => picker(l).value)).toEqual(['', '', '']);
  });

  it('forgets a half-chosen combo with the deck it was for', async () => {
    const made = makeCtx();
    made.state.add(cardNamed('Dawn Recruit'), MAIN);
    const view = new CombosView(made.ctx);
    view.setVisible(true);
    const picker = () => asFake(view.element).find('first', (x) => x.getAttribute('aria-label') === 'First card');
    picker().value = 'Dawn Recruit';
    await made.state.newDeck();
    made.state.add(cardNamed('Dawn Recruit'), MAIN);
    expect(picker().value).toBe('');
  });

  it('forgets it too when the deck is changed or the card taken out behind a hidden tab', async () => {
    const made = makeCtx();
    for (const name of ['Dawn Recruit', 'Amber Idol']) made.state.add(cardNamed(name), MAIN);
    await made.state.saveNow();
    const first = made.state.deck.id;
    const view = new CombosView(made.ctx);
    const picker = (label: string) => asFake(view.element).find(label, (x) => x.getAttribute('aria-label') === label);
    const values = () => ['First card', 'Second card'].map((l) => picker(l).value);
    const choose = () => {
      picker('First card').value = 'Dawn Recruit';
      picker('Second card').value = 'Amber Idol';
    };
    view.setVisible(true);
    choose();
    // Out and in again: that card is forgotten, the other is kept.
    view.setVisible(false);
    made.state.decrement(cardNamed('Amber Idol'), MAIN);
    made.state.add(cardNamed('Amber Idol'), MAIN);
    view.setVisible(true);
    expect(values()).toEqual(['Dawn Recruit', '']);
    // Another edit, or none, leaves both.
    choose();
    view.setVisible(false);
    made.state.add(cardNamed('Gloom Tithe'), MAIN);
    view.setVisible(true);
    expect(values()).toEqual(['Dawn Recruit', 'Amber Idol']);
    // To another deck and back.
    view.setVisible(false);
    await made.state.newDeck();
    expect(await made.state.open(first)).toBe(true);
    view.setVisible(true);
    expect(values()).toEqual(['', '']);
  });

  it('keeps the combos of each deck', () => {
    const made = makeCtx();
    made.state.add(cardNamed('Dawn Recruit'), MAIN);
    made.state.add(cardNamed('Amber Idol'), MAIN);
    const view = new CombosView(made.ctx);
    view.setVisible(true);
    const el = asFake(view.element);
    const pick = (label: string, value: string) => (el.find(label, (x) => x.getAttribute('aria-label') === label).value = value);
    pick('First card', 'Dawn Recruit');
    pick('Second card', 'Amber Idol');
    press(el, 'Add combo');
    expect(made.state.prefs.combos[made.state.deck.id]).toEqual([['Dawn Recruit', 'Amber Idol']]);
    expect(el.textContent).toContain('Dawn Recruit + Amber Idol');
    press(el, 'Remove');
    expect(made.state.prefs.combos[made.state.deck.id]).toEqual([]);
  });
});

describe('moving a copy known only by its uuid', () => {
  it('leaves a different printing in the maybeboard alone', () => {
    const deck = { ...emptyDeck('d'), entries: [{ name: 'Plains', set: '', num: '', uuid: 'a', count: 1, zone: 'maybe' as const }] };
    const rows = addCard(deck, { name: 'Plains', set: '', num: '', uuid: 'b', isToken: false }, MAYBE)!.deck.entries;
    expect(rows.map((e) => e.uuid)).toEqual(['a', 'b']);
  });
});

describe('rows with a number and no set', () => {
  it('have their own keys when their uuids differ', () => {
    const row = { name: 'Plains', set: '', num: '7', count: 1, zone: 'main' as const };
    expect(entryKey({ ...row, uuid: 'a' })).not.toBe(entryKey({ ...row, uuid: 'b' }));
  });
});
