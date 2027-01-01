// Toughness stands for power once, however many permanents say so; what is added to the power is added each time (CR 702.122a).
import { expect, it } from 'vitest';
import { totalPower } from './crew.js';
import { playTable, readCard } from './testing/play.js';
import { creature } from './testing/scenario.js';

const chief = (name: string) => readCard(name, 'Artifact', '{1}', 'Creatures you control crew Vehicles using their toughness rather than their power.');
const guide = (name: string) => readCard(name, 'Creature — Pilot', '{1}', '~ crews Vehicles as though its power were 2 greater.', '1/4');
const counts = (...field: ReturnType<typeof chief>[]): number => {
  const t = playTable({ battlefield: [[...field, creature('Test Ox', '{G}', 1, 4)], []] });
  return totalPower(t.sc.state, t.sc.lib, [t.sc.id('Test Ox')]);
};
it('a 1/4 creature counts for its toughness, with one such permanent and with two', () => {
  expect([counts(), counts(chief('One')), counts(chief('One'), chief('Two'))]).toStrictEqual([1, 4, 4]);
});
it('a number besides is added to it', () => {
  const t = playTable({ battlefield: [[chief('One'), chief('Two'), guide('Test Guide')], []] });
  expect(totalPower(t.sc.state, t.sc.lib, [t.sc.id('Test Guide')])).toBe(6);
});
