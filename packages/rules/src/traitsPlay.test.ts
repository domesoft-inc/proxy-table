// The rarer descriptions of an object, read and played (traits.ts): outlaws, face down, kicked, two
// colours at once, another player's card, an object's own two numbers, coloured symbols in a cost.
import { describe, expect, it } from 'vitest';
import { aimAt, countersOf, playTable, readCard, readings, written, type Chooser } from './testing/play.js';

const enchantment = (text: string, name = 'Test Witness'): ReturnType<typeof readCard> => readCard(name, 'Enchantment', '{1}', text);
const creature = (name: string, pt: string, text = '', types = 'Bear', cost = '{G}'): ReturnType<typeof readCard> => readCard(name, 'Creature — ' + types, cost, text, pt);
const kick = (yes: boolean): Chooser => (prompt) => (prompt.body.k === 'yesNo' ? { k: 'yesNo', yes } : undefined);

describe('read whole', () => {
  it.each([
    'Whenever another outlaw you control enters, draw a card.',
    'Whenever a face-down creature you control dies, draw a card.',
    "Whenever you cast a spell that's both red and white, scry 1.",
    'Whenever ~ or another creature you control with flash or haste dies, draw a card.',
    "Whenever a creature you control but don't own dies, draw a card.",
    'Whenever you cast a noncreature spell with one or more blue mana symbols in its mana cost, scry 1.',
    'Whenever you cast a spell that has convoke, draw a card.',
  ])('%s', (text) => {
    expect(readings(written('Test Card', 'Enchantment', '{1}', text))).toStrictEqual(['understood']);
  });

  it.each([
    "Whenever you cast a spell that's both red and shiny, scry 1.",
    'Whenever you cast a kicked, draw a card.',
    'Creatures you control with toughness greater than their power get +1/+1.',
    'Destroy target creature with power greater than his toughness.',
  ])('left by hand: %s', (text) => {
    expect(readings(written('Test Card', 'Enchantment', '{1}', text))).not.toContain('understood');
  });
});

describe('played', () => {
  it('an outlaw is any of five kinds (CR 700.12), and a non-outlaw none of them', () => {
    const end = readCard('Test End', 'Sorcery', '{B}', 'Destroy all non-outlaw creatures.');
    const t = playTable({ hands: [[creature('Test Rogue', '1/1', '', 'Human Rogue'), creature('Test Bear', '2/2'), end], []], battlefield: [[enchantment('Whenever an outlaw you control enters, you gain 1 life.')], []] });
    t.cast(0, 'Test Rogue');
    t.cast(0, 'Test Bear');
    expect(t.life(0)).toBe(41);
    t.cast(0, 'Test End');
    expect(t.sc.find('Test Rogue').zone).toBe('battlefield');
    expect(t.sc.find('Test Bear').zone).toBe('graveyard');
  });

  it.each([[true, 41], [false, 40]])('"a kicked spell" hears one that was kicked: %s (CR 702.33d)', (yes, life) => {
    const spell = readCard('Test Jolt', 'Sorcery', '{G}', 'Kicker {1}\nScry 1.');
    const t = playTable({ hands: [[spell], []], battlefield: [[enchantment('Whenever you cast a kicked spell, you gain 1 life.')], []] });
    t.cast(0, 'Test Jolt', kick(yes));
    expect(t.life(0)).toBe(life);
  });

  it('two colours at once, and a symbol of a colour in the cost', () => {
    const t = playTable({
      hands: [[creature('Test Red', '1/1', '', 'Bear', '{R}'), creature('Test Pair', '1/1', '', 'Bear', '{R}{W}')], []],
      battlefield: [[enchantment("Whenever you cast a spell that's both red and white, you gain 1 life."), enchantment('Whenever you cast a spell with one or more red mana symbols in its mana cost, you gain 10 life.', 'Test Watcher')], []],
    });
    t.cast(0, 'Test Red');
    expect(t.life(0)).toBe(50);
    t.cast(0, 'Test Pair');
    expect(t.life(0)).toBe(61);
  });

  it("an object's own two numbers (CR 208)", () => {
    const t = playTable({ hands: [[creature('Test Wall', '1/3'), creature('Test Bear', '2/2')], []], battlefield: [[enchantment('Whenever a creature you control with toughness greater than its power enters, put a +1/+1 counter on it.')], []] });
    t.cast(0, 'Test Wall');
    t.cast(0, 'Test Bear');
    expect([countersOf(t, 'Test Wall'), countersOf(t, 'Test Bear')]).toStrictEqual([1, 0]);
  });

  it('"you control but don\'t own" is a card of another player (CR 108.3)', () => {
    const take = readCard('Test Theft', 'Sorcery', '{U}', 'Gain control of target creature.');
    const doom = (name: string): ReturnType<typeof readCard> => readCard(name, 'Sorcery', '{B}', 'Destroy target creature.');
    const t = playTable({ hands: [[take, doom('Test Doom'), doom('Test Gloom')], []], battlefield: [[creature('Test Mine', '1/1'), enchantment("Whenever a creature you control but don't own dies, you gain 1 life.")], [creature('Test Theirs', '1/1')]] });
    t.cast(0, 'Test Doom', aimAt(['Test Mine']));
    expect(t.life(0)).toBe(40);
    t.cast(0, 'Test Theft', aimAt(['Test Theirs']));
    t.cast(0, 'Test Gloom', aimAt(['Test Theirs']));
    expect(t.life(0)).toBe(41);
  });
});
