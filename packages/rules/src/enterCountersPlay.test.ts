// Counters of several kinds, or of a chosen one, that a permanent enters with; and abilities that say what colors
// or what creature types it has.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { explainAbility } from './text/explain.js';
import { aimAt, playTable, readCard, readings, written, type PlayTable } from './testing/play.js';
import { basic, creature } from './testing/scenario.js';

const cub = (text: string, cost = '{2}') => readCard('Test Cub', 'Creature — Bear', cost, text, '1/1');
const enter = (text: string, opts: Parameters<typeof playTable>[0] = {}, choose?: Parameters<PlayTable['cast']>[2], cost?: string): PlayTable => {
  const t = playTable({ hands: [[cub(text, cost)], []], ...opts });
  t.cast(0, 'Test Cub', choose);
  return t;
};
const has = (t: PlayTable): Record<string, number> => ({ ...t.sc.find('Test Cub').counters });
const understood = (text: string): boolean => readings(written('Test Cub', 'Creature — Bear', '{2}', text, { pt: '1/1' })).every((c) => c === 'understood');
const says = (text: string): string[] => cub(text).extra.map((a) => explainAbility(a).replace(/\.$/, ''));
const bear = (name: string, cost = '{1}{G}') => creature(name, cost, 2, 2, { subtypes: ['Bear'] });

describe('reading', () => {
  it.each([
    'Test Cub enters with your choice of a dream or a wish on it.',
    'Test Cub enters with your choice of two different counters on it from among reach and flying.',
    'Test Cub enters with a flying counter and a flying counter on it.',
    'Test Cub enters with a +1/+1 counter on another creature.',
    'Test Cub is all sizes.',
    'Test Cub is also a big one.',
  ])('is not read: %s', (text) => expect(understood(text)).toBe(false));
  it('is said back', () => {
    expect(says('Test Cub enters with your choice of a +1/+1, first strike, or vigilance counter on it.')).toStrictEqual(['~ enters with your choice of a +1/+1 counter, a first strike counter, or a vigilance counter on it']);
    expect(says('Test Cub is all colors.')).toStrictEqual(['~ is all colors']);
    expect(says('All Slivers are colorless.')).toStrictEqual(['Slivers are colorless']);
  });
});

describe('counters of more than one kind (CR 122.6, 614.1c)', () => {
  it('all of them', () => {
    expect(has(enter('Test Cub enters with a +1/+1 counter, a flying counter, and a shield counter on it.'))).toStrictEqual({ '+1/+1': 1, flying: 1, shield: 1 });
    expect(has(enter('Test Cub enters with two +1/+1 counters and a lifelink counter on it.'))).toStrictEqual({ '+1/+1': 2, lifelink: 1 });
    expect(has(enter('Test Cub enters with a hexproof counter on Test Cub.'))).toStrictEqual({ hexproof: 1 });
  });
  it('one more for each', () => {
    const field = { battlefield: [[bear('Test A'), bear('Test B')], [bear('Test C')]] };
    expect(has(enter('Test Cub enters with a +1/+1 counter on it plus an additional +1/+1 counter on it for each other creature you control.', field))).toStrictEqual({ '+1/+1': 3 });
    const two = { battlefield: [[bear('Test A'), bear('Test B', '{R}{G}')], []] };
    expect(has(enter('Test Cub enters with a +1/+1 counter on it for each other red creature you control and a +1/+1 counter on it for each other green creature you control.', two))).toStrictEqual({ '+1/+1': 3 });
  });
  it('the chosen kind, which gives its keyword (CR 122.1b)', () => {
    const t = enter('Test Cub enters with your choice of a trample counter or a menace counter on it.', {}, (p) => (p.body.k === 'modes' ? { k: 'modes', modes: [1] } : undefined));
    expect([has(t), chars(t.sc.state, t.sc.lib, t.sc.id('Test Cub')).keywords]).toStrictEqual([{ menace: 1 }, ['menace']]);
    const u = enter('Test Cub enters with your choice of two different counters on it from among menace, deathtouch, and lifelink.', {}, (p) => (p.body.k === 'modes' ? { k: 'modes', modes: [0, 2] } : undefined));
    expect(has(u)).toStrictEqual({ menace: 1, lifelink: 1 });
  });
});

