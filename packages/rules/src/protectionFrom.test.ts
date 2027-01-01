// Protection from what the game says: a permanent's own colors, colors and mana values among permanents, a chosen
// player, the types of an exiled card (CR 702.16), and a player's protection from opponents or a card name.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import type { ObjectFilter } from './ir.js';
import type { Seat } from './state.js';
import { compileText } from './text/compile.js';
import { explainAbility } from './text/explain.js';
import { aimAt, fight, playTable, readCard } from './testing/play.js';
import type { PlayTable } from './testing/play.js';

const says = (text: string, isSpell = false): string => compileText(text, { isSpell }).map((a) => (a.conf === 'understood' ? explainAbility(a) : a.conf)).join(' / ');
const being = (name: string, text = '', pt = '2/2', cost = '{1}', type = 'Creature — Beast') => readCard('Test ' + name, type, cost, text, pt);
const zap = readCard('Test Zap', 'Instant', '{R}', '~ deals 2 damage to any target.');
const from = (t: PlayTable, name: string): (ObjectFilter | undefined)[] =>
  chars(t.sc.state, t.sc.lib, t.sc.id(name)).abilities.flatMap((a) => (a.ir.kind === 'keyword' && (a.ir.kw === 'protection' || a.ir.kw === 'hexproof') ? [a.ir.filter] : []));

it.each([
  ['Each creature has protection from each of its colors.', 'Creatures have protection from each of its colors.'],
  ['~ has protection from each color among permanents you control.', '~ has protection from each color among permanents you control.'],
  ['Artifacts you control have protection from each mana value among artifacts you control.', 'Artifacts you control have protection from each mana value among artifacts you control.'],
  ['You have protection from each of your opponents.', 'You have protection from each of your opponents.'],
  ['~ has protection from each color.', '~ has protection from each color.'],
])('reads %s', (text, said) => expect(says(text)).toBe(said));

it.each([
  // What a spell gives is settled as it resolves, not each time again; and no such choice was made here.
  ['Target creature gains protection from each of its colors until end of turn.', true],
  ['~ has protection from each color among cards in your graveyard.', false],
  ["~ has protection from each of the exiled card's card types.", false],
] as const)('leaves %s', (text, spell) => expect(compileText(text, { isSpell: spell }).every((a) => a.conf === 'understood')).toBe(false));

describe('qualities worked out for each permanent', () => {
  it('its own colors, as another effect has them', () => {
    const all = readCard('Test Amity', 'Enchantment', '{W}', 'Each creature has protection from each of its colors.');
    const ink = readCard('Test Ink', 'Enchantment', '{B}', 'Creatures your opponents control are black.');
    const t = playTable({ battlefield: [[all, being('Two', '', '2/2', '{R}{G}'), being('Rock', '', '1/1', '{2}')], []] });
    expect([from(t, 'Test Two'), from(t, 'Test Rock')]).toEqual([[{ colors: ['R', 'G'] }], []]);
    const u = playTable({ battlefield: [[all, ink], [being('Two', '', '2/2', '{R}{G}')]] });
    expect(from(u, 'Test Two')).toEqual([[{ colors: ['B'] }]].flat());
  });
  it('a red creature so protected takes nothing from a red spell, and blocks a red attacker for nothing', () => {
    const all = readCard('Test Amity', 'Enchantment', '{W}', 'Each creature has protection from each of its colors.');
    const t = playTable({ hands: [[zap], []], battlefield: [[all, being('Fire', '', '2/2', '{R}')], [being('Ember', '', '3/3', '{R}')]] });
    expect(() => t.cast(0, 'Test Zap', aimAt(['Test Ember']))).toThrow();
    const u = playTable({ battlefield: [[all, being('Fire', '', '2/2', '{R}')], [being('Ember', '', '3/3', '{G}')]] });
    fight(u, [['Test Fire', 1]], [['Test Ember', 'Test Fire']]);
    expect([u.sc.find('Test Fire').zone, u.sc.find('Test Ember').zone]).toEqual(['graveyard', 'battlefield']);
  });
  it('colors and mana values among permanents, as they come and go', () => {
    const shrine = being('Shrine', '~ has protection from each color among permanents you control.', '1/1', '{W}');
    const t = playTable({ hands: [[being('Leaf', '', '1/1', '{G}')], []], battlefield: [[shrine], [being('Ember', '', '1/1', '{R}')]] });
    expect(from(t, 'Test Shrine')).toEqual([{ colors: ['W'] }]);
    t.cast(0, 'Test Leaf');
    expect((from(t, 'Test Shrine')[0]?.colors ?? []).slice().sort()).toEqual(['G', 'W']);
    const smith = being('Smith', 'Artifacts you control have protection from each mana value among artifacts you control.');
    const cup = (n: number) => readCard('Test Cup ' + n, 'Artifact', '{' + n + '}', '');
    const u = playTable({ battlefield: [[smith, cup(1), cup(3)], []] });
    expect(from(u, 'Test Cup 3').map((f) => f?.manaValue?.[1]).sort()).toEqual([1, 3]);
  });
  it('the types of the card it exiled', () => {
    const golem = being('Golem', 'When ~ enters, exile target card from a graveyard.\n~ has protection from each of the exiled card\'s card types.', '3/3', '{1}', 'Artifact Creature — Golem');
    const t = playTable({ hands: [[golem], [zap]], battlefield: [[], []], graveyards: [[], [readCard('Test Bolt', 'Instant', '{R}', 'You gain 1 life.')]] });
    t.cast(0, 'Test Golem', aimAt(['Test Bolt']));
    expect(from(t, 'Test Golem')).toEqual([{ types: ['instant'] }]);
    t.d.pass(0);
    expect(() => t.cast(1, 'Test Zap', aimAt(['Test Golem']))).toThrow();
  });
});

