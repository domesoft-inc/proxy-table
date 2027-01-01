// "If its power is exactly 20", "if it has exactly four +1/+1 counters on it", "as long as there is exactly one tide counter on ~" (CR 208.1, 122.1).
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import type { PlayTable } from './testing/play.js';
import { aimAt, both, countersOf, fight, pick, playTable, readCard, readings, say, written } from './testing/play.js';
import { explainAbility } from './text/explain.js';

const words = (text: string): string[] => {
  const s = written('Test Card', 'Creature — Bear', '{1}', text, { pt: '2/2' });
  return s.extra.map((a, i) => (readings(s)[i] === 'understood' ? explainAbility(a) : 'by hand'));
};
const OATH = 'Whenever this creature deals combat damage to a player, if it has fewer than two +1/+1 counters on it, put a +1/+1 counter on it. Then if it has exactly two +1/+1 counters on it, search your library for a card, put it into your hand, then shuffle.';
const byHand = (t: PlayTable): number => t.asked.filter((p) => p.body.k === 'resolveByHand').length;
const bear = (name: string) => readCard(name, 'Creature — Bear', '{1}', '', '2/2');

describe('read, and near misses left by hand', () => {
  it.each([
    ['As long as there is exactly one tide counter on this creature, it gets -1/-1.', '~ gets -1/-1 as long as ~ has exactly 1 tide counter on it.'],
    ['Whenever you gain life, this creature explores. Then destroy all other creatures if its power is exactly 20.', 'Whenever you gain life, ~ explores. If its power is equal to 20, destroy each other creature.'],
    ['Whenever you gain life, destroy all other creatures if its power is roughly 20.', 'by hand'],
    ['As long as there is precisely one tide counter on this creature, it gets -1/-1.', 'by hand'],
  ])('%s', (text, says) => expect(words(text)).toStrictEqual([says]));
});

describe('at the table', () => {
  it.each([[2, 1], [3, 2], [1, 2]])('power %i before it explores: %i left', (power, left) => {
    const amy = readCard('Test Amy', 'Creature — Vampire', '{1}', 'Whenever you gain life, this creature explores. Then destroy all other creatures if its power is exactly 3.', power + '/3');
    const t = playTable({ hands: [[readCard('Test Sip', 'Instant', '{W}', 'You gain 1 life.')], []], battlefield: [[amy], [bear('Test Bear')]], libraries: [[readCard('Test Idea', 'Sorcery', '{U}', 'Draw a card.')], []] });
    t.cast(0, 'Test Sip', say(false));
    expect([t.sc.state.zones.battlefield.length, countersOf(t, 'Test Amy'), byHand(t)]).toEqual([left, 1, 0]);
  });
  it('searches when the second counter goes on, not at the first, and does not trigger with two on it already (CR 603.4)', () => {
    const knight = (n: number) => {
      const s = readCard('Test Oath', 'Creature — Knight', '{1}', OATH, '2/2');
      const t = playTable({ hands: [[readCard('Test Grow', 'Instant', '{G}', 'Put ' + (n === 1 ? 'a +1/+1 counter' : 'two +1/+1 counters') + ' on target creature.')], []], battlefield: [[s], []], libraries: [[bear('Test Find'), bear('Test Other')], []] });
      if (n > 0) t.cast(0, 'Test Grow', aimAt(['Test Oath']));
      fight(t, [['Test Oath', 1]], [], both(pick('Test Find')));
      return [countersOf(t, 'Test Oath'), t.names(t.sc.state.zones.hand[0]!).includes('Test Find'), byHand(t)];
    };
    expect([knight(0), knight(1), knight(2)]).toEqual([[1, false, 0], [2, true, 0], [2, false, 0]]);
  });
  it('a static ability follows the count', () => {
    const crab = readCard('Test Crab', 'Creature — Homarid', '{1}', 'This creature enters with a tide counter on it.\nAs long as there is exactly one tide counter on this creature, it gets -1/-1.\n{1}: Put a tide counter on this creature.', '2/2');
    const t = playTable({ hands: [[crab], []] });
    t.cast(0, 'Test Crab');
    const power = () => chars(t.sc.state, t.sc.lib, t.sc.id('Test Crab')).power;
    expect(power()).toBe(1);
    t.activate(0, 'Test Crab', chars(t.sc.state, t.sc.lib, t.sc.id('Test Crab')).abilities.findIndex((a) => a.ir.kind === 'activated'));
    expect(power()).toBe(2);
  });
});
