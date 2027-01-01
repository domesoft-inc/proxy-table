// "Search your library for any number of creature cards with total mana value 6 or less" (CR 701.23a).
import { describe, expect, it } from 'vitest';
import type { PlayTable } from './testing/play.js';
import { aimAt, both, pick, playTable, readCard, readings, written } from './testing/play.js';
import { explainAbility } from './text/explain.js';

const words = (text: string): string[] => {
  const s = written('Test Card', 'Creature — Bear', '{1}', text, { pt: '2/2' });
  return s.extra.map((a, i) => (readings(s)[i] === 'understood' ? explainAbility(a) : 'by hand'));
};
const HULK = 'When this creature dies, search your library for any number of creature cards with total mana value 6 or less, put them onto the battlefield, then shuffle.';
const beast = (name: string, mv: number) => readCard(name, 'Creature — Beast', '{' + mv + '}', '', '1/1');

describe('read, and near misses left by hand', () => {
  it.each([
    [HULK, 'When ~ dies, search your library for any number of creature cards with total mana value 6 or less, put them onto the battlefield. Shuffle your library.'],
    ['When this creature dies, search your library for a creature card with total mana value 6 or less, put it onto the battlefield, then shuffle.', 'by hand'],
    ['When this creature dies, search your library for any number of creature cards with total mana value X or less, put them onto the battlefield, then shuffle.', 'by hand'],
    ['When this creature dies, search your library for any number of creature cards with total mana value 6 or more, put them onto the battlefield, then shuffle.', 'by hand'],
  ])('%s', (text, says) => expect(words(text)).toStrictEqual([says]));
});

describe('at the table', () => {
  const go = (names: string[]): PlayTable => {
    const t = playTable({ hands: [[readCard('Test Kill', 'Instant', '{B}', 'Destroy target creature.')], []], battlefield: [[readCard('Test Hulk', 'Creature — Beast', '{7}', HULK, '6/6')], []],
      libraries: [[beast('Test Ant', 1), beast('Test Ox', 5), beast('Test Elk', 6), readCard('Test Rock', 'Artifact', '{1}', '')], []] });
    t.cast(0, 'Test Kill', both(aimAt(['Test Hulk']), names.length === 0 ? () => undefined : pick(...names)));
    return t;
  };
  it('finds any that come to 6 or less between them', () => {
    const t = go(['Test Ant', 'Test Ox']);
    expect(t.names(t.sc.state.zones.battlefield).sort()).toEqual(['Test Ant', 'Test Ox']);
    expect(t.names(t.sc.state.zones.library[0]!).sort()).toEqual(['Test Elk', 'Test Rock']);
    const asked = t.asked.filter((p) => p.body.k === 'chooseObjects');
    expect(asked).toHaveLength(1);
    expect(asked[0]).toMatchObject({ seat: 0, private: true, body: { min: 0, atMost: { stat: 'manaValue', n: 6 } } });
    expect(t.asked.some((p) => p.body.k === 'resolveByHand')).toBe(false);
  });
  it('refuses more, and may find none', () => {
    expect(() => go(['Test Ant', 'Test Elk'])).toThrow(/total mana value 7/);
    expect(go([]).sc.state.zones.battlefield).toHaveLength(0);
  });
});
