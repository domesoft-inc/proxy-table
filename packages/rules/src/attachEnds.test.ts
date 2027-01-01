// What an Aura or Equipment is attached to stops being what it may be attached to: the Aura goes to the graveyard
// (CR 303.4c, 704.5m), the Equipment stays without a creature (CR 301.5c, 704.5n). One case for each kind of wording.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { findObject } from './state.js';
import { aimAt, playTable, readCard, readings } from './testing/play.js';
import type { PlayTable } from './testing/play.js';
import type { CardSpec } from './testing/scenario.js';

const spell = (text: string): CardSpec => readCard('Test Spell', 'Instant', '{1}', text);
const host = (type: string, pt?: string, text = '', cost = '{G}'): CardSpec => readCard('Test Host', type, cost, text, pt);
const on = (t: PlayTable, name: string): string | null => {
  const at = findObject(t.sc.state, t.sc.id(name))?.attachedTo;
  return at && 'obj' in at ? chars(t.sc.state, t.sc.lib, at.obj).name : null;
};
const GROW = 'Target creature gets +3/+3 until end of turn.';
const RED = 'Target creature becomes red until end of turn.';
const FLY = 'Target creature gains flying until end of turn.';
const ISLAND = 'Target land becomes an Island until end of turn.';
const TAKE = 'Gain control of target creature.';

describe('an Aura whose "enchant" stops being true', () => {
  // The wording, what it is on and whose, what happens to that, and something that happens to it and changes nothing.
  it.each<[string, CardSpec, 0 | 1, string, string]>([
    ['creature with power 3 or less', host('Creature — Ox', '2/2'), 0, GROW, FLY],
    ['creature with mana value 2 or less', host('Creature — Ox', '2/2'), 0, 'Destroy target creature.', GROW],
    ['creature without flying', host('Creature — Ox', '2/2'), 0, FLY, GROW],
    ['green creature', host('Creature — Ox', '2/2'), 0, RED, GROW],
    ['red or green creature', host('Creature — Ox', '2/2'), 0, 'Target creature becomes blue until end of turn.', RED],
    ['nonblack creature', host('Creature — Ox', '2/2'), 0, 'Target creature becomes black until end of turn.', RED],
    ['Mountain', host('Land — Mountain'), 0, ISLAND, 'Untap target land.'],
    ['non-Wall creature', host('Creature — Ox', '2/2'), 0, 'Target creature becomes a Wall until end of turn.', GROW],
    ['creature an opponent controls', host('Creature — Ox', '2/2'), 1, TAKE, GROW],
    ["creature you don't control", host('Creature — Ox', '2/2'), 1, TAKE, GROW],
  ])('Enchant %s', (words, it, seat, ends, stays) => {
    const aura = readCard('Test Aura', 'Enchantment — Aura', '{1}', 'Enchant ' + words);
    expect([...readings(aura), ...readings(spell(ends)), ...readings(spell(stays))]).toEqual(['understood', 'understood', 'understood']);
    const after = (text: string): string | null => {
      const t = playTable({ hands: [[aura, spell(text)], []], battlefield: seat === 0 ? [[it], []] : [[], [it]] });
      t.cast(0, 'Test Aura', aimAt(['Test Host']));
      expect(on(t, 'Test Aura')).toBe('Test Host');
      t.cast(0, 'Test Spell', aimAt(['Test Host']));
      return on(t, 'Test Aura') ?? t.sc.find('Test Aura').zone;
    };
    expect([after(ends), after(stays)]).toEqual(['graveyard', 'Test Host']);
  });
  it('"you control" is asked of whoever controls the Aura', () => {
    const aura = readCard('Test Aura', 'Enchantment — Aura', '{1}', 'Enchant creature you control');
    const t = playTable({ hands: [[aura], [spell(TAKE)]], battlefield: [[host('Creature — Ox', '2/2')], []] });
    t.cast(0, 'Test Aura', aimAt(['Test Host']));
    t.sc.state.turn.priority = 1;
    t.cast(1, 'Test Spell', aimAt(['Test Host']));
    expect([t.sc.find('Test Host').zone, t.sc.find('Test Aura').zone]).toEqual(['battlefield', 'graveyard']);
  });
  it('a land or an artifact that is a creature for a turn only', () => {
    const aura = readCard('Test Aura', 'Enchantment — Aura', '{1}', 'Enchant creature');
    const spear = readCard('Test Spear', 'Artifact — Equipment', '{1}', 'Equipped creature gets +1/+0.\nEquip {1}');
    const t = playTable({ hands: [[spell('Target artifact becomes a 3/3 artifact creature until end of turn.'), aura], []], battlefield: [[host('Artifact'), spear], []] });
    t.cast(0, 'Test Spell', aimAt(['Test Host']));
    t.cast(0, 'Test Aura', aimAt(['Test Host']));
    t.activate(0, 'Test Spear', chars(t.sc.state, t.sc.lib, t.sc.id('Test Spear')).abilities.findIndex((a) => a.ir.kind === 'activated'), aimAt(['Test Host']));
    expect([on(t, 'Test Aura'), on(t, 'Test Spear')]).toEqual(['Test Host', 'Test Host']);
    const { number } = t.sc.state.turn;
    t.d.run((s) => s.turn.number > number);
    expect([t.sc.find('Test Aura').zone, t.sc.find('Test Spear').zone, on(t, 'Test Spear')]).toEqual(['graveyard', 'battlefield', null]);
  });
});

it('"Equip legendary creature" only says what it may be activated for: the Equipment stays when that stops being true (CR 702.6c)', () => {
  const spear = readCard('Test Spear', 'Artifact — Equipment', '{1}', 'Equipped creature gets +1/+0.\nEquip Goblin {1}');
  const t = playTable({ hands: [[spell('Target creature becomes a Wall until end of turn.')], []], battlefield: [[spear, host('Creature — Goblin', '2/2')], []] });
  t.activate(0, 'Test Spear', chars(t.sc.state, t.sc.lib, t.sc.id('Test Spear')).abilities.findIndex((a) => a.ir.kind === 'activated'), aimAt(['Test Host']));
  t.cast(0, 'Test Spell', aimAt(['Test Host']));
  expect([chars(t.sc.state, t.sc.lib, t.sc.id('Test Host')).subtypes, on(t, 'Test Spear')]).toEqual([['Wall'], 'Test Host']);
});
