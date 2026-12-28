import { describe, expect, it } from 'vitest';
import { botLinesForGame, PIECE, PIECES, setBotLinesSource } from './botLines.js';

describe("the group's own lines", () => {
  it('reads only small pieces of a huge file, and only whole lines of them', async () => {
    const line = 'rude hello | Hi {you}.\n';
    const size = 1_000_000_000 * line.length;
    let asked = 0;
    setBotLinesSource({
      size,
      read: async (from, to) => {
        asked += to - from + 1;
        const bytes = Array.from({ length: to - from + 1 }, (_, i) => line.charCodeAt((from + i) % line.length));
        return new Uint8Array(bytes);
      },
    });
    const got = (await botLinesForGame()).split('\n');
    expect(asked).toBe(PIECE * PIECES);
    expect(new Set(got)).toEqual(new Set(['rude hello | Hi {you}.']));
    setBotLinesSource(null);
    expect(await botLinesForGame()).toBe('');
  });
});
