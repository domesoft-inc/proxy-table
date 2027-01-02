// The sample hand: what the drawn hand holds, taking a mulligan, and drawing turn by turn.
import { describe, expect, it, vi } from 'vitest';
import { FakeElement, asFake } from '../../testing/fakeDom.js';
import { indexCard, useFakeDom } from '../../testing/tableKit.js';
import { work } from './deckReport.js';
import { MAIN, addCard, entryKey, removeEntry, setCount } from './model.js';
import { SampleHand, handSummary, oddsRows } from './sampleHand.js';
import { makeCtx } from './ctxKit.js';
import { cardNamed } from './testKit.js';

useFakeDom();

const rows = (root: FakeElement, cls: string): FakeElement[] => root.elements().filter((e) => e.classList.contains(cls));
const text = (root: FakeElement, cls: string): string => rows(root, cls).map((e) => e.textContent).join(' ');

const opened = (format = 'modern') => {
  const made = makeCtx();
  for (let i = 0; i < 12; i++) made.state.add(cardNamed('Plains'), MAIN);
  for (let i = 0; i < 8; i++) made.state.add(cardNamed('Dawn Recruit'), MAIN);
  made.state.deck = { ...made.state.deck, format };
  const view = new SampleHand(made.ctx, () => 0.5);
  view.setVisible(true);
  const el = asFake(view.element);
  const tiles = () => rows(el, 'de-hand-card');
  return { ...made, view, el, tiles };
};

describe('what a hand holds', () => {
  it('counts lands and spells and says which colors its lands cannot make', () => {
    const plains = { ref: { name: 'Plains', set: '', num: '' }, card: cardNamed('Plains') };
    const recruit = { ref: { name: 'Dawn Recruit', set: '', num: '' }, card: cardNamed('Dawn Recruit') };
    expect(handSummary([plains, plains, recruit])).toMatchObject({ lands: 2, spells: 1, missing: [], verdict: 'keep' });
    expect(handSummary([recruit, recruit])).toMatchObject({ lands: 0, spells: 2, missing: ['W'], verdict: 'few' });
    expect(handSummary([plains, plains, plains, plains, plains, recruit]).verdict).toBe('many');
  });
});

describe('the sample hand tab', () => {
  it('draws seven and counts what is left', () => {
    const { el, tiles } = opened();
    expect(tiles().length).toBe(7);
    expect(text(el, 'de-hand-library')).toContain('13');
  });

  it('draws one card a turn, marked with the turn it came', () => {
    const { el, tiles } = opened();
    el.button('Draw a card').click();
    el.button('Draw a card').click();
    expect(tiles().length).toBe(9);
    expect(rows(el, 'de-hand-turn').map((e) => e.textContent)).toEqual(['Turn 1', 'Turn 2']);
    expect(text(el, 'de-hand-library')).toContain('11');
  });

  it('takes a mulligan, putting that many cards on the bottom before keeping', () => {
    const { el, tiles } = opened();
    el.button('Mulligan').click();
    expect(tiles().length).toBe(7);
    expect(text(el, 'de-hand-ask')).toContain('1 card');
    expect(el.button('Draw a card').disabled).toBe(true);
    expect(el.button('Keep hand').disabled).toBe(true);
    tiles()[0]!.click();
    el.button('Keep hand').click();
    expect(tiles().length).toBe(6);
    expect(text(el, 'de-hand-library')).toContain('14');
    expect(el.button('Draw a card').disabled).toBe(false);
  });

  it('takes no card off the library while a mulligan is still being put on the bottom', () => {
    const { view, el, tiles } = opened();
    el.button('Mulligan').click();
    // The button is off now; the drawing itself must refuse too.
    view['drawOne']();
    tiles()[0]!.click();
    el.button('Keep hand').click();
    expect(text(el, 'de-hand-library')).toContain('14');
    view['drawOne']();
    expect(text(el, 'de-hand-library')).toContain('13');
  });

  it('gives a commander deck its first mulligan free', () => {
    const { el } = opened('commander');
    el.button('Mulligan').click();
    expect(rows(el, 'de-hand-ask').length).toBe(0);
    el.button('Mulligan').click();
    expect(text(el, 'de-hand-ask')).toContain('1 card');
  });

  it('starts over with a new hand', () => {
    const { el, tiles } = opened();
    el.button('Mulligan').click();
    el.button('Draw a new sample hand').click();
    expect(tiles().length).toBe(7);
    expect(rows(el, 'de-hand-ask').length).toBe(0);
  });

  it('narrows the odds table by name', () => {
    const { el } = opened();
    const find = el.find('find', (x) => x.getAttribute('aria-label') === 'Find in the odds');
    find.value = 'plai';
    find.dispatch('input');
    expect(rows(el, 'de-odds-name').map((e) => e.textContent)).toEqual(['Plains']);
  });
});

