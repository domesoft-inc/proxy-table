// Damage to and from what an Equipment or Aura is attached to, prevented, sent on and doubled (CR 301.5, 303.4, 614.1a, 614.9, 615.1).
import { describe, expect, it } from 'vitest';
import type { PlayTable } from './testing/play.js';
import { aimAt, fight, playedWhole, readCard, readings, written } from './testing/play.js';
import type { CardSpec } from './testing/scenario.js';
import { basic } from './testing/scenario.js';

const being = (name: string, pt: string) => readCard('Test ' + name, 'Creature — Elk', '{1}', '', pt);
const bolt = readCard('Test Bolt', 'Instant', '{R}', '~ deals 3 damage to any target.');
/** Test Ox (2/7) wears the card; Test Elk (2/5) does not; Test Foe (2/5) is the opponent's. */
const worn = (text: string, aura = false): PlayTable => {
  const item: CardSpec = aura ? readCard('Test Wrap', 'Enchantment — Aura', '{W}', 'Enchant creature\n' + text) : readCard('Test Wrap', 'Artifact — Equipment', '{2}', text + '\nEquip {1}');
  const t = playedWhole({ pools: ['RRR', ''], hands: [[bolt], []], battlefield: [[being('Ox', '2/7'), being('Elk', '2/5'), item], [being('Foe', '2/5')]], libraries: [[basic('Plains')], [basic('Plains')]] });
  t.sc.find('Test Wrap').attachedTo = { obj: t.sc.id('Test Ox') };
  return t;
};
const hurt = (t: PlayTable, name: string): number => t.sc.find('Test ' + name).damage;
const bolted = (text: string, aim: string | number, aura = false): number[] => {
  const t = worn(text, aura);
  t.cast(0, 'Test Bolt', aimAt([aim as never]));
  return [hurt(t, 'Ox'), hurt(t, 'Elk'), 40 - t.life(0)];
};

describe('damage to it', () => {
  it('noncombat damage alone is prevented', () => {
    const text = 'Prevent all noncombat damage that would be dealt to equipped creature.';
    expect(bolted(text, 'Test Ox')).toEqual([0, 0, 0]);
    expect(bolted(text, 'Test Elk')).toEqual([0, 3, 0]);
    const t = worn(text);
    fight(t, [['Test Ox', 1]], [['Test Foe', 'Test Ox']]);
    expect(hurt(t, 'Ox')).toBe(2);
  });
  it('some of it is prevented, each time', () => {
    const text = 'If a source would deal damage to equipped creature, prevent 2 of that damage.';
    expect(bolted(text, 'Test Ox')).toEqual([1, 0, 0]);
    expect(bolted(text, 'Test Elk')).toEqual([0, 3, 0]);
  });
  it('what would be dealt to you is dealt to it', () => {
    const text = 'All damage that would be dealt to you is dealt to equipped creature instead.';
    expect(bolted(text, 0)).toEqual([3, 0, 0]);
    const t = worn(text);
    t.sc.find('Test Wrap').attachedTo = null;
    t.cast(0, 'Test Bolt', aimAt([0]));
    expect([hurt(t, 'Ox'), t.life(0)]).toEqual([0, 37]);
  });
  it('more of it', () => {
    expect(bolted('If a source would deal damage to enchanted creature, it deals double that damage to that creature instead.', 'Test Ox', true)).toEqual([6, 0, 0]);
    expect(bolted('If a source would deal damage to enchanted creature, it deals double that damage to that creature instead.', 'Test Elk', true)).toEqual([0, 3, 0]);
  });
});

describe('damage from it', () => {
  it('and to it, in combat', () => {
    const t = worn('Prevent all combat damage that would be dealt to and dealt by enchanted creature.', true);
    fight(t, [['Test Ox', 1], ['Test Elk', 1]], [['Test Foe', 'Test Ox']]);
    expect([hurt(t, 'Ox'), hurt(t, 'Foe'), t.life(1)]).toEqual([0, 0, 38]);
  });
  it('only from it', () => {
    const t = worn('Prevent all damage that would be dealt by enchanted creature.', true);
    fight(t, [['Test Ox', 1]], [['Test Foe', 'Test Ox']]);
    expect([hurt(t, 'Ox'), hurt(t, 'Foe')]).toEqual([2, 0]);
  });
  it('is doubled, whoever it hits, or players only', () => {
    const all = worn('Double all damage equipped creature would deal.');
    fight(all, [['Test Ox', 1], ['Test Elk', 1]], [['Test Foe', 'Test Ox']]);
    expect([hurt(all, 'Foe'), all.life(1)]).toEqual([4, 38]);
    const players = worn('If equipped creature would deal combat damage to a player, it deals double that damage instead.');
    fight(players, [['Test Ox', 1], ['Test Elk', 1]]);
    expect(players.life(1)).toBe(34);
  });
});

it.each(['Prevent all damage that would be dealt to enchanted creature by sources of the last chosen color.', 'All damage that would be dealt to enchanted creature is dealt to its controller instead.'])('left by hand: %s', (text) => {
  expect(readings(written('Test Odd', 'Enchantment — Aura', '{1}', 'Enchant creature\n' + text))).toContain('none');
});
