// The computer player finishing somebody where "if a creature attacks, all attack if able" holds of it (CR 508.1d).
import { expect, it } from 'vitest';
import { decide, newMemory } from './bot/index.js';
import { playedWhole, readCard } from './testing/play.js';
import type { CardSpec } from './testing/scenario.js';
import { basic, creature } from './testing/scenario.js';
import { viewFor } from './view.js';

const law = readCard('Test Law', 'Enchantment', '{W}', 'If a creature an opponent controls attacks, all creatures that opponent controls attack if able.');
const wood = Array.from({ length: 6 }, (_x, i) => basic('Forest', 'W' + i));
const attack = (rules: CardSpec[]): string[] => {
  const t = playedWhole({ battlefield: [[creature('Test Ox', '{4}', 5, 5), creature('Test Wall', '{1}', 0, 4)], rules], libraries: [wood, wood] });
  t.sc.state.players[1]!.life = 3;
  for (let i = 0; i < 50 && t.sc.state.pending?.prompts[0]?.body.k !== 'attackers'; i++) t.d.act(t.sc.state.turn.priority ?? 0, { t: 'pass' });
  const move = decide(viewFor(t.sc.state, t.sc.lib, 0), Object.assign(newMemory(), { stopsSet: true }), { level: 'steady', own: () => undefined, dice: () => 0.5 });
  if (move?.t !== 'answer') throw new Error('no answer');
  const { answer } = move;
  t.d.act(0, { t: 'answer', prompt: t.sc.state.pending!.prompts[0]!.id, answer });
  return answer.k === 'attackers' ? answer.attacks.map((a) => t.names([a.id])[0]!).sort() : [];
};

it('sends the creature that deals no damage too where it has to, and only there', () => {
  expect(attack([law])).toStrictEqual(['Test Ox', 'Test Wall']);
  expect(attack([])).toStrictEqual(['Test Ox']);
});
