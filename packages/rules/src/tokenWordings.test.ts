// Token choices, amass, counted pumps and triggers about creature tokens.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { isAutomatic } from './effects/automatic.js';
import { explainAbility } from './text/explain.js';
import { aimAt, fight, playTable, written } from './testing/play.js';
import { placed, type CardSpec } from './testing/scenario.js';

const read = (c: CardSpec) => { for (const a of c.extra) { expect([a.conf, isAutomatic(a), a.span?.text]).toStrictEqual(['understood', true, a.span?.text]); expect(explainAbility(a)).not.toMatch(/undefined|\[object/); } return c; };
const spell = (text: string) => read(written('Test Spell', 'Sorcery', '{0}', text));
const creature = (name: string, text = '', pt = '2/2', type = 'Soldier') => written(name, 'Creature — ' + type, '{1}', text, { pt });
type T = ReturnType<typeof playTable>;
const tokens = (t: T, name: string) => t.sc.state.zones.battlefield.map((id) => chars(t.sc.state, t.sc.lib, id)).filter((d) => d.name === name);

describe('a Food token or a Treasure token', () => {
  const card = () => read(written('Test Farmer', 'Enchantment', '{0}', 'When Test Farmer enters, create a Food token or a Treasure token.'));
  it.each([[0, 'Food'], [1, 'Treasure']])('choosing %s', (mode, name) => {
    const t = playTable({ hands: [[card()], []] });
    t.cast(0, 'Test Farmer', (p) => (p.body.k === 'modes' ? { k: 'modes', modes: [mode as number] } : undefined));
    expect(tokens(t, name as string).length).toBe(1);
  });
});

describe('amass', () => {
  const card = () => spell('Amass Zombies 2.');
  it('makes an Army when there is none', () => {
    const t = playTable({ hands: [[card()], []] });
    t.cast(0, 'Test Spell');
    const army = tokens(t, 'Zombie Army');
    expect(army.map((d) => [d.power, d.toughness, d.subtypes.join(' ')])).toStrictEqual([[2, 2, 'Zombie Army']]);
  });
  it('grows the Army there is, which becomes a Zombie', () => {
    const t = playTable({ hands: [[card()], []], battlefield: [[creature('Host', '', '1/1', 'Orc Army')], []] });
    t.cast(0, 'Test Spell');
    const d = chars(t.sc.state, t.sc.lib, t.sc.id('Host'));
    expect([d.power, d.subtypes.includes('Zombie'), tokens(t, 'Zombie Army').length]).toStrictEqual([3, true, 0]);
  });
});

describe('a bonus for creatures with base power or toughness 1', () => {
  const card = () => read(written('Test Blade', 'Artifact — Equipment', '{0}', 'Equipped creature gets +1/+1 for each creature you control with base power or toughness 1.\nEquip {0}'));
  it('counts either', () => {
    const t = playTable({ battlefield: [[card(), creature('Wall', '', '1/4'), creature('Pin', '', '3/1'), creature('Big', '', '3/3')], []] });
    const equip = chars(t.sc.state, t.sc.lib, t.sc.id('Test Blade')).abilities.findIndex((x) => x.ir.kind === 'activated');
    t.activate(0, 'Test Blade', equip, aimAt(['Big']));
    const d = chars(t.sc.state, t.sc.lib, t.sc.id('Big'));
    expect(t.sc.find('Test Blade').attachedTo).toStrictEqual({ obj: t.sc.id('Big') });
    expect([d.power, d.toughness]).toStrictEqual([5, 5]);
  });
});

describe('others shrink for each creature of a type you control', () => {
  const card = () => spell('Each creature that isn\'t a Rat gets -1/-1 until end of turn for each creature you control that\'s a Rat.');
  it('two Rats shrink the rest by two', () => {
    const t = playTable({ hands: [[card()], []], battlefield: [[creature('R1', '', '1/1', 'Rat'), creature('R2', '', '1/1', 'Rat')], [creature('Ox', '', '3/3'), creature('Ant', '', '2/2')]] });
    t.cast(0, 'Test Spell');
    expect([chars(t.sc.state, t.sc.lib, t.sc.id('Ox')).power, t.sc.find('Ant').zone, t.sc.find('R1').zone]).toStrictEqual([1, 'graveyard', 'battlefield']);
  });
});

describe('a creature token that leaves, attacking or not', () => {
  const card = () => read(written('Test Warlord', 'Enchantment', '{0}', 'Whenever a creature token you control leaves the battlefield, draw a card if it was attacking. Otherwise, each opponent loses 1 life.'));
  it('not attacking: each opponent loses 1', () => {
    const t = playTable({ players: 3, hands: [[spell('Create a 1/1 red Goblin creature token.'), written('Test Blast', 'Instant', '{0}', 'Destroy target creature.')], [], []], battlefield: [[card()], [], []] });
    t.cast(0, 'Test Spell');
    t.cast(0, 'Test Blast', aimAt(['Goblin']));
    expect([t.life(1), t.life(2), t.hand(0).length]).toStrictEqual([39, 39, 0]);
  });
});

describe('attacking with it or your commander', () => {
  const card = () => read(creature('Test Leader', 'Whenever you attack with Test Leader and/or your commander, for each opponent, create a 1/1 red Goblin creature token that\'s tapped and attacking that player.'));
  it('a token at each opponent', () => {
    const t = playTable({ players: 3, battlefield: [[placed(card(), {})], [], []] });
    fight(t, [['Test Leader', 1]]);
    expect(tokens(t, 'Goblin').length).toBe(2);
  });
  it('nothing for another attacker', () => {
    const t = playTable({ players: 3, battlefield: [[placed(card(), {}), placed(creature('Grunt'), {})], [], []] });
    fight(t, [['Grunt', 1]]);
    expect(tokens(t, 'Goblin').length).toBe(0);
  });
});
