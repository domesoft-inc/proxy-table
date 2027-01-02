// "Look at the top four cards of your library. You may exile a nonland card from among them. Put the rest on the
// bottom of your library in a random order. You may cast the exiled card without paying its mana cost." (CR 701.20, 608.2c, 608.2g).
import { describe, expect, it } from 'vitest';
import type { PlayTable } from './testing/play.js';
import { both, countNamed, pick, playTable, readCard, readings, say, written } from './testing/play.js';
import { explainAbility } from './text/explain.js';

const words = (text: string): string[] => {
  const s = written('Test Card', 'Creature — Bear', '{1}', text, { pt: '2/2' });
  return s.extra.map((a, i) => (readings(s)[i] === 'understood' ? explainAbility(a) : 'by hand'));
};
const byHand = (t: PlayTable): number => t.asked.filter((p) => p.body.k === 'resolveByHand').length;
const bear = (name: string, type = 'Creature — Bear') => readCard(name, type, '{5}', '', '2/2');
const LOOK = 'When this creature enters, look at the top three cards of your library. You may exile a ';
const REST = ' card from among them. Put the rest on the bottom of your library in a random order. ';

describe('read, and near misses left by hand', () => {
  it.each([
    [LOOK + 'nonland' + REST + 'You may cast the exiled card without paying its mana cost.', 'When ~ enters, look at the top three cards of your library. You may exile a nonland card from among them. Put the rest on the bottom of your library in a random order. You may cast it without paying its mana cost.'],
    [LOOK + 'legendary creature' + REST + 'Until end of turn, you may cast the exiled card without paying its mana cost.', 'When ~ enters, look at the top three cards of your library. You may exile a legendary creature card from among them. Put the rest on the bottom of your library in a random order. You may cast it this turn without paying its mana cost.'],
    // Nothing says what becomes of the others, and "a card face down" is another thing.
    [LOOK + 'nonland card from among them. You may cast the exiled card without paying its mana cost.', 'by hand'],
    ['When this creature enters, look at the top three cards of your library. You may exile a nonland card from among them face down. Put the rest on the bottom of your library in a random order.', 'by hand'],
  ])('%s', (text, says) => expect(words(text)).toStrictEqual([says]));
});

describe('at the table', () => {
  const zones = (t: PlayTable) => [t.names(t.sc.state.zones.exile), t.names(t.sc.state.zones.library[0]!).length, byHand(t)];
  const seer = (after: string, kind = 'nonland') => readCard('Test Seer', 'Creature — Seer', '{1}', LOOK + kind + REST + after, '1/1');
  const cards = () => [bear('Test Far'), bear('Test Find'), readCard('Test Field', 'Land', '', ''), bear('Test Deep')];
  const NOW = 'You may cast the exiled card without paying its mana cost.';
  it('casts the card taken at once, the others under the library', () => {
    const t = playTable({ hands: [[seer(NOW)], []], libraries: [cards(), []] });
    t.cast(0, 'Test Seer', both(pick('Test Find'), say(true)));
    expect([countNamed(t, 'Test Find'), ...zones(t)]).toEqual([1, [], 3, 0]);
    // A land is not offered.
    const offered = t.asked.find((p) => p.body.k === 'chooseObjects');
    expect(offered?.body.k === 'chooseObjects' && offered.body.from.length).toBe(2);
  });
  it('stays in exile when it is not cast; nothing is asked when nothing is taken', () => {
    const t = playTable({ hands: [[seer(NOW)], []], libraries: [cards(), []] });
    t.cast(0, 'Test Seer', both(pick('Test Find'), say(false)));
    expect([countNamed(t, 'Test Find'), ...zones(t)]).toEqual([0, ['Test Find'], 3, 0]);
    const none = playTable({ hands: [[seer(NOW)], []], libraries: [cards(), []] });
    none.cast(0, 'Test Seer', (p) => (p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: [] } : undefined));
    expect([none.sc.state.zones.battlefield.length, ...zones(none)]).toEqual([1, [], 4, 0]);
  });
  it('may be cast later in the turn', () => {
    const t = playTable({ hands: [[seer('Until end of turn, you may cast the exiled card without paying its mana cost.', 'creature')], []], libraries: [cards(), []] });
    t.cast(0, 'Test Seer', pick('Test Find'));
    expect(zones(t)).toEqual([['Test Find'], 3, 0]);
    t.cast(0, 'Test Find');
    expect([countNamed(t, 'Test Find'), ...zones(t)]).toEqual([1, [], 3, 0]);
  });
  it('an empty library: nothing happens', () => {
    const t = playTable({ hands: [[seer(NOW)], []], libraries: [[], []] });
    t.cast(0, 'Test Seer');
    expect(zones(t)).toEqual([[], 0, 0]);
  });
});
