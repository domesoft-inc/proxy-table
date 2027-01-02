// What makes others enter as a copy of it is asked of the battlefield as it was before they came (CR 614.12).
import { expect, it } from 'vitest';
import { countNamed, playedWhole, readCard } from './testing/play.js';

const model = readCard('Test Model', 'Creature — Avatar', '{0}', 'Creatures you control enter as a copy of Test Model.', '6/6');
it.each(['', 'All creatures lose all abilities.'])('a creature that says "%s" enters as the copy', (text) => {
  const t = playedWhole({ hands: [[readCard('Test Hush', 'Creature — Spirit', '{0}', text, '1/1')], []], battlefield: [[model], []] });
  t.cast(0, 'Test Hush');
  expect([countNamed(t, 'Test Model'), countNamed(t, 'Test Hush')]).toStrictEqual([2, 0]);
});
