// An artifact tapped for mana by an opponent (CR 106.12, 605.1a), and activated abilities by what they
// target: the first of the turn costs less (CR 601.2f, 602.2b), being its target triggers (CR 603.2c).
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import { aimAt, playTable, readCard, readings, written, type PlayTable } from './testing/play.js';
import { basic, creature, placed } from './testing/scenario.js';

const ox = () => creature('Test Ox', '{1}', 2, 2);
const controller = (t: PlayTable, name: string) => chars(t.sc.state, t.sc.lib, t.sc.id(name)).controller;

const tap = (t: PlayTable, seat: 0 | 1, name: string) => { t.d.act(seat, { t: 'manaAbility', obj: t.sc.id(name), ability: 0, choice: null }); t.settle(); };

describe('whenever an opponent taps an artifact for mana', () => {
  const nabber = () => readCard('Test Nabber', 'Creature — Goblin', '{2}{R}', 'Whenever an opponent taps an artifact for mana, gain control of that artifact until the end of your next turn.', '3/2');
  const ring = () => readCard('Test Ring', 'Artifact', '{1}', '{T}: Add {C}{C}.');
  const idol = () => readCard('Test Idol', 'Artifact', '{1}', '{T}: You gain 1 life.');
  const slow = () => readCard('Test Prism', 'Artifact', '{1}', '{T}, Sacrifice a creature: Add {B}{B}.');
  const start = () => playTable({ battlefield: [[placed(ring(), {}), placed(idol(), {}), placed(slow(), {}), placed(basic('Forest'), {}), placed(ox(), {})], [placed(nabber(), {}), placed(readCard('Test Own Ring', 'Artifact', '{1}', '{T}: Add {C}.'), {})]] });
  it('takes it, whether its mana comes at once or is asked about', () => {
    const t = start();
    tap(t, 0, 'Test Ring');
    expect(controller(t, 'Test Ring')).toBe(1);
    t.activate(0, 'Test Prism', 0);
    expect(controller(t, 'Test Prism')).toBe(1);
  });
  it('not for another ability with {T}, nor a land', () => {
    const t = start();
    t.activate(0, 'Test Idol', 0);
    tap(t, 0, 'Forest');
    expect([controller(t, 'Test Idol'), controller(t, 'Forest')]).toStrictEqual([0, 0]);
  });
  it('not for one its controller taps, in whoever\'s turn', () => {
    const t = start();
    t.d.pass(0);
    tap(t, 1, 'Test Own Ring');
    expect(t.sc.state.effects).toHaveLength(0);
  });
});

describe('the first activated ability that targets a creature you control', () => {
  const hojo = () => readCard('Test Scientist', 'Creature — Human', '{2}{U}', 'The first activated ability you activate during your turn that targets a creature you control costs {2} less to activate.\nWhenever one or more creatures you control become the target of an activated ability, draw a card. This ability triggers only once each turn.', '2/2');
  const wand = () => readCard('Test Wand', 'Artifact', '{1}', '{3}: Target creature gets +1/+0 until end of turn.');
  const bolt = () => readCard('Test Growth', 'Instant', '{G}', 'Target creature gets +1/+1 until end of turn.');
  const go = (active: 0 | 1 = 0) => playTable({ turn: { active, priority: 0 }, battlefield: [[placed(hojo(), {}), placed(wand(), {}), placed(ox(), {})], [placed(creature('Test Yak', '{1}', 2, 2), {})]], hands: [[bolt()], []], libraries: [Array.from({ length: 5 }, () => basic('Island')), []] });
  const spent = (t: PlayTable, at: string) => { const had = t.sc.state.players[0]!.pool.length; t.activate(0, 'Test Wand', 0, aimAt([at])); return had - t.sc.state.players[0]!.pool.length; };
  it('one on their creature costs all of it and does not use it up; the first on yours costs 2 less, the next all', () => {
    const t = go();
    expect([spent(t, 'Test Yak'), spent(t, 'Test Ox'), spent(t, 'Test Ox')]).toStrictEqual([3, 1, 3]);
    expect(t.hand(0)).toHaveLength(2);   // the spell, and one card for all of them
  });
  it('a spell that targets it is no activated ability', () => {
    const t = go();
    t.cast(0, 'Test Growth', aimAt(['Test Ox']));
    expect(t.hand(0)).toHaveLength(0);
    expect(spent(t, 'Test Ox')).toBe(1);
  });
  it('in another player\'s turn the cost is whole, the card still drawn', () => {
    const t = go(1);
    expect(spent(t, 'Test Ox')).toBe(3);
    expect(t.hand(0)).toHaveLength(2);
  });
});

describe('near misses stay with the players', () => {
  it.each([
    'Whenever an opponent taps an artifact, draw a card.',
    'Whenever one or more creatures you control become the target of a triggered ability, draw a card.',
    'The second activated ability you activate during your turn that targets a creature you control costs {2} less to activate.',
    'The first activated ability you activate during your turn that targets a creature you control costs {R} less to activate.',
  ])('%s', (text) => {
    expect(readings(written('Test Odd', 'Creature — Bird', '{3}{U}', text, { pt: '2/2' }))).toStrictEqual(['none']);
  });
});
