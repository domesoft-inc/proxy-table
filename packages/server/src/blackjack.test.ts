import { describe, expect, it } from 'vitest';
import { BLACKJACK_BET_SECONDS } from '@proxytable/shared';
import type { BlackjackServerMsg } from '@proxytable/shared';
import { BlackjackHall } from './blackjack.js';

function table(...names: string[]) {
  const due: (() => void)[] = [];
  let stopped = 0;
  const delays: number[] = [];
  const hall = new BlackjackHall<number>({ setTimeout: (run, ms) => (delays.push(ms), due.push(run)), clearTimeout: (id) => { if (id) { due[id - 1] = () => {}; stopped++; } } });
  let id = '';
  const players = names.map((name) => {
    const got: BlackjackServerMsg[] = [];
    const conn = { send: (m: BlackjackServerMsg) => void got.push(m) };
    const at = () => got.filter((m): m is Extract<BlackjackServerMsg, { t: 'blackjackTable' }> => m.t === 'blackjackTable').at(-1)!;
    const say = (m: object) => hall.handle(conn, { t: 'blackjack', ...m });
    say(id ? { a: 'sit', table: id, name, key: 'k', playerId: `${name}-00000000` } : { a: 'open', name, key: 'k', playerId: `${name}-00000000` });
    id ||= at().id;
    return { conn, got, at, say };
  });
  /** Runs out whatever deadline is waiting. */
  const timeUp = () => due.splice(0).forEach((run) => run());
  return { hall, players, timeUp, cleared: () => stopped, delays };
}

/** A hall whose deck is dealt in the same order every time. */
const seeded = () => {
  let seed = 7;
  return () => (seed = (seed * 16807) % 2147483647) / 2147483647;
};

describe('the blackjack tables', () => {
  it('deals once everyone has bet, hides the dealer’s second card, and takes turns', () => {
    const { players } = table('ann', 'bo', 'cy', 'di');
    const [ann, bo] = players;
    for (const [i, p] of players.entries()) {
      expect(ann!.at().phase).toBe('betting');
      p.say({ a: 'bet', amount: 100 + i });
    }
    const dealt = ann!.at();
    expect(dealt.players.map((p) => p!.cards.length)).toEqual([2, 2, 2, 2]);
    if (dealt.phase === 'playing') {
      expect(dealt.dealer).toHaveLength(1);
      const later = players[(dealt.turn! + 1) % 4]!;
      later.say({ a: 'move', move: 'hit' });
      expect(later.got.at(-1)).toEqual({ t: 'blackjackError', text: 'It is not your turn.' });
    }
    for (let guard = 0; bo!.at().phase === 'playing' && guard < 8; guard++) players[bo!.at().turn!]!.say({ a: 'move', move: 'stand' });
    const done = bo!.at();
    expect(done.phase).toBe('done');
    expect(done.dealer.length).toBeGreaterThanOrEqual(2);
    expect(done.players.every((p) => p!.outcome)).toBe(true);
  });

  it('deals without whoever does not bet in time, and stands for whoever does not move', () => {
    const { players, timeUp } = table('ann', 'bo');
    const [ann, bo] = players;
    ann!.say({ a: 'bet', amount: 5 });
    timeUp();
    expect(ann!.at().players[1]!.cards).toEqual([]);
    timeUp();
    expect(bo!.at().phase).toBe('done');
    bo!.say({ a: 'bet', amount: 9 });
    expect(bo!.at()).toMatchObject({ phase: 'betting', round: 2 });
  });

  it('plays the same hands from the same deck, and a double takes one card at twice the bet', () => {
    const hall = new BlackjackHall<number>({ setTimeout: () => 1, clearTimeout: () => {} }, seeded());
    const got: BlackjackServerMsg[] = [];
    const conn = { send: (m: BlackjackServerMsg) => void got.push(m) };
    const say = (m: object) => hall.handle(conn, { t: 'blackjack', ...m });
    say({ a: 'open', name: 'Ann', key: 'k', playerId: 'ann-00000000' });
    const at = () => got.at(-1) as Extract<BlackjackServerMsg, { t: 'blackjackTable' }>;
    for (let i = 0; i < 20; i++) {
      say({ a: 'bet', amount: 10 });
      if (at().phase !== 'playing') continue;
      say({ a: 'move', move: 'double' });
      expect(at().phase).toBe('done');
      expect(at().players[0]).toMatchObject({ bet: 20 });
      expect(at().players[0]!.cards).toHaveLength(3);
      return;
    }
    throw new Error('never got a hand to double');
  });
});