describe('the sample hand of a deck with cards the card database does not have', () => {
  it('works out its opening hands over the whole library', () => {
    const made = makeCtx();
    made.state.apply(addCard(made.state.deck, made.state.toAdd(cardNamed('Plains')), MAIN, 8));
    made.state.apply(addCard(made.state.deck, { name: 'Zz Not Synced', set: '', num: '' }, MAIN, 32));
    const view = new SampleHand(made.ctx, () => 0.5);
    view.setVisible(true);
    const el = asFake(view.element);
    // 8 lands in 40 cards: two to four lands in seven is 42.9%.
    expect(text(el, 'de-hand-opening')).toContain('43% of your opening hands have two to four lands');
    expect(text(el, 'de-unknown')).toContain('32 cards are not in your card database');
    expect(rows(el, 'de-hand-card').length).toBe(7);
  });
});

describe('the sample hand of a deck with a very long row', () => {
  it('draws from every copy that the odds count', () => {
    const made = makeCtx();
    made.state.apply(addCard(made.state.deck, made.state.toAdd(cardNamed('Plains')), MAIN));
    made.state.apply(setCount(made.state.deck, entryKey(made.state.deck.entries[0]!), 999));
    made.state.apply(addCard(made.state.deck, made.state.toAdd(cardNamed('Dawn Recruit')), MAIN, 100));
    const view = new SampleHand(made.ctx, () => 0.5);
    view.setVisible(true);
    const el = asFake(view.element);
    expect(text(el, 'de-hand-library')).toContain('1092 cards left');
    expect(text(el, 'de-hand-opening')).toContain('2% of your opening hands have two to four lands');
  });
});

describe('the odds by subtype', () => {
  it('reads the front face only, and no dash or card type as a subtype', () => {
    const twoFaced = { ref: { name: 'Zz Two Faces', set: '', num: '' }, card: indexCard('Zz Two Faces', 'Creature — Human Werewolf // Creature — Werewolf', '{1}{G}') };
    expect(oddsRows([twoFaced, twoFaced], 'Subtype', 1, 7, false).map((r) => r.category)).toEqual(['Human', 'Werewolf']);
  });
});

describe('a split card in the hand', () => {
  it('needs the colors of both halves', () => {
    const split = { ref: { name: 'Twin Paths // Broken Vow', set: '', num: '' }, card: cardNamed('Twin Paths // Broken Vow') };
    const forest = { ref: { name: 'Forest', set: '', num: '' }, card: cardNamed('Forest') };
    expect(handSummary([forest, split]).missing).toEqual(['W']);
  });
});

