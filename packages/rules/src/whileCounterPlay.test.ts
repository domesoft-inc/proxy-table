// "For as long as it has a flood counter on it" (CR 611.2b, 122.1): what a thing is or has ends for good with the counter.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { fullyAutomatic } from './effects/automatic.js';
import { playTable, readCard, readings, written } from './testing/play.js';
import type { PlayTable } from './testing/play.js';
import { basic, creature } from './testing/scenario.js';

const of = (t: PlayTable, name: string) => chars(t.sc.state, t.sc.lib, t.sc.id(name));
const noHands = (t: PlayTable): void => expect(t.asked.some((p) => p.body.k === 'resolveByHand')).toBe(false);
const cleanse = readCard('Test Cleanse', 'Instant', '{W}', 'Remove all counters from target permanent.');
const run = (text: string, mine = [creature('Test Elk', '{1}', 2, 2)], theirs = [basic('Forest')]): PlayTable => {
  const t = playTable({ hands: [[readCard('Test Mark', 'Sorcery', '{U}', text), cleanse], []], battlefield: [mine, theirs] });
  t.cast(0, 'Test Mark');
  noHands(t);
  return t;
};

describe('for as long as it has a counter on it', () => {
  it('a land is another land, and is itself again without the counter', () => {
    const t = run('Put a flood counter on target land. That land is an Island for as long as it has a flood counter on it.');
    expect(of(t, 'Forest').subtypes).toEqual(['Island']);
    t.cast(0, 'Test Cleanse', (p, table) => (p.body.k === 'targets' ? { k: 'targets', chosen: [[{ obj: table.sc.id('Forest') }]] } : undefined));
    expect([of(t, 'Forest').subtypes, t.sc.state.effects]).toEqual([['Forest'], []]);
  });
  it('a creature is more besides, in the other order of the words', () => {
    const t = run("Put a shadow counter on target creature. For as long as that creature has a shadow counter on it, it's a Wraith in addition to its other types.");
    expect(of(t, 'Test Elk').subtypes).toContain('Wraith');
  });
  it('control goes back with the counter', () => {
    const t = run("Put a pledge counter on target creature you don't control. You gain control of that creature for as long as it has a pledge counter on it.", [], [creature('Test Elk', '{1}', 2, 2)]);
    expect(of(t, 'Test Elk').controller).toBe(0);
    t.cast(0, 'Test Cleanse');
    expect(of(t, 'Test Elk').controller).toBe(1);
  });
  it('an ability it has for that long', () => {
    const t = run('Put a divinity counter on target creature. That creature has indestructible for as long as it has a divinity counter on it.');
    expect(of(t, 'Test Elk').keywords).toContain('indestructible');
    t.cast(0, 'Test Cleanse');
    expect(of(t, 'Test Elk').keywords).not.toContain('indestructible');
  });
  it('a target without such a counter', () => {
    const t = run('Put a blaze counter on target creature without a blaze counter on it.', [creature('Test Elk', '{1}', 2, 2), creature('Test Ox', '{1}', 2, 2)]);
    const marked = ['Test Elk', 'Test Ox'].filter((n) => (t.sc.find(n).counters['blaze'] ?? 0) > 0);
    expect(marked).toHaveLength(1);
  });
  it('is said only of what the engine ends with the counter', () => {
    expect(fullyAutomatic([{ op: 'becomeCopy', what: { t: 'it' }, of: { t: 'it' }, dur: 'whileCounter:flood' as never } as never])).toBe(false);
    expect(readings(written('Test Odd', 'Sorcery', '{U}', 'Put a flood counter on target land. That land is an Island for as long as you like.'))).toContain('none');
  });
});

describe('"nonland permanent without a fate counter on it"', () => {
  it('spares the lands and what has one, then takes the counters off', () => {
    const stone = readCard('Test Stone', 'Artifact', '{3}', '{T}: Put a fate counter on target permanent.\n{1}, {T}, Sacrifice Test Stone: Destroy each nonland permanent without a fate counter on it, then remove all fate counters from all permanents.');
    const t = playTable({ battlefield: [[stone, creature('Test Elk', '{1}', 2, 2)], [creature('Test Ox', '{1}', 1, 1), basic('Forest')]] });
    t.sc.find('Test Elk').counters['fate'] = 1;
    t.activate(0, 'Test Stone', 1);
    noHands(t);
    expect([t.sc.find('Test Elk').zone, t.sc.find('Test Elk').counters['fate'] ?? 0, t.sc.find('Test Ox').zone, t.sc.find('Forest').zone]).toEqual(['battlefield', 0, 'graveyard', 'battlefield']);
  });
});

describe('the last counter leaves and another comes in the same resolution (CR 611.2b)', () => {
  const again = readCard('Test Again', 'Instant', '{W}', 'Remove all counters from target creature, then put a pledge counter on it.');
  it('what lasted as long as the counter is over, for that creature alone', () => {
    const mark = readCard('Test Mark', 'Sorcery', '{U}', "Put a pledge counter on target creature you don't control. You gain control of that creature for as long as it has a pledge counter on it.");
    const t = playTable({ hands: [[mark, again], []], battlefield: [[], [creature('Test Elk', '{1}', 2, 2)]] });
    t.cast(0, 'Test Mark');
    expect(of(t, 'Test Elk').controller).toBe(0);
    t.cast(0, 'Test Again');
    noHands(t);
    expect([of(t, 'Test Elk').controller, t.sc.find('Test Elk').counters['pledge'], t.sc.state.effects]).toEqual([1, 1, []]);
  });
  it('one of several counters leaving ends nothing', () => {
    const mark = readCard('Test Mark', 'Sorcery', '{U}', "Put two pledge counters on target creature you don't control. You gain control of that creature for as long as it has a pledge counter on it.");
    const less = readCard('Test Less', 'Instant', '{W}', 'Remove a counter from target permanent.');
    const t = playTable({ hands: [[mark, less], []], battlefield: [[], [creature('Test Elk', '{1}', 2, 2)]] });
    t.cast(0, 'Test Mark');
    t.cast(0, 'Test Less');
    noHands(t);
    expect([of(t, 'Test Elk').controller, t.sc.find('Test Elk').counters['pledge']]).toEqual([0, 1]);
  });
});
