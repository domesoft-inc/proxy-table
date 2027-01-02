// Saddle (CR 702.171), and the keywords written out as the ability they stand for: outlast (CR 702.107),
// scavenge (CR 702.97) and boast (CR 702.142), from card text to the table.
import { describe, expect, it } from 'vitest';
import { playableActions } from './casting.js';
import { chars } from './characteristics.js';
import type { Seat } from './state.js';
import type { PlayTable } from './testing/play.js';
import { aimAt, countersOf, fight, pick, playTable, readCard, readings, written } from './testing/play.js';
import type { ScenarioOptions } from './testing/scenario.js';
import { basic, creature } from './testing/scenario.js';

const table = (opts: ScenarioOptions): PlayTable => playTable({ libraries: Array.from({ length: 2 }, () => Array.from({ length: 12 }, (_x, i) => basic('Forest', 'Spare Wood ' + i))), ...opts });
const can = (t: PlayTable, seat: Seat, name: string) => playableActions(t.sc.state, t.sc.lib, seat).some((h) => h.action.t === 'activate' && h.obj === t.sc.id(name));
const at = (t: PlayTable, name: string) => chars(t.sc.state, t.sc.lib, t.sc.id(name)).abilities.findIndex((a) => a.ir.kind === 'activated');
const tapped = (t: PlayTable, name: string) => t.sc.find(name).status.tapped;

describe('Saddle (CR 702.171)', () => {
  const steed = readCard('Test Steed', 'Creature — Horse Mount', '{1}{W}', 'Whenever this creature attacks while saddled, you gain 3 life.\nSaddle 2 (Tap any number of other creatures you control with total power 2 or more: This Mount becomes saddled until end of turn. Saddle only as a sorcery.)', '5/5');
  const ox = creature('Test Ox', '{W}', 2, 2);
  const mouse = creature('Test Mouse', '{W}', 1, 1);

  it('taps other creatures of that much power, and counts for the attack of that turn only', () => {
    const t = table({ battlefield: [[steed, ox, mouse]] });
    t.activate(0, 'Test Steed', at(t, 'Test Steed'), pick('Test Ox'));
    expect([tapped(t, 'Test Ox'), tapped(t, 'Test Steed'), t.sc.find('Test Steed').designations]).toStrictEqual([true, false, ['saddled']]);
    fight(t, [['Test Steed', 1]]);
    expect(t.life(0)).toBe(43);
    t.d.run((s) => s.turn.active === 1 && s.turn.step === 'main1', 300);
    expect(t.sc.find('Test Steed').designations ?? []).toStrictEqual([]);
  });
  it('does nothing unsaddled, cannot be paid by the Mount itself, and only as a sorcery', () => {
    const t = table({ battlefield: [[steed, mouse]] });
    expect(can(t, 0, 'Test Steed')).toBe(false);
    fight(t, [['Test Steed', 1]]);
    expect(t.life(0)).toBe(40);
    const u = table({ battlefield: [[steed, ox]], turn: { active: 1, number: 4, priority: 0 } });
    expect(can(u, 0, 'Test Steed')).toBe(false);
  });
  it('what saddled it this turn is known, and an effect may saddle a Mount', () => {
    const beaver = readCard('Test Beaver', 'Creature — Beaver Mount', '{1}{G}', 'Whenever this creature attacks while saddled, put a +1/+1 counter on target creature that saddled it this turn.\nSaddle 1', '3/3');
    const t = table({ battlefield: [[beaver, ox, mouse]] });
    t.activate(0, 'Test Beaver', at(t, 'Test Beaver'), pick('Test Mouse'));
    fight(t, [['Test Beaver', 1]]);
    expect([countersOf(t, 'Test Mouse'), countersOf(t, 'Test Ox')]).toStrictEqual([1, 0]);
    const reins = readCard('Test Reins', 'Sorcery', '{W}', 'Target Mount you control becomes saddled until end of turn.');
    const u = table({ battlefield: [[steed]], hands: [[reins]] });
    u.cast(0, 'Test Reins', aimAt(['Test Steed']));
    fight(u, [['Test Steed', 1]]);
    expect(u.life(0)).toBe(43);
  });
  it('"when ~ enters and whenever it attacks while saddled" is two abilities', () => {
    const card = readCard('Test Mammoth', 'Creature — Elephant Mount', '{G}', 'When this creature enters and whenever it attacks while saddled, you gain 1 life.\nSaddle 5', '5/5');
    const t = table({ hands: [[card]] });
    t.cast(0, 'Test Mammoth');
    expect(t.life(0)).toBe(41);
  });
  it('leaves by hand what it does not know', () => {
    expect(readings(written('Test Nag', 'Creature — Horse Mount', '{W}', 'Whenever this creature attacks while bridled, you gain 3 life.\nSaddle X', { pt: '1/1' }))).toStrictEqual(['none', 'none']);
  });
});

describe('Keywords written out as their ability', () => {
  it('outlast taps for a counter, as a sorcery (CR 702.107a)', () => {
    const t = table({ battlefield: [[readCard('Test Guard', 'Creature — Human', '{W}', 'Outlast {W} ({W}, {T}: Put a +1/+1 counter on this creature. Outlast only as a sorcery.)', '1/1')]] });
    t.activate(0, 'Test Guard', at(t, 'Test Guard'));
    expect([countersOf(t, 'Test Guard'), tapped(t, 'Test Guard')]).toStrictEqual([1, true]);
  });
  it('scavenge puts as many counters as the exiled card had power (CR 702.97a)', () => {
    const wurm = readCard('Test Wurm', 'Creature — Wurm', '{4}{G}', 'Scavenge {2}{G}', '4/3');
    const t = table({ battlefield: [[creature('Test Ox', '{W}', 2, 2)]], graveyards: [[wurm]] });
    t.activate(0, 'Test Wurm', at(t, 'Test Wurm'), aimAt(['Test Ox']));
    expect([countersOf(t, 'Test Ox'), t.sc.find('Test Wurm').zone]).toStrictEqual([4, 'exile']);
  });
  it('boast waits for an attack, and once a turn (CR 702.142a)', () => {
    const bard = readCard('Test Bard', 'Creature — Human Warrior', '{R}', 'Boast — {1}: You gain 2 life. (Activate only if this creature attacked this turn and only once each turn.)', '2/2');
    const t = table({ battlefield: [[bard]] });
    expect(can(t, 0, 'Test Bard')).toBe(false);
    fight(t, [['Test Bard', 1]]);
    t.d.act(0, { t: 'fix', op: { op: 'addMana', seat: 0, mana: ['C', 'C'] } });
    t.activate(0, 'Test Bard', at(t, 'Test Bard'));
    expect([t.life(0), can(t, 0, 'Test Bard')]).toStrictEqual([42, false]);
  });
});
