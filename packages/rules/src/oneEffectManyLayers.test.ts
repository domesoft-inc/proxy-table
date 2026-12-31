// CR 613.6: what an effect began to apply to in one layer, its parts in the later layers go on with, whatever the first part made of it.
import { expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { playTable, readCard, written } from './testing/play.js';
import { artifact, creature } from './testing/scenario.js';

const look = (text: string, ...names: string[]) => {
  const t = playTable({ battlefield: [[readCard('Test March', 'Enchantment', '{3}', text), artifact('Test Relic', '{3}'), written('Test Golem', 'Artifact Creature — Golem', '{5}', '', { pt: '1/2' }), creature('Test Elk', '{1}', 3, 3)], []] });
  return names.map((n) => { const d = chars(t.sc.state, t.sc.lib, t.sc.id(n)); return [d.power, d.toughness, d.keywords.includes('flying')]; });
};

it('"each noncreature artifact is a 2/2 artifact creature": the size too, though it is a creature by then', () =>
  expect(look('Each noncreature artifact is a 2/2 artifact creature.', 'Test Relic', 'Test Golem', 'Test Elk')).toStrictEqual([[2, 2, false], [1, 2, false], [3, 3, false]]));

it('"nonartifact creatures are artifacts ... and have flying"', () =>
  expect(look('Nonartifact creatures you control are artifacts in addition to their other types and have flying.', 'Test Golem', 'Test Elk')).toStrictEqual([[1, 2, false], [3, 3, true]]));
