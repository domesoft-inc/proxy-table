import { describe, expect, it } from 'vitest';
import { BlackjackHall } from './blackjack.js';
import { DuelHall } from './duels.js';
import { MarbleHall } from './marbles.js';
import { NoughtsHall } from './noughts.js';
import { PoolHall } from './pool.js';

const timers = { setTimeout: () => 1, clearTimeout: () => {} };
const HALLS = [
  ['blackjack', () => new BlackjackHall<number>(timers), {}],
  ['duel', () => new DuelHall<number>(timers), { game: 'battleship' }],
  ['marbles', () => new MarbleHall<number>(timers), {}],
  ['pool', () => new PoolHall<number>(timers), {}],
  ['ttt', () => new NoughtsHall<number>(timers), {}],
] as const;

describe.each(HALLS)('the %s tables', (t, make, extra) => {
  const player = () => {
    const got: { id?: string; tables?: { id: string }[] }[] = [];
    return { got, conn: { send: (m: object) => void got.push(m) } };
  };

  it('do not open or give a seat without a key', () => {
    const hall = make();
    const ann = player();
    const say = (conn: { send(m: object): void }, m: object): boolean => hall.handle(conn, { t, ...extra, ...m });
    for (const key of [undefined, '']) {
      expect(say(ann.conn, { a: 'open', name: 'Ann', playerId: 'ann-00000000', key })).toBe(false);
    }
    expect(ann.got).toEqual([]);
    say(ann.conn, { a: 'open', name: 'Ann', playerId: 'ann-00000000', key: 'mine' });
    const table = ann.got.find((m) => m.id)!.id;
    const bo = player();
    for (const key of [undefined, '']) {
      expect(say(bo.conn, { a: 'sit', table, name: 'Bo', playerId: 'bo-00000000', key })).toBe(false);
    }
    expect(bo.got).toEqual([]);
  });
});
