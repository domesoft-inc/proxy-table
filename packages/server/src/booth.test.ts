// The booth in a room: only the host opens it, everyone hears the same words at the same moment, they
// come one after another, and nothing is said once it is closed or the room is gone. Invented cards only.
import { describe, expect, it } from 'vitest';
import type { AnyClientMsg, AnyServerMsg } from '@proxytable/shared';
import { BOOTH_LEAD_MS, RoomBooth, sayingMs } from './booth.js';
import { ManualClock } from './clock.js';
import { defaultMove, lastView, rulesCards, rulesDeck, rulesRegistry } from './game/rules/testkit.js';
import type { Peer, Room } from './rooms.js';
import { boot, connect } from './testkit.js';

type Said = Extract<AnyServerMsg, { t: 'booth' }>;
class Person implements Peer {
  readonly msgs: AnyServerMsg[] = [];
  seat = -1;
  send(m: AnyServerMsg): void {
    this.msgs.push(m);
  }
  evict(): void {}
  get said(): Said[] {
    return this.msgs.filter((m): m is Said => m.t === 'booth');
  }
}

function table(people = 2) {
  const { reg, clock } = rulesRegistry(4);
  const room: Room = reg.create('ABCD', 'rules')!;
  const players = Array.from({ length: people }, (_, i) => {
    const p = new Person(), joined = room.game.join(['Ann', 'Bob', 'Cat'][i]!);
    if ('error' in joined) throw new Error(joined.error);
    p.seat = joined.seat;
    room.attach(p.seat, p);
    return p;
  });
  const watcher = new Person();
  room.addSpectator(watcher);
  const act = (p: Person, m: AnyClientMsg): void => {
    room.game.applyMessage(p.seat, m);
    room.broadcast();
  };
  for (const p of players) {
    act(p, { t: 'rulesCards', cards: rulesCards('S' + p.seat), reset: true });
    act(p, rulesDeck('S' + p.seat));
  }
  /** Everyone does the simplest thing for a while. */
  const play = (moves: number, ms = 400): void => {
    for (let i = 0; i < moves && room.phase === 'playing'; i++) {
      for (const p of players) {
        const view = lastView(p.msgs), move = view && defaultMove(view);
        if (view && move) act(p, { t: 'rules', action: move, v: view.v });
      }
      clock.advance(ms);
    }
  };
  return { room, clock, players, watcher, act, play, start: () => act(players[0]!, { t: 'start' }) };
}

describe('the booth', () => {
  it('is closed until the host opens it, and only the host may', () => {
    const t = table();
    t.start();
    t.play(20);
    expect(t.watcher.said).toEqual([]);
    expect(t.room.commandBooth(1, { on: true })).toMatch(/Only the host/);
    expect(t.room.commandBooth(0, { on: 'yes' })).toBe('Malformed message.');
    expect(t.room.commandBooth(0, { on: true, clean: true })).toBeNull();
    t.room.broadcast();
    const info = t.watcher.msgs.filter((m) => m.t === 'room').at(-1);
    expect(info).toMatchObject({ booth: { on: true, clean: true } });
  });

  it('says the same to everyone at once, and one thing at a time', () => {
    const t = table();
    t.room.commandBooth(0, { on: true });
    const heard: number[] = [];
    const send = t.watcher.send.bind(t.watcher);
    t.watcher.send = (m) => {
      if (m.t === 'booth') heard.push(t.clock.now());
      send(m);
    };
    t.start();
    t.play(300);
    const said = t.watcher.said;
    expect(said.length).toBeGreaterThan(1);
    for (const p of t.players) expect(p.said).toEqual(said);
    expect(said[0]!.lines[0]).toMatchObject({ who: 'jarvis' });
    expect(said.map((m) => m.id)).toEqual(said.map((_, i) => i + 1));
    for (const m of said) expect(m.leadMs).toBe(BOOTH_LEAD_MS);
    for (let i = 1; i < said.length; i++) {
      const lasts = said[i - 1]!.lines.reduce((ms, l) => ms + sayingMs(l.text), 0);
      expect(heard[i]! - heard[i - 1]!).toBeGreaterThanOrEqual(lasts);
    }
  });

  it('falls silent when it is closed, and leaves no timer behind when the room goes', () => {
    const t = table();
    t.room.commandBooth(0, { on: true });
    t.start();
    t.play(4);
    t.room.commandBooth(0, { on: false });
    const before = t.watcher.said.length;
    t.play(100);
    expect(t.watcher.said).toHaveLength(before);
    t.room.commandBooth(0, { on: true });
    t.play(6, 50);
    t.room.dispose();
    const after = t.watcher.said.length;
    t.clock.advance(120_000);
    expect(t.watcher.said).toHaveLength(after);
  });

  it('knows what happened before it was opened', () => {
    const clock = new ManualClock(), told: AnyServerMsg[] = [];
    const booth = new RoomBooth({ timers: clock, now: () => clock.now(), dice: () => 0, names: () => ['Ann', 'Bob'], tell: (m) => void told.push(m) });
    const elder = { id: 'o1', controller: 0, kind: 'card', def: { name: 'Zz Elder' }, rules: { types: [], commander: true, token: false } };
    const view = { t: 'rulesView', view: { battlefield: [elder], players: [0, 1].map((seat) => ({ seat, life: 40, status: 'playing' })) } } as unknown as AnyServerMsg;
    const cast = { t: 'rulesEvents', events: [{ e: { k: 'cast', obj: 'o1', controller: 0 } }] } as unknown as AnyServerMsg;
    booth.watch([cast], () => [view]);
    booth.watch([cast], () => [view]);
    expect(told).toEqual([]);
    booth.choose({ on: true });
    booth.watch([cast], () => [view]);
    expect(JSON.stringify(told)).toMatch(/third/);
  });

  it('is not offered where there is no rules engine', () => {
    const { reg } = rulesRegistry(1);
    expect(reg.create('WXYZ', 'manual')!.commandBooth(0, { on: true })).toMatch(/rules engine/);
  });
});

it('is opened over a real connection, by the host only', async () => {
  const server = await boot();
  const a = await connect(server);
  await a.create('Ann', { mode: 'rules' });
  const b = await connect(server);
  await b.watch(a.room);
  b.send({ t: 'booth', on: true });
  await b.until(() => b.msgs.some((m) => m.t === 'error'), 'the refusal');
  a.send({ t: 'booth', on: true });
  const open = (c: typeof a): boolean => c.msgs.some((m) => m.t === 'room' && m.booth?.on === true);
  await a.until(() => open(a), 'the open booth');
  await b.until(() => open(b), 'the open booth, for the watcher');
  a.ws.terminate();
  b.ws.terminate();
});