describe('editing the deck under the hand', () => {
  it('takes a card out of the hand when the deck no longer has it', () => {
    const made = makeCtx();
    made.state.apply(addCard(made.state.deck, made.state.toAdd(cardNamed('Plains')), MAIN, 12));
    made.state.add(cardNamed('Dawn Recruit'), MAIN);
    const view = new SampleHand(made.ctx, () => 0.5);
    view.setVisible(true);
    const el = asFake(view.element);
    const tiles = () => rows(el, 'de-hand-card');
    expect(tiles().filter((t) => t.title === 'Plains').length).toBeGreaterThanOrEqual(6);
    const plains = made.state.deck.entries.find((e) => e.name === 'Plains')!;
    made.state.apply(removeEntry(made.state.deck, entryKey(plains)));
    expect(tiles().filter((t) => t.title === 'Plains')).toEqual([]);
    // The one card the deck has left is in the hand or in the library, once.
    const left = Number(/(\d+) cards? left in the library/.exec(text(el, 'de-hand-library'))![1]);
    expect(tiles().length + left).toBe(1);
  });

  it('keeps as many copies in the hand as the deck still has', () => {
    const made = makeCtx();
    made.state.apply(addCard(made.state.deck, made.state.toAdd(cardNamed('Plains')), MAIN, 12));
    const view = new SampleHand(made.ctx, () => 0.5);
    view.setVisible(true);
    const el = asFake(view.element);
    const plains = made.state.deck.entries.find((e) => e.name === 'Plains')!;
    made.state.apply(setCount(made.state.deck, entryKey(plains), 3));
    expect(rows(el, 'de-hand-card').length).toBe(3);
    expect(text(el, 'de-hand-library')).toContain('0 cards left');
  });
});

describe('the work an edit costs the sample hand', () => {
  it('is two reports, the library’s and the hand’s, and one reading of the library', () => {
    const { state } = opened();
    const before = work.reports;
    let lookups = 0;
    const cardOf = state.cardOf;
    (state as { cardOf: typeof cardOf }).cardOf = (entry) => (lookups++, cardOf(entry));
    state.add(cardNamed('Dawn Recruit'), MAIN);
    expect(work.reports - before).toBe(2);
    // Two rows in the deck: each is looked up once for the library and once for the numbers.
    expect(lookups).toBeLessThanOrEqual(4);
  });
});

describe('the sample hand’s smaller rules', () => {
  it('does not ask for the other color of a hybrid cost', () => {
    const ref = { name: '', set: '', num: '' };
    const hand = [
      { ref, card: cardNamed('Island') },
      { ref, card: indexCard('Zz Hybrid', 'Instant', '{W/U}', '', {}) },
      { ref, card: indexCard('Zz Phyrexian', 'Instant', '{B/P}', '', {}) },
    ];
    expect(handSummary(hand).missing).toEqual([]);
  });

  it('draws from the deck that is open', async () => {
    const made = makeCtx();
    for (let i = 0; i < 12; i++) made.state.add(cardNamed('Plains'), MAIN);
    const view = new SampleHand(made.ctx, () => 0.5);
    view.setVisible(true);
    view.setVisible(false);
    await made.state.newDeck();
    for (let i = 0; i < 12; i++) made.state.add(cardNamed('Island'), MAIN);
    view.setVisible(true);
    asFake(view.element).button('Draw a card').click();
    const names = rows(asFake(view.element), 'de-hand-card').map((t) => t.textContent);
    expect(names.join(' ')).not.toContain('Plains');
  });

  it('keeps the keyboard on the card it marked', () => {
    const made = makeCtx();
    for (let i = 0; i < 20; i++) made.state.add(cardNamed('Plains'), MAIN);
    made.state.deck = { ...made.state.deck, format: 'modern' };
    const view = new SampleHand(made.ctx, () => 0.5);
    view.setVisible(true);
    const el = asFake(view.element);
    el.button('Mulligan').click();
    const focused: unknown[] = [];
    const spy = vi.spyOn(FakeElement.prototype, 'focus').mockImplementation(function (this: FakeElement) {
      focused.push(this);
    });
    rows(el, 'de-hand-card')[0]!.dispatch('keydown', { key: 'Enter', preventDefault: () => {} });
    expect(focused).toEqual([rows(el, 'de-hand-card')[0]]);
    spy.mockRestore();
  });

  it('lights no land bar for a hand of one', () => {
    const made = makeCtx();
    for (let i = 0; i < 20; i++) made.state.add(cardNamed('Plains'), MAIN);
    const view = new SampleHand(made.ctx, () => 0.5);
    view.setVisible(true);
    const el = asFake(view.element);
    const size = el.find('size', (x) => x.getAttribute('aria-label') === 'Sample hand size');
    (size as unknown as { value: string }).value = '1';
    size.dispatch('input');
    el.button('Draw a new sample hand').click();
    expect(el.textContent).not.toContain('This one’s count is lit');
  });
});
