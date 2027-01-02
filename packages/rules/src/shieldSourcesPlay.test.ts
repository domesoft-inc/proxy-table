// Which sources a one-turn shield stops, said by colour or kind (CR 609.7, 615.1), and shields for all players.
import { describe, expect, it } from 'vitest';
import { aimAt, countNamed, fight, playTable, readCard, readings, written } from './testing/play.js';

const bolt = readCard('Test Spark', 'Instant', '{R}', '~ deals 3 damage to any target.');
const chill = readCard('Test Chill', 'Instant', '{U}', '~ deals 3 damage to any target.');
const human = written('Test Human', 'Creature — Human', '{R}', '', { pt: '2/2' });
const ox = written('Test Ox', 'Creature — Ox', '{G}', '', { pt: '3/3' });
const shield = (text: string) => readCard('Test Fog', 'Instant', '{W}', text);

describe('shields against some sources', () => {
  it('"by black or red sources", also said one after the other: spells and permanents of those colours, to anyone', () => {
    for (const text of ['Prevent all damage that would be dealt this turn by black or red sources.', 'Prevent all damage that black sources and red sources would deal this turn.']) {
      const t = playTable({ hands: [[shield(text), bolt, chill], []], battlefield: [[human, ox], []] });
      t.cast(0, 'Test Fog');
      t.cast(0, 'Test Spark', aimAt([1]));
      expect(t.life(1)).toBe(40);
      t.cast(0, 'Test Chill', aimAt([1]));
      expect(t.life(1)).toBe(37);
      fight(t, [['Test Human', 1], ['Test Ox', 1]]);
      expect(t.life(1)).toBe(34);
    }
  });
  it('"by non-Human sources" stops spells too', () => {
    const t = playTable({ hands: [[shield('Prevent all damage that would be dealt this turn by non-Human sources.'), bolt], []], battlefield: [[human, ox], []] });
    t.cast(0, 'Test Fog');
    t.cast(0, 'Test Spark', aimAt([1]));
    fight(t, [['Test Human', 1], ['Test Ox', 1]]);
    expect(t.life(1)).toBe(38);
  });
  it('"to players": every player, no creature', () => {
    const t = playTable({ hands: [[shield('Prevent all damage that creatures would deal to players this turn.'), bolt, chill], []], battlefield: [[human], [ox]] });
    t.cast(0, 'Test Fog');
    t.cast(0, 'Test Chill', aimAt([0]));
    t.cast(0, 'Test Spark', aimAt(['Test Ox']));
    fight(t, [['Test Human', 1]]);
    expect([t.life(0), t.life(1), countNamed(t, 'Test Ox')]).toEqual([37, 40, 0]);
  });
  it('"to you and creatures you control ... by creatures"', () => {
    const t = playTable({ hands: [[shield('Prevent all damage that would be dealt to you and creatures you control this turn by creatures.'), bolt], []], battlefield: [[human], [ox]] });
    t.cast(0, 'Test Fog');
    t.cast(0, 'Test Spark', aimAt([0]));
    expect(t.life(0)).toBe(37);
    fight(t, [['Test Human', 1]], [['Test Ox', 'Test Human']]);
    expect([countNamed(t, 'Test Human'), t.sc.find('Test Ox').damage]).toEqual([1, 2]);
  });
  it('leaves sources it cannot judge', () => {
    expect(readings(written('Test Odd', 'Instant', '{W}', 'Prevent all damage that would be dealt this turn by odd sources.'))).not.toEqual(['understood']);
  });
});
