// The analytics tab on the fake DOM: what its tiles count.
import { afterEach, describe, expect, it } from 'vitest';
import { asFake, type FakeElement } from '../../testing/fakeDom.js';
import { useFakeDom } from '../../testing/tableKit.js';
import { AnalyticsView } from './analyticsView.js';
import { DbView } from './dbView.js';
import { work } from './deckReport.js';
import { DeckView } from './deckView.js';
import { MAIN, MAYBE, SIDE, addCard, setName } from './model.js';
import { makeCtx } from './ctxKit.js';
import { CARDS, cardNamed, testIndex } from './testKit.js';

useFakeDom();

// A view left showing would redraw after its test is over.
const open: AnalyticsView[] = [];
afterEach(() => open.splice(0).forEach((view) => view.setVisible(false)));

const rowsOf = (root: FakeElement, cls: string): FakeElement[] => root.elements().filter((el) => el.classList.contains(cls));
const shown = (made: ReturnType<typeof makeCtx>) => {
  const view = new AnalyticsView(made.ctx);
  view.setVisible(true);
  open.push(view);
  const el = asFake(view.element);
  return { view, el, tiles: () => rowsOf(el, 'de-stat').map((s) => s.textContent) };
};
/** A deck row for a name the card database does not have, as an import leaves it. */
const unknown = (made: ReturnType<typeof makeCtx>, name: string, count: number): void => void made.state.apply(addCard(made.state.deck, { name, set: '', num: '' }, MAIN, count));
const lands = (made: ReturnType<typeof makeCtx>, count: number): void => void made.state.apply(addCard(made.state.deck, made.state.toAdd(cardNamed('Plains')), MAIN, count));

describe('a deck with cards the card database does not have', () => {
  it('counts them as cards and says how many there are', () => {
    const made = makeCtx();
    lands(made, 10);
    unknown(made, 'Zz Not Synced', 30);
    const { el, tiles } = shown(made);
    expect(tiles().slice(0, 2)).toEqual(['40cards', '10lands25%']);
    expect(rowsOf(el, 'de-unknown').map((x) => x.textContent).join(' ')).toContain('30 cards are not in your card database');
  });

  it('says nothing of the kind for a deck that is all known', () => {
    const made = makeCtx();
    lands(made, 10);
    expect(rowsOf(shown(made).el, 'de-unknown')).toEqual([]);
  });
});

describe('a deck with cards that bring in a card from outside the game', () => {
  const withText = (name: string, text: string) => ({ ...cardNamed('Dawn Recruit'), name, text, printings: [] });
  const cards = [...CARDS, withText('Zz Wisher', 'When Zz Wisher enters, you may reveal a sorcery card you own from outside the game and put it into your hand.'), withText('Zz Pupil', 'When Zz Pupil enters, learn.'), withText('Zz Speaker', 'When Zz Speaker enters, ask a person outside the game if they like it.')];
  const noteFor = (...names: string[]) => {
    const made = makeCtx(testIndex(cards));
    lands(made, 10);
    for (const name of names) made.state.add(cards.find((c) => c.name === name)!, MAIN);
    return rowsOf(shown(made).el, 'de-outside').map((x) => x.textContent);
  };
  it('tells of the house rule, naming them, found by what the game does with them', () => {
    const [note, ...more] = noteFor('Zz Wisher', 'Zz Pupil', 'Zz Speaker');
    expect(more).toEqual([]);
    expect(note).toContain('Zz Wisher, Zz Pupil: these cards let you bring in a card');
    expect(note).not.toContain('Zz Speaker');
    for (const said of ['house rule', 'outside your commander’s colors', 'already in this deck', 'on this computer']) expect(note).toContain(said);
  });
  it('says nothing for a deck without one', () => {
    expect(noteFor('Zz Speaker', 'Dawn Recruit')).toEqual([]);
  });
});

describe('the casting odds of a card with two costs', () => {
  const said = (name: string) => {
    const made = makeCtx();
    lands(made, 10);
    made.state.add(cardNamed(name), MAIN);
    return shown(made).el.textContent.includes('judged here by its first half only');
  };
  it('says which half is judged when the deck has one, and nothing otherwise', () => {
    expect(said('Twin Paths // Broken Vow')).toBe(true);
    // A card that turns over has one cost, in the demand as well.
    expect(said('Moon Hermit')).toBe(false);
    expect(said('Dawn Recruit')).toBe(false);
  });
});

describe('the table of colors and mana', () => {
  it('shades each column against its own largest number', () => {
    const made = makeCtx();
    lands(made, 10);
    made.state.apply(addCard(made.state.deck, made.state.toAdd(cardNamed('Island')), MAIN, 5));
    made.state.add(cardNamed('Dawn Recruit'), MAIN);
    made.state.add(cardNamed('Tidecaller Adept'), MAIN);
    const cell = (title: string): string => {
      const button = shown(made).el.elements().find((x) => x.getAttribute('aria-label')?.startsWith(title))!;
      return String((button.parentNode as unknown as { style: { background: string } }).style.background);
    };
    // One white and one blue card ask: both are the most there is, however many lands there are.
    expect(cell('Cards asking for White')).toContain(' 75%');
    expect(cell('Cards asking for Blue')).toContain(' 75%');
    // The lands are shaded as before where one color has the most of them.
    expect(cell('Lands making White')).toContain(' 75%');
    expect(cell('Lands making Blue')).toContain(' 38%');
  });
});

