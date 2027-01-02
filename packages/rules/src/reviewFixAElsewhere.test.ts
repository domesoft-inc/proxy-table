// "As long as ..." before what a permanent says of cards that are not on the battlefield (CR 611.3a, 613.1d).
import { expect, it } from 'vitest';
import { chars } from './characteristics.js';
import type { ConditionIR } from './ir.js';
import { playedWhole, readCard } from './testing/play.js';
import type { CardSpec } from './testing/scenario.js';
import { creature } from './testing/scenario.js';

const said = readCard('Test Banner', 'Enchantment', '{2}', "Creatures you control are Elves in addition to their other types. The same is true for creature spells you control and creature cards you own that aren't on the battlefield.");
const when = (cond: ConditionIR): CardSpec => ({ ...said, extra: said.extra.map((a) => (a.kind === 'static' ? { ...a, cond } : a)) });
const elves = (banner: CardSpec, more: CardSpec[]) => {
  const t = playedWhole({ battlefield: [[banner, creature('Test Ox', '{1}', 2, 2), ...more], []], hands: [[creature('Test Cow', '{1}', 2, 2)], []], graveyards: [[creature('Test Bear', '{1}', 2, 2)], []] });
  return ['Test Ox', 'Test Cow', 'Test Bear'].map((n) => chars(t.sc.state, t.sc.lib, t.sc.id(n)).subtypes.includes('Elf'));
};

it('is said of them only while the condition holds, as of the permanents', () => {
  const artifact: ConditionIR = { c: 'controls', filter: { types: ['artifact'] } };
  const rock = readCard('Test Rock', 'Artifact', '{1}', '');
  expect(elves(said, [])).toStrictEqual([true, true, true]);
  expect(elves(when(artifact), [])).toStrictEqual([false, false, false]);
  expect(elves(when(artifact), [rock])).toStrictEqual([true, true, true]);
});