describe('counters on a condition', () => {
  it('of how it was cast', () => {
    const text = "Test Cub enters with three +1/+1 counters on it if you didn't cast it from your hand.";
    expect(has(enter(text))).toStrictEqual({});
    const t = playTable({ graveyards: [[cub(text)], []], hands: [[readCard('Test Raise', 'Sorcery', '{B}', 'Return target creature card from your graveyard to the battlefield.')], []] });
    t.cast(0, 'Test Raise', aimAt(['Test Cub']));
    expect(has(t)).toStrictEqual({ '+1/+1': 3 });
  });
  it('of the mana spent (CR 601.2h)', () => {
    const text = 'Test Cub enters with two +1/+1 counters on it unless two or more colors of mana were spent to cast it.';
    expect([has(enter(text, { pools: ['WU', ''] })), has(enter(text, { pools: ['WW', ''] }))]).toStrictEqual([{}, { '+1/+1': 2 }]);
    const free = "Test Cub enters with two +1/+1 counters on it if it wasn't cast or no mana was spent to cast it.";
    expect([has(enter(free)), has(enter(free, { pools: ['', ''] }, undefined, '{0}'))]).toStrictEqual([{}, { '+1/+1': 2 }]);
  });
  it('of what happened this turn', () => {
    const t = playTable({ hands: [[cub('Test Cub enters with X +1/+1 counters on it, where X is the damage dealt to your opponents this turn.'), readCard('Test Bolt', 'Instant', '{R}', 'Test Bolt deals 3 damage to any target.')], []] });
    t.cast(0, 'Test Bolt', aimAt([1]));
    t.cast(0, 'Test Cub');
    expect(has(t)).toStrictEqual({ '+1/+1': 3 });
  });
});

describe('what a permanent is', () => {
  const see = (t: PlayTable, name: string) => chars(t.sc.state, t.sc.lib, t.sc.id(name));
  it('its colors by its own words, wherever the card is (CR 604.3, 105.2)', () => {
    const t = playTable({ hands: [[cub('Test Cub is all colors.'), readCard('Test Husk', 'Creature — Bear', '{R}', 'Test Husk is colorless.', '1/1')], []] });
    expect([see(t, 'Test Cub').colors, see(t, 'Test Husk').colors]).toStrictEqual([['W', 'U', 'B', 'R', 'G'], []]);
    t.cast(0, 'Test Cub');
    expect(see(t, 'Test Cub').colors).toHaveLength(5);
  });
  it('colors given to others: none, all, or the chosen one', () => {
    const rule = (text: string) => readCard('Test Rule', 'Enchantment', '{1}', text);
    const t = playTable({ battlefield: [[rule('All Bears are colorless.')], [bear('Test A'), creature('Test Elk', '{G}', 1, 1)]] });
    expect([see(t, 'Test A').colors, see(t, 'Test Elk').colors]).toStrictEqual([[], ['G']]);
    const u = playTable({ battlefield: [[], [bear('Test A'), basic('Forest', 'Test Wood')]], hands: [[rule('As Test Rule enters, choose a color.\nAll nonland permanents are the chosen color.')], []] });
    u.cast(0, 'Test Rule', (p) => (p.body.k === 'chooseColor' ? { k: 'chooseColor', color: 'B' } : undefined));
    expect([see(u, 'Test A').colors, see(u, 'Test Wood').colors]).toStrictEqual([['B'], []]);
  });
  it('more creature types', () => {
    const t = playTable({ battlefield: [[cub('Test Cub is also a Cleric, Rogue, Warrior, and Wizard.')], []] });
    expect(see(t, 'Test Cub').subtypes).toStrictEqual(['Bear', 'Cleric', 'Rogue', 'Warrior', 'Wizard']);
  });
});