describe('the tooltip', () => {
  it('is under the pointer, and over it at the bottom of the window', () => {
    const made = makeCtx();
    lands(made, 10);
    const { el } = shown(made);
    const tip = el.find('tooltip', (x) => x.classList.contains('de-tip'));
    tip.getBoundingClientRect = () => ({ width: 100, height: 60 });
    const cell = rowsOf(el, 'de-heat-open')[0]!.parentNode as unknown as FakeElement;
    const top = (clientY: number): string => (cell.dispatch('mousemove', { clientX: 10, clientY }), String((tip as unknown as { style: { top: string } }).style.top));
    expect(top(100)).toBe('116px');
    // The window is 800 high: the last place under the pointer, and the first over it.
    expect(top(724)).toBe('740px');
    expect(top(725)).toBe('657px');
  });
});

describe('a section', () => {
  it('folds and opens from its heading, which says which it is', () => {
    const made = makeCtx();
    lands(made, 10);
    const { el } = shown(made);
    const section = el.find('mana', (x) => x.classList.contains('de-an-section') && x.dataset.section === 'mana');
    const head = section.find('heading', (x) => x.classList.contains('de-an-fold'));
    const grid = section.find('grid', (x) => x.classList.contains('de-an-grid'));
    const state = () => [grid.hidden, head.getAttribute('aria-expanded')];
    expect(state()).toEqual([false, 'true']);
    head.click();
    expect(state()).toEqual([true, 'false']);
    head.click();
    expect(state()).toEqual([false, 'true']);
  });
});

describe('Include Sideboard', () => {
  it('adds the sideboard, and never the token list or the maybeboard', () => {
    const made = makeCtx();
    lands(made, 10);
    made.state.add(cardNamed('Spirit'), MAIN);
    made.state.add(cardNamed('Dawn Recruit'), MAYBE);
    made.state.add(cardNamed('Stormcrown Titan'), SIDE);
    expect(made.state.deck.entries.map((e) => e.zone)).toEqual(['main', 'tokens', 'maybe', 'side']);
    made.state.setPref('includeSideboard', true);
    const { tiles } = shown(made);
    expect(tiles().slice(0, 2)).toEqual(['11cards', '10lands91%']);
    expect(tiles()[7]).toBe('1creatures9%');
  });
});

describe('the work an edit costs', () => {
  it('builds the deck’s numbers once for analytics, the strip over the pictures and the database’s "short of"', () => {
    const made = makeCtx();
    lands(made, 10);
    made.state.addAsCommander(cardNamed('Captain Ilsa Vane'));
    const { view } = shown(made);
    // The picture view follows the deck by itself; the database is told, as the editor tells it.
    const pictures = new DeckView(made.ctx);
    const db = new DbView(made.ctx, { viewportHeight: () => 280 });
    const before = work.reports;
    made.state.add(cardNamed('Dawn Recruit'), MAIN);
    view.draw();
    db.deckChanged();
    // One report of the deck and one of its library (the deck without its commander), whoever asks.
    expect(work.reports - before).toBe(2);
    expect(rowsOf(asFake(pictures.element), 'de-dv-stat')[0]!.textContent).toBe('12cards');
  });

  it('builds nothing again for a change that leaves the cards alone', () => {
    const made = makeCtx();
    lands(made, 10);
    const { view, tiles } = shown(made);
    const before = work.reports;
    made.state.apply(setName(made.state.deck, 'Another name'));
    view.draw();
    expect(work.reports).toBe(before);
    expect(tiles()[0]).toBe('10cards');
  });

  it('deals the sample games once for the same cards, and again when they change', () => {
    const made = makeCtx();
    lands(made, 10);
    made.state.add(cardNamed('Dawn Recruit'), MAIN);
    made.state.add(cardNamed('Stormcrown Titan'), SIDE);
    const { view, el, tiles } = shown(made);
    const odds = (): string => el.find('odds', (x) => x.classList.contains('de-an-section') && x.dataset.section === 'odds').textContent;
    const [games, first] = [work.games, odds()];
    made.state.apply(setName(made.state.deck, 'Another name'));
    view.draw();
    const include = el.find('Include Sideboard', (x) => x.getAttribute('type') === 'checkbox' || (x as unknown as { type?: string }).type === 'checkbox');
    (include as unknown as { checked: boolean }).checked = true;
    include.dispatch('change');
    // The sideboard is counted now, but it is not in the games: those stand as they were dealt.
    expect(tiles()[0]).toBe('12cards');
    expect(work.games).toBe(games);
    expect(odds()).toBe(first);
    made.state.add(cardNamed('Ember Volley'), MAIN);
    view.draw();
    // Both kinds of game, casting on time and playing out, each once.
    expect(work.games - games).toBe(2);
    expect(odds()).not.toBe(first);
    made.state.undo();
    view.draw();
    expect(odds()).toBe(first);
  });

  it('redraws only the curve when it is split another way', () => {
    const made = makeCtx();
    lands(made, 3);
    made.state.add(cardNamed('Dawn Recruit'), MAIN);
    const { el } = shown(made);
    const section = (id: string): FakeElement => el.find(id, (x) => x.classList.contains('de-an-section') && x.dataset.section === id);
    const mana = section('mana').find('grid', (x) => x.classList.contains('de-an-grid')).childNodes[0];
    const before = work.reports;
    section('curve').button('Type').click();
    expect(work.reports).toBe(before);
    expect(section('mana').find('grid', (x) => x.classList.contains('de-an-grid')).childNodes[0]).toBe(mana);
    expect(section('curve').button('Type').getAttribute('aria-pressed')).toBe('true');
    expect(section('curve').button('Color').getAttribute('aria-pressed')).toBe('false');
  });
});
