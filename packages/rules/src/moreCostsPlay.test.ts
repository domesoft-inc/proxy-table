// Costs of activated abilities (CR 118, 601.2h, 602.2b): another permanent tapped, a card discarded at
// random or by its name, a card put on top of the library, any number of counters taken off.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { aimAt, both, countersOf, playTable, readCard, readings, written, type Chooser, type PlayTable } from './testing/play.js';
import { basic, creature, placed } from './testing/scenario.js';

const payPlan: Chooser = (prompt) => (prompt.body.k === 'pay' ? { k: 'pay', plan: prompt.body.plan } : undefined);
const ox = (name = 'Test Ox') => creature(name, '{1}', 2, 2);
const x = (n: number): Chooser => (prompt) => (prompt.body.k === 'x' ? { k: 'x', x: n } : prompt.body.k === 'chooseNumber' ? { k: 'chooseNumber', n } : undefined);
const pool = (t: PlayTable) => t.sc.state.players[0]!.pool.length;
const yard = (t: PlayTable) => t.names(t.sc.state.zones.graveyard[0] ?? []);
const refused = (t: PlayTable, name: string, ability = 0): boolean => { try { t.activate(0, name, ability, payPlan); return false; } catch { return true; } };

describe('tap another untapped creature you control', () => {
  const captain = () => placed(readCard('Test Captain', 'Creature — Rogue', '{U}', "Tap another untapped Rogue you control: Test Captain can't be blocked this turn.", '1/1'), {});
  const rogue = placed(readCard('Test Rogue', 'Creature — Rogue', '{U}', '', '1/1'), {});
  it('taps the other one, not the source', () => {
    const t = playTable({ battlefield: [[captain(), rogue, placed(ox(), {})], []] });
    t.activate(0, 'Test Captain', 0);
    expect([t.sc.find('Test Captain').status.tapped, t.sc.find('Test Rogue').status.tapped, t.sc.find('Test Ox').status.tapped]).toStrictEqual([false, true, false]);
    expect(refused(t, 'Test Captain')).toBe(true);
  });
  it('alone it cannot pay with itself', () => {
    expect(refused(playTable({ battlefield: [[captain(), placed(ox(), {})], []] }), 'Test Captain')).toBe(true);
  });
});

describe('cards of the hand as a cost', () => {
  it('at random: nobody is asked which, one card goes; with an empty hand it cannot be paid', () => {
    const brute = placed(readCard('Test Brute', 'Creature — Dwarf', '{R}', 'Discard a card at random: Test Brute gains haste until end of turn.', '1/1'), {});
    const t = playTable({ battlefield: [[brute], []], hands: [[basic('Forest'), basic('Island'), basic('Swamp')], []] });
    t.activate(0, 'Test Brute', 0);
    expect(t.asked).toStrictEqual([]);
    expect([t.hand(0).length, yard(t).length]).toStrictEqual([2, 1]);
    expect(chars(t.sc.state, t.sc.lib, t.sc.id('Test Brute')).keywords).toContain('haste');
    expect(refused(playTable({ battlefield: [[brute], []] }), 'Test Brute')).toBe(true);
  });
  it('at random inside an effect and to cast a spell', () => {
    const horde = readCard('Test Horde', 'Creature — Human', '{R}', 'When Test Horde enters, sacrifice it unless you discard a card at random.', '5/5');
    const burst = readCard('Test Burst', 'Instant', '{R}', 'As an additional cost to cast this spell, discard a card at random.\nTest Burst deals 4 damage to any target.');
    const t = playTable({ hands: [[horde, burst, basic('Forest')], []] });
    t.cast(0, 'Test Horde', (prompt) => (prompt.body.k === 'yesNo' ? { k: 'yesNo', yes: true } : payPlan(prompt, t)));
    expect([t.sc.find('Test Horde').zone, t.hand(0).length, yard(t).length]).toStrictEqual(['battlefield', 1, 1]);
    const u = playTable({ hands: [[burst, basic('Forest')], []] });
    u.cast(0, 'Test Burst', both(payPlan, aimAt([1])));
    expect([yard(u).sort(), u.life(1)]).toStrictEqual([['Forest', 'Test Burst'], 36]);
  });
  it('which one is up to the seed of the game', () => {
    const brute = placed(readCard('Test Brute', 'Creature — Dwarf', '{R}', 'Discard a card at random: Test Brute gains haste until end of turn.', '1/1'), {});
    const gone = new Set(Array.from({ length: 12 }, (_, seed) => { const t = playTable({ seed, battlefield: [[brute], []], hands: [[basic('Forest'), basic('Island'), basic('Swamp')], []] } as never); t.activate(0, 'Test Brute', 0); return yard(t)[0]; }));
    expect(gone.size).toBeGreaterThan(1);
  });
  it('another card of its own name', () => {
    const chief = readCard('Test Chief', 'Creature — Dwarf', '{R}', 'Discard another card named Test Chief: Draw two cards.', '1/1');
    const t = playTable({ battlefield: [[placed(chief, {})], []], hands: [[basic('Forest'), chief], []], libraries: [Array.from({ length: 4 }, () => basic('Island')), []] });
    const there = t.sc.state.zones.battlefield[0] as string;
    t.d.act(0, { t: 'activate', obj: there, ability: 0 });
    t.settle();
    expect([yard(t), t.hand(0).length]).toStrictEqual([['Test Chief'], 3]);
    expect(() => t.d.act(0, { t: 'activate', obj: there, ability: 0 })).toThrow();
  });
  it('put on top of the library, which only its owner is told', () => {
    const leash = placed(readCard('Test Leash', 'Artifact', '{1}', 'Put a card from your hand on top of your library: You gain 1 life.'), {});
    const t = playTable({ battlefield: [[leash], []], hands: [[basic('Forest'), basic('Island')], []], libraries: [[basic('Swamp')], []] });
    const forest = t.hand(0)[0] as string;
    t.activate(0, 'Test Leash', 0, (prompt) => (prompt.body.k === 'chooseObjects' ? { k: 'chooseObjects', objs: [forest] } : undefined));
    expect(t.asked[0]).toMatchObject({ private: true });
    expect([t.names(t.hand(0)), t.names(t.sc.state.zones.library[0] ?? []).at(-1), t.life(0)]).toStrictEqual([['Island'], 'Forest', 41]);
  });
});

