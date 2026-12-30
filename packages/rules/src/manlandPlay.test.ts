// Lands that become creatures (CR 205.1b, 613.1), from invented card text to the table.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { playTable, readings, written } from './testing/play.js';

const walker = () => written('Walking Keep', 'Land', '', '{1}: Until end of turn, this land becomes a 4/3 creature with vigilance and all creature types. It\'s still a land.');
const statue = () => written('Standing Statue', 'Land', '', '{2}: This land becomes a 3/3 Golem artifact creature that\'s still a land.');
const warded = () => written('Guarded Keep', 'Land', '', '{1}: Until end of turn, this land becomes a 7/7 blue Giant creature with ward {3}. It\'s still a land.');

const animate = (name: string, card = walker()) => {
  const t = playTable({ battlefield: [[card], []] });
  t.activate(0, name, 0);
  return chars(t.sc.state, t.sc.lib, t.sc.id(name));
};

describe('lands that become creatures', () => {
  it('reads each in full', () => {
    for (const c of [walker(), statue(), warded()]) expect(readings(c), c.card.name).toStrictEqual(['understood']);
  });
  it('becomes a creature of every creature type and stays a land', () => {
    const d = animate('Walking Keep');
    expect(d.types).toStrictEqual(expect.arrayContaining(['land', 'creature']));
    expect([d.power, d.toughness]).toStrictEqual([4, 3]);
    expect(d.keywords).toContain('vigilance');
    expect(d.everyCreatureType).toBe(true);
  });
  it('stays an artifact creature with no duration', () => {
    const d = animate('Standing Statue', statue());
    expect(d.types).toStrictEqual(expect.arrayContaining(['land', 'artifact', 'creature']));
  });
  it('has ward with its cost', () => expect(animate('Guarded Keep', warded()).abilities.map((a) => a.ir))
    .toContainEqual(expect.objectContaining({ kw: 'ward', cost: { mana: [{ kind: 'generic', n: 3 }], parts: [] } })));
});
