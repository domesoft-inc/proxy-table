import { describe, expect, it } from 'vitest';
import { renderTrack, SONGS } from './music.js';

// Only the calm layers: all of every song takes a minute to make.
const OWN = SONGS.filter((s) => !['march', 'storm', 'dunes'].includes(s)) as ('tavern' | 'clockwork' | 'ball' | 'deep' | 'neon')[];

describe.each(OWN)('%s', (song) => {
  it('is a loop of sound, on earth and in heaven, the same each time it is made', () => {
    const [calm, sky] = [renderTrack(`calm@${song}`), renderTrack(`heavenCalm@${song}`)];
    expect(sky[0].length).toBe(calm[0].length);
    for (const loop of [calm, sky]) {
      const peak = loop.reduce((most, channel) => channel.reduce((m, v) => Math.max(m, Math.abs(v)), most), 0);
      expect(peak).toBeGreaterThan(0.1);
      expect(peak).toBeLessThanOrEqual(1);
    }
    expect(renderTrack(`calm@${song}`)[0]).toEqual(calm[0]);
  }, 60_000);
});