describe('any number of counters', () => {
  const vault = (text: string, n = 3) => placed(readCard('Test Urn', 'Artifact', '{1}', text), { counters: { storage: n } });
  it('mana for each of them', () => {
    const t = playTable({ battlefield: [[vault('{T}, Remove any number of storage counters from Test Urn: Add {C} for each storage counter removed this way.')], []] });
    const had = pool(t);
    t.d.act(0, { t: 'manaAbility', obj: t.sc.id('Test Urn'), ability: 0, choice: null });
    t.settle(x(2));
    expect([pool(t) - had, countersOf(t, 'Test Urn', 'storage')]).toStrictEqual([2, 1]);
  });
  it('one mana and one more for each', () => {
    const t = playTable({ battlefield: [[vault('{T}, Remove any number of storage counters from Test Urn: Add {U}, then add an additional {U} for each storage counter removed this way.')], []] });
    const had = pool(t);
    t.activate(0, 'Test Urn', 0, x(3));
    expect([pool(t) - had, countersOf(t, 'Test Urn', 'storage')]).toStrictEqual([4, 0]);
  });
  it('that much damage', () => {
    const t = playTable({ battlefield: [[vault('{1}, {T}, Remove any number of storage counters from Test Urn: It deals that much damage to any target.')], []] });
    t.activate(0, 'Test Urn', 0, both(both(x(2), payPlan), aimAt([1])));
    expect([t.life(1), countersOf(t, 'Test Urn', 'storage')]).toStrictEqual([38, 1]);
  });
  it('a target with mana value X, the X of the counters', () => {
    const t = playTable({ battlefield: [[vault('{T}, Remove X storage counters from Test Urn: Return target creature with mana value X or less to its owner\'s hand.')], [placed(ox(), {}), placed(creature('Test Giant', '{5}', 5, 5), {})]] });
    t.activate(0, 'Test Urn', 0, both(x(2), aimAt(['Test Ox'])));
    expect(t.names(t.hand(1))).toStrictEqual(['Test Ox']);
    const offered = t.asked.find((p) => p.body.k === 'targets');
    expect(JSON.stringify(offered)).not.toContain(t.sc.id('Test Giant'));
  });
});

describe('near misses stay with the players', () => {
  it.each([
    'Tap another untapped creature: Draw a card.',
    'Discard two cards at random: Draw a card.',
    'Put two cards from your hand on top of your library: Draw a card.',
    'Remove any number of storage counters from Test Odd and exile it: Draw a card.',
    '{1}: Return target creature with mana value X to its owner\'s hand.',
  ])('%s', (text) => {
    expect(readings(written('Test Odd', 'Artifact', '{3}', text))).toStrictEqual(['none']);
  });
});
