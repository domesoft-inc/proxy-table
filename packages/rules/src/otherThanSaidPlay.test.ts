// An instant or sorcery is no creature: "other creatures" in it are others than those it has just spoken of
// (CR 608.2c). And one duration said first for two or more instructions (CR 611.2a).
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { advance } from './testing/advance.js';
import type { PlayTable } from './testing/play.js';
import { aimAt, fight, playTable, readCard, written } from './testing/play.js';
import { creature } from './testing/scenario.js';
import { explainAbility } from './text/explain.js';

const size = (t: PlayTable, name: string): string => { const d = chars(t.sc.state, t.sc.lib, t.sc.id(name)); return `${d.power}/${d.toughness}`; };
const has = (t: PlayTable, name: string, kw: string): boolean => JSON.stringify(chars(t.sc.state, t.sc.lib, t.sc.id(name)).abilities).includes('"' + kw + '"');
const rite = (text: string) => readCard('Test Rite', 'Instant', '{1}', text);
const table = (text: string): PlayTable => playTable({ hands: [[rite(text)], []], battlefield: [[creature('Test Elk', '{1}', 2, 5), creature('Test Ox', '{1}', 2, 5)], [creature('Test Wolf', '{1}', 2, 5)]] });

describe('"other creatures" of a spell', () => {
  it.each([
    'Target creature you control gets +2/+1 until end of turn. Each other creature you control gets +1/+1 until end of turn.',
    'Until end of turn, target creature you control gets +2/+1 and other creatures you control get +1/+1.',
  ])('%s', (text) => {
    const t = table(text);
    t.cast(0, 'Test Rite', aimAt(['Test Elk']));
    expect(['Test Elk', 'Test Ox', 'Test Wolf'].map((n) => size(t, n))).toEqual(['4/6', '3/6', '2/5']);
  });
  it('counters first, damage to the others from it', () => {
    const t = table('Put two +1/+1 counters on target creature you control. It deals damage equal to its power to each other creature.');
    t.cast(0, 'Test Rite', aimAt(['Test Elk']));
    expect(['Test Elk', 'Test Ox', 'Test Wolf'].map((n) => t.sc.state.objects[t.sc.id(n)]?.damage)).toEqual([0, 4, 4]);
  });
  it('a group first, then the others than those', () => {
    const elf = (n: string) => written(n, 'Creature — Elf', '{1}', '', { pt: '2/2' });
    const t = playTable({ hands: [[rite('Elves you control get +2/+1 until end of turn. Other creatures you control get +1/+1 until end of turn.')], []], battlefield: [[elf('Test Elf'), elf('Test Sage'), creature('Test Ox', '{1}', 2, 2)], []] });
    t.cast(0, 'Test Rite');
    expect(['Test Elf', 'Test Sage', 'Test Ox'].map((n) => size(t, n))).toEqual(['4/3', '4/3', '3/3']);
  });
  it('"other creatures can\'t attack this turn": the target can', () => {
    const t = table('~ deals 3 damage to target creature. Other creatures can\'t attack this turn.');
    t.cast(0, 'Test Rite', aimAt(['Test Elk']));
    fight(t, [['Test Elk', 1]]);
    expect(t.life(1)).toBe(38);
    const u = table('~ deals 3 damage to target creature. Other creatures can\'t attack this turn.');
    u.cast(0, 'Test Rite', aimAt(['Test Elk']));
    expect(() => fight(u, [['Test Ox', 1]])).toThrow();
  });
});

describe('one duration said first for each part (CR 611.2a)', () => {
  it('two targets, the second another one', () => {
    const t = table('Until end of turn, target creature gets +0/+2 and another target creature gets -2/-0.');
    t.cast(0, 'Test Rite', aimAt(['Test Elk'], ['Test Wolf']));
    expect(['Test Elk', 'Test Ox', 'Test Wolf'].map((n) => size(t, n))).toEqual(['2/7', '2/5', '0/5']);
  });
  it('yours and theirs, and gone after the turn', () => {
    const t = table('Until end of turn, creatures you control get +1/+1 and creatures your opponents control get -1/-1.');
    t.cast(0, 'Test Rite');
    expect(['Test Elk', 'Test Ox', 'Test Wolf'].map((n) => size(t, n))).toEqual(['3/6', '3/6', '1/4']);
    advance(t, (s) => s.turn.active === 1);
    expect(['Test Elk', 'Test Wolf'].map((n) => size(t, n))).toEqual(['2/5', '2/5']);
  });
  it('what goes on about the same creature: "becomes a Dragon, gets +5/+3, and gains flying and trample"', () => {
    const t = playTable({ battlefield: [[readCard('Test Knight', 'Creature — Human Knight', '{2}', '{1}: Until end of turn, this creature becomes a Dragon, gets +5/+3, and gains flying and trample.', '2/2')], []] });
    t.activate(0, 'Test Knight', 0);
    const d = chars(t.sc.state, t.sc.lib, t.sc.id('Test Knight'));
    expect([size(t, 'Test Knight'), d.subtypes, has(t, 'Test Knight', 'flying'), has(t, 'Test Knight', 'trample')]).toEqual(['7/5', ['Dragon'], true, true]);
  });
  it.each([
    'Until end of turn, target creature gets +1/+1 and another target creature gets confused.',
    'Until end of turn, target creature gets +1/+1, gains flying, and is happy.',
  ])('not: %s', (text) => expect(() => rite(text)).toThrow());
  it('says each ability that may be chosen as a choice', () => {
    const c = readCard('Test Shift', 'Creature — Shapeshifter', '{1}', '{1}: Until end of turn, this creature gets -1/-1 and gains your choice of flying, vigilance, or haste.', '3/3');
    expect(explainAbility(c.extra[0]!)).toContain('gains your choice of flying, vigilance, or haste');
  });
});
