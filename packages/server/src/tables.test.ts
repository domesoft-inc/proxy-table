import { describe, expect, it } from 'vitest';
import type { TableState } from '@proxytable/shared/tables';
import { ManualClock } from './clock.js';
import { TABLE_KEPT_MS, TableHall } from './tables.js';

function hallWith() {
  const clock = new ManualClock();
  let seed = 5;
  const hall = new TableHall(clock, () => (seed = (seed * 16807) % 2147483647) / 2147483647, clock.now);
  const sit = (name: string, game: string, chips?: number) => {
    const got: any[] = [];
    const conn = { send: (m: object) => void got.push(structuredClone(m)) };
    const say = (m: object): boolean => hall.handle(conn, { t: 'table', ...m });
    expect(say({ a: 'sit', station: 4, game, name, playerId: `${name}-00000000`, chips })).toBe(true);
    return { conn, got, say, at: (): TableState => got.filter((m) => m.t === 'tableState').at(-1), error: () => got.at(-1).text as string };
  };
  return { clock, hall, sit };
}

describe('an open table', () => {
  it('is friends first: whoever walks up sits down, and it waits for a second player', () => {
    const { sit } = hallWith();
    const ann = sit('Ann', 'checkers');
    expect(ann.at()).toMatchObject({ seat: 0, phase: 'lobby', bots: 0 });
    ann.say({ a: 'start' });
    expect(ann.error()).toContain('It takes 2');
    const bo = sit('Bo', 'checkers');
    bo.say({ a: 'start' });
    expect(ann.at()).toMatchObject({ seat: 0, phase: 'playing', turn: [0] });
    expect(bo.at()).toMatchObject({ seat: 1, chairs: [{ name: 'Ann', is: 'player' }, { name: 'Bo', is: 'player' }] });
    // A third watches, and gets the chair of the one who leaves.
    const cy = sit('Cy', 'checkers');
    expect(cy.at().seat).toBeNull();
    cy.say({ a: 'move', move: [40, 33] });
    expect(cy.error()).toContain('Every chair is taken');
    bo.say({ a: 'leave' });
    expect(cy.at().seat).toBe(1);
  });

  it('holds the chair of who left open for anyone, or the computer if asked', () => {
    const { clock, hall, sit } = hallWith();
    const ann = sit('Ann', 'connect4');
    const bo = sit('Bo', 'connect4');
    ann.say({ a: 'start' });
    hall.close(bo.conn);
    const turn = ann.at().turn[0]!;
    if (turn === 0) ann.say({ a: 'move', move: 3 });
    expect(ann.at().chairs[1]).toEqual({ name: 'Bo', is: 'open' });
    clock.advance(60_000);
    expect(ann.at().turn).toEqual([1]);
    ann.say({ a: 'fill' });
    clock.advance(5000);
    expect(ann.at().turn).toEqual([0]);
    const dee = sit('Dee', 'connect4');
    expect(dee.at()).toMatchObject({ seat: 1, phase: 'playing' });
  });

  it('keeps the table and the chair for a player who comes back on a new line', () => {
    const { clock, hall, sit } = hallWith();
    const ann = sit('Ann', 'connect4');
    ann.say({ a: 'set', bots: 1 });
    ann.say({ a: 'start' });
    const again = sit('Ann', 'connect4');
    expect(again.at()).toMatchObject({ seat: 0, phase: 'playing' });
    hall.close(ann.conn);
    clock.advance(TABLE_KEPT_MS + 1000);
    // Still the same table for whoever walks up.
    expect(sit('Bo', 'connect4').at()).toMatchObject({ seat: 1, phase: 'playing' });
  });

  it('gives a free chair at a game for chips to who waits, with what they brought', () => {
    const { sit } = hallWith();
    const six = ['Ann', 'Bo', 'Cy', 'Dee', 'Eve', 'Flo'].map((name) => sit(name, 'holdem', 500));
    const gus = sit('Gus', 'holdem', 700);
    expect(gus.at().seat).toBeNull();
    six[2]!.say({ a: 'leave' });
    expect(gus.at().seat).toBe(2);
    expect((gus.at().view as any).p[2].chips).toBe(700);
  });

  it('plays against computers when a player adds them', () => {
    const { clock, sit } = hallWith();
    const ann = sit('Ann', 'uno');
    ann.say({ a: 'set', bots: 3, options: { stack: 1 } });
    ann.say({ a: 'start' });
    expect(ann.at().chairs.map((c) => c?.is)).toEqual(['player', 'bot', 'bot', 'bot']);
    const first = JSON.stringify(ann.at().view);
    clock.advance(20_000);
    expect(ann.at().turn.length === 0 || ann.at().turn[0] === 0 || JSON.stringify(ann.at().view) !== first).toBe(true);
  });

  it('never tells anyone what is in another hand', () => {
    const { sit } = hallWith();
    const ann = sit('Ann', 'dominoes');
    const bo = sit('Bo', 'dominoes');
    ann.say({ a: 'start' });
    const [a, b] = [ann.at().view as any, bo.at().view as any];
    expect(a.hand).toHaveLength(7);
    expect(a.hand).not.toEqual(b.hand);
    expect(ann.at().pub).toMatchObject({ hand: [], counts: [7, 7], left: null });
    expect(JSON.stringify(ann.at())).not.toContain('"hands"');
  });

  it('moves for who keeps the others waiting, and keeps a game for those who come back', () => {
    const { clock, hall, sit } = hallWith();
    const ann = sit('Ann', 'othello');
    const bo = sit('Bo', 'othello');
    ann.say({ a: 'start' });
    const slow = ann.at().turn[0]!;
    expect(ann.at().left).toBeGreaterThan(0);
    clock.advance(ann.at().left! * 1000 + 1);
    expect(ann.at().turn).toEqual([1 - slow]);
    hall.close(ann.conn);
    hall.close(bo.conn);
    clock.advance(TABLE_KEPT_MS - 1000);
    expect(sit('Bo', 'othello').at()).toMatchObject({ seat: 1, phase: 'playing' });
  });

  it('starts anew at once when a game is over, and by everyone’s wish before', () => {
    const { sit } = hallWith();
    const ann = sit('Ann', 'chess');
    const bo = sit('Bo', 'chess');
    ann.say({ a: 'start' });
    ann.say({ a: 'new' });
    expect(bo.at()).toMatchObject({ phase: 'playing', again: [1, 2] });
    bo.say({ a: 'new' });
    expect(bo.at().phase).toBe('lobby');
    bo.say({ a: 'start' });
    ann.say({ a: 'move', move: { do: 'resign' } });
    expect(bo.at()).toMatchObject({ phase: 'over', winners: [1] });
    bo.say({ a: 'new' });
    expect(ann.at().phase).toBe('lobby');
  });

  it('deals poker as soon as two have chips, and folds for who is gone', () => {
    const { clock, hall, sit } = hallWith();
    const ann = sit('Ann', 'holdem', 500);
    clock.advance(10_000);
    expect(ann.at().view).toMatchObject({ phase: 'wait' });
    const bo = sit('Bo', 'holdem', 300);
    clock.advance(1500);
    const mine = (ann.at().view as any).p[0].cards;
    expect(mine.every((c: unknown) => typeof c === 'number')).toBe(true);
    expect((bo.at().view as any).p[0].cards).toEqual([null, null]);
    hall.close(bo.conn);
    expect((ann.at().view as any).p[0].chips).toBeGreaterThan(500);
  });

  it('runs a game of reflexes by its own clock, whatever the players do meanwhile', () => {
    const { clock, sit } = hallWith();
    const ann = sit('Ann', 'hippos');
    ann.say({ a: 'set', bots: 1 });
    ann.say({ a: 'start' });
    for (let i = 0; i < 200; i++) {
      ann.say({ a: 'move', move: { do: 'chomp' } });
      clock.advance(50);
    }
    expect((ann.at().view as any).ate.reduce((a: number, b: number) => a + b)).toBeGreaterThan(0);
    clock.advance(200_000);
    expect(ann.at().phase).toBe('over');
  });

  it('turns away what is no message of its own', () => {
    const { hall, sit } = hallWith();
    const conn = { send: () => {} };
    expect(hall.handle(conn, { a: 'sit', station: 1, game: 'toString', name: 'X', playerId: 'x-00000000' })).toBe(false);
    expect(hall.handle(conn, { a: 'sit', station: 1, game: 'holdem', name: 'X', playerId: 'x-00000000' })).toBe(false);
    const ann = sit('Ann', 'go');
    expect(ann.say({ a: 'set', options: { size: 99 } })).toBe(false);
    expect(ann.say({ a: 'set', bots: 7 })).toBe(false);
    expect(ann.say({ a: 'zz' })).toBe(false);
  });
});
