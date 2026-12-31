// Flip cards (CR 710): the lower half counts once the permanent is flipped, colors and mana cost stay.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import type { CardSpec } from './testing/scenario.js';
import type { PlayTable } from './testing/play.js';
import { pick, playTable, read, readings, written } from './testing/play.js';
import { viewFor } from './view.js';

const lower = read(written('Test Elder', 'Legendary Creature — Fox Monk', '', 'Other creatures you control get +1/+1.\nWhen Test Elder dies, you gain 7 life.', { pt: '4/5' }));
const flips = (text: string, pt = '1/1', back: CardSpec = lower, type = 'Creature — Fox'): CardSpec => read(written('Test Pupil', type, '{2}{W}', text, { pt, back, layout: 'flip' }));
const bear = written('Bear', 'Creature — Bear', '{1}{G}', '', { pt: '2/2' });
const rock = (n: number): CardSpec => written('Rock ' + n, 'Artifact', '{0}', '');
const now = (t: PlayTable, name: string): unknown[] => {
  const d = chars(t.sc.state, t.sc.lib, t.sc.id(name));
  return [d.name, d.power, d.toughness, d.colors.join(''), d.manaValue, d.supertypes.join(' '), d.subtypes.join(' ')];
};

describe('a flip card', () => {
  const tap = '{1}: Draw a card. If you have two or more cards in hand, flip this creature.';

  it('flips when its ability says so: the lower half, in the colors and at the cost of the card (CR 710.1c)', () => {
    const watcher = read(written('Test Watcher', 'Enchantment', '{1}', 'Whenever a permanent transforms, you lose 5 life.'));
    const t = playTable({ battlefield: [[flips(tap), bear, watcher], []], libraries: [[rock(1), rock(2), rock(3)], []] });
    t.activate(0, 'Test Pupil', 0);
    expect(now(t, 'Test Pupil')).toStrictEqual(['Test Pupil', 1, 1, 'W', 3, '', 'Fox']);
    t.activate(0, 'Test Pupil', 0);
    expect(now(t, 'Test Elder')).toStrictEqual(['Test Elder', 4, 5, 'W', 3, 'legendary', 'Fox Monk']);
    // Its static ability works, its old ability is gone, and nothing transformed.
    expect(now(t, 'Bear').slice(1, 3)).toStrictEqual([3, 3]);
    expect(chars(t.sc.state, t.sc.lib, t.sc.id('Test Elder')).abilities.some((a) => a.ir.kind === 'activated')).toBe(false);
    expect(t.life(0)).toBe(40);
    // Every seat sees which half is up.
    for (const seat of [0, 1]) expect(viewFor(t.sc.state, t.sc.lib, seat).battlefield.find((o) => o.def?.name === 'Test Elder')?.def?.face).toBe('back');
  });

  it('is its upper half anywhere but on the battlefield, and dies as what it was (CR 710.2, 603.10a)', () => {
    const t = playTable({ battlefield: [[flips('{1}: Flip this creature.'), rock(0)], []], hands: [[written('End', 'Instant', '{0}', 'Destroy target creature.')], []] });
    t.activate(0, 'Test Pupil', 0);
    t.cast(0, 'End', pick(t.sc.id('Test Elder')));
    expect([t.sc.find('Test Pupil').zone, t.sc.find('Test Pupil').status.flipped, t.life(0)]).toStrictEqual(['graveyard', undefined, 47]);
  });

  it('a copy of a flipped one is not flipped, and can flip by itself (CR 707.2)', () => {
    const t = playTable({ battlefield: [[flips('{1}: Flip this creature.')], []], hands: [[written('Twin', 'Sorcery', '{0}', "Create a token that's a copy of target creature, except it isn't legendary.")], []] });
    t.activate(0, 'Test Pupil', 0);
    t.cast(0, 'Twin', pick(t.sc.id('Test Elder')));
    // The other one gives +1/+1.
    expect(now(t, 'Test Pupil').slice(0, 3)).toStrictEqual(['Test Pupil', 2, 2]);
    t.activate(0, 'Test Pupil', 0);
    const elders = t.sc.state.zones.battlefield.map((id) => chars(t.sc.state, t.sc.lib, id)).filter((d) => d.name === 'Test Elder');
    expect(elders.map((d) => [d.power, d.toughness, d.supertypes.length])).toStrictEqual([[5, 6, 1], [5, 6, 0]]);
  });

  it.each([
    ['When you have 43 or more life, flip Test Pupil.', 'Test Boon', 'You gain 3 life.'],
    ['When this creature has flying, flip it.', 'Test Boon', 'Creatures you control gain flying until end of turn.'],
  ])('a state flips it once (CR 603.8): %s', (text, name, other) => {
    const t = playTable({ battlefield: [[flips(text)], []], hands: [[written(name, 'Instant', '{0}', other)], []] });
    expect(now(t, 'Test Pupil')[0]).toBe('Test Pupil');
    t.cast(0, name);
    expect(now(t, 'Test Elder')[0]).toBe('Test Elder');
    expect(t.sc.state.zones.stack).toHaveLength(0);
  });

  it('"the fourth spell of a turn" counts the spells of every player', () => {
    const t = playTable({ battlefield: [[flips('Whenever the fourth spell of a turn is cast, flip Test Pupil.')], []], hands: [[rock(1), rock(2), rock(3), rock(4)], []] });
    for (const n of [1, 2, 3]) t.cast(0, 'Rock ' + n);
    expect(now(t, 'Test Pupil')[0]).toBe('Test Pupil');
    t.cast(0, 'Rock 4');
    expect(now(t, 'Test Elder')[0]).toBe('Test Elder');
  });

  it('two Auras on it; no card left in that graveyard', () => {
    const aura = (n: number): CardSpec => written('Test Veil ' + n, 'Enchantment — Aura', '{0}', 'Enchant creature');
    const t = playTable({ battlefield: [[flips('{1}: If this creature is enchanted by two or more Auras, flip it.')], []], hands: [[aura(1), aura(2)], []] });
    t.cast(0, 'Test Veil 1', pick(t.sc.id('Test Pupil')));
    t.activate(0, 'Test Pupil', 0);
    expect(now(t, 'Test Pupil')[0]).toBe('Test Pupil');
    t.cast(0, 'Test Veil 2', pick(t.sc.id('Test Pupil')));
    t.activate(0, 'Test Pupil', 0);
    expect(now(t, 'Test Elder')[0]).toBe('Test Elder');
    const g = playTable({ battlefield: [[flips("{1}: Exile target card from an opponent's graveyard. If no cards are in that graveyard, flip this creature."), rock(0)], []], graveyards: [[rock(5)], [rock(1), rock(2)]] });
    g.activate(0, 'Test Pupil', 0, pick(g.sc.id('Rock 1')));
    expect(now(g, 'Test Pupil')[0]).toBe('Test Pupil');
    g.activate(0, 'Test Pupil', 0, pick(g.sc.id('Rock 2')));
    expect(now(g, 'Test Elder')[0]).toBe('Test Elder');
  });

  it('"return it to the battlefield flipped"', () => {
    const essence = read(written("Test Pupil's Essence", 'Legendary Enchantment', '', 'Creatures you control get +2/+2.'));
    const t = playTable({ battlefield: [[flips('When Test Pupil dies, return it to the battlefield flipped.', '4/4', essence), bear], []], hands: [[written('End', 'Instant', '{0}', 'Destroy target creature.')], []] });
    t.cast(0, 'End', pick(t.sc.id('Test Pupil')));
    expect([t.sc.find("Test Pupil's Essence").zone, ...now(t, "Test Pupil's Essence").slice(0, 3)]).toStrictEqual(['battlefield', "Test Pupil's Essence", null, null]);
    expect(now(t, 'Bear').slice(1, 3)).toStrictEqual([4, 4]);
  });

  it('a player may turn it back by hand', () => {
    const t = playTable({ battlefield: [[flips('{1}: Flip this creature.')], []] });
    t.activate(0, 'Test Pupil', 0);
    t.d.act(0, { t: 'fix', op: { op: 'transform', obj: t.sc.id('Test Elder') } });
    expect(now(t, 'Test Pupil')[0]).toBe('Test Pupil');
  });

  it('only a card with a lower half is flipped, and only itself', () => {
    expect(readings(written('Test Pupil', 'Creature — Fox', '{W}', '{1}: Flip this creature.', { pt: '1/1' }))).not.toContain('understood');
    expect(readings(written('Test Pupil', 'Creature — Fox', '{W}', '{1}: Flip target creature.', { pt: '1/1', back: lower, layout: 'flip' }))).not.toContain('understood');
    expect(readings(written('Test Pupil', 'Creature — Fox', '{W}', 'When you have 30 or more life, flip Test Pupil and draw a card.', { pt: '1/1', back: lower, layout: 'flip' }))).not.toContain('understood');
  });
});

describe('an enchantment that a state makes a creature', () => {
  const text = 'When a player has no cards in hand, if this permanent is an enchantment, it becomes a 4/4 Crocodile creature.';
  it('becomes one once, and is no enchantment any more (CR 603.4, 603.8)', () => {
    const t = playTable({ battlefield: [[read(written('Hidden Test', 'Enchantment', '{1}{G}', text))], []], hands: [[rock(1)], [rock(2)]] });
    expect(chars(t.sc.state, t.sc.lib, t.sc.id('Hidden Test')).types).toStrictEqual(['enchantment']);
    t.cast(0, 'Rock 1');
    const d = chars(t.sc.state, t.sc.lib, t.sc.id('Hidden Test'));
    expect([d.types, d.power, d.toughness, d.subtypes]).toStrictEqual([['creature'], 4, 4, ['Crocodile']]);
  });
  it('is left to the players where it would go on for ever', () => {
    for (const line of [text.replace('if this permanent is an enchantment, ', ''), text.replace('.', ' in addition to its other types.')]) {
      expect(readings(written('Hidden Test', 'Enchantment', '{1}{G}', line))).not.toContain('understood');
    }
  });
});
