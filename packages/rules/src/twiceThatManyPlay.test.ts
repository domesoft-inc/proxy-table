// "Twice that many", "twice that much": of the number the event or the instruction before gave (CR 608.2c, 608.2h).
import { describe, expect, it } from 'vitest';
import { countNamed, countersOf, fight, playTable, readCard, readings, written } from './testing/play.js';
import { basic } from './testing/scenario.js';
import { explainAbility } from './text/explain.js';

const words = (text: string): string[] => {
  const s = written('Test Card', 'Creature — Bear', '{1}', text, { pt: '2/2' });
  return s.extra.map((a, i) => (readings(s)[i] === 'understood' ? explainAbility(a) : 'by hand'));
};

describe('read, and near misses left by hand', () => {
  it.each([
    ['Whenever this creature deals combat damage to a player, create twice that many Treasure tokens.', 'Whenever ~ deals combat damage to a player, create twice that many Treasure tokens.'],
    ['Whenever you gain life, target opponent loses twice that much life.', 'Whenever you gain life, target opponent loses twice that much life.'],
    ['When this creature enters, you may pay {2} any number of times. When you pay this cost one or more times, put that many +1/+1 counters on this creature, then create twice that many Treasure tokens.',
      'When ~ enters, you may pay {2} any number of times. When you pay this cost one or more times, put that many +1/+1 counters on ~, then create twice that many Treasure tokens.'],
    // Nothing said how many.
    ['When this creature enters, draw twice that many cards.', 'by hand'],
    ['Whenever this creature deals combat damage to a player, create thrice that many Treasure tokens.', 'by hand'],
  ])('%s', (text, says) => expect(words(text)).toStrictEqual([says]));
});

describe('at the table', () => {
  it('twice the damage dealt', () => {
    const t = playTable({ players: 2, battlefield: [[readCard('Test Raider', 'Creature — Bear', '{1}', 'Whenever this creature deals combat damage to a player, create twice that many Treasure tokens.', '3/3')], []] });
    fight(t, [['Test Raider', 1]]);
    expect(countNamed(t, 'Treasure')).toBe(6);
  });
  it('twice how many counters were removed, and none of a removal of none', () => {
    const feeder = readCard('Test Feeder', 'Creature — Bear', '{0}', 'When this creature enters, you may remove any number of +1/+1 counters from among creatures you control. If you do, put twice that many +1/+1 counters on this creature.', '1/1');
    for (const n of [3, 0]) {
      const t = playTable({ players: 2, hands: [[feeder], []], battlefield: [[readCard('Test Host', 'Creature — Bear', '{1}', '', '1/1')], []], libraries: [[basic('Forest')], []] });
      t.sc.find('Test Host').counters['+1/+1'] = 4;
      t.cast(0, 'Test Feeder', (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : p.body.k === 'chooseNumber' ? { k: 'chooseNumber', n } : p.body.k === 'divide' ? { k: 'divide', amounts: [n] } : undefined));
      expect([countersOf(t, 'Test Host'), countersOf(t, 'Test Feeder')]).toStrictEqual([4 - n, 2 * n]);
    }
  });
});
