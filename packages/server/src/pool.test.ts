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
    ann.say({ a: 'open', name: 'Ann', playerId: ann.playerId });
    const table = (ann.last() as { id: string }).id;
    expect(bo.last()).toMatchObject({ t: 'poolTables', tables: [{ id: table, names: ['Ann', ''] }] });
    ann.say({ a: 'shot', vx: 100, vy: 0 });
    expect(ann.last()).toMatchObject({ t: 'poolError' }); // nobody to play yet
    bo.say({ a: 'sit', table, name: 'Bo', playerId: bo.playerId });
    bo.say({ a: 'shot', vx: 100, vy: 0 });
    expect(bo.last()).toMatchObject({ text: 'It is not your shot.' });
    ann.say({ a: 'shot', vx: 300, vy: 1 });
    expect(bo.last()).toMatchObject({ t: 'poolTable', seat: 1, state: { shots: 1 }, shot: { vx: 300 } });

    hall.close(ann.conn);
    expect(bo.last()).toMatchObject({ here: [false, true] });
    const back = player('ann');
    back.say({ a: 'sit', table, name: 'Ann', playerId: ann.playerId });
    expect(back.last()).toMatchObject({ seat: 0, state: { shots: 1 } });

    hall.close(back.conn);
    hall.close(bo.conn);
    expect(due()?.ms).toBe(POOL_TABLE_TTL_MS);
    due()!.run();
    const late = player('cy');
    late.say({ a: 'sit', table, name: 'Cy', playerId: late.playerId });
    expect(late.last()).toMatchObject({ text: 'That table is gone.' });
  });
  it('turns away what is not a pool message, and a third player', () => {
    const { player } = setup();
    const [a, b, c] = [player('a1'), player('b1'), player('c1')];
    expect(a.say({ a: 'dance' })).toBe(false);
    expect(a.say({ a: 'open', name: '', playerId: 'x' })).toBe(false);
    a.say({ a: 'open', name: 'A', playerId: a.playerId });
    const table = (a.last() as { id: string }).id;
    b.say({ a: 'sit', table, name: 'B', playerId: b.playerId });
    c.say({ a: 'sit', table, name: 'C', playerId: c.playerId });
    expect(c.last()).toMatchObject({ text: 'That table is full.' });
  });
});
