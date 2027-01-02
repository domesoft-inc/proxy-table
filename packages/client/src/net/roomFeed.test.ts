// The room list's own connection: asks once, keeps what it is sent, and comes back by itself.
import type { RoomSummary } from '@proxytable/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { socketPool } from '../testing/netKit.js';
import { openRoomFeed, type RoomFeed } from './roomFeed.js';

let pool: ReturnType<typeof socketPool>;
let wake: () => void = () => {};
let stopped = 0;

const open = (): RoomFeed =>
  openRoomFeed('ws://table/ws', {
    createSocket: pool.create,
    watchWake: (cb) => {
      wake = cb;
      return () => void (stopped += 1);
    },
  });
const last = () => pool.last();
const room = (id: string, extra: Partial<RoomSummary> = {}): RoomSummary => ({
  id,
  name: `${id} room`,
  mode: 'manual',
  host: 'Ann',
  seats: [{ name: 'Ann', connected: true }],
  spectators: 0,
  started: false,
  createdAt: 1000,
  ...extra,
});
const list = (rooms: RoomSummary[], now = Date.now()) => last().receive({ t: 'roomList', rooms, now });

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(50_000);
  pool = socketPool();
  stopped = 0;
});
afterEach(() => {
  vi.useRealTimers();
});

describe('the room feed', () => {
  it('asks how the games left with a bet ended, again at every connection', () => {
    let bets = ['QWER'];
    const ended: unknown[] = [];
    openRoomFeed('ws://table/ws', { createSocket: pool.create, watchWake: (cb) => ((wake = cb), () => {}), bets: () => bets, onEnded: (e) => void ended.push(e) });
    last().open();
    expect(last().sent).toEqual([{ t: 'rooms', bets: ['QWER'] }]);
    last().receive({ t: 'gameEnded', room: 'QWER', life: [], turns: 3, rows: [] });
    expect(ended).toMatchObject([{ room: 'QWER' }]);
    bets = [];
    wake();
    last().open();
    expect(last().sent).toEqual([{ t: 'rooms' }]);
  });

  it('asks for the rooms once the socket opens, and has none until the server answers', () => {
    const feed = open();
    expect(last().url).toBe('ws://table/ws');
    expect(last().sent).toEqual([]);
    expect(feed.rooms).toBeNull();
    expect(feed.live).toBe(false);
    last().open();
    expect(last().sent).toEqual([{ t: 'rooms' }]);
    expect(feed.rooms).toBeNull();
  });

  it('keeps every list the server pushes, tells its listeners, and never asks again', () => {
    const feed = open();
    let changes = 0;
    feed.onChange(() => (changes += 1));
    last().open();
    list([]);
    expect(feed.rooms).toEqual([]);
    expect(feed.live).toBe(true);
    list([room('AAAA')]);
    list([room('AAAA', { spectators: 2 }), room('BBBB', { mode: 'rules' })]);
    expect(feed.rooms?.map((r) => [r.id, r.spectators])).toEqual([['AAAA', 2], ['BBBB', 0]]);
    expect(changes).toBe(3);
    vi.advanceTimersByTime(10 * 60_000);
    expect(last().sent).toEqual([{ t: 'rooms' }]);
    expect(pool.sockets).toHaveLength(1);
  });

  it('measures the server clock against this one, so ages do not depend on the computer\'s clock', () => {
    const feed = open();
    last().open();
    list([room('AAAA')], 9_050_000);
    expect(feed.clockOffsetMs).toBe(9_000_000);
  });

  it('comes back by itself after a lost connection, keeping the old list meanwhile, marked as not live', () => {
    const feed = open();
    last().open();
    list([room('AAAA')]);
    let changes = 0;
    feed.onChange(() => (changes += 1));
    last().drop();
    expect(feed.live).toBe(false);
    expect(feed.rooms).toHaveLength(1);
    expect(changes).toBe(1);
    vi.advanceTimersByTime(499);
    expect(pool.sockets).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(pool.sockets).toHaveLength(2);
    last().drop(); // still down: the next wait is longer
    vi.advanceTimersByTime(999);
    expect(pool.sockets).toHaveLength(2);
    vi.advanceTimersByTime(1);
    last().open();
    expect(last().sent).toEqual([{ t: 'rooms' }]);
    list([]);
    expect(feed.live).toBe(true);
    expect(feed.rooms).toEqual([]);
  });

  it('starts afresh at once when the computer wakes up, ignoring the old socket', () => {
    const feed = open();
    last().open();
    list([room('AAAA')]);
    const old = last();
    wake();
    expect(old.closedByClient).toBe(true);
    expect(pool.sockets).toHaveLength(2);
    old.receive({ t: 'roomList', rooms: [], now: 1 });
    expect(feed.rooms).toHaveLength(1);
    last().open();
    list([room('AAAA'), room('BBBB')]);
    expect(feed.rooms).toHaveLength(2);
  });

  it('passes on what the server says instead of a list, and ignores anything else', () => {
    const feed = open();
    last().open();
    last().receive({ t: 'error', text: 'Too many connections from your address.' });
    expect(feed.trouble).toBe('Too many connections from your address.');
    last().receive('not json');
    last().receive({ t: 'state' } as never);
    expect(feed.rooms).toBeNull();
    list([]);
    expect(feed.trouble).toBeNull();
  });

  it('close() ends it: the socket is closed, nothing is retried, nobody is told any more', () => {
    const feed = open();
    last().open();
    list([room('AAAA')]);
    let changes = 0;
    feed.onChange(() => (changes += 1));
    feed.close();
    expect(last().closedByClient).toBe(true);
    expect(stopped).toBe(1);
    last().drop(1000);
    vi.advanceTimersByTime(60_000);
    expect(pool.sockets).toHaveLength(1);
    expect(changes).toBe(0);
    wake();
    expect(pool.sockets).toHaveLength(1);
  });
});
