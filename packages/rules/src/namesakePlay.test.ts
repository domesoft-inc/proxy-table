// "With the same name as that spell", "that creature", "~" (CR 201.2a): the name as it is, or last was (CR 608.2h).
import { describe, expect, it } from 'vitest';
import type { CardSpec } from './testing/scenario.js';
import type { Chooser, PlayTable } from './testing/play.js';
import { aimAt, playTable, read, readings, written } from './testing/play.js';

const bolt = written('Test Spark', 'Instant', '{0}', 'You gain 1 life.');
const other = written('Test Ember', 'Instant', '{0}', 'You gain 1 life.');
const holder = (text: string, name = 'Test Ledger'): CardSpec => read(written(name, 'Enchantment', '{1}', text));
const rat = (name: string): CardSpec => written(name, 'Creature — Rat', '{1}', '', { pt: '2/2' });

/** Casts the one in hand: others of its name lie in the graveyards. */
const play = (t: PlayTable, name: string, choose?: Chooser): void => {
  t.d.act(0, { t: 'cast', obj: t.hand(0).find((id) => t.names([id])[0] === name) as string, face: 'front' });
  t.settle(choose);
};

describe('with the same name as', () => {
  it('the spell cast: the cards of that name in every graveyard are counted', () => {
    const t = playTable({ battlefield: [[holder('Whenever a player casts an instant spell, that player loses X life, where X is the number of cards in all graveyards with the same name as that spell.')], []],
      hands: [[bolt, other], []], graveyards: [[bolt, other], [bolt, bolt]] });
    play(t, 'Test Spark');
    expect(t.life(0)).toBe(40 - 3 + 1);
    play(t, 'Test Ember');
    expect(t.life(0)).toBe(38 - 1 + 1);
  });

  it('"counter that spell unless that player pays {X}"', () => {
    const t = playTable({ battlefield: [[holder('Whenever a player casts an instant spell, counter that spell unless that player pays {X}, where X is the number of cards in all graveyards with the same name as the spell.')], []],
      hands: [[bolt, other], []], graveyards: [[bolt], []] });
    play(t, 'Test Spark', (p) => (p.body.k === 'yesNo' ? { k: 'yesNo', yes: false } : p.body.k === 'pay' ? { k: 'pay', plan: null } : undefined));
    expect(t.life(0)).toBe(40);
  });

  it('a target of the source\'s own name, and of that spell\'s', () => {
    const t = playTable({ battlefield: [[read(written('Rat A', 'Creature — Rat', '{1}', '{1}: Destroy target creature with the same name as Rat A.', { pt: '2/2' })), rat('Rat B')], [rat('Rat C')]] });
    expect(() => t.activate(0, 'Rat A', 0, aimAt(['Rat C']))).toThrow();
    const u = playTable({ battlefield: [[holder('Whenever you cast an instant spell, return target card with the same name as that spell from your graveyard to your hand.')], []], hands: [[bolt], []], graveyards: [[other, bolt], []] });
    play(u, 'Test Spark');
    expect(u.names(u.hand(0))).toStrictEqual(['Test Spark']);
  });

  it('a face-down permanent has no name and shares none (CR 708.2)', () => {
    for (const [down, life] of [[[], 41], [[0], 40], [[1], 40], [[0, 1], 40]] as const) {
    const t = playTable({ battlefield: [[], [rat('Rat A'), rat('Rat A'), rat('Rat B')]], hands: [[read(written('Test Cull', 'Sorcery', '{0}', 'Destroy target creature. You gain life equal to the number of creatures on the battlefield with the same name as that creature.'))], []] });
    const [first] = t.sc.state.zones.battlefield as [string, string, string];
    for (const i of down) t.sc.state.objects[t.sc.state.zones.battlefield[i]!]!.status.faceDown = true;
    t.cast(0, 'Test Cull', (p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: first }]] } : undefined));
    expect([down, t.life(0), t.sc.state.zones.battlefield.length]).toStrictEqual([down, life, 2]);
    }
  });

  it('is not read where nothing says whose name, or on a static ability', () => {
    for (const text of ['At the beginning of your upkeep, destroy target creature with the same name as that creature.', 'Whenever you gain life, draw a card for each card in your graveyard with the same name as that spell.', '{T}: Destroy target creature with the same name as that creature.', 'When you gain life, destroy target creature with the same name as that player.', 'At the beginning of your upkeep, destroy target creature with the same name as that opponent.', 'Other creatures with the same name as that creature get +1/+1.']) {
      expect(readings(written('Test Ledger', 'Enchantment', '{1}', text))).not.toContain('understood');
    }
  });
});
