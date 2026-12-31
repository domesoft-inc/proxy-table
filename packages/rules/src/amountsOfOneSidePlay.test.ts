// Amounts told of one player's things, a target's or the chosen player's ("for each creature target opponent
// controls", "the number of cards in the chosen player's hand"), of the life opponents lost, of counters among
// permanents, and of different powers (CR 115.1, 119.3, 122.1, 208.1, 608.2h).
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { basic } from './testing/scenario.js';
import { both, pick, playTable, readCard, readings, written } from './testing/play.js';
import type { Chooser } from './testing/play.js';

const bear = (name: string, text = '', pt = '2/2'): ReturnType<typeof readCard> => readCard(name, 'Creature — Bear', '{G}', text, pt);
const spell = (text: string, name = 'Test Spell'): ReturnType<typeof readCard> => readCard(name, 'Sorcery', '{R}', text);
const at = (seat: number): Chooser => both((p) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ player: seat }]] } : undefined), pick());

describe('of a target', () => {
  it.each([
    ['You gain 1 life for each creature target opponent controls.', 2, 42],
    ['You gain X life, where X is the number of creature cards in target player\'s graveyard.', 1, 41],
    ['You gain 2 life for each card in target opponent\'s hand.', 1, 44],
    ['You gain 1 life for each creature target opponent controls.', 1, 40],
  ])('%s of seat %i', (text, seat, life) => {
    const t = playTable({ players: 3, hands: [[spell(text)], [bear('Test X'), basic('Forest')], []], graveyards: [[], [bear('Test Old'), basic('Island')], []], battlefield: [[bear('Test Mine')], [basic('Swamp')], [bear('Test A'), bear('Test B')]] });
    t.cast(0, 'Test Spell', at(seat));
    expect(t.life(0)).toBe(life);
  });
});

describe('of the chosen player', () => {
  it('counted as an ability resolves and all the time', () => {
    const text = "As Test Shade enters, choose an opponent.\nTest Shade's power and toughness are each equal to the number of cards in the chosen player's hand.\nWhenever Test Shade attacks, Test Shade deals X damage to the chosen player, where X is the number of creatures the chosen player controls.";
    const t = playTable({ players: 3, hands: [[readCard('Test Shade', 'Creature — Shade', '{B}', text, '*/*')], [bear('Test X')], [bear('Test Y'), bear('Test Z'), basic('Forest')]], battlefield: [[], [], [bear('Test A'), bear('Test B')]] });
    t.cast(0, 'Test Shade', (p) => (p.body.k === 'choosePlayer' ? { k: 'choosePlayer', seat: 2 } : undefined));
    const { power, toughness } = chars(t.sc.state, t.sc.lib, t.sc.id('Test Shade'));
    expect([power, toughness]).toStrictEqual([3, 3]);
  });
});

describe('of the turn and the board', () => {
  it('life your opponents lost, all of them together', () => {
    const t = playTable({ players: 3, hands: [[spell('Each opponent loses 3 life. You lose 1 life.'), spell('You gain X life, where X is the total amount of life your opponents lost this turn.', 'Test Feast')], [], []] });
    t.cast(0, 'Test Spell');
    t.cast(0, 'Test Feast');
    expect(t.life(0)).toBe(45);
  });
  it('counters of one kind or of every kind, and different powers', () => {
    const t = playTable({ pools: ['RRRRRR', ''], battlefield: [[bear('Test A'), bear('Test B', '', '3/3'), bear('Test C')], [bear('Test D')]], hands: [[spell('Put two +1/+1 counters on each creature you control. Put a flying counter on each creature you control. Put a +1/+1 counter on each creature.'),
      spell('You gain X life, where X is the number of counters on permanents you control.', 'Test All'), spell('You gain 1 life for each +1/+1 counter on creatures you control.', 'Test Some'), spell('You gain 1 life for each different power among creatures you control.', 'Test Powers')], []] });
    t.cast(0, 'Test Spell');
    t.cast(0, 'Test All');
    expect(t.life(0)).toBe(52);
    t.cast(0, 'Test Some');
    expect(t.life(0)).toBe(61);
    t.cast(0, 'Test Powers');
    expect(t.life(0)).toBe(63);
  });
  it('damage dealt to you', () => {
    const t = playTable({ battlefield: [[bear('Test A', 'At the beginning of each end step, you gain X life, where X is the damage dealt to you this turn.')], []], hands: [[spell('Test Spell deals 5 damage to you.')], []] });
    t.cast(0, 'Test Spell');
    t.d.run((s) => s.turn.step === 'cleanup' || s.turn.active === 1);
    expect(t.life(0)).toBe(40);
  });
});

it('a cost or a lasting change cannot count what a target has', () => {
  const costs = written('Test Card', 'Sorcery', '{5}', 'This spell costs {1} less to cast for each creature target opponent controls.\nDraw a card.');
  expect(readings(costs)[0]).not.toBe('understood');
  expect(readings(written('Test Card', 'Creature — Bear', '{5}', 'Test Card gets +1/+1 for each creature target opponent controls.', { pt: '1/1' }))).not.toContain('understood');
  expect(readings(written('Test Card', 'Sorcery', '{5}', "You gain 1 life for each creature card in target opponent's hand."))).not.toContain('understood');
});
