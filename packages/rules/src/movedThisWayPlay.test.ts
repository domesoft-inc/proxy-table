// "Whenever one or more nonland cards are milled, ... that many", "where X is the number of nonland cards milled this way",
// "whenever you discard one or more cards, ... for each card discarded this way": how many the event was of (CR 603.2c, 701.17a).
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import type { Chooser, PlayTable } from './testing/play.js';
import { aimAt, countersOf, countNamed, fight, playTable, readCard, readings, say, written } from './testing/play.js';
import { explainAbility } from './text/explain.js';

const words = (text: string): string[] => {
  const s = written('Test Card', 'Creature — Bear', '{1}', text, { pt: '2/2' });
  return s.extra.map((a, i) => (readings(s)[i] === 'understood' ? explainAbility(a) : 'by hand'));
};
const byHand = (t: PlayTable): number => t.asked.filter((p) => p.body.k === 'resolveByHand').length;
const idea = () => readCard('Test Idea', 'Sorcery', '{U}', 'Draw a card.');
const land = () => readCard('Test Field', 'Land', '', '');
const bears = () => ['Test Bear', 'Test Ox', 'Test Elk'].map((n) => readCard(n, 'Creature — Beast', '{1}', '', '2/2'));

describe('read, and near misses left by hand', () => {
  it.each([
    ['Whenever one or more nonland cards are milled, draw that many cards.', 'Whenever a player mills one or more nonland cards, draw that many cards.'],
    ['Whenever you discard one or more cards, this creature gets +2/+0 until end of turn for each card discarded this way.', 'Whenever you discard one or more cards, ~ gets +X/+0 until end of turn, where X is twice that many.'],
    // Of another kind than the event speaks of; of another deed; of an event that counts nothing.
    ['Whenever one or more nonland cards are milled, draw cards equal to the number of land cards milled this way.', 'by hand'],
    ['Whenever you discard one or more cards, draw a card for each card milled this way.', 'by hand'],
    ['Whenever you discard a card, draw that many cards.', 'by hand'],
    ['Whenever one or more nonland cards are milled, exile it.', 'by hand'],
  ])('%s', (text, says) => expect(words(text)).toStrictEqual([says]));
});

describe('at the table', () => {
  const grind = (name = 'Test Grind') => readCard(name, 'Instant', '{1}', 'Each player mills two cards.');
  const all: Chooser = (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: p.body.legal.map((l, i) => l.slice(0, (p.body.k === 'targets' && p.body.reqs[i]?.max) || 0)) } : undefined);
  it('up to as many targets as nonland cards were milled, over all players at once', () => {
    const moth = readCard('Test Moth', 'Creature — Insect', '{1}', 'Whenever one or more nonland cards are milled, put a +1/+1 counter on each of up to X target creatures, where X is the number of nonland cards milled this way.', '3/3');
    const play = (mine: ReturnType<typeof land>[], theirs: ReturnType<typeof land>[]) => {
      const t = playTable({ hands: [[grind()], []], battlefield: [[moth], bears()], libraries: [[...mine, idea()], [...theirs, idea()]] });
      t.cast(0, 'Test Grind', all);
      return [t.sc.state.zones.battlefield.filter((id) => (t.sc.state.objects[id]?.counters['+1/+1'] ?? 0) > 0).length, byHand(t)];
    };
    expect([play([idea(), land()], [idea(), idea()]), play([idea(), land()], [land(), land()]), play([land(), land()], [land(), land()])]).toEqual([[3, 0], [1, 0], [0, 0]]);
  });
  it('that many tokens, once each turn', () => {
    const beast = readCard('Test Beast', 'Creature — Zombie', '{1}', 'Whenever one or more nonland cards are milled, you may create that many 2/2 black Zombie creature tokens. Do this only once each turn.', '3/3');
    const t = playTable({ hands: [[grind(), grind('Test Again')], []], battlefield: [[beast], []], libraries: [[idea(), land(), idea(), idea(), idea()], [idea(), idea(), idea(), idea(), idea()]] });
    t.cast(0, 'Test Grind', say(true));
    expect([t.sc.state.zones.battlefield.length, byHand(t)]).toEqual([4, 0]);
    t.cast(0, 'Test Again', say(true));
    expect([t.sc.state.zones.battlefield.length, byHand(t)]).toEqual([4, 0]);
  });
  it('for each card discarded, and the target draws a card with its damage', () => {
    const shark = readCard('Test Shark', 'Creature — Shark', '{1}', 'Whenever you discard one or more cards, target creature gets +2/+0 until end of turn for each card discarded this way. Whenever that creature deals combat damage to a player this turn, you draw a card.', '1/1');
    const t = playTable({ hands: [[readCard('Test Waste', 'Instant', '{1}', 'Discard two cards.'), land(), land()], []], battlefield: [[shark, ...bears()], []], libraries: [[idea(), idea()], []] });
    t.cast(0, 'Test Waste', aimAt(['Test Bear']));
    expect([chars(t.sc.state, t.sc.lib, t.sc.id('Test Bear')).power, chars(t.sc.state, t.sc.lib, t.sc.id('Test Ox')).power]).toEqual([6, 2]);
    fight(t, [['Test Bear', 1], ['Test Ox', 1]], []);
    expect([t.life(1), t.names(t.sc.state.zones.hand[0]!), countersOf(t, 'Test Bear'), countNamed(t, 'Test Bear'), byHand(t)]).toEqual([32, ['Test Idea'], 0, 1, 0]);
  });
});
