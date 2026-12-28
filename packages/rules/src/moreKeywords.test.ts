// Mentor (CR 702.134), evolve (CR 702.100), fabricate (CR 702.123), landwalk (CR 702.14),
// support (CR 701.41), doubled counters, and a few wordings about graveyards, mana and sacrifices.
import { describe, expect, it } from 'vitest';
import { isAutomatic } from './effects/automatic.js';
import { explainAbility } from './text/explain.js';
import { aimAt, blockChoices, fight, playTable, say, written } from './testing/play.js';
import type { PlayTable } from './testing/play.js';
import { basic, placed, type CardSpec } from './testing/scenario.js';

const creature = (name: string, text = '', pt = '2/2', cost = '{1}') => written(name, 'Creature — Soldier', cost, text, { pt });
const read = (c: CardSpec) => { for (const a of c.extra) { expect([a.conf, isAutomatic(a), a.span?.text]).toStrictEqual(['understood', true, a.span?.text]); expect(explainAbility(a)).not.toMatch(/undefined|\[object/); } return c; };
const counters = (t: PlayTable, name: string) => t.sc.find(name).counters['+1/+1'] ?? 0;
const tokens = (t: PlayTable, start: string) => t.sc.state.zones.battlefield.filter((id) => t.names([id])[0]!.startsWith(start)).length;

describe('mentor', () => {
  const mentor = () => read(creature('Test Mentor', 'Mentor', '3/3'));
  it('puts a counter on a lesser attacker', () => {
    const t = playTable({ battlefield: [[placed(mentor(), {}), placed(creature('Small', '', '1/1'), {}), placed(creature('Big', '', '4/4'), {})], []] });
    fight(t, [['Test Mentor', 1], ['Small', 1], ['Big', 1]]);
    t.settle();
    expect([counters(t, 'Small'), counters(t, 'Big')]).toStrictEqual([1, 0]);
  });
});

describe('evolve', () => {
  const evolver = () => read(creature('Test Evolver', 'Evolve', '2/2'));
  it.each([['1/3', 1], ['3/1', 1], ['2/2', 0]])('a %s entering gives %i counter', (pt, n) => {
    const t = playTable({ hands: [[creature('Newcomer', '', pt as string)], []], battlefield: [[evolver()], []] });
    t.cast(0, 'Newcomer');
    expect(counters(t, 'Test Evolver')).toBe(n);
  });
});

describe('fabricate', () => {
  const maker = () => read(creature('Test Maker', 'Fabricate 2', '2/2'));
  it('counters when chosen', () => {
    const t = playTable({ hands: [[maker()], []] });
    t.cast(0, 'Test Maker', say(true));
    expect([counters(t, 'Test Maker'), tokens(t, 'Servo')]).toStrictEqual([2, 0]);
  });
  it('Servos otherwise', () => {
    const t = playTable({ hands: [[maker()], []] });
    t.cast(0, 'Test Maker', say(false));
    expect([counters(t, 'Test Maker'), tokens(t, 'Servo')]).toStrictEqual([0, 2]);
  });
});

describe('forestwalk', () => {
  const walker = () => read(creature('Test Walker', 'Forestwalk'));
  const offered = (forest: boolean) => {
    const t = playTable({ battlefield: [[placed(walker(), {})], [creature('Guard'), ...(forest ? [basic('Forest', 'My Forest')] : [])]] });
    return blockChoices(t, [['Test Walker', 1]]);
  };
  it('cannot be blocked by a player with a Forest, and can otherwise', () => {
    expect(offered(true)).toStrictEqual({});
    expect(offered(false)).toStrictEqual({ Guard: ['Test Walker'] });
  });
});

describe('support', () => {
  it('a counter on each of up to two other creatures', () => {
    const card = read(written('Test Bond', 'Enchantment', '{W}', 'When Test Bond enters, support 2.'));
    const t = playTable({ hands: [[card], []], battlefield: [[creature('A'), creature('B'), creature('C')], []] });
    t.cast(0, 'Test Bond', aimAt(['A', 'B']));
    expect([counters(t, 'A'), counters(t, 'B'), counters(t, 'C')]).toStrictEqual([1, 1, 0]);
  });
});

describe('doubled counters', () => {
  it('of one kind on itself, as it attacks', () => {
    const card = read(creature('Test Mouser', 'Whenever Test Mouser attacks, double the number of +1/+1 counters on it.'));
    const t = playTable({ battlefield: [[placed(card, {})], []] });
    t.sc.find('Test Mouser').counters['+1/+1'] = 3;
    fight(t, [['Test Mouser', 1]]);
    t.settle();
    expect(counters(t, 'Test Mouser')).toBe(6);
  });
  it('of every kind on a target', () => {
    const card = read(written('Test Cabinet', 'Artifact', '{2}', '{T}: Double the number of each kind of counter on target creature.'));
    const t = playTable({ battlefield: [[card, creature('A')], []] });
    Object.assign(t.sc.find('A').counters, { '+1/+1': 1, shield: 2 });
    t.activate(0, 'Test Cabinet', 0, aimAt(['A']));
    expect(t.sc.find('A').counters).toStrictEqual({ '+1/+1': 2, shield: 4 });
  });
});

describe('"if you have four or more creature cards in your graveyard"', () => {
  const cemetery = () => read(written('Test Cemetery', 'Enchantment', '{B}', 'At the beginning of your upkeep, if you have four or more creature cards in your graveyard, you gain 5 life.'));
  const next = (t: PlayTable) => { const turn = t.sc.state.turn.number; for (let i = 0; i < 300 && !(t.sc.state.turn.number > turn + 1 && t.sc.state.turn.step === 'main1'); i++) { if (t.sc.state.pending || t.sc.state.zones.stack.length > 0) t.settle(); else t.d.pass(t.sc.state.turn.priority!); } };
  it.each([[4, 5], [3, 0]])('with %i cards', (n, gained) => {
    const lib = () => Array.from({ length: 6 }, (_, i) => creature('L' + i));
    const t = playTable({ battlefield: [[cemetery()], []], graveyards: [Array.from({ length: n }, (_, i) => creature('G' + i)), []], libraries: [lib(), lib()] });
    const before = t.life(0);
    next(t);
    expect(t.life(0) - before).toBe(gained);
  });
});

describe('"add X mana of any one color"', () => {
  it('as many as the count, all of one colour', () => {
    const card = read(creature('Test Weaver', '{T}: Add X mana of any one color, where X is the number of enchantments you control.'));
    const t = playTable({ pools: ['', ''], battlefield: [[placed(card, {}), written('E1', 'Enchantment', '{W}', ''), written('E2', 'Enchantment', '{W}', '')], []] });
    t.d.act(0, { t: 'manaAbility', obj: t.sc.id('Test Weaver'), ability: 0, choice: 2 });
    t.settle();
    const pool = t.sc.state.players[0]!.pool.map((m) => m.type);
    expect(pool).toHaveLength(2);
    expect(new Set(pool).size).toBe(1);
  });
});

describe('"each player who can\'t discards a card"', () => {
  it('sacrifice where there is a creature, a discard where there is none', () => {
    const card = read(creature('Test Plague', 'When Test Plague enters, each player sacrifices a creature of their choice. Each player who can\'t discards a card.'));
    const t = playTable({ hands: [[card, creature('Kept')], [creature('Lost')]] });
    t.cast(0, 'Test Plague');
    // The caster has the Plague itself to give; the other player has only a card in hand.
    expect(t.sc.find('Lost').zone).toBe('graveyard');
    expect(t.sc.find('Kept').zone).toBe('hand');
  });
});

describe('mana counted from the battlefield', () => {
  it('adds one for each as the ability is activated', () => {
    const t = playTable({ pools: ['', ''], battlefield: [[placed(read(creature('Test Caller', '{T}: Add {G} for each creature you control.')), {}), creature('A')], []] });
    t.d.act(0, { t: 'manaAbility', obj: t.sc.id('Test Caller'), ability: 0, choice: 0 });
    expect(t.sc.state.players[0]!.pool.map((m) => m.type)).toStrictEqual(['G', 'G']);
  });
});
