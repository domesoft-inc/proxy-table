// "Pass until" at a table of four whose other players keep casting spells (priority.autoPass, docs section 2.1).
import { describe, expect, it } from 'vitest';
import { emit } from './events.js';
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
  // As in a real game, something has happened before anyone presses anything.
  sc.state.eventSeq = sc.state.triggerCursor = 1;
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
  /** "Until something happens", from now or from the event number given, as the button sends it. */
  const waitForChange = (seat: Seat = 0, sinceSeq = sc.state.eventSeq): void =>
    void d.act(seat, { t: 'setStops', stops: { ...(sc.state.players[seat] as GameState['players'][number]).stops, passUntil: { k: 'change', sinceSeq } } });
  const stack = (): number => sc.state.zones.stack.length;
  return { sc, d, cast, until, wait, waitForChange, stack };
}

describe('"pass until something happens" with something on the stack', () => {
  /** Seat 1's turn: its spell is on the stack and seat 0 is asked about it. */
  function asked(mine: Partial<StopPrefs> = {}) {
    const t = table(mine, 1);
    for (const seat of [2, 3]) (t.sc.state.players[seat] as GameState['players'][number]).stops.onOpponentStack = true;
    t.cast(1, 'One A');
    t.d.pass(1);
    t.d.pass(2);
    t.d.pass(3);
    expect(t.sc.state.turn.priority).toBe(0);
    return t;
  }

  it('passes at once, and ends when that spell has resolved', () => {
    const t = asked();
    t.waitForChange();
    expect(t.stack()).toBe(0);
    expect(t.sc.state.turn).toMatchObject({ step: 'main1', priority: 1 });
    // Seat 0 has no stop in this step: it is asked because the wait is over.
    t.d.pass(1);
    expect(t.sc.state.turn).toMatchObject({ step: 'main1', priority: 0 });
    expect(t.until()).toBeNull();
  });

  it('goes on while others think, and ends at a new spell of one of them, which it does not pass', () => {
    const t = table({}, 3);
    for (const seat of [1, 2]) (t.sc.state.players[seat] as GameState['players'][number]).stops.onOpponentStack = true;
    t.cast(3, 'Three');
    t.d.pass(3);
    expect(t.sc.state.turn.priority).toBe(0);
    t.waitForChange();
    expect(t.sc.state.turn.priority).toBe(1);
    expect(t.until()).not.toBeNull();
    t.cast(1, 'One A');
    t.d.pass(1);
    t.d.pass(2);
    expect(t.stack()).toBe(2);
    expect(t.sc.state.turn.priority).toBe(0);
    expect(t.until()).toBeNull();
    // Pressed again with both there: the newer resolves, and that is what happened.
    t.waitForChange();
    t.d.run((s) => s.turn.priority === 0);
    expect(t.stack()).toBe(1);
    expect(t.until()).toBeNull();
  });

  it('pressed before the player is asked, passes the spell by when their turn to act comes', () => {
    const t = table({}, 1);
    t.cast(1, 'One A');
    t.waitForChange();
    expect(t.sc.state.turn.priority).toBe(1);
    t.d.pass(1);
    expect(t.stack()).toBe(0);
    expect(t.sc.state.turn.priority).toBe(1);
  });

  it('does not pass a spell that arrived after the table the player pressed it on', () => {
    const t = table({}, 1);
    const seen = t.sc.state.eventSeq;
    t.cast(1, 'One A');
    t.d.pass(1);
    t.waitForChange(0, seen);
    expect(t.sc.state.turn.priority).toBe(0);
    expect(t.stack()).toBe(1);
    expect(t.until()).toBeNull();
  });

  it('ends at once when counted from an event number an undo took back', () => {
    const t = asked();
    t.waitForChange(0, t.sc.state.eventSeq + 5);
    expect(t.until()).toBeNull();
    expect(t.sc.state.turn.priority).toBe(0);
    expect(t.stack()).toBe(1);
  });

  it('is not ended by something only another player may know of', () => {
    const t = table({}, 1);
    t.cast(1, 'One A');
    t.waitForChange();
    emit(t.sc.state, [1], { k: 'note', text: 'A secret.' });
    t.d.pass(1);
    expect(t.stack()).toBe(0);
  });

  it('passes the player\'s own spell when it was there already, and not one cast since', () => {
    const t = asked();
    const seen = t.sc.state.eventSeq;
    t.cast(0, 'Mine');
    t.waitForChange(0, seen);
    expect(t.sc.state.turn.priority).toBe(0);
    expect(t.until()).toBeNull();
    t.waitForChange();
    expect(t.sc.state.turn.priority).not.toBe(0);
    expect(t.stack()).toBe(2);
  });

  it('with the stop for opponents\' spells off, a new one ends the wait without asking', () => {
    const t = table({ onOpponentStack: false }, 1);
    t.waitForChange();
    t.cast(1, 'One A');
    t.d.pass(1);
    expect(t.until()).toBeNull();
    expect(t.stack()).toBe(0);
  });
});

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
