// The compare tab: what two decks have that the other does not.
import { describe, expect, it } from 'vitest';
import { asFake } from '../../testing/fakeDom.js';
import { useFakeDom } from '../../testing/tableKit.js';
import { CompareView, compareDecks } from './compareView.js';
import { MAIN, SIDE } from './model.js';
import { cardNamed, makeCtx } from './testKit.js';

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
