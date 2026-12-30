import { describe, expect, it } from 'vitest';
import type { MarbleServerMsg } from '@proxytable/shared';
import { MarbleHall } from './marbles.js';

function hallWith(...names: string[]) {
  const hall = new MarbleHall<number>({ setTimeout: () => 1, clearTimeout: () => {} });
  const players = names.map((name) => {
    const got: MarbleServerMsg[] = [];
    const conn = { send: (m: MarbleServerMsg) => void got.push(m) };
    const of = <K extends MarbleServerMsg['t']>(t: K) => got.filter((m): m is Extract<MarbleServerMsg, { t: K }> => m.t === t).at(-1)!;
    return { conn, got, of, say: (m: object) => hall.handle(conn, { t: 'marbles', ...m }), name, playerId: `${name}-00000000` };
  });
  return { hall, players };
}

function table() {
  const { hall, players } = hallWith('ann', 'bo');
  const [ann, bo] = players as [(typeof players)[number], (typeof players)[number]];
  ann.say({ a: 'open', name: 'Ann', key: 'k', playerId: ann.playerId });
  bo.say({ a: 'sit', table: ann.of('marbleTable').id, name: 'Bo', key: 'k', playerId: bo.playerId });
  return { hall, ann, bo };
}

describe('the marble race tables', () => {
  it('starts only when everyone is ready, with one seed for all', () => {
    const { ann, bo } = table();
    expect(bo.of('marbleTable').players.map((p) => p?.marble)).toEqual([1, 2, undefined, undefined]);
    ann.say({ a: 'ready', ready: true });
    expect(ann.of('marbleGo')).toBeUndefined();
    bo.say({ a: 'ready', ready: true });
    expect(ann.of('marbleGo')).toEqual(bo.of('marbleGo'));
    expect(ann.of('marbleGo').players).toHaveLength(2);
    expect(ann.of('marbleTable').players.some((p) => p?.ready)).toBe(false);
  });
  it('takes back every ready when the race changes, and one when a pick does', () => {
    const { ann, bo } = table();
    ann.say({ a: 'ready', ready: true });
    bo.say({ a: 'set', marbles: 100, length: 'long' });
    expect(ann.of('marbleTable')).toMatchObject({ marbles: 100, length: 'long' });
    expect(ann.of('marbleTable').players[0]!.ready).toBe(false);
    ann.say({ a: 'ready', ready: true });
    bo.say({ a: 'pick', marble: 7, bet: 50 });
    expect(bo.of('marbleTable').players[0]!.ready).toBe(true);
    bo.say({ a: 'pick', marble: 1, bet: 50 });
    expect(bo.of('marbleError').text).toBe('Someone else has that marble.');
  });
  it('does not start alone, or while someone is disconnected', () => {
    const { hall, ann, bo } = table();
    hall.close(bo.conn);
    ann.say({ a: 'ready', ready: true });
    expect(ann.of('marbleGo')).toBeUndefined();
  });
  it('takes back the ready when a newcomer adds a marble', () => {
    const { hall, players } = hallWith('ann', 'bo', 'cy');
    const [ann, bo, cy] = players as [(typeof players)[number], (typeof players)[number], (typeof players)[number]];
    ann.say({ a: 'open', name: 'Ann', key: 'k', playerId: ann.playerId });
    bo.say({ a: 'sit', table: ann.of('marbleTable').id, name: 'Bo', key: 'k', playerId: bo.playerId });
    ann.say({ a: 'set', marbles: 2, length: 'short' });
    ann.say({ a: 'ready', ready: true });
    cy.say({ a: 'sit', table: ann.of('marbleTable').id, name: 'Cy', key: 'k', playerId: cy.playerId });
    expect(ann.of('marbleTable')).toMatchObject({ marbles: 3 });
    expect(ann.of('marbleTable').players[0]!.ready).toBe(false);
    expect(hall).toBeDefined();
  });
  it('never races a bet the new number of marbles does not allow', () => {
    const { ann, bo } = table();
    ann.say({ a: 'pick', marble: 1, bet: 10_000_000 });
    bo.say({ a: 'set', marbles: 1_000_000_000, length: 'short' });
    expect(ann.of('marbleTable').players[0]!.bet).toBeLessThan(10_000_000);
  });
  it('starts when the only one not ready gets up', () => {
    const { hall, players } = hallWith('ann', 'bo', 'cy');
    const [ann, bo, cy] = players as [(typeof players)[number], (typeof players)[number], (typeof players)[number]];
    ann.say({ a: 'open', name: 'Ann', key: 'k', playerId: ann.playerId });
    for (const p of [bo, cy]) p.say({ a: 'sit', table: ann.of('marbleTable').id, name: p.name, key: 'k', playerId: p.playerId });
    ann.say({ a: 'ready', ready: true });
    bo.say({ a: 'ready', ready: true });
    hall.close(cy.conn, true);
    expect(ann.of('marbleGo').players).toHaveLength(2);
  });
});