describe('protection from a player', () => {
  it('stops what that player controls, and nobody else', () => {
    const nemesis = being('Nemesis', 'As ~ enters, choose a player.\n~ has protection from the chosen player.', '3/1');
    const t = playTable({ players: 3, hands: [[nemesis], [zap], [readCard('Test Spark', 'Instant', '{R}', '~ deals 2 damage to any target.')]], battlefield: [[], [], []] });
    t.cast(0, 'Test Nemesis', (p) => (p.body.k === 'choosePlayer' ? { k: 'choosePlayer', seat: 1 as Seat } : undefined));
    expect(from(t, 'Test Nemesis')).toEqual([{ ofSeat: 1 }]);
    t.d.pass(0);
    expect(() => t.cast(1, 'Test Zap', aimAt(['Test Nemesis']))).toThrow();
    t.d.act(1, { t: 'cancel' });
    t.d.pass(1);
    t.cast(2, 'Test Spark', aimAt(['Test Nemesis']));
    expect(t.sc.find('Test Nemesis').zone).toBe('graveyard');
  });
  it('a player protected from every opponent is dealt no damage by theirs and is no target, and still is for their own', () => {
    const virtue = being('Virtue', 'You have protection from each of your opponents.');
    const t = playTable({ hands: [[zap], [readCard('Test Spark', 'Instant', '{R}', '~ deals 2 damage to any target.')]], battlefield: [[virtue], [being('Ox', '', '5/5')]], turn: { active: 1 } });
    fight(t, [['Test Ox', 0]]);
    expect(t.life(0)).toBe(40);
    const u = playTable({ hands: [[zap], [readCard('Test Spark', 'Instant', '{R}', '~ deals 2 damage to any target.')]], battlefield: [[virtue], []] });
    u.cast(0, 'Test Zap', aimAt([0]));
    expect(u.life(0)).toBe(38);
    u.d.pass(0);
    expect(() => u.cast(1, 'Test Spark', aimAt([0]))).toThrow();
  });
});

it('a player protected from a card name takes nothing from a card of that name', () => {
  const halo = readCard('Test Halo', 'Enchantment', '{W}', 'As ~ enters, choose a card name.\nYou have protection from the chosen card name.');
  for (const named of ['Test Zap', 'Test Other']) {
    const t = playTable({ hands: [[halo], [zap, being('Other')]], battlefield: [[], []] });
    let asked = 0;
    t.cast(0, 'Test Halo', (p) => { if (p.body.k !== 'chooseType') return undefined; asked++; return { k: 'chooseType', type: named }; });
    expect(asked).toBe(1);
    t.d.pass(0);
    const shoot = () => t.cast(1, 'Test Zap', aimAt([0]));
    if (named === 'Test Zap') expect(shoot).toThrow();
    else { shoot(); expect(t.life(0)).toBe(38); }
  }
});

it('hexproof said of the player and the creature together is each one\'s own', () => {
  for (const [what, ok] of [['Test Breaker', false], [0, false], ['Test Ox', true], [1, true]] as const) {
    const t = playTable({ hands: [[], [zap]], battlefield: [[being('Breaker', 'During your turn, you and ~ have hexproof.'), being('Ox')], []] });
    t.d.pass(0);
    const shoot = () => t.cast(1, 'Test Zap', aimAt([what]));
    if (ok) expect(shoot).not.toThrow(); else expect(shoot).toThrow('That is not a legal target');
  }
});
