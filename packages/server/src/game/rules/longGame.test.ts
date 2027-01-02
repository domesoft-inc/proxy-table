// What a rules room keeps while a long game goes on: it must not grow with the number of turns, and
// one action's result is worked out once for everyone who is shown it.
import { describe, expect, it, vi } from 'vitest';
import type { AnyClientMsg, AnyServerMsg } from '@proxytable/shared';
import { EVENT_RING } from '../../../../rules/src/events.js';
import { ruleBoard } from '../../../../rules/src/rules.js';
import type { Peer, Room } from '../../rooms.js';
import { defaultMove, lastView, rulesCards, rulesDeck, rulesRegistry } from './testkit.js';

/** For each state shown to a seat, the workings-out of its board that were used. */
const boards = vi.hoisted(() => new Map<object, { seats: number; used: Set<object> }>());
vi.mock('@proxytable/rules', async (original) => {
  const rules = await original<typeof import('@proxytable/rules')>();
  const viewFor: typeof rules.viewFor = (state, lib, seat) => {
    if (seat !== null) {
      const of = boards.get(state) ?? { seats: 0, used: new Set() };
      boards.set(state, { seats: of.seats + 1, used: of.used.add(ruleBoard(state, lib)) });
    }
    return rules.viewFor(state, lib, seat);
  };
  return { ...rules, viewFor };
});

/** Everything the room holds that a turn adds to. */
interface Kept {
  rules: { game: { state: { turn: { number: number }; result: unknown; events: unknown[]; objects: object } }; spectatorOut: unknown[]; views: Map<number, unknown> };
  outbox: Map<number, unknown[]>;
  logLines: string[];
}
const kept = (room: Room): Kept => (room.game as unknown as { g: Kept }).g;

/** Ann, who only ever passes, and three computer players, with too much life for the game to end. */
function table() {
  const { reg, clock } = rulesRegistry(3);
  const room = reg.create('ROOM', 'rules')!;
  let got: AnyServerMsg[] = [];
  const peer: Peer = { send: (m) => { if (m.t === 'rulesView') got = [m]; }, evict: () => {} };
  const seat = room.game.join('Ann');
  if ('error' in seat) throw new Error(seat.error);
  room.attach(seat.seat, peer);
  const say = (m: object): void => {
    room.game.applyMessage(0, m as AnyClientMsg);
    room.broadcast();
  };
  say({ t: 'settings', startingLife: 1000 });
  say({ t: 'rulesCards', cards: rulesCards('S0'), reset: true });
  say(rulesDeck('S0'));
  for (const s of [1, 2, 3]) {
    expect(room.commandBot(0, { op: 'add' })).toBeNull();
    expect(room.commandBot(0, { op: 'give', seat: s, msg: { t: 'rulesCards', cards: rulesCards('S' + s), reset: true } })).toBeNull();
    expect(room.commandBot(0, { op: 'give', seat: s, msg: rulesDeck('S' + s) })).toBeNull();
  }
  expect(room.pressStart(0)).toBeNull();
  room.broadcast();
  const playTo = (turn: number): void => {
    for (let i = 0; i < 40_000 && kept(room).rules.game.state.turn.number < turn; i++) {
      const view = lastView(got)!;
      const move = view.waiting.some((w) => w.seat === 0) ? defaultMove(view) : null;
      if (move) say({ t: 'rules', action: move, v: view.v });
      else clock.advance(100);
    }
    expect(kept(room).rules.game.state.turn.number).toBe(turn);
    expect(kept(room).rules.game.state.result).toBeNull();
  };
  return { room, clock, playTo };
}

describe('a long rules game', () => {
  it('keeps no more after twenty-five turns than after fifteen, and shows every seat the same working-out', () => {
    const { room, clock, playTo } = table();
    playTo(15);
    const early = { state: JSON.stringify(kept(room).rules.game.state).length, objects: Object.keys(kept(room).rules.game.state.objects).length };
    // By now the events kept are as many as ever will be, so from here on nothing may grow.
    expect(kept(room).rules.game.state.events).toHaveLength(EVENT_RING);
    playTo(25);
    const { rules, outbox, logLines } = kept(room);
    expect(rules.game.state.events.length).toBeLessThanOrEqual(EVENT_RING);
    expect(logLines).toHaveLength(500);
    // The same cards, wherever they are now.
    expect(Object.keys(rules.game.state.objects).length).toBeLessThanOrEqual(early.objects + 5);
    expect(JSON.stringify(rules.game.state).length).toBeLessThan(early.state * 1.25);
    // Nothing waits for somebody who will never fetch it: not for a watcher when there is none, nor for a seat.
    expect(rules.spectatorOut).toEqual([]);
    expect([...outbox.values()].flat()).toEqual([]);
    expect(rules.views.size).toBeLessThanOrEqual(5);
    expect(clock.pending).toBeLessThan(30);

    const all = [...boards.values()].filter((b) => b.seats > 1);
    expect(all.length).toBeGreaterThan(100);
    expect(all.filter((b) => b.used.size > 1)).toEqual([]);
    room.dispose();
    expect(clock.pending).toBe(0);
  }, 120_000);
});
