// Day and night (CR 732, 502.2) with daybound and nightbound (CR 702.145), from card text to the table.
import { describe, expect, it } from 'vitest';
import type { FixOp } from './actions.js';
import { chars } from './characteristics.js';
import type { GameState, Seat } from './state.js';
import type { PlayTable } from './testing/play.js';
import { aimAt, countersOf, playTable, readCard, readings, written } from './testing/play.js';
import type { ScenarioOptions } from './testing/scenario.js';
import { basic, creature } from './testing/scenario.js';
import { viewFor } from './view.js';

const deck = (n = 20) => Array.from({ length: n }, (_x, i) => basic('Forest', 'Spare Wood ' + i));
const table = (opts: ScenarioOptions): PlayTable => playTable({ libraries: Array.from({ length: opts.players ?? 2 }, () => deck()), ...opts });
const mainOf = (t: PlayTable, seat: Seat, turn: number): void => void t.d.run((s: GameState) => s.turn.active === seat && s.turn.number >= turn && s.turn.step === 'main1' && s.turn.priority === seat && s.zones.stack.length === 0 && !s.pending, 600);
const fix = (t: PlayTable, seat: Seat, op: FixOp) => t.d.act(seat, { t: 'fix', op });
const nameOf = (t: PlayTable, id: string): string => chars(t.sc.state, t.sc.lib, id).name;

const howler = written('Test Howler', 'Creature — Werewolf', '', 'Trample\nNightbound (If a player casts at least two spells during their own turn, it becomes day next turn.)', { pt: '4/4' });
const hiker = written('Test Hiker', 'Creature — Human Werewolf', '{1}{G}', 'Daybound (If a player casts no spells during their own turn, it becomes night next turn.)', { pt: '2/2', back: howler });
const cub = creature('Test Cub', '{G}', 2, 2);
const bolt = (n: number) => readCard('Test Spark ' + n, 'Instant', '{R}', 'You gain 1 life.');
const elder = readCard('Test Elder', 'Creature — Human', '{1}{W}', "If it's neither day nor night, it becomes day as this creature enters.\nWhenever day becomes night or night becomes day, put a +1/+1 counter on this creature.", '2/2');

