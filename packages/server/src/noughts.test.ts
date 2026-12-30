import { describe, expect, it } from 'vitest';
import type { NoughtsServerMsg } from '@proxytable/shared';
import { NoughtsHall } from './noughts.js';

function hallWith(...names: string[]) {
  const hall = new NoughtsHall<number>({ setTimeout: () => 1, clearTimeout: () => {} });
  const players = names.map((name) => {
    const got: NoughtsServerMsg[] = [];
    const conn = { send: (m: NoughtsServerMsg) => void got.push(m) };
    return { conn, last: () => got.at(-1)!, say: (m: object) => hall.handle(conn, { t: 'ttt', ...m }), name, playerId: `${name}-00000000` };
  });
  return { hall, players };
}

describe('the tic-tac-toe tables', () => {
  it('seats two, takes turns, plays to a win and swaps who starts', () => {
    const { players: [ann, bo] } = hallWith('ann', 'bo');
    ann!.say({ a: 'open', name: 'Ann', key: 'k', playerId: ann!.playerId });
    ann!.say({ a: 'play', at: 0 });
    expect(ann!.last()).toMatchObject({ t: 'tttError' });
    const table = (bo!.say({ a: 'list' }), bo!.last() as Extract<NoughtsServerMsg, { t: 'tttTables' }>).tables[0]!.id;
    bo!.say({ a: 'sit', table, name: 'Bo', key: 'k', playerId: bo!.playerId });
    bo!.say({ a: 'play', at: 0 });
    expect(bo!.last()).toMatchObject({ t: 'tttError' });
    for (const [who, at] of [[ann, 0], [bo, 3], [ann, 1], [bo, 4], [ann, 2]] as const) who!.say({ a: 'play', at });
    expect(bo!.last()).toMatchObject({ board: ['X', 'X', 'X', 'O', 'O', '', '', '', ''] });
    bo!.say({ a: 'again' });
    expect(bo!.last()).toMatchObject({ mark: 'X', board: Array(9).fill('') });
  });
  it('turns away what is not a message of its own', () => {
    const { players: [ann] } = hallWith('ann');
    expect(ann!.say({ a: 'nonsense' })).toBe(false);
    expect(ann!.say({ a: 'open', name: '', key: 'k', playerId: ann!.playerId })).toBe(false);
  });
});