it('gives the next bettor a whole countdown when the only one who bet gets up', () => {
  const { players, timeUp, cleared, delays } = table('ann', 'bo', 'cy');
  const [ann, bo] = players;
  ann!.say({ a: 'bet', amount: 5 });
  const before = cleared();
  ann!.say({ a: 'leave' });
  expect(cleared()).toBeGreaterThan(before);
  bo!.say({ a: 'bet', amount: 9 });
  expect(bo!.at().phase).toBe('betting');
  expect(delays).toEqual([BLACKJACK_BET_SECONDS * 1000, BLACKJACK_BET_SECONDS * 1000]);
  // The new countdown runs out: the hand is dealt without the one who never bet.
  timeUp();
  expect(bo!.at().phase).not.toBe('betting');
});

it('lets only the app that took a seat take it again, and tells it how its missed hand went', () => {
  const hall = new BlackjackHall<number>({ setTimeout: () => 1, clearTimeout: () => {} }, seeded());
  const join = (message: object) => {
    const got: BlackjackServerMsg[] = [];
    const conn = { send: (m: BlackjackServerMsg) => void got.push(m) };
    const say = (m: object) => hall.handle(conn, { t: 'blackjack', ...m });
    say(message);
    return { conn, got, say, at: () => got.filter((m) => m.t === 'blackjackTable').at(-1) as Extract<BlackjackServerMsg, { t: 'blackjackTable' }> };
  };
  const ann = join({ a: 'open', name: 'Ann', playerId: 'ann-00000000', key: 'mine' });
  const sit = { a: 'sit', table: ann.at().id, name: 'Bo', key: 'k', playerId: 'bo-00000000' };
  const bo = join({ ...sit, key: 'his' });
  expect(join({ ...sit, key: 'not his' }).got.at(-1)).toEqual({ t: 'blackjackError', text: 'That seat is someone else’s.' });
  ann.say({ a: 'bet', amount: 5 });
  bo.say({ a: 'bet', amount: 5 });
  hall.close(bo.conn);
  for (let guard = 0; ann.at().phase === 'playing' && guard < 4; guard++) ann.say({ a: 'move', move: 'stand' });
  ann.say({ a: 'bet', amount: 5 });
  expect(join({ ...sit, key: 'his' }).at().last).toMatchObject({ round: 1 });
});


it('seats whoever opens the table at the same place in the hall with who is there', () => {
  const hall = new BlackjackHall<number>({ setTimeout: () => 1, clearTimeout: () => {} }, seeded());
  const sit = (name: string, station: number) => {
    const got: BlackjackServerMsg[] = [];
    const conn = { send: (m: BlackjackServerMsg) => void got.push(m) };
    hall.handle(conn, { t: 'blackjack', a: 'open', station, name, key: 'k', playerId: `${name}-00000000` });
    return () => got.filter((m) => m.t === 'blackjackTable').at(-1) as Extract<BlackjackServerMsg, { t: 'blackjackTable' }>;
  };
  const ann = sit('ann', 7);
  const bo = sit('bo', 7);
  const cy = sit('cy', 8);
  expect(bo().id).toBe(ann().id);
  expect(ann().players.map((p) => p?.name)).toEqual(expect.arrayContaining(['ann', 'bo']));
  expect(cy().id).not.toBe(ann().id);
});
