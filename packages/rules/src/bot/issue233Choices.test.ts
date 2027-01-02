// The computer player chooses among permanents "with different mana values" (or powers): what the question says each has is what the
// answer is judged by, and the cards of the others' decks are not known to it by their cost.
import { expect, it } from 'vitest';
import { apply, waitingOn } from '../engine.js';
import { chars } from '../characteristics.js';
import { playTable, readCard } from '../testing/play.js';
import { creature, type CardSpec } from '../testing/scenario.js';
import { viewFor } from '../view.js';
import { decide, newMemory } from './index.js';

const left = (text: string, theirs: CardSpec[]): string[] => {
  const spell = readCard('Test Purge', 'Sorcery', '{0}', text);
  const t = playTable({ hands: [[spell], []], battlefield: [[], theirs] });
  const own = (name: string) => (name === 'Test Purge' ? { manaCost: '{0}', typeLine: 'Sorcery', text } : undefined);
  const { lib } = t.sc;
  let state = t.sc.state;
  const act = (seat: number, action: Parameters<typeof apply>[3]): void => { const r = apply(state, lib, seat, action, state.v); if (!r.ok) throw new Error(r.reason); state = r.state; };
  act(0, { t: 'cast', obj: t.sc.id('Test Purge'), face: 'front' });
  const memory = Object.assign(newMemory(), { stopsSet: true, turn: state.turn.number });
  for (let i = 0; i < 20 && (state.zones.stack.length > 0 || state.pending); i++) {
    const seat = waitingOn(state)[0]!.seat;
    const view = viewFor(state, lib, seat);
    const move = view.myPrompt ? decide(view, memory, { level: 'steady', own, dice: () => 0.99 }) : { t: 'pass' as const };
    act(seat, move!);
  }
  return state.zones.battlefield.map((id) => chars(state, lib, id).name).sort();
};

it('destroys one of each mana value, though it does not know what they cost', () => {
  const text = 'Choose any number of creatures with different mana values. Destroy them.';
  expect(left(text, [creature('Test A', '{1}', 1, 1), creature('Test B', '{2}', 2, 2), creature('Test C', '{3}', 3, 3)])).toStrictEqual([]);
  expect(left(text, [creature('Test A', '{1}', 1, 1), creature('Test B', '{2}', 2, 2), creature('Test C', '{1}{G}', 3, 3)])).toHaveLength(1);
});
it('the same by power, a power below 0 told from 0', () => {
  const text = 'Choose any number of creatures with different powers. Destroy them.';
  expect(left(text, [creature('Test A', '{1}', -1, 1), creature('Test B', '{2}', 0, 2), creature('Test C', '{3}', 3, 3)])).toStrictEqual([]);
});
