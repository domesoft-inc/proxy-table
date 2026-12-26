// Played: "If ..., it deals 3 damage to each creature and each player instead": the spell deals it,
// once; the creatures it damages deal nothing (CR 608.2c).
import { expect, it } from 'vitest';
import { aimAt, playTable, readings, written } from './testing/play.js';

it('the damage "instead" comes from the spell, once to each player', () => {
  const storm = written('Test Storm', 'Sorcery', '{1}', '~ deals 1 damage to each creature and each player. If you control a Forest, it deals 3 damage to each creature and each player instead.');
  expect(readings(storm)).toStrictEqual(['understood']);
  const ox = (name: string) => written(name, 'Creature — Ox', '{3}', '', { pt: '2/5' });
  const forest = written('Test Grove', 'Land — Forest', '', '');
  const t = playTable({ battlefield: [[forest, ox('Test Ox')], [ox('Their Ox')]], hands: [[storm], []] });
  const before = [t.life(0), t.life(1)];
  t.cast(0, 'Test Storm');
  expect([t.life(0), t.life(1)]).toStrictEqual([before[0]! - 3, before[1]! - 3]);
  expect([t.sc.find('Test Ox').damage, t.sc.find('Their Ox').damage]).toStrictEqual([3, 3]);
});

it('"that creature deals 2 damage ... instead": the creature deals it, so its lifelink counts (CR 702.15b)', () => {
  const turn = written('Test Turnabout', 'Sorcery', '{1}', '~ deals 1 damage to target creature. If you control a Forest, that creature deals 2 damage to each opponent instead.');
  expect(readings(turn)).toStrictEqual(['understood']);
  const ox = written('Test Ox', 'Creature — Ox', '{3}', 'Lifelink', { pt: '2/5' });
  const forest = written('Test Grove', 'Land — Forest', '', '');
  const t = playTable({ battlefield: [[forest, ox], []], hands: [[turn], []] });
  const before = [t.life(0), t.life(1)];
  t.cast(0, 'Test Turnabout', aimAt(['Test Ox']));
  expect([t.life(0), t.life(1), t.sc.find('Test Ox').damage]).toStrictEqual([before[0]! + 2, before[1]! - 2, 0]);
});
