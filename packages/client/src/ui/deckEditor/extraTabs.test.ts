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
import { cardNamed, makeCtx } from './testKit.js';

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

describe('Flashcards', () => {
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
