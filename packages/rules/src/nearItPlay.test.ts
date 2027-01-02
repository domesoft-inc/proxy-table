// What a static ability asks of what is around the permanent it changes: the Equipment on it, what fights it, your life
// total, cards in graveyards; and lines of several sentences about it (CR 301.5, 509.1g, 604.2, 611.3a, 613.4b).
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import type { PlayTable } from './testing/play.js';
import { aimAt, fight, playedWhole, readCard, readings, written } from './testing/play.js';
import type { CardSpec, ScenarioOptions } from './testing/scenario.js';
import { basic } from './testing/scenario.js';

const being = (name: string, type = 'Creature — Elk', pt = '1/1', cost = '{1}', text = '') => readCard('Test ' + name, type, cost, text, pt);
const gear = (text: string, name = 'Test Hammer') => readCard(name, 'Artifact — Equipment', '{3}', text + '\nEquip {0}');
const aura = (text: string, name = 'Test Wrap') => readCard(name, 'Enchantment — Aura', '{W}', 'Enchant creature\n' + text);
const seen = (t: PlayTable, name: string) => { const d = chars(t.sc.state, t.sc.lib, t.sc.id('Test ' + name)); return { size: d.power + '/' + d.toughness, kws: d.keywords as string[] }; };
const table = (mine: CardSpec[], more: ScenarioOptions = {}): PlayTable => playedWhole({ battlefield: [mine, [being('Foe'), being('Orc', 'Creature — Orc')]], libraries: [[basic('Plains')], [basic('Plains')]], ...more });
const wear = (t: PlayTable, item: string, on: string): void => { t.sc.find(item).attachedTo = { obj: t.sc.id('Test ' + on) }; };

describe('what is on it and what fights it', () => {
  it.each([true, false])('two or more Equipment, on the equipped creature (%s) or on ~', (worn) => {
    const line = (who: string) => who + ' has double strike as long as two or more Equipment are attached to it.';
    const t = table([worn ? being('Elk') : being('Elk', undefined, undefined, undefined, line('~')), gear(worn ? line('Equipped creature') : 'Equipped creature gets +1/+0.'), gear('Equipped creature gets +0/+1.', 'Test Cap'), being('Ox')]);
    wear(t, 'Test Hammer', 'Elk');
    expect(seen(t, 'Elk').kws).toEqual([]);
    wear(t, 'Test Cap', 'Ox');
    expect(seen(t, 'Elk').kws).toEqual([]);
    wear(t, 'Test Cap', 'Elk');
    expect(seen(t, 'Elk').kws).toEqual(['doubleStrike']);
  });
  it('blocked by a Goblin or Orc, and by no other', () => {
    const run = (blocker: string): number => {
      const t = table([being('Elk', undefined, '1/1'), gear("Equipped creature has first strike as long as it's blocking or blocked by a Goblin or Orc.")]);
      wear(t, 'Test Hammer', 'Elk');
      fight(t, [['Test Elk', 1]], [[blocker, 'Test Elk']]);
      return t.sc.state.zones.battlefield.filter((id) => t.names([id])[0] === 'Test Elk').length;
    };
    expect([run('Test Orc'), run('Test Foe')]).toEqual([1, 0]);
  });
});

describe('sizes and qualities', () => {
  it('base power and toughness as your life total, below what else changes it', () => {
    const t = table([being('Elk'), gear('Equipped creature has base power and toughness X/X, where X is your life total.'), readCard('Test Banner', 'Enchantment', '{2}', 'Creatures you control get +1/+1.')]);
    wear(t, 'Test Hammer', 'Elk');
    expect(seen(t, 'Elk').size).toBe('41/41');
    t.sc.state.players[0]!.life = 7;
    expect(seen(t, 'Elk').size).toBe('8/8');
  });
  it('protection from two kinds in one line', () => {
    const t = table([being('Elk'), gear('Equipped creature gets +2/+2 and has protection from instants and from sorceries.')], { pools: ['RR', ''], hands: [[readCard('Test Bolt', 'Instant', '{R}', '~ deals 1 damage to target creature.')], []] });
    wear(t, 'Test Hammer', 'Elk');
    const from: string[][] = [];
    t.cast(0, 'Test Bolt', (p, tt) => { if (p.body.k === 'targets') from.push(tt.names(p.body.legal.flat().flatMap((x) => ('obj' in x ? [x.obj] : [])))); return aimAt(['Test Foe'])(p, tt); });
    expect(from.flat().sort()).toEqual(['Test Foe', 'Test Orc']);
  });
});