describe('Day and night (CR 732)', () => {
  it('a daybound permanent makes it day; a turn without a spell brings the night, two spells in a turn the day', () => {
    const t = table({ hands: [[hiker], [bolt(1), bolt(2), bolt(3)]] });
    t.cast(0, 'Test Hiker');
    const id = t.sc.id('Test Hiker');
    expect([t.sc.state.dayNight, nameOf(t, id)]).toStrictEqual(['day', 'Test Hiker']);
    // Seat 0 cast a spell in turn 3, seat 1 none in turn 4.
    mainOf(t, 1, 4);
    expect(t.sc.state.dayNight).toBe('day');
    mainOf(t, 0, 5);
    expect(nameOf(t, id)).toBe('Test Howler');
    mainOf(t, 1, 6);
    expect([t.sc.state.dayNight, nameOf(t, id)]).toStrictEqual(['night', 'Test Howler']);
    // One spell is not enough (CR 732.2b), whoever else casts.
    fix(t, 1, { op: 'addMana', seat: 1, mana: ['R'] });
    t.cast(1, 'Test Spark 1');
    mainOf(t, 0, 7);
    expect(t.sc.state.dayNight).toBe('night');
    mainOf(t, 1, 8);
    fix(t, 1, { op: 'addMana', seat: 1, mana: ['R', 'R'] });
    t.cast(1, 'Test Spark 2');
    t.cast(1, 'Test Spark 3');
    mainOf(t, 0, 9);
    expect([t.sc.state.dayNight, nameOf(t, id)]).toStrictEqual(['day', 'Test Hiker']);
  });
  it('stays neither without anything that says so, and everybody sees which it is', () => {
    const t = table({ battlefield: [[cub]] });
    mainOf(t, 1, 4);
    expect([t.sc.state.dayNight, 'dayNight' in viewFor(t.sc.state, t.sc.lib, 1)]).toStrictEqual([undefined, false]);
    fix(t, 0, { op: 'dayNight', is: 'night' });
    expect([viewFor(t.sc.state, t.sc.lib, 1).dayNight, viewFor(t.sc.state, t.sc.lib, null).dayNight]).toStrictEqual(['night', 'night']);
  });
  it('at night a card with daybound enters with its back face up (CR 702.145b)', () => {
    const t = table({ battlefield: [[cub]], hands: [[hiker]] });
    fix(t, 0, { op: 'dayNight', is: 'night' });
    const events = t.cast(0, 'Test Hiker');
    const on = t.sc.state.zones.battlefield.map((o) => t.sc.state.objects[o]!).find((o) => nameOf(t, o.id) === 'Test Howler')!;
    expect([on.face, chars(t.sc.state, t.sc.lib, on.id).power]).toStrictEqual(['back', 4]);
    expect(events.some((e) => e.e.k === 'transform')).toBe(false);
  });
  it('nothing else turns such a permanent over (CR 702.145b), and a fix still can', () => {
    const turner = readCard('Test Turner', 'Sorcery', '{U}', 'Transform target creature.');
    const t = table({ battlefield: [[hiker]], hands: [[turner]] });
    const id = t.sc.id('Test Hiker');
    t.cast(0, 'Test Turner', aimAt(['Test Hiker']));
    expect(nameOf(t, id)).toBe('Test Hiker');
    fix(t, 0, { op: 'dayNight', is: 'night' });
    expect(nameOf(t, id)).toBe('Test Howler');
    fix(t, 0, { op: 'dayNight', is: null });
    // CR 702.145g: only a nightbound permanent is there, so it is night again.
    t.settle();
    expect([t.sc.state.dayNight, nameOf(t, id)]).toStrictEqual(['night', 'Test Howler']);
  });
  it('"it becomes day as ~ enters" and "whenever day becomes night or night becomes day" (CR 732.1a)', () => {
    const t = table({ hands: [[elder]] });
    t.cast(0, 'Test Elder');
    // Neither to day is no change from one to the other.
    expect([t.sc.state.dayNight, countersOf(t, 'Test Elder')]).toStrictEqual(['day', 0]);
    mainOf(t, 0, 5);   // Seat 1 cast nothing in turn 4.
    expect([t.sc.state.dayNight, countersOf(t, 'Test Elder')]).toStrictEqual(['night', 1]);
  });
  it('"it becomes night" and "if it\'s night"', () => {
    const moon = readCard('Test Moonrise', 'Sorcery', '{B}', "It becomes night. You gain 2 life.");
    const frail = readCard('Test Owl', 'Creature — Bird', '{U}', "As long as it's night, this creature gets +2/+0.\nWhenever night becomes day, you gain 5 life.", '1/1');
    const t = table({ battlefield: [[frail]], hands: [[moon]] });
    const power = () => chars(t.sc.state, t.sc.lib, t.sc.id('Test Owl')).power;
    expect(power()).toBe(1);
    t.cast(0, 'Test Moonrise');
    expect([t.sc.state.dayNight, power(), t.life(0)]).toStrictEqual(['night', 3, 42]);
    fix(t, 0, { op: 'dayNight', is: 'day' });
    t.settle();
    expect([power(), t.life(0)]).toStrictEqual([1, 47]);
  });
  it('leaves by hand what is not said that way', () => {
    for (const text of ["If it's neither day nor night, it becomes night as this creature enters.", "It can't become night.", 'When this creature leaves the battlefield, it stops being day or night.'])
      expect(readings(written('Test Heretic', 'Creature — Human', '{W}', text, { pt: '1/1' }))).toStrictEqual(['none']);
  });
});
