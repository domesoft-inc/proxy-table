// Phasing (CR 702.26), "if it's the first combat phase of your turn" (CR 500.8) and ending the
// combat phase only during one (CR 725.2), read from invented card text and played.
import { describe, expect, it } from 'vitest';
import { chars } from './characteristics.js';
import type { GameState, Seat } from './state.js';
import { invariants } from './state.js';
import { viewFor } from './view.js';
import { advance } from './testing/advance.js';
import { aimAt, fight, playTable, readCard, readings, say, written, type PlayTable } from './testing/play.js';
import { basic, placed } from './testing/scenario.js';

const deck = (n = 12) => Array.from({ length: n }, (_x, i) => basic('Forest', 'Spare ' + i));
const decks = () => [deck(), deck()];
const plain = (name: string, pt: string, text = '') => written(name, 'Creature — Soldier', '{1}', text, { pt });
const zone = (t: PlayTable, name: string): string => t.sc.find(name).zone;
const drawOf = (seat: Seat, after: number) => (s: GameState): boolean => s.turn.active === seat && s.turn.number > after && s.turn.step === 'draw';
const fade = readCard('Test Fade', 'Instant', '{U}', 'Target creature phases out.');
const ok = (t: PlayTable) => expect(invariants(t.sc.state, t.sc.lib)).toStrictEqual([]);

describe('phasing out as an effect', () => {
  it('it is gone for everything, keeps its counters, tapped state and Equipment, and comes back before untapping', () => {
    const sword = written('Test Sword', 'Artifact — Equipment', '{1}', 'Equipped creature gets +2/+0.');
    const lord = readCard('Test Marshal', 'Creature — Soldier', '{1}', 'Other creatures you control get +1/+1.\nWhenever a creature enters, you gain 1 life.\nWhenever another creature leaves the battlefield, you lose 1 life.', '2/2');
    const t = playTable({ battlefield: [[placed(plain('Test Guard', '2/2'), { counters: { '+1/+1': 1 }, tapped: true }), placed(sword, { attachedTo: 'Test Guard' }), lord], []], hands: [[fade], []], libraries: decks() });
    const id = t.sc.id('Test Guard');
    const life = t.life(0);
    t.cast(0, 'Test Fade', aimAt(['Test Guard']));
    ok(t);
    expect([zone(t, 'Test Guard'), zone(t, 'Test Sword'), t.sc.state.zones.battlefield.length]).toStrictEqual(['phased', 'phased', 1]);
    const view = viewFor(t.sc.state, t.sc.lib, 1);
    expect([view.battlefield.length, view.phased?.map((o) => [o.controller, o.zone])]).toStrictEqual([1, [[0, 'phased'], [0, 'phased']]]);
    advance(t, drawOf(1, t.sc.state.turn.number));
    expect(zone(t, 'Test Guard')).toBe('phased');
    advance(t, drawOf(0, t.sc.state.turn.number));
    ok(t);
    const back = t.sc.find('Test Guard');
    expect([back.id, back.zone, back.counters['+1/+1'], back.status.tapped, t.sc.find('Test Sword').attachedTo]).toStrictEqual([id, 'battlefield', 1, false, { obj: id }]);
    expect(chars(t.sc.state, t.sc.lib, id).power).toBe(6);
    // No zone change: nothing entered or left (CR 702.26d).
    expect(t.life(0)).toBe(life);
    expect(t.sc.state.phased).toBeUndefined();
  });

  it('a target that has phased out in response is no target any more, and "until end of turn" ends while it is away', () => {
    const jolt = readCard('Test Jolt', 'Instant', '{R}', 'Test Jolt deals 2 damage to target creature.');
    const t = playTable({ battlefield: [[], [plain('Test Guard', '2/2')]], hands: [[jolt], [fade]], libraries: decks() });
    t.put(0, 'Test Jolt', aimAt(['Test Guard']));
    t.d.pass(0);
    t.put(1, 'Test Fade', aimAt(['Test Guard']));
    t.settle();
    ok(t);
    expect([zone(t, 'Test Guard'), t.sc.find('Test Guard').damage]).toStrictEqual(['phased', 0]);
  });

  it('a token phases out and comes back too (CR 702.26d)', () => {
    const maker = readCard('Test Maker', 'Sorcery', '{W}', 'Create a 1/1 white Soldier creature token.');
    const t = playTable({ battlefield: [[plain('Test Guard', '2/2')], []], hands: [[fade, maker], []], libraries: decks() });
    t.cast(0, 'Test Maker');
    const token = t.sc.state.zones.battlefield.find((id) => t.sc.state.objects[id]?.kind === 'token')!;
    t.cast(0, 'Test Fade', (p) => (p.body.k === 'targets' ? { k: 'targets' as const, chosen: [[{ obj: token }]] } : undefined));
    expect(t.sc.state.objects[token]?.zone).toBe('phased');
    advance(t, drawOf(0, t.sc.state.turn.number));
    expect(t.sc.state.objects[token]?.zone).toBe('battlefield');
    ok(t);
  });

  it('any number of other targets, and the source with a target', () => {
    const veil = readCard('Test Veil', 'Creature — Spirit', '{1}', 'When Test Veil enters, any number of other target creatures you control phase out.', '1/1');
    const pair = readCard('Test Pair', 'Creature — Spirit', '{1}', 'When Test Pair enters, it and up to one target creature you control phase out.', '1/1');
    const t = playTable({ battlefield: [[plain('Guard A', '2/2'), plain('Guard B', '2/2'), plain('Guard C', '2/2')], []], hands: [[veil, pair], []], libraries: decks() });
    t.cast(0, 'Test Veil', aimAt(['Guard A', 'Guard B']));
    t.cast(0, 'Test Pair', aimAt(['Guard C']));
    expect(['Guard A', 'Guard B', 'Guard C', 'Test Pair', 'Test Veil'].map((n) => zone(t, n))).toStrictEqual(['phased', 'phased', 'phased', 'phased', 'battlefield']);
    ok(t);
  });

  it('the players can bring one back by hand', () => {
    const t = playTable({ battlefield: [[plain('Test Guard', '2/2')], []], hands: [[fade], []], libraries: decks() });
    t.cast(0, 'Test Fade', aimAt(['Test Guard']));
    t.d.act(0, { t: 'fix', op: { op: 'move', obj: t.sc.id('Test Guard'), to: 'battlefield', pos: 'top', controller: 0, tapped: false } });
    expect([zone(t, 'Test Guard'), t.sc.state.phased]).toStrictEqual(['battlefield', undefined]);
    ok(t);
  });

  it('a player who leaves takes what they own with them (CR 702.26k)', () => {
    const t = playTable({ players: 3, battlefield: [[], [plain('Test Guard', '2/2')], []], hands: [[fade], [], []], libraries: [deck(), deck(), deck()] });
    t.cast(0, 'Test Fade', aimAt(['Test Guard']));
    t.d.act(1, { t: 'concede' });
    expect(t.sc.state.phased).toBeUndefined();
    ok(t);
  });
});

