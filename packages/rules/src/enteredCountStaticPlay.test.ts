// "Creatures you control get +X/+X, where X is the number of creatures that entered the battlefield under your control
// this turn" (CR 611.3a): the count goes up with each of them and is gone in the next turn.
import { expect, it } from 'vitest';
import { playedWhole, readCard, readings, written } from './testing/play.js';
import { chars } from './characteristics.js';
import { defaultAnswer, waitingOn } from './engine.js';

const binding = readCard('Test Binding', 'Enchantment', '{2}', 'Creatures you control get +X/+X, where X is the number of creatures that entered the battlefield under your control this turn.');
const bear = (name: string) => readCard(name, 'Creature — Bear', '{0}', '', '0/0');
const ox = readCard('Test Ox', 'Creature — Ox', '{0}', '', '2/2');
const rock = readCard('Test Rock', 'Artifact', '{0}', '');
const twins = readCard('Test Twins', 'Sorcery', '{0}', 'Create two 1/1 green Elf creature tokens.');

it('counts creatures and tokens as they come, no artifact, none of an opponent; a 0/0 that enters counts itself', () => {
  const t = playedWhole({ hands: [[bear('Test Bear'), rock, twins], []], battlefield: [[binding, ox], [readCard('Test Yak', 'Creature — Ox', '{0}', '', '2/2')]] });
  const size = (name: string): number | null => chars(t.sc.state, t.sc.lib, t.sc.id(name)).power;
  const seen = [size('Test Ox')];
  t.cast(0, 'Test Rock'); seen.push(size('Test Ox'));
  t.cast(0, 'Test Bear'); seen.push(size('Test Ox'), size('Test Bear'));
  t.cast(0, 'Test Twins'); seen.push(size('Test Ox'), size('Test Bear'), size('Test Yak'));
  expect(seen).toEqual([2, 2, 3, 1, 5, 3, 2]);
  const turn = t.sc.state.turn.number;
  for (let i = 0; i < 200 && t.sc.state.turn.number === turn; i++) {
    const seat = waitingOn(t.sc.state)[0]?.seat ?? 0;
    t.d.act(seat, defaultAnswer(t.sc.state, t.sc.lib, seat) ?? { t: 'pass' });
  }
  // What was alive only by the count dies with it (CR 704.5f).
  expect([size('Test Ox'), t.sc.state.zones.battlefield.some((id) => t.names([id])[0] === 'Test Bear')]).toEqual([2, false]);
});

it.each(['Creatures you control get +X/+X, where X is the number of creatures with power 4 or greater that entered the battlefield under your control this turn.', 'Creatures you control get +X/+X, where X is the number of creatures that entered the battlefield under your control last turn.'])('left by hand: %s', (text) => {
  expect(readings(written('Test Odd', 'Enchantment', '{1}', text))).not.toContain('understood');
});
