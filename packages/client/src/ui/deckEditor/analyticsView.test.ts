// The analytics tab on the fake DOM: what its tiles count.
import { describe, expect, it } from 'vitest';
import { asFake, type FakeElement } from '../../testing/fakeDom.js';
import { useFakeDom } from '../../testing/tableKit.js';
import { AnalyticsView } from './analyticsView.js';
import { MAIN, MAYBE, SIDE, addCard } from './model.js';
import { cardNamed, makeCtx } from './testKit.js';

useFakeDom();

const rowsOf = (root: FakeElement, cls: string): FakeElement[] => root.elements().filter((el) => el.classList.contains(cls));
const shown = (made: ReturnType<typeof makeCtx>) => {
  const view = new AnalyticsView(made.ctx);
  view.setVisible(true);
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
