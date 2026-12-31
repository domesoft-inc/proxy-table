// What is goaded by a static ability, said by a comparison with its source, and what goaded creatures can't do
// (CR 701.15b, 509.1b, 201.2a).
import { describe, expect, it } from 'vitest';
import { goadedBy, ruleBoard } from './rules.js';
import { chars } from './characteristics.js';
import { blockChoices, playTable, readCard, readings, written } from './testing/play.js';
import type { PlayTable } from './testing/play.js';

const being = (name: string, pt = '2/2', text = '') => readCard('Test ' + name, 'Creature — Ogre', '{1}', text, pt);
const goaders = (t: PlayTable, id: string): number[] => [...goadedBy(t.sc.state, ruleBoard(t.sc.state, t.sc.lib), chars(t.sc.state, t.sc.lib, id))];

describe('goaded by a static ability', () => {
  it('those with less power than it, as both are now', () => {
    const boss = being('Boss', '3/3', "Creatures your opponents control with power less than ~'s power are goaded.");
    const t = playTable({ battlefield: [[boss, being('Mine', '1/1')], [being('Ox'), being('Giant', '3/3')]] });
    const read = () => ['Test Mine', 'Test Ox', 'Test Giant'].map((n) => goaders(t, t.sc.id(n)));
    expect(read()).toEqual([[], [0], []]);
    t.sc.find('Test Boss').counters['+1/+1'] = 1;
    expect(read()).toEqual([[], [0], [0]]);
  });
  it('those of its name, whoever controls them, and not itself', () => {
    const wolf = being('Twin', '2/2', 'Other creatures with the same name as ~ are goaded.');
    const t = playTable({ battlefield: [[wolf], [written('Test Twin', 'Creature — Ogre', '{1}', '', { pt: '2/2' }), being('Ox')]] });
    expect(t.sc.state.zones.battlefield.map((id) => goaders(t, id))).toEqual([[], [0], []]);
  });
  it('a size by the name of the source is left to the players', () => {
    expect(readings(written('Test Kin', 'Creature — Ogre', '{1}', 'Other creatures with the same name as ~ get +1/+1.', { pt: '2/2' }))).toEqual(['none']);
  });
});

describe("goaded creatures can't block", () => {
  const net = readCard('Test Net', 'Enchantment', '{R}', "Goaded creatures your opponents control can't block.");
  it('only those', () => {
    const t = playTable({ battlefield: [[net, being('Raider'), being('Boss', '3/3', "Creatures your opponents control with power less than ~'s power are goaded.")], [being('Ox'), being('Giant', '4/4')]] });
    expect(Object.keys(blockChoices(t, [['Test Raider', 1]]))).toEqual(['Test Giant']);
  });
  it('nor those of more power than the source, as both are now', () => {
    const wall = being('Boss', '3/3', "Creatures with power greater than ~'s power can't block.");
    const t = playTable({ battlefield: [[wall, being('Raider')], [being('Ox'), being('Giant', '4/4')]] });
    expect(Object.keys(blockChoices(t, [['Test Raider', 1]]))).toEqual(['Test Ox']);
    const grown = playTable({ battlefield: [[wall, being('Raider')], [being('Ox'), being('Giant', '4/4')]] });
    grown.sc.find('Test Boss').counters['+1/+1'] = 1;
    expect(Object.keys(blockChoices(grown, [['Test Raider', 1]])).sort()).toEqual(['Test Giant', 'Test Ox']);
  });
  it('sizes by who is goaded are left to the players', () => {
    expect(readings(written('Test Odd', 'Enchantment', '{R}', 'Goaded creatures get +1/+1.'))).toEqual(['none']);
  });
});
