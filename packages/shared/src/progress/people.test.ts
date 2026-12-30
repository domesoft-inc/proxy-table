// Who is who across games: a renamed player stays one person.
import { describe, expect, it } from 'vitest';
import type { ResultPlayer } from '../protocol.js';
import { normalizeMatches, type MatchRecord } from './history.js';
import { identities, isPlayerId } from './people.js';
import { applyAction, freshProfile, normalizeProfile } from './profile.js';

const A = 'aaaaaaaaaaaaaaaa';
const B = 'bbbbbbbbbbbbbbbb';
const player = (name: string, playerId?: string): ResultPlayer => ({ name, deck: '', life: 1, won: false, you: false, ...(playerId ? { playerId } : {}) });
const games = (...players: ResultPlayer[]): MatchRecord[] => normalizeMatches(players.map((p, i) => ({ id: String(i), at: i, table: [p] })));

describe('identities', () => {
  it('is the same person under a new name', () => {
    const who = identities(games(player('Sam', A), player('Sammy', A)));
    expect(who.of(player('Sam', A))).toBe(who.of(player('Sammy', A)));
  });

  it('joins an older game to the one id its name has had, whatever the case', () => {
    const who = identities(games(player('Sam'), player('sam ', A)));
    expect(who.of(player('Sam'))).toBe(who.of(player('x', A)));
  });

  it('does not guess when two people have used a name', () => {
    const who = identities(games(player('Sam'), player('Sam', A), player('Sam', B)));
    expect(new Set([who.of(player('Sam')), who.of(player('Sam', A)), who.of(player('Sam', B))]).size).toBe(3);
  });

  it('follows a merge, also after the old name gets an id', () => {
    const who = identities(games(player('Bobby'), player('Sam'), player('Sam', A)), { 'name:bobby': 'name:sam' });
    expect(who.of(player('Bobby'))).toBe(who.of(player('Sam', A)));
    expect(who.merged(who.of(player('Sam', A)))).toEqual(['name:bobby']);
  });

  it('does not loop on merges that go round', () => {
    const who = identities(games(player('Ann'), player('Bea')), { 'name:ann': 'name:bea', 'name:bea': 'name:ann' });
    expect(who.of(player('Ann'))).toBe(who.of(player('Bea')));
  });
});

describe('what the profile keeps', () => {
  it('keeps an id and merges through a save, and a player id in the history', () => {
    const p = normalizeProfile(JSON.parse(JSON.stringify({ ...freshProfile(), id: A, same: { 'name:bobby': 'name:sam' }, matches: games(player('Sam', B)) })));
    expect(p.id).toBe(A);
    expect(p.same).toEqual({ 'name:bobby': 'name:sam' });
    expect(p.matches[0]!.table[0]!.playerId).toBe(B);
  });

  it('drops an id that is not one', () => {
    expect(normalizeProfile({ level: 1, id: 7 }).id).toBeUndefined();
    expect(isPlayerId('<script>')).toBe(false);
  });

  it('merges and separates', () => {
    const p = freshProfile();
    applyAction(p, { k: 'merge', from: 'name:bobby', into: 'name:sam' }, 0, Math.random);
    expect(p.same).toEqual({ 'name:bobby': 'name:sam' });
    applyAction(p, { k: 'unmerge', from: ['name:bobby'] }, 0, Math.random);
    expect(p.same).toBeUndefined();
  });
});
