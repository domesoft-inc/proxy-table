// "A creature spell with mana value 4, 5, or 6", "with power 4, 5, or 6": any of these numbers and no other (CR 202.3, 208.1).
import { describe, expect, it } from 'vitest';
import { countNamed, playTable, readCard, readings, written } from './testing/play.js';
import { explainAbility } from './text/explain.js';

const words = (text: string): string[] => {
  const s = written('Test Card', 'Enchantment', '{1}', text);
  return s.extra.map((a, i) => (readings(s)[i] === 'understood' ? explainAbility(a) : 'by hand'));
};

describe('read, and near misses left by hand', () => {
  it.each([
    ['Whenever you cast a creature spell with mana value 4, 5, or 6, create a Treasure token.', 'Whenever you cast a creature spell with mana value 4, 5, or 6, create a Treasure token.'],
    ['Whenever you cast a creature spell with power 4, 5, or 6, create a Treasure token.', 'Whenever you cast a creature spell with power 4, 5, or 6, create a Treasure token.'],
    ['Whenever you cast a creature spell with power 4 or 5, create a Treasure token.', 'Whenever you cast a creature spell with power 4 or 5, create a Treasure token.'],
    ['Whenever you cast a creature spell with mana value 4, 5, and 6, create a Treasure token.', 'by hand'],
  ])('%s', (text, says) => expect(words(text)).toStrictEqual([says]));
});

describe('at the table', () => {
  it.each([[3, 0], [4, 1], [5, 1], [6, 1], [7, 0]])('power %i', (power, made) => {
    const t = playTable({ players: 2, battlefield: [[readCard('Test Watcher', 'Enchantment', '{1}', 'Whenever you cast a creature spell with power 4, 5, or 6, create a Treasure token.')], []],
      hands: [[readCard('Test Beast', 'Creature — Beast', '{1}', '', power + '/1')], []] });
    t.cast(0, 'Test Beast');
    expect(countNamed(t, 'Treasure')).toBe(made);
  });
});
