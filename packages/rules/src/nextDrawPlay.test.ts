// "The next time you would draw a card this turn, ... instead" (CR 614.1a, 614.5, 614.11): one draw, and one for each time.
import { expect, it } from 'vitest';
import { advance } from './testing/advance.js';
import { playTable, readCard, readings, written } from './testing/play.js';
import { creature } from './testing/scenario.js';
import { explainAbility } from './text/explain.js';

const words = (does: string) => readCard('Test Words', 'Enchantment', '{2}', '{0}: The next time you would draw a card this turn, ' + does);
const draws = readCard('Test Study', 'Sorcery', '{U}', 'Draw three cards.');
const filler = Array.from({ length: 5 }, (_, i) => creature('Test Card ' + i, '{1}', 1, 1));

it('one of three draws is something else', () => {
  const t = playTable({ pools: ['U', ''], battlefield: [[words('you gain 5 life instead.')], []], hands: [[draws], []], libraries: [filler, []] });
  t.activate(0, 'Test Words', 0);
  t.cast(0, 'Test Study');
  expect([t.life(0), t.hand(0).length, t.sc.state.replacements.length]).toEqual([45, 2, 0]);
});
it('twice activated, for two draws', () => {
  const t = playTable({ pools: ['U', ''], battlefield: [[words('create a 2/2 green Bear creature token instead.')], []], hands: [[draws], []], libraries: [filler, []] });
  t.activate(0, 'Test Words', 0);
  t.activate(0, 'Test Words', 0);
  t.cast(0, 'Test Study');
  expect([t.hand(0).length, t.sc.state.zones.battlefield.filter((id) => t.names([id])[0] === 'Bear').length, t.sc.state.replacements.length]).toEqual([1, 2, 0]);
});
it('each opponent discards, chosen by them, and the draws go on', () => {
  const t = playTable({ pools: ['U', ''], battlefield: [[words('each opponent discards a card instead.')], []], hands: [[draws], [filler[0]!, filler[1]!]], libraries: [filler, []] });
  t.activate(0, 'Test Words', 0);
  t.cast(0, 'Test Study');
  expect([t.hand(0).length, t.hand(1).length]).toEqual([2, 1]);
});
it('not another player\'s draw, and over at the end of the turn', () => {
  const t = playTable({ battlefield: [[words('you gain 5 life instead.')], []], libraries: [filler, filler] });
  t.activate(0, 'Test Words', 0);
  expect(t.sc.state.replacements).toHaveLength(1);
  advance(t, (s) => s.turn.active === 1 && s.turn.step === 'main1');
  expect([t.life(0), t.sc.state.replacements.length]).toEqual([40, 0]);
});
it('is said so', () => expect(explainAbility(words('you gain 5 life instead.').extra[0]!)).toBe('{0}: The next time you would draw a card this turn, instead you gain 5 life.'));
it.each(['The next time you would draw a card this turn, draw a card instead.', 'The next time you would draw a card this turn, ~ deals 2 damage to any target instead.', 'The next time you would draw a card, you gain 5 life instead.'])('not: %s', (text) => {
  expect(readings(written('Test Odd', 'Instant', '{1}', text))).not.toEqual(['understood']);
});
