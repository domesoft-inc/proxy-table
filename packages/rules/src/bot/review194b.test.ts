// What a review found in the computer player: his blocks (F110).
import { expect, it } from 'vitest';
import type { AnswerOf, PromptBodyOf } from '../prompts.js';
import type { SeatView } from '../contracts.js';
import { viewFor } from '../view.js';
import { playTable, readCard } from '../testing/play.js';
import { basic, creature } from '../testing/scenario.js';
import { decide, newMemory } from './index.js';
import { waitingOn } from '../engine.js';

const lands = () => Array.from({ length: 9 }, () => basic('Plains'));

it('F110: a creature that has to block an attacker that takes three blockers brings two others', () => {
  const giant = readCard('Test Giant', 'Creature — Giant', '{1}', "~ can't be blocked except by three or more creatures.", '10/10');
  const order = readCard('Test Order', 'Instant', '{0}', 'Target creature blocks this turn if able.');
  const t = playTable({ libraries: [lands(), lands()], hands: [[order], []], battlefield: [[giant], [creature('Test Ox', '{1}', 1, 1), creature('Test Elk', '{1}', 1, 1), creature('Test Yak', '{1}', 1, 1)]] });
  t.cast(0, 'Test Order', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: t.sc.id('Test Ox') }]] } : undefined));
  for (let i = 0; i < 99; i++) {
    const { state } = t.sc;
    const prompt = state.pending?.prompts[0];
    const seat = waitingOn(state)[0]?.seat ?? 0;
    if (prompt?.body.k === 'blockers') {
      expect((prompt.body as PromptBodyOf<'blockers'>).options.filter((o) => o.must)).toHaveLength(1);
      const move = decide(viewFor(state, t.sc.lib, 1) as SeatView, Object.assign(newMemory(), { stopsSet: true }), { level: 'steady', own: () => undefined, dice: () => 0.5 });
      expect(move?.t).toBe('answer');
      const { blocks } = (move as { answer: AnswerOf<'blockers'> }).answer;
      expect(blocks).toHaveLength(3);
      t.d.act(1, move as never);   // and it is taken
      return;
    }
    if (prompt?.body.k === 'attackers') t.d.act(0, { t: 'answer', prompt: prompt.id, answer: { k: 'attackers', attacks: [{ id: t.sc.id('Test Giant'), target: { player: 1 } }] } });
    else if (prompt) t.d.act(seat, { t: 'answer', prompt: prompt.id, answer: prompt.default as never });
    else t.d.pass(seat);
  }
  expect.fail('nobody was asked for blocks');
});
