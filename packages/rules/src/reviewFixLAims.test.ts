// "Target creature of an opponent's choice they control" counts what that opponent controls now, also by an effect (CR 109.4, 613.1b).
import { describe, expect, it } from 'vitest';
import { aimAt, countNamed, playedWhole, readCard } from './testing/play.js';
import { creature } from './testing/scenario.js';

const [ant, bee] = ['Test Ant', 'Test Bee'].map((n) => creature(n, '{G}', 1, 1)) as [ReturnType<typeof creature>, ReturnType<typeof creature>];
const gift = readCard('Test Gift', 'Sorcery', '{U}', 'Target opponent gains control of target creature you control.');
const doom = readCard('Test Doom', 'Sorcery', '{B}', "Destroy target creature of an opponent's choice they control.");

describe('a target of an opponent\'s choice that they control', () => {
  it('may be a creature they have gained control of, and not one they have lost', () => {
    const t = playedWhole({ battlefield: [[ant, bee], []], hands: [[gift, doom], []] });
    t.cast(0, 'Test Gift', aimAt([1], ['Test Ant']));
    expect(t.sc.find('Test Ant').heldBy).toBe(1);
    t.cast(0, 'Test Doom');
    expect([countNamed(t, 'Test Ant'), countNamed(t, 'Test Bee')]).toStrictEqual([0, 1]);
  });
});
