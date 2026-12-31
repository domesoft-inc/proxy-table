// "Pass until" at a table of four whose other players keep casting spells (priority.autoPass, docs section 2.1).
import { describe, expect, it } from 'vitest';
import { dataSpan } from './ir.js';
import type { GameState, Seat, StopPrefs } from './state.js';
import { defaultStops } from './state.js';
import { driver } from './testing/harness.js';
import { basic, instant, scenario, type CardSpec } from './testing/scenario.js';

const blank = (name: string): CardSpec =>
  instant(name, '{U}', { abilities: [{ kind: 'spell', conf: 'understood', span: dataSpan('Nothing happens.'), effect: { steps: [] } }] });

function table(mine: Partial<StopPrefs> = {}, active: Seat = 0) {
  const sc = scenario({
    players: 4, turn: { active }, battlefield: Array.from({ length: 4 }, () => [basic('Island'), basic('Island')]),
    libraries: Array.from({ length: 4 }, () => Array.from({ length: 9 }, () => blank('Card'))),
    hands: [[blank('Mine')], [blank('One A'), blank('One B')], [blank('Two')], [blank('Three')]],
  });
  for (const p of sc.state.players) p.stops = { ...defaultStops(), own: ['main1'], opponents: [], onOpponentStack: false };
  (sc.state.players[0] as GameState['players'][number]).stops = { ...defaultStops(), ...mine };
  const d = driver(sc);
  const cast = (seat: Seat, name: string): void => {
    d.act(seat, { t: 'cast', obj: sc.id(name), face: 'front' });
    if (sc.state.pending) d.answerDefault(seat);
  };
  const until = (): StopPrefs['passUntil'] => (sc.state.players[0] as GameState['players'][number]).stops.passUntil;
  const wait = (k: 'myTurn' | 'endOfTurn'): void =>
    void d.act(0, { t: 'setStops', stops: { ...(sc.state.players[0] as GameState['players'][number]).stops, passUntil: { k, turn: sc.state.turn.number } } });
  return { sc, d, cast, until, wait };
}

describe('"pass until" with several opponents', () => {
  it('until my turn: asks for each opponent\'s spell, and the wait goes on after the pass', () => {
    const t = table();
    t.wait('myTurn');
    // Seat 1's turn: it holds priority in its main phase.
    expect(t.sc.state.turn).toMatchObject({ active: 1, step: 'main1', priority: 1 });
    for (const name of ['One A', 'One B']) {
      t.cast(1, name);
      t.d.pass(1);
      expect(t.sc.state.turn.priority).toBe(0);
      expect(t.until()).toMatchObject({ k: 'myTurn' });
      t.d.pass(0);
    }
    // Neither the end step of the others nor anything else stops seat 0 until its own turn.
    t.d.run((s) => s.turn.priority === 0);
    expect(t.sc.state.turn).toMatchObject({ active: 0 });
    expect(t.until()).toBeNull();
  });

  it('is not asked for spells at all when that stop is off', () => {
    const t = table({ onOpponentStack: false });
    t.wait('myTurn');
    t.cast(1, 'One A');
    t.d.run((s) => s.turn.priority === 0);
    expect(t.sc.state.turn.active).toBe(0);
  });

  it('can be set while an opponent\'s spell is on the stack, and before the player holds priority', () => {
    const t = table({}, 1);
    t.cast(1, 'One A');
    // Seat 1 still holds priority: the setting is kept for when seat 0 is asked.
    t.wait('myTurn');
    expect(t.until()).not.toBeNull();
    t.d.pass(1);
    expect(t.sc.state.turn.priority).toBe(0);
    t.wait('myTurn');
    expect(t.until()).not.toBeNull();
    t.d.pass(0);
    t.d.run((s) => s.turn.priority === 0);
    expect(t.sc.state.turn.active).toBe(0);
  });

  it('until the end of the turn: survives a spell too, and is over with the turn', () => {
    const t = table({ opponents: ['end'] }, 1);
    t.wait('endOfTurn');
    t.cast(1, 'One A');
    t.d.pass(1);
    expect(t.sc.state.turn.priority).toBe(0);
    t.d.pass(0);
    t.d.pass(1);
    // Not asked in that turn's end step, but in the next one's.
    t.d.run((s) => s.turn.priority === 0);
    expect(t.sc.state.turn).toMatchObject({ active: 2, step: 'end' });
    expect(t.until()).toBeNull();
  });

  it('ends when the player casts something of their own', () => {
    const t = table({}, 1);
    t.wait('myTurn');
    t.cast(1, 'One A');
    t.d.pass(1);
    t.cast(0, 'Mine');
    expect(t.until()).toBeNull();
    expect(t.sc.state.turn.priority).toBe(0);
  });
});
