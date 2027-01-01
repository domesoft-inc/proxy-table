// The minute of betting between "everyone is ready" and the first hand.
import { describe, expect, it } from 'vitest';
import { normalizeScout, type ServerMsg } from '@proxytable/shared';
import type { Room } from './rooms.js';
import { handleSeated, type Tell } from './seated.js';
import { peer, registry } from './testkit.js';

const MINUTE = 60_000;
type Zone = Extract<ServerMsg, { t: 'bookie' }>['open'];

function table(...names: string[]) {
  const { reg, clock } = registry({ bookieZoneMs: MINUTE });
  const room = reg.create('ROOM')!;
  const players = names.map((name) => sitDown(room, name));
  return { reg, clock, room, players };
}

function sitDown(room: Room, name: string) {
  const joined = room.game.join(name);
  if ('error' in joined) throw new Error(joined.error);
  const p = Object.assign(peer(), { playmat: undefined as never });
  room.attach(joined.seat, p);
  const said: string[] = [];
  const tell: Tell = { reply: (t) => void said.push(t), abuse: (t) => void said.push(t) };
  const does = (msg: Record<string, unknown> & { t: string }): void => handleSeated(room, p, msg, tell);
  does({ t: 'deck', cards: Array.from({ length: 40 }, () => ({ name: 'Hill', set: 'AAA', num: '1' })), commanders: [] });
  return { ...p, p, said, does, zone: (): Zone | undefined => p.of('bookie').at(-1)?.open, bets: (op: string, more = {}) => does({ t: 'bookie', op, ...more }) };
}

