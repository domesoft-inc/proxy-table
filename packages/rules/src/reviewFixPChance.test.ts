// What chance decided is known: the action that brought it about is not taken back (engine.ts isFinal).
import { expect, it } from 'vitest';
import { chosenOf } from './chosen.js';
import { playedWhole, readCard } from './testing/play.js';
import { basic } from './testing/scenario.js';

const field = readCard('Test Field', 'Land', '', 'As ~ enters, choose a basic land type at random.');

it('a basic land type chosen at random as a land enters: said as chance, and final', () => {
  const t = playedWhole({ hands: [[field, basic('Forest')], []], battlefield: [[], []] });
  const r = t.d.act(0, { t: 'playLand', obj: t.sc.id('Test Field'), face: 'front' });
  const type = chosenOf(t.sc.find('Test Field')).types?.[0];
  expect(r.events.flatMap((e) => (e.e.k === 'random' ? [[e.e.what, e.e.text]] : []))).toStrictEqual([['enters', type]]);
  expect([r.final, r.events.some((e) => e.e.k === 'choice')]).toStrictEqual([true, false]);
});

it('a land that leaves nothing to chance can be taken back', () => {
  const t = playedWhole({ hands: [[basic('Forest')], []], battlefield: [[], []] });
  expect(t.d.act(0, { t: 'playLand', obj: t.sc.id('Forest'), face: 'front' }).final).toBe(false);
});

it.each(['Roll a d20. You gain 1 life.', 'Flip a coin. If you win the flip, you gain 1 life.'])('"%s": its resolution is final', (text) => {
  const t = playedWhole({ hands: [[readCard('Test Dice', 'Instant', '{0}', text)], []], battlefield: [[], []] });
  t.put(0, 'Test Dice');
  t.d.pass(0);
  let final = t.d.pass(1).final;
  while (t.sc.state.pending) final = t.d.answerDefault(0).final || final;
  expect(final).toBe(true);
});
