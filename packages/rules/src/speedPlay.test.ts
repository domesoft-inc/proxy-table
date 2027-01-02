// Speed (CR 702.179) and max speed (CR 702.178), from card text to the table.
import { describe, expect, it } from 'vitest';
import type { FixOp } from './actions.js';
import { playableActions } from './casting.js';
import { chars } from './characteristics.js';
import type { GameState, Seat } from './state.js';
import type { PlayTable } from './testing/play.js';
import { aimAt, playTable, readCard, readings, written } from './testing/play.js';
import type { ScenarioOptions } from './testing/scenario.js';
import { basic, creature } from './testing/scenario.js';
import { viewFor } from './view.js';

const deck = (n = 20) => Array.from({ length: n }, (_x, i) => basic('Forest', 'Spare Wood ' + i));
const table = (opts: ScenarioOptions): PlayTable => playTable({ libraries: Array.from({ length: opts.players ?? 2 }, () => deck()), ...opts });
const mainOf = (t: PlayTable, seat: Seat, turn: number): void => void t.d.run((s: GameState) => s.turn.active === seat && s.turn.number >= turn && s.turn.step === 'main1' && s.turn.priority === seat && s.zones.stack.length === 0 && !s.pending, 600);
const fix = (t: PlayTable, seat: Seat, op: FixOp) => t.d.act(seat, { t: 'fix', op });
const speed = (t: PlayTable, seat: Seat) => t.sc.state.players[seat]?.speed;

const racer = readCard('Test Racer', 'Creature — Goblin', '{R}', 'Start your engines! (If you have no speed, it starts at 1. It increases once on each of your turns when an opponent loses life. Max speed is 4.)\nMax speed — This creature gets +3/+0 and has flying.', '1/1');
const jab = (n: number) => readCard('Test Jab ' + n, 'Instant', '{R}', 'Test Jab ' + n + ' deals 1 damage to target player.');
const wave = readCard('Test Wave', 'Sorcery', '{R}', 'Each opponent loses 1 life.');

describe('Speed (CR 702.179)', () => {
  it('starts at 1, and goes up once in each of the player\'s own turns when an opponent loses life', () => {
    const t = table({ players: 3, hands: [[racer, jab(1), jab(2), wave, jab(3)]] });
    fix(t, 0, { op: 'addMana', seat: 0, mana: ['R', 'R', 'R', 'R'] });
    expect(speed(t, 0)).toBeUndefined();
    t.cast(0, 'Test Racer');
    expect([speed(t, 0), speed(t, 1)]).toStrictEqual([1, undefined]);
    // Losing life oneself is nothing.
    t.cast(0, 'Test Jab 1', aimAt([0]));
    expect(speed(t, 0)).toBe(1);
    // Two opponents at once are one time, and the next loss that turn is none.
    t.cast(0, 'Test Wave');
    expect(speed(t, 0)).toBe(2);
    t.cast(0, 'Test Jab 2', aimAt([1]));
    expect(speed(t, 0)).toBe(2);
    // Not in another player's turn.
    mainOf(t, 1, 4);
    fix(t, 0, { op: 'addMana', seat: 0, mana: ['R'] });
    fix(t, 1, { op: 'setPriority', seat: 0 });
    t.cast(0, 'Test Jab 3', aimAt([1]));
    expect([speed(t, 0), viewFor(t.sc.state, t.sc.lib, 2).players[0]?.speed]).toStrictEqual([2, 2]);
  });
  it('max speed: the ability is there at 4, and speed goes no higher', () => {
    const t = table({ battlefield: [[racer]], hands: [[jab(1)]] });
    const now = () => { const d = chars(t.sc.state, t.sc.lib, t.sc.id('Test Racer')); return [d.power, d.keywords.includes('flying')]; };
    fix(t, 0, { op: 'speed', seat: 0, set: 3 });
    expect(now()).toStrictEqual([1, false]);
    fix(t, 0, { op: 'speed', seat: 0, set: 4 });
    expect(now()).toStrictEqual([4, true]);
    t.cast(0, 'Test Jab 1', aimAt([1]));
    expect(speed(t, 0)).toBe(4);
    expect(() => fix(t, 0, { op: 'speed', seat: 0, set: 5 })).toThrow();
  });
  it('holds back activated, triggered, graveyard and replacement abilities alike (CR 702.178a-b)', () => {
    const rig = readCard('Test Rig', 'Artifact', '{2}', 'Start your engines!\nMax speed — {T}: You gain 3 life.\nMax speed — Whenever you gain life, draw a card.\nMax speed — If you would draw a card, draw two cards instead.');
    const scout = readCard('Test Scout', 'Creature — Cat', '{W}', 'Start your engines!\nMax speed — {3}, Exile this card from your graveyard: You gain 1 life.', '1/1');
    const t = table({ battlefield: [[rig]], graveyards: [[scout]] });
    const can = (name: string) => playableActions(t.sc.state, t.sc.lib, 0).some((h) => h.action.t === 'activate' && h.obj === t.sc.id(name));
    expect([can('Test Rig'), can('Test Scout')]).toStrictEqual([false, false]);
    fix(t, 0, { op: 'speed', seat: 0, set: 4 });
    expect([can('Test Rig'), can('Test Scout')]).toStrictEqual([true, true]);
    t.activate(0, 'Test Scout', chars(t.sc.state, t.sc.lib, t.sc.id('Test Scout')).abilities.findIndex((a) => a.ir.kind === 'activated'));
    expect([t.life(0), t.hand(0).length]).toStrictEqual([41, 2]);
  });
  it('"your speed" is a number, 0 with none', () => {
    const pump = readCard('Test Pump', 'Sorcery', '{G}', 'You gain X life, where X is your speed.');
    const t = table({ battlefield: [[creature('Test Cub', '{G}', 2, 2)]], hands: [[pump, { ...pump, card: { ...pump.card, name: 'Test Pump 2' } }]] });
    t.cast(0, 'Test Pump');
    expect(t.life(0)).toBe(40);
    fix(t, 0, { op: 'speed', seat: 0, set: 3 });
    t.cast(0, 'Test Pump 2');
    expect(t.life(0)).toBe(43);
  });
  it('a line after "Max speed" that is not read stays by hand', () => {
    expect(readings(written('Test Clunker', 'Artifact', '{2}', 'Max speed — The wheels fall off.\nYour speed can increase beyond 4.'))).toStrictEqual(['none', 'none']);
  });
});
