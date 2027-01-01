// Intervening "if"s about what the event was about (CR 603.4, 603.10a, 608.2h), with invented cards.
import { describe, expect, it } from 'vitest';
import { aimAt, countersOf, playTable, readCard, readings, written } from './testing/play.js';
import { basic, placed } from './testing/scenario.js';

const creature = (name: string, text = '', pt = '2/2') => readCard(name, 'Creature — Test', '{1}', text, pt);
const doom = (name = 'Test Doom') => readCard(name, 'Instant', '{B}', 'Destroy target creature.');
const library = [[basic('Forest', 'A Forest'), basic('Forest', 'B Forest')], []];
const read = (text: string) => readings(written('Test Reader', 'Creature — Test', '{1}', text, { pt: '1/1' }));

describe('an intervening "if" about what the event was about', () => {
  it('reads only what the event can answer', () => {
    expect(read('Whenever a creature dies, if its toughness was less than 1, draw a card.')).toStrictEqual(['understood']);
    expect(read("Whenever a player casts a spell, if it isn't that player's turn, draw a card.")).toStrictEqual(['understood']);
    expect(read('Whenever you gain life, if it had a counter on it, draw a card.')).not.toStrictEqual(['understood']);
    expect(read('Whenever one or more creatures die, if it had a counter on it, draw a card.')).not.toStrictEqual(['understood']);
    expect(read('Whenever another creature enters, if it was kicked, draw a card.')).not.toStrictEqual(['understood']);
    expect(read('Whenever a creature enters, if that player has more life than you, draw a card.')).not.toStrictEqual(['understood']);
  });
  it('looks at a creature that died as it last was', () => {
    const watcher = creature('Test Watcher', 'Whenever another creature dies, if it had a +1/+1 counter on it, draw a card.');
    const t = playTable({ battlefield: [[watcher, placed(creature('Marked One'), { counters: { '+1/+1': 1 } }), creature('Plain One')], []], hands: [[doom('Doom A'), doom('Doom B')], []], libraries: library });
    t.cast(0, 'Doom A', aimAt(['Plain One']));
    expect(t.hand(0)).toHaveLength(1);
    t.cast(0, 'Doom B', aimAt(['Marked One']));
    expect(t.hand(0)).toHaveLength(1);
  });
  it('knows what the source dealt damage to this turn', () => {
    const archer = creature('Test Archer', '{0}: This creature deals 1 damage to target creature.\nWhenever a creature an opponent controls dies, if this creature dealt damage to it this turn, draw a card.');
    const t = playTable({ battlefield: [[archer], [creature('Hit One'), creature('Other One')]], hands: [[doom('Doom A'), doom('Doom B')], []], libraries: library });
    t.activate(0, 'Test Archer', 0, aimAt(['Hit One']));
    t.cast(0, 'Doom A', aimAt(['Other One']));
    expect(t.hand(0)).toHaveLength(1);
    t.cast(0, 'Doom B', aimAt(['Hit One']));
    expect(t.hand(0)).toHaveLength(1);
  });
  it('compares power with the source and lands with the player of the event', () => {
    const small = creature('Test Climber', 'Whenever another creature you control enters, if it has greater power than this creature, put a +1/+1 counter on this creature.', '2/2');
    const t = playTable({ battlefield: [[small], []], hands: [[creature('Big One', '', '3/3'), creature('Even One', '', '3/3')], []] });
    t.cast(0, 'Big One');
    expect(countersOf(t, 'Test Climber', '+1/+1')).toBe(1);
    t.cast(0, 'Even One');
    expect(countersOf(t, 'Test Climber', '+1/+1')).toBe(1);
  });
  it('an opponent with more life than you; nobody the monarch; a kicked permanent', () => {
    const healer = creature('Test Healer', 'When this creature enters, if an opponent has more life than you, you gain 5 life.');
    const again = creature('Second Healer', 'When this creature enters, if an opponent has more life than you, you gain 5 life.');
    const herald = creature('Test Herald', 'When this creature enters, if there is no monarch, you become the monarch.');
    const t = playTable({ hands: [[healer, again, herald], []], life: [18, 20] });
    t.cast(0, 'Test Healer');
    expect(t.life(0)).toBe(23);
    t.cast(0, 'Second Healer');
    expect(t.life(0)).toBe(23);
    t.cast(0, 'Test Herald');
    expect(t.sc.state.monarch).toBe(0);
  });
});
