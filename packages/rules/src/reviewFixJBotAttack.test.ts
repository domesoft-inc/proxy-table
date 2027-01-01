// The computer player where "if a creature attacks, all attack if able" holds of it (CR 508.1d): what it keeps at home
// against the swing back is judged by all the creatures that would really go.
import { expect, it } from 'vitest';
import { decide, newMemory } from './bot/index.js';
import { playedWhole, readCard } from './testing/play.js';
import { basic, creature } from './testing/scenario.js';
import { viewFor } from './view.js';

const law = readCard('Test Law', 'Enchantment', '{W}', 'If a creature an opponent controls attacks, all creatures that opponent controls attack if able.');
const bird = readCard('Test Bird', 'Creature — Bird', '{1}{U}', 'Flying', '2/2');
const wood = Array.from({ length: 6 }, (_x, i) => basic('Forest', 'W' + i));
const attack = (together: boolean, life: number): string[] => {
  const t = playedWhole({ battlefield: [[bird, creature('Test Wall', '{1}', 0, 6)], [creature('Test Ox', '{4}', 5, 5), ...(together ? [law] : [])]], libraries: [wood, wood] });
  t.sc.state.players[0]!.life = life;
  t.sc.state.players[1]!.life = 20;
  for (let i = 0; i < 50 && t.sc.state.pending?.prompts[0]?.body.k !== 'attackers'; i++) t.d.act(t.sc.state.turn.priority ?? 0, { t: 'pass' });
  const move = decide(viewFor(t.sc.state, t.sc.lib, 0), Object.assign(newMemory(), { stopsSet: true }), { level: 'steady', own: () => undefined, dice: () => 0.5 });
  if (move?.t !== 'answer' || move.answer.k !== 'attackers') throw new Error('no answer');
  t.d.act(0, { t: 'answer', prompt: t.sc.state.pending!.prompts[0]!.id, answer: move.answer });
  return move.answer.attacks.map((a) => t.names([a.id])[0]!).sort();
};

it('sends the one that is safe to send where the other may stay, and nobody where it may not', () => {
  expect(attack(false, 5)).toStrictEqual(['Test Bird']);
  expect(attack(true, 5)).toStrictEqual([]);
});
it('sends both where the swing back can be borne', () => {
  expect(attack(true, 40)).toStrictEqual(['Test Bird', 'Test Wall']);
});