it('an attacker that phases out leaves combat and deals no damage (CR 506.4)', () => {
  const flicker = readCard('Test Shy', 'Creature — Spirit', '{1}', 'Whenever Test Shy attacks, it phases out.', '3/3');
  const t = playTable({ battlefield: [[flicker, plain('Test Guard', '2/2')], []], libraries: decks() });
  const life = t.life(1);
  fight(t, [['Test Shy', 1], ['Test Guard', 1]]);
  expect([zone(t, 'Test Shy'), life - t.life(1)]).toStrictEqual(['phased', 2]);
});

describe('the keyword phasing', () => {
  it('phases out as its controller\'s untap step begins, and back in at the next', () => {
    const t = playTable({ battlefield: [[], [readCard('Test Blinker', 'Creature — Spirit', '{1}', 'Phasing', '3/3')]], libraries: decks() });
    advance(t, drawOf(1, 0));
    expect(zone(t, 'Test Blinker')).toBe('phased');
    advance(t, drawOf(1, t.sc.state.turn.number));
    expect(zone(t, 'Test Blinker')).toBe('battlefield');
    ok(t);
  });
});

describe('the first combat phase of your turn', () => {
  it('gives one more phase, and the one it gave gives none', () => {
    const chief = readCard('Test Chief', 'Creature — Ogre', '{3}', "Whenever Test Chief deals combat damage to a player, untap all creatures you control. If it's the first combat phase of your turn, there is an additional combat phase after this phase.", '3/3');
    const t = playTable({ battlefield: [[chief], []], libraries: decks() });
    const life = t.life(1);
    let phases = 0;
    const events = fight(t, [['Test Chief', 1]]);
    phases = events.filter((ev) => ev.e.k === 'step' && ev.e.step === 'beginCombat').length;
    expect([phases, life - t.life(1)]).toStrictEqual([2, 6]);
  });
});

describe('ending the combat phase, if it is one', () => {
  const halt = readCard('Test Halt', 'Instant', '{G}', "Untap all creatures you control. If it's a combat phase, you may end the combat phase.");
  it('outside combat it only untaps', () => {
    const t = playTable({ battlefield: [[placed(plain('Test Guard', '2/2'), { tapped: true })], []], hands: [[halt], []], libraries: decks() });
    t.cast(0, 'Test Halt', say(true));
    expect([t.sc.find('Test Guard').status.tapped, t.sc.state.turn.step, t.asked.some((p) => p.body.k === 'yesNo')]).toStrictEqual([false, 'main1', false]);
  });
});

it('is read whole or not at all', () => {
  expect(readings(plain('Test Oddity', '1/1', 'When Test Oddity enters, target creature phases out if you like it.'))).toStrictEqual(['none']);
});
