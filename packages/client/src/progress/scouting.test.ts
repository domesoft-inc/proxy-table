import { describe, expect, it, vi } from 'vitest';
import type { ClientMsg, MatchRecord, Scout } from '@proxytable/shared';
import { emitServerMessage } from '../net/serverBus.js';
import { isDriveGame, playedGames, scoutMyDeck, type DriveGame } from './scouting.js';

const match = (id: string, at: number, extra: Partial<MatchRecord> = {}): MatchRecord =>
  ({ id, at, seconds: 600, deck: 'Elves', players: 2, outcome: 'win', stats: { turns: 9 }, table: [{ name: 'Ann', you: true, life: 12 }], ...extra }) as MatchRecord;

describe('the deck told to the bookie', () => {
  it('is told again when another of the same name and size takes its place', async () => {
    const told: Scout[] = [];
    const send = (m: ClientMsg): boolean => (m.t === 'bookie' && m.op === 'scout' && told.push(m.scout), true);
    const index = { findCard: (ref: { name: string }) => ({ typeLine: ref.name === 'Hill' ? 'Basic Land' : 'Creature', text: '', cmc: 0, manaCost: '', colors: [] }) } as never;
    const deck = (name: string) => ({ name: 'Mine', cards: [{ name, set: 'AAA', num: '1' }], commanders: [] });
    emitServerMessage({ t: 'seat', seatKey: 'zz', seat: 0, room: 'ZZZA' }, send);
    emitServerMessage({ t: 'room', betting: { on: true } } as never, send);
    scoutMyDeck(index, deck('Hill'));
    await vi.waitFor(() => expect(told).toHaveLength(1));
    scoutMyDeck(index, deck('Hill'));
    scoutMyDeck(index, deck('Elf'));
    expect(told.map((s) => [s.deck!.lands, s.deck!.creatures])).toEqual([[1, 0], [0, 1]]);
    scoutMyDeck(index, null);
  });
});

describe('earlier games', () => {
  it('come oldest first, and a game both Drive and this computer know counts once', () => {
    const drive: DriveGame[] = [{ id: 'b', at: 2, won: false, players: 2, deck: 'Elves', advanced: { values: { finalLife: 3 } } as never }];
    const games = playedGames({ name: 'Elves' }, drive, [match('c', 3), match('b', 2)]);
    expect(games.map((g) => [g.won, g.life])).toEqual([[false, 3], [true, 12]]);
    expect(games[1]).toMatchObject({ sameDeck: true, rounds: 5, seconds: 600 });
  });
  it('tell this deck from another of the same name by its id', () => {
    const [game] = playedGames({ name: 'Elves', id: 'new' }, [], [match('a', 1, { deckId: 'old' })]);
    expect(game!.sameDeck).toBe(false);
  });
  it('leave out what Drive holds that is no game', () => {
    expect([null, 'x', { id: 'a' }, { id: 'a', at: 1, advanced: 5 }].some(isDriveGame)).toBe(false);
  });
});
