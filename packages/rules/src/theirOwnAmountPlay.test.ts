// "Each opponent loses 1 life for each creature they control", "~ deals X damage to target opponent, where X is
// the number of cards in their hand": the amount is of the player the instruction is told of, each their own (CR 608.2h).
import { describe, expect, it } from 'vitest';
import { both, fight, pick, playTable, readCard, readings, written } from './testing/play.js';

const bear = (name: string, text = ''): ReturnType<typeof readCard> => readCard(name, 'Creature — Bear', '{G}', text, '2/2');
const spell = (text: string): ReturnType<typeof readCard> => readCard('Test Spell', 'Sorcery', '{R}', text);
const board = (text: string): ReturnType<typeof playTable> =>
  playTable({ players: 3, hands: [[spell(text)], [bear('Test Ox'), bear('Test Elk')], []], battlefield: [[bear('Test Bear')], [bear('Test Cub')], [bear('Test Ape'), bear('Test Fox'), bear('Test Owl')]], libraries: [[], [bear('Test Low'), bear('Test High')], []] });
const at = (seat: number) => both((p) => (p.body.k === 'targets' ? { k: 'targets' as const, chosen: [[{ player: seat }]] } : undefined), pick());

describe('an amount of their own', () => {
  it.each([
    ['Each opponent loses 1 life for each creature they control.', [40, 39, 37]],
    ['Each opponent loses 1 life for each creature they control and you gain 2 life.', [42, 39, 37]],
    ['Each player loses life equal to the number of cards in their hand.', [40, 38, 40]],
    ['Test Spell deals 2 damage to each opponent for each creature they control.', [40, 38, 34]],
    ['Test Spell deals X damage to each opponent, where X is the number of cards in their hand.', [40, 38, 40]],
  ])('%s', (text, lives) => {
    const t = board(text);
    t.cast(0, 'Test Spell');
    expect([0, 1, 2].map((s) => t.life(s))).toStrictEqual(lives);
  });
  it.each([
    ['Target opponent loses 1 life for each creature they control.', 2, [40, 40, 37]],
    ['Test Spell deals damage to target opponent equal to the number of cards in their hand.', 1, [40, 38, 40]],
    ['Target player loses X life and you gain X life, where X is the number of creatures they control.', 2, [43, 40, 37]],
    ['Target opponent loses 1 life for each creature they control. That player gains 5 life.', 2, [40, 40, 42]],
  ])('%s', (text, seat, lives) => {
    const t = board(text);
    t.cast(0, 'Test Spell', at(seat));
    expect([0, 1, 2].map((s) => t.life(s))).toStrictEqual(lives);
  });
  it('the defending player, whoever that is', () => {
    const t = playTable({ players: 3, battlefield: [[bear('Test Bear', 'Whenever Test Bear attacks, defending player loses 3 life for each creature they control.')], [bear('Test Cub')], [bear('Test Ape'), bear('Test Fox')]] });
    fight(t, [['Test Bear', 2]]);
    expect([0, 1, 2].map((s) => t.life(s))).toStrictEqual([40, 40, 32]);
  });
  it('near misses: "they" are several things, or nobody named', () => {
    for (const text of ['Each opponent loses 1 life for each creature they own.', 'You gain 1 life for each creature they control.', 'Test Card deals 1 damage to any target for each creature they control.']) {
      expect(readings(written('Test Card', 'Sorcery', '{1}', text, {}))).not.toContain('understood');
    }
  });
});