describe('several sentences about it', () => {
  it('each with its own condition', () => {
    const text = "Equipped creature gets +1/+1. As long as it's legendary, it gets an additional +2/+2. As long as it's red, it has trample.";
    const t = table([gear(text), being('King', 'Legendary Creature — Elk'), being('Red', undefined, undefined, '{R}')]);
    wear(t, 'Test Hammer', 'King');
    expect(seen(t, 'King')).toEqual({ size: '4/4', kws: [] });
    wear(t, 'Test Hammer', 'Red');
    expect(seen(t, 'Red')).toEqual({ size: '2/2', kws: ['trample'] });
  });
  it('otherwise: the other half and never both', () => {
    const text = "Enchanted creature gets +2/+2 as long as it's a Human. Otherwise, it can't attack or block.";
    const t = table([aura(text), being('Man', 'Creature — Human'), being('Elk')]);
    wear(t, 'Test Wrap', 'Man');
    fight(t, [['Test Man', 1]]);
    expect(t.life(1)).toBe(37);
    const o = table([aura(text), being('Man', 'Creature — Human'), being('Elk')]);
    wear(o, 'Test Wrap', 'Elk');
    expect(seen(o, 'Elk').size).toBe('1/1');
    expect(() => fight(o, [['Test Elk', 1]])).toThrow();
  });
  it('instead: the greater change takes the place of the first', () => {
    const t = table([gear('Equipped creature gets +1/+0. It gets +3/+1 instead as long as you control a Human.'), being('Elk')]);
    wear(t, 'Test Hammer', 'Elk');
    expect(seen(t, 'Elk').size).toBe('2/1');
    const o = table([gear('Equipped creature gets +1/+0. It gets +3/+1 instead as long as you control a Human.'), being('Elk'), being('Man', 'Creature — Human')]);
    wear(o, 'Test Hammer', 'Elk');
    expect(seen(o, 'Elk').size).toBe('4/2');
  });
});

describe('as long as ~ is on the battlefield', () => {
  it('has the activated abilities of the cards in graveyards, whoever owns them, and only while they lie there', () => {
    const monk = being('Monk', 'Creature — Human', '1/1', '{1}', '{T}: You gain 5 life.');
    const ooze = being('Ooze', 'Creature — Ooze', '4/3', '{2}', 'As long as ~ is on the battlefield, it has all activated abilities of all creature cards in all graveyards.');
    const t = table([ooze], { graveyards: [[], [monk]] });
    t.activate(0, 'Test Ooze', chars(t.sc.state, t.sc.lib, t.sc.id('Test Ooze')).abilities.findIndex((a) => a.ir.kind === 'activated'));
    expect(t.life(0)).toBe(45);
    const mine = table([being('Ooze', 'Creature — Ooze', '4/3', '{2}', 'As long as ~ is on the battlefield, it has all activated abilities of all artifact cards in your graveyard.')], { graveyards: [[], [monk]] });
    expect(chars(mine.sc.state, mine.sc.lib, mine.sc.id('Test Ooze')).abilities.filter((a) => a.ir.kind === 'activated')).toEqual([]);
  });
  it('is a land too', () => {
    const t = table([being('Grove', 'Creature — Elemental', '3/6', '{3}', "As long as ~ is on the battlefield, it's a land in addition to its other types.")]);
    expect(chars(t.sc.state, t.sc.lib, t.sc.id('Test Grove')).types.slice().sort()).toEqual(['creature', 'land']);
  });
});

it.each([
  "As long as ~ is on the battlefield, damage isn't removed from it.",
  "Creatures you control get +1/+1. As long as it's red, it has trample.",
  '~ gets +1/+0. It gets +3/+1 instead.',
])('left by hand: %s', (text) => expect(readings(written('Test Odd', 'Enchantment', '{1}', text))).not.toContain('understood'));
