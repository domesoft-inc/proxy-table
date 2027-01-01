// "If an opponent would face a villainous choice, they face that choice an additional time" (CR 701.55c) says nothing of a choice
// that is only made as the effect is carried out.
import { expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { aimAt, both, option, playedWhole, readCard } from './testing/play.js';
import { creature } from './testing/scenario.js';

const lord = readCard('Test Lord', 'Creature — Advisor', '{0}', 'If an opponent would face a villainous choice, they face that choice an additional time.', '1/1');
it.each([0, 1, 2])('one of two sizes is chosen once, with %i of those on the other side', (n) => {
  const t = playedWhole({ battlefield: [[creature('Test Ox', '{G}', 3, 9)], Array(n).fill(lord)], hands: [[readCard('Test Spell', 'Sorcery', '{0}', 'Until end of turn, target creature has base power 1 or base toughness 1.')], []] });
  let asked = 0;
  t.cast(0, 'Test Spell', both(aimAt(['Test Ox']), (p, x) => { if (p.body.k === 'modes') asked += 1; return option(asked - 1)(p, x); }));
  const ox = chars(t.sc.state, t.sc.lib, t.sc.id('Test Ox'));
  expect([asked, ox.power, ox.toughness]).toStrictEqual([1, 1, 9]);
});
