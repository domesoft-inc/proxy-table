// "The greatest number of creatures you control that have a creature type in common" (CR 205.3m, 702.73a).
import { describe, expect, it } from 'vitest';
import { mostOfOneType } from './creatureTypes.js';
import { playedWhole, readings, written } from './testing/play.js';
import type { CardSpec } from './testing/scenario.js';

const X = ', where X is the greatest number of creatures you control that have a creature type in common.';
const being = (name: string, kinds: string, text = ''): CardSpec => written(name, 'Creature — ' + kinds, '{1}', text, { pt: '1/1' });

describe('creatures with a creature type in common', () => {
  it('is read; of anything but creatures it is not', () => {
    expect(readings(written('Test Gain', 'Sorcery', '{0}', 'You gain X life' + X))).toEqual(['understood']);
    expect(readings(written('Test Gain', 'Sorcery', '{0}', 'You gain X life, where X is the greatest number of artifacts you control that have a creature type in common.'))).not.toEqual(['understood']);
  });
  it('counts the commonest type, each creature once, what is every type with any of them', () => {
    const c = (...subtypes: string[]) => ({ types: ['creature'], subtypes }) as never;
    expect([mostOfOneType([]), mostOfOneType([c()]), mostOfOneType([c('Elf', 'Druid'), c('Elf', 'Warrior'), c('Human', 'Warrior'), c('Orc', 'Warrior')])]).toEqual([0, 0, 3]);
  });
  it.each([
    [[], 0],
    [[being('Test A', 'Elf Druid'), being('Test B', 'Elf Warrior'), being('Test C', 'Human Warrior')], 2],
    [[being('Test A', 'Elf Druid'), being('Test B', 'Elf Warrior'), being('Test C', 'Human Cleric'), being('Test D', 'Shapeshifter', 'Changeling')], 3],
    [[being('Test D', 'Shapeshifter', 'Changeling'), being('Test E', 'Shapeshifter', 'Changeling')], 2],
  ] as [CardSpec[], number][])('board %#: %i', (mine, n) => {
    const t = playedWhole({ hands: [[written('Test Gain', 'Sorcery', '{0}', 'You gain X life' + X)], []], battlefield: [mine, [being('Test Theirs 1', 'Elf'), being('Test Theirs 2', 'Elf')]] });
    t.cast(0, 'Test Gain');
    expect(t.life(0)).toBe(40 + n);
  });
  it('as much mana of one colour', () => {
    const t = playedWhole({ pools: ['', ''], battlefield: [[written('Test Tile', 'Artifact', '{4}', '{T}: Add X mana of any one color' + X), being('Test A', 'Elf'), being('Test B', 'Elf')], []] });
    t.activate(0, 'Test Tile', 0);
    expect(t.sc.state.players[0]?.pool).toHaveLength(2);
  });
});
