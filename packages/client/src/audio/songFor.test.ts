import { describe, expect, it } from 'vitest';
import { songFor, SONGS } from './songList.js';

describe('the song of a room', () => {
  it('is the same for everyone who is given the room code', () => {
    expect(songFor('QWER')).toBe(songFor('QWER'));
    expect(SONGS).toContain(songFor('QWER'));
  });

  it('differs between rooms, and every song comes up', () => {
    const letters = 'ABCDEFGHJKLM';
    const played = new Set<string>();
    for (const a of letters) for (const b of letters) played.add(songFor(`QW${a}${b}`));
    expect([...played].sort()).toEqual([...SONGS].sort());
  });
});