describe('the Bookie Zone', () => {
  it('opens when everyone is ready, and deals a minute later', () => {
    const { room, clock, players: [ann, bob] } = table('Ann', 'Bob');
    ann!.does({ t: 'ready', on: true });
    expect(ann!.zone()).toBeNull();
    bob!.does({ t: 'ready', on: true });
    expect(room.started).toBe(false);
    expect(ann!.zone()).toEqual({ ms: MINUTE, locked: [], skipped: [] });
    clock.advance(MINUTE - 1);
    expect(room.started).toBe(false);
    clock.advance(1);
    expect(room.started).toBe(true);
    expect(bob!.zone()).toBeNull();
  });
  it('deals at once when everybody is done, whether they bet or not', () => {
    const { room, players: [ann, bob] } = table('Ann', 'Bob');
    for (const p of [ann!, bob!]) p.does({ t: 'start' });
    ann!.bets('lock');
    expect(bob!.zone()).toMatchObject({ locked: [0], skipped: [] });
    ann!.bets('unlock');
    bob!.bets('skip');
    expect(room.started).toBe(false);
    expect(ann!.zone()).toMatchObject({ locked: [], skipped: [1] });
    expect(ann!.of('log').some((m) => m.text.includes('Bob refused to gamble'))).toBe(true);
    ann!.bets('lock');
    expect(room.started).toBe(true);
  });
  it('can be switched off by the host alone, and then the game starts right away', () => {
    const { room, players: [ann, bob] } = table('Ann', 'Bob');
    bob!.bets('off');
    expect(bob!.said).toHaveLength(1);
    ann!.bets('off');
    expect(bob!.of('room').at(-1)!.betting).toEqual({ on: false });
    for (const p of [ann!, bob!]) p.does({ t: 'ready', on: true });
    expect(room.started).toBe(true);
  });
  it('closes, and asks everyone again, when someone goes back, leaves or joins', () => {
    for (const change of ['back', 'deck', 'leave', 'join'] as const) {
      const { room, clock, players: [ann, bob] } = table('Ann', 'Bob', 'Cy');
      for (const p of [...[ann!, bob!]]) p.does({ t: 'ready', on: true });
      const cy = room.game.roster().length === 3;
      expect(cy).toBe(true);
      room.voteReady(2, true);
      room.broadcast();
      expect(room.bookie.isOpen).toBe(true);
      if (change === 'back') ann!.does({ t: 'ready', on: false });
      if (change === 'deck') ann!.does({ t: 'deck', cards: [{ name: 'Hill', set: 'AAA', num: '1' }], commanders: [] });
      if (change === 'leave') {
        room.vacate(bob!.p);
        room.broadcast();
      }
      if (change === 'join') sitDown(room, 'Di');
      expect(ann!.zone(), change).toBeNull();
      expect(ann!.of('room').at(-1)!.ready, change).toEqual([]);
      clock.advance(2 * MINUTE);
      expect(room.started, change).toBe(false);
    }
  });
  it('does not wait for a player whose connection dropped, nor deal to an empty table', () => {
    const { room, clock, players: [ann, bob] } = table('Ann', 'Bob');
    for (const p of [ann!, bob!]) p.does({ t: 'ready', on: true });
    room.detach(1, bob!.p);
    room.game.disconnect(1);
    room.broadcast();
    expect(room.bookie.isOpen).toBe(true);
    ann!.bets('lock');
    expect(room.started).toBe(true);

    const other = table('Ann', 'Bob');
    for (const p of other.players) p.does({ t: 'ready', on: true });
    other.players.forEach(({ p }, seat) => other.room.detach(seat, p));
    other.room.broadcast();
    other.clock.advance(MINUTE);
    expect(other.room.started).toBe(false);
    expect(clock.now()).toBeGreaterThanOrEqual(0);
  });
  it('tells everyone that a player who was locked in has come back and is not', () => {
    const { room, players: [ann, bob] } = table('Ann', 'Bob');
    for (const p of [ann!, bob!]) p.does({ t: 'ready', on: true });
    bob!.bets('lock');
    expect(ann!.zone()).toMatchObject({ locked: [1] });
    const back = peer();
    room.attach(1, back);
    room.broadcast();
    expect(ann!.zone()).toMatchObject({ locked: [] });
    expect(back.of('bookie').at(-1)!.open).toMatchObject({ locked: [] });
  });
  it('tells the time left to whoever comes back', () => {
    const { room, clock, players: [ann, bob] } = table('Ann', 'Bob');
    for (const p of [ann!, bob!]) p.does({ t: 'ready', on: true });
    clock.advance(20_000);
    const watcher = peer();
    room.addSpectator(watcher);
    room.broadcast();
    expect(watcher.of('bookie').at(-1)!.open!.ms).toBe(40_000);
  });
  it('passes on what each app tells of its player, and only while bets are taken', () => {
    const { room, players: [ann, bob] } = table('Ann', 'Bob');
    const scout = normalizeScout({ deck: { name: 'Hills', cards: 40, lands: 40 }, form: { games: 3, wins: 2, last: ['W'] } });
    ann!.bets('scout', { scout: { ...scout, hand: ['Hill'] } });
    bob!.bets('scout', { scout, seat: 0 });
    expect(bob!.said).toHaveLength(1);
    expect(bob!.of('scouts')).toHaveLength(0);
    for (const p of [ann!, bob!]) p.does({ t: 'ready', on: true });
    expect(bob!.of('scouts').at(-1)!.scouts).toEqual([scout, null]);
    bob!.bets('scout', { scout: 'x'.repeat(50_000) });
    expect(bob!.said).toHaveLength(2);
    expect(room.started).toBe(false);
  });
});

it('a server without a Bookie Zone never speaks of it', () => {
  const { reg } = registry();
  const room = reg.create('ROOM')!;
  const [ann, bob] = [sitDown(room, 'Ann'), sitDown(room, 'Bob')];
  for (const p of [ann, bob]) p.does({ t: 'ready', on: true });
  expect(room.started).toBe(true);
  expect(ann.of('room').at(-1)).not.toHaveProperty('betting');
  expect(ann.of('bookie')).toHaveLength(0);
});
