import { describe, expect, it } from 'vitest';
import type { PoolServerMsg } from '@proxytable/shared';
import { POOL_TABLE_TTL_MS, PoolHall } from './pool.js';

function setup() {
  let due: { run: () => void; ms: number } | undefined;
  const hall = new PoolHall<number>({ setTimeout: (run, ms) => ((due = { run, ms }), 1), clearTimeout: () => (due = undefined) }, () => 0.5);
  const player = (name: string) => {
    const got: PoolServerMsg[] = [];
    const conn = { send: (m: PoolServerMsg) => got.push(m) };
    return { conn, got, last: () => got.at(-1)!, say: (m: object) => hall.handle(conn, { t: 'pool', ...m }), name, playerId: `${name}-00000000` };
  };
  return { hall, player, due: () => due };
}

describe('the pool hall', () => {
  it('seats two players, takes shots in turn and keeps a dropped seat for the same player', () => {
    const { hall, player, due } = setup();
    const ann = player('ann');
    const bo = player('bo');
    bo.say({ a: 'list' });
    ann.say({ a: 'open', name: 'Ann', key: 'k', playerId: ann.playerId });
    const table = (ann.last() as { id: string }).id;
    expect(bo.last()).toMatchObject({ t: 'poolTables', tables: [{ id: table, names: ['Ann', '', '', ''] }] });
    ann.say({ a: 'shot', vx: 100, vy: 0 });
    expect(ann.last()).toMatchObject({ t: 'poolError' }); // nobody to play yet
    bo.say({ a: 'sit', table, name: 'Bo', key: 'k', playerId: bo.playerId });
    bo.say({ a: 'shot', vx: 100, vy: 0 });
    expect(bo.last()).toMatchObject({ text: 'It is not your shot.' });
    ann.say({ a: 'shot', vx: 300, vy: 1 });
    expect(bo.last()).toMatchObject({ t: 'poolTable', seat: 1, state: { shots: 1 }, shot: { vx: 300 } });

    hall.close(ann.conn);
    expect(bo.last()).toMatchObject({ here: [false, true, false, false] });
    const back = player('ann');
    back.say({ a: 'sit', table, name: 'Ann', key: 'k', playerId: ann.playerId });
    expect(back.last()).toMatchObject({ seat: 0, state: { shots: 1 } });

    hall.close(back.conn);
    hall.close(bo.conn);
    expect(due()?.ms).toBe(POOL_TABLE_TTL_MS);
    due()!.run();
    const late = player('cy');
    late.say({ a: 'sit', table, name: 'Cy', key: 'k', playerId: late.playerId });
    expect(late.last()).toMatchObject({ text: 'That table is gone.' });
  });
  it('shows the others how the one whose shot it is aims, and nobody else', () => {
    const { player } = setup();
    const ann = player('ann');
    const bo = player('bo');
    ann.say({ a: 'open', name: 'Ann', key: 'k', playerId: ann.playerId });
    bo.say({ a: 'sit', table: (ann.last() as { id: string }).id, name: 'Bo', key: 'k', playerId: bo.playerId });
    const before = ann.got.length;
    expect(ann.say({ a: 'aim', aim: { x: 50, y: 50, dx: 0, dy: 4, pull: 3 } })).toBe(true);
    expect(bo.last()).toEqual({ t: 'poolAim', seat: 0, aim: { x: 50, y: 50, dx: 0, dy: 1, pull: 1 } });
    expect(ann.say({ a: 'aim', aim: { x: 'left' } })).toBe(true);
    expect(bo.last()).toEqual({ t: 'poolAim', seat: 0, aim: null });
    // Out of turn it goes nowhere, and is held against nobody.
    expect(bo.say({ a: 'aim', aim: { x: 1, y: 1, dx: 1, dy: 0, pull: 0 } })).toBe(true);
    expect(ann.got).toHaveLength(before);
  });

  it('seats four, two a side, partners shooting in turn, and frees the seat of one who gets up', () => {
    const { player } = setup();
    const four = ['a1', 'b1', 'c1', 'd1', 'e1'].map(player);
    const [a, b, c, d, e] = four as [(typeof four)[0], (typeof four)[0], (typeof four)[0], (typeof four)[0], (typeof four)[0]];
    a.say({ a: 'open', name: 'A', key: 'k', playerId: a.playerId });
    const table = (a.last() as { id: string }).id;
    for (const p of [b, c, d]) p.say({ a: 'sit', table, name: p.name, key: 'k', playerId: p.playerId });
    e.say({ a: 'sit', table, name: 'E', key: 'k', playerId: e.playerId });
    expect(e.last()).toMatchObject({ text: 'That table is full.' });
    // Every shot misses everything or not as it may; the one named as shooter is let through.
    const seen: number[] = [];
    for (let i = 0; i < 4; i++) {
      const { shooter } = d.last() as { shooter: number };
      seen.push(shooter);
      four[shooter]!.say({ a: 'shot', vx: 0, vy: 30, ...(i ? { x: 40, y: 20 + i * 10 } : {}) });
    }
    // A foul each time, so the sides alternate and so do the partners.
    expect(seen).toEqual([0, 1, 2, 3]);
    c.say({ a: 'leave' });
    e.say({ a: 'sit', table, name: 'E', key: 'k', playerId: e.playerId });
    expect(e.last()).toMatchObject({ seat: 2, names: ['A', 'b1', 'E', 'd1'] });
  });
  it('turns away what is not a pool message', () => {
    const { player } = setup();
    const a = player('a1');
    expect(a.say({ a: 'dance' })).toBe(false);
    expect(a.say({ a: 'open', name: '', key: 'k', playerId: 'x' })).toBe(false);
  });
});

it('passes the turn to the partner who did not shoot last, after one was away', () => {
  const { hall, player } = setup();
  const [a, b, c, d] = ['a1', 'b1', 'c1', 'd1'].map(player);
  a!.say({ a: 'open', name: 'A', key: 'k', playerId: a!.playerId });
  const table = (a!.last() as { id: string }).id;
  for (const p of [b!, c!, d!]) p.say({ a: 'sit', table, name: p.name, key: 'k', playerId: p.playerId });
  const shooter = () => (d!.last() as { shooter: number }).shooter;
  const miss = (by: NonNullable<typeof a>, i: number) => by.say({ a: 'shot', vx: 0, vy: 30, ...(i ? { x: 40, y: 20 + i * 10 } : {}) });
  miss(a!, 0);
  miss(b!, 1);
  hall.close(c!.conn);
  expect(shooter()).toBe(0);
  miss(a!, 2);
  c!.say({ a: 'sit', table, name: 'c1', key: 'k', playerId: c!.playerId });
  miss(d!, 3);
  expect(shooter()).toBe(2);
});
