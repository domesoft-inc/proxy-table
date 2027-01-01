// Devour beyond creatures and what a card says of what it devoured (CR 702.82), from invented card text.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import type { Chooser, PlayTable } from './testing/play.js';
import { countersOf, playTable, readCard, readings, written } from './testing/play.js';
import { basic, type CardSpec } from './testing/scenario.js';

const bear = (name: string, type = 'Creature — Bear', text = ''): CardSpec => readCard(name, type, '{1}', text, '2/2');
const eater = (text: string): CardSpec => readCard('Test Glutton', 'Creature — Dragon', '{2}', text, '1/1');
const eats = (...names: string[]): Chooser => (p, t) => (p.title === 'choosing what to devour' && p.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: p.body.from.filter((id) => names.includes(t.names([id])[0] as string)) } : undefined);
/** How many were offered. */
const offered = (t: PlayTable): number => t.asked.reduce((n, p) => n + (p.title === 'choosing what to devour' && p.body.k === 'chooseObjects' ? p.body.from.length : 0), 0);
const forest = basic('Forest', 'Spare Forest');

describe('devour of another quality, and devour X (CR 702.82a, 702.82c)', () => {
  it('takes only what it names, a creature or not', () => {
    const t = playTable({ hands: [[eater('Devour land 3')], []], battlefield: [[forest, basic('Swamp', 'Spare Swamp'), bear('Bear A')], [basic('Plains', 'Their Plains')]] });
    t.cast(0, 'Test Glutton', eats('Spare Forest', 'Bear A'));
    expect([offered(t), countersOf(t, 'Test Glutton'), t.sc.find('Bear A').zone, t.sc.find('Spare Forest').zone]).toStrictEqual([2, 3, 'battlefield', 'graveyard']);
  });

  it('devour X puts as many for each as were sacrificed', () => {
    const t = playTable({ hands: [[eater('Devour X, where X is the number of creatures devoured this way')], []], battlefield: [[bear('Bear A'), bear('Bear B'), bear('Bear C'), forest], []] });
    t.cast(0, 'Test Glutton', eats('Bear A', 'Bear B', 'Bear C'));
    expect([offered(t), countersOf(t, 'Test Glutton')]).toStrictEqual([3, 9]);
  });

  it('a token with it asks as it enters', () => {
    const t = playTable({ hands: [[readCard('Test Hatch', 'Sorcery', '{1}', 'Create a 1/1 red Dragon creature token with flying and devour 2.')], []], battlefield: [[bear('Bear A')], []] });
    t.cast(0, 'Test Hatch', eats('Bear A'));
    expect([offered(t), countersOf(t, 'Dragon')]).toStrictEqual([1, 2]);
  });

  it.each(['Devour nonland 2', 'Devour 0', 'Devour X, where X is the number of lands you control', 'Devour tapped creature 2'])('left by hand: %s', (text) => {
    expect(readings(written('Test Glutton', 'Creature — Dragon', '{2}', text, { pt: '1/1' })).every((c) => c === 'understood')).toBe(false);
  });
});

describe('what it devoured (CR 702.82b)', () => {
  const table = (text: string) => playTable({ hands: [[eater(text)], []], battlefield: [[bear('Goblin A', 'Creature — Goblin'), bear('Shifter', 'Creature — Shapeshifter', 'Changeling'), bear('Bear A')], []] });

  it('counts them, also those of one type, a changeling with them', () => {
    const text = 'Devour 1\nWhen this creature enters, you gain 2 life for each creature it devoured.\nWhen this creature enters, you gain life equal to the number of Goblins it devoured.';
    const t = table(text);
    t.cast(0, 'Test Glutton', eats('Goblin A', 'Shifter', 'Bear A'));
    expect(t.life(0)).toBe(40 + 6 + 2);
    const none = table(text);
    none.cast(0, 'Test Glutton');
    expect(none.life(0)).toBe(40);
  });

  it('is known of it after it has left (CR 608.2h)', () => {
    const t = table('Devour 1\nWhen this creature dies, you gain 2 life for each creature it devoured.');
    t.cast(0, 'Test Glutton', eats('Goblin A', 'Bear A'));
    t.d.act(0, { t: 'fix', op: { op: 'move', obj: t.sc.id('Test Glutton'), to: 'graveyard', pos: 'top', controller: null, tapped: false } });
    t.settle();
    expect(t.life(0)).toBe(44);
  });

  it('gives it keywords only when it devoured one', () => {
    const text = 'Devour 1\nThis creature has flying and trample if it devoured a creature.';
    const words = (names: string[]) => {
      const t = table(text);
      t.cast(0, 'Test Glutton', eats(...names));
      return chars(t.sc.state, t.sc.lib, t.sc.id('Test Glutton')).keywords.filter((k) => k === 'flying' || k === 'trample').sort();
    };
    expect([words(['Bear A']), words([])]).toStrictEqual([['flying', 'trample'], []]);
  });
});
