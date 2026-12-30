import { describe, expect, it } from 'vitest';
import { HISTORY_KEPT, freshProfile, noStats, normalizeProfile, type MatchRecord } from './index.js';

const record = (id: string): MatchRecord => ({
  id, at: 1000, seconds: 90, outcome: 'win', players: 2, place: 1, deck: 'Test Deck',
  table: [
    { name: 'Ann', deck: 'Invented Leader', life: 12, won: true, you: true },
    { name: 'Bo', deck: '', life: -3, won: false, you: false },
  ],
  score: 7, xp: 120, rolls: 100, stats: { ...noStats(), damage: 4, played: { 'Invented Card': 2 } },
});

const load = (matches: unknown): MatchRecord[] => normalizeProfile({ ...freshProfile(), matches }).matches;

describe('the saved match history', () => {
  it('is empty in a new profile and in one saved before there was a history', () => {
    expect(freshProfile().matches).toEqual([]);
    const { matches: _gone, ...old } = freshProfile();
    expect(normalizeProfile(old).matches).toEqual([]);
    expect(load('nonsense')).toEqual([]);
  });

  it('comes back as it was saved', () => {
    expect(load(JSON.parse(JSON.stringify([record('a'), record('b')])))).toEqual([record('a'), record('b')]);
  });

  it('keeps the id of the deck a game was played with, when there is one', () => {
    expect(load([{ ...record('a'), deckId: 'deck-1' }, { ...record('b'), deckId: 7 }]).map((m) => m.deckId)).toEqual(['deck-1', undefined]);
  });

  it('drops what is not a match and mends hand-broken fields', () => {
    const broken = { id: 'c', outcome: 'sideways', table: [null, { name: 5 }, { name: 'Cy', life: 'x' }], stats: { damage: 'lots', mana: 3, played: { ok: 1, bad: 'x' } }, xp: -4 };
    expect(load([null, 7, {}, broken])).toEqual([
      {
        id: 'c', at: 0, seconds: 0, outcome: 'loss', players: 2, place: 2, deck: '',
        table: [{ name: 'Cy', deck: '', life: 0, won: false, you: false }],
        score: 0, xp: 0, rolls: 0, stats: { ...noStats(), played: { ok: 1 } },
      },
    ]);
  });

  it('keeps only the newest', () => {
    const kept = load(Array.from({ length: HISTORY_KEPT + 5 }, (_, i) => record(`g${i}`)));
    expect(HISTORY_KEPT).toBe(100);
    expect(kept).toHaveLength(100);
    expect(kept[0]!.id).toBe('g5');
    expect(kept[99]!.id).toBe('g104');
  });
});
