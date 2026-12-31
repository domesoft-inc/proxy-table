// "Target creature can't block ~ this turn", "creatures without defender can't block ~ this turn" (CR 509.1b, 611.2c).
import { expect, it } from 'vitest';
import { aimAt, blockChoices, playTable, readCard } from './testing/play.js';
import { creature } from './testing/scenario.js';
import { explainAbility } from './text/explain.js';

const attacker = (who: string) => readCard('Test Digger', 'Creature — Insect', '{1}', '{0}: ' + who + " can't block Test Digger this turn.", '2/2');
const guards = [creature('Guard A', '{1}', 1, 1), creature('Guard B', '{1}', 1, 1)];

it('keeps the target from that attacker and from no other', () => {
  const t = playTable({ battlefield: [[attacker('Target creature'), creature('Test Walker', '{1}', 1, 1)], guards] });
  t.activate(0, 'Test Digger', 0, aimAt(['Guard A']));
  expect(blockChoices(t, [['Test Digger', 1], ['Test Walker', 1]])).toStrictEqual({ 'Guard A': ['Test Walker'], 'Guard B': ['Test Digger', 'Test Walker'] });
});

it('of creatures of one kind: also one that comes after the ability resolved', () => {
  const late = readCard('Test Guest', 'Creature — Bear', '{0}', 'Flash', '1/1');
  const wall = readCard('Test Wall', 'Creature — Wall', '{1}', 'Defender', '0/4');
  const t = playTable({ hands: [[], [late]], battlefield: [[attacker('Creatures without defender')], [...guards, wall]] });
  t.activate(0, 'Test Digger', 0);
  t.d.pass(0);
  t.cast(1, 'Test Guest');
  expect(blockChoices(t, [['Test Digger', 1]])).toStrictEqual({ 'Test Wall': ['Test Digger'] });
});

it('in words', () => expect(explainAbility(attacker('Target creature').extra[0]!)).toBe("{0}: Target creature can't block ~ this turn."));
