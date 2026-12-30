import { describe, expect, it } from 'vitest';
import { randomFleet, shipCells, type DuelServerMsg } from '@proxytable/shared';
import { DuelHall } from './duels.js';

function table(game: 'battleship' | 'airhockey') {
  const due: (() => void)[] = [];
  let time = 0;
  const hall = new DuelHall<number>({ setTimeout: (run) => due.push(run), clearTimeout: (id) => void (id && (due[id - 1] = () => {})) }, () => time);
  let seed = 3;
  const fleet = () => randomFleet(() => (seed = (seed * 16807) % 2147483647) / 2147483647);
  let id = '';
  const players = ['ann', 'bo'].map((name) => {
    const got: DuelServerMsg[] = [];
    const conn = { send: (m: DuelServerMsg) => void got.push(m) };
    const at = () => got.filter((m): m is Extract<DuelServerMsg, { t: 'duelTable' }> => m.t === 'duelTable').at(-1)!;
    const say = (m: object) => hall.handle(conn, { t: 'duel', ...m });
    say(id ? { a: 'sit', table: id, name, key: 'k', playerId: `${name}-00000000` } : { a: 'open', game, name, key: 'k', playerId: `${name}-00000000` });
    id ||= at().id;
    return { conn, got, at, say, fleet: fleet() };
  });
  /** Lets the next tick of the clock happen. */
  const run = () => {
    time += 33;
    const next = due.at(-1)!;
    next();
  };
  return { hall, ann: players[0]!, bo: players[1]!, run };
}

describe('the battleship table', () => {
  it('starts when both agree to the wager, keeps the ships hidden, and ends when a fleet is gone', () => {
    const { ann, bo } = table('battleship');
    bo.say({ a: 'wager', amount: 5 });
    expect(bo.got.at(-1)).toMatchObject({ t: 'duelError' });
    ann.say({ a: 'wager', amount: 75 });
    bo.say({ a: 'ready', ready: true, wager: 0, fleet: bo.fleet });
    expect(bo.got.at(-1)).toMatchObject({ t: 'duelError' });
    ann.say({ a: 'ready', ready: true, wager: 75, fleet: ann.fleet });
    bo.say({ a: 'ready', ready: true, wager: 75, fleet: bo.fleet });
    expect(ann.at()).toMatchObject({ phase: 'playing', match: 1, wager: 75, sea: { turn: 0, theirs: [] } });
    expect(JSON.stringify(ann.at())).not.toContain(JSON.stringify(bo.fleet[0]));
    const targets = bo.fleet.flatMap(shipCells);
    const misses = Array.from({ length: 100 }, (_, i) => i).filter((c) => !ann.fleet.flatMap(shipCells).includes(c));
    for (const [i, cell] of targets.entries()) {
      ann.say({ a: 'shot', cell });
      if (i < targets.length - 1) bo.say({ a: 'shot', cell: misses[i] });
    }
    expect(bo.at()).toMatchObject({ phase: 'over', winner: 0 });
    expect(ann.at().sea!.theirs).toHaveLength(5);
  });

  it('gives the game to whoever stays when the other gets up', () => {
    const { ann, bo } = table('battleship');
    ann.say({ a: 'ready', ready: true, wager: 0, fleet: ann.fleet });
    bo.say({ a: 'ready', ready: true, wager: 0, fleet: bo.fleet });
    bo.say({ a: 'leave' });
    expect(ann.at()).toMatchObject({ phase: 'over', winner: 0 });
  });
});

describe('the air hockey table', () => {
  it('runs on the server and follows each mallet', () => {
    const { ann, bo, run } = table('airhockey');
    ann.say({ a: 'ready', ready: true, wager: 0 });
    bo.say({ a: 'ready', ready: true, wager: 0 });
    ann.say({ a: 'paddle', x: 40, y: 0 });
    for (let i = 0; i < 30; i++) run();
    const rink = ann.got.filter((m) => m.t === 'duelRink').at(-1) as Extract<DuelServerMsg, { t: 'duelRink' }>;
    // Its own half only, however far the pointer goes.
    expect(rink.rink.mallets[0]).toMatchObject({ x: 40, y: 380 });
  });
});

it('keeps a rematch fleet from the other player until the game begins', () => {
  const { ann, bo } = table('battleship');
  ann.say({ a: 'ready', ready: true, wager: 0, fleet: ann.fleet });
  bo.say({ a: 'ready', ready: true, wager: 0, fleet: bo.fleet });
  bo.say({ a: 'leave' });
  bo.say({ a: 'sit', table: ann.at().id, name: 'bo', key: 'k', playerId: 'bo-00000000' });
  const again = table('battleship');
  again.ann.say({ a: 'ready', ready: true, wager: 0, fleet: again.ann.fleet });
  again.bo.say({ a: 'ready', ready: true, wager: 0, fleet: again.bo.fleet });
  const cells = again.bo.fleet.flatMap(shipCells);
  const misses = Array.from({ length: 100 }, (_, i) => i).filter((c) => !again.ann.fleet.flatMap(shipCells).includes(c));
  for (const [i, cell] of cells.entries()) {
    again.ann.say({ a: 'shot', cell });
    if (i < cells.length - 1) again.bo.say({ a: 'shot', cell: misses[i] });
  }
  const shown = again.bo.at().sea!.theirs;
  again.ann.say({ a: 'ready', ready: true, wager: 0, fleet: again.bo.fleet });
  expect(again.bo.at().phase).toBe('over');
  expect(again.bo.at().sea!.theirs).toEqual(shown);
});

it('tells a player who comes back to a table set up again how their last game ended', () => {
  const { hall, ann, bo } = table('battleship');
  ann.say({ a: 'ready', ready: true, wager: 0, fleet: ann.fleet });
  bo.say({ a: 'ready', ready: true, wager: 0, fleet: bo.fleet });
  const id = ann.at().id;
  hall.close(ann.conn);
  bo.say({ a: 'leave' });
  const join = (name: string) => {
    const got: DuelServerMsg[] = [];
    hall.handle({ send: (m: DuelServerMsg) => void got.push(m) }, { t: 'duel', a: 'sit', table: id, name, key: 'k', playerId: `${name}-00000000` });
    return got.find((m) => m.t === 'duelTable');
  };
  join('cy');
  expect(join('ann')).toMatchObject({ phase: 'setup', last: { match: 1, won: false } });
});
