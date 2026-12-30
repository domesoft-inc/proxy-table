import { describe, expect, it } from 'vitest';
import { renderTrack } from './music.js';
import { MUSIC_RATE } from './songList.js';
import { ball } from './songs/ball.js';
import { clockwork } from './songs/clockwork.js';
import { deep } from './songs/deep.js';
import { neon } from './songs/neon.js';
import * as synth from './songs/synth.js';
import { tavern } from './songs/tavern.js';

const OWN = { tavern, clockwork, ball, deep, neon };

// Only the calm layers: all of every song takes a minute to make.
describe.each(Object.keys(OWN) as (keyof typeof OWN)[])('%s', (song) => {
  it('is a loop of sound, on earth and in heaven', () => {
    const [calm, sky] = [renderTrack(`calm@${song}`), renderTrack(`heavenCalm@${song}`)];
    expect(sky[0].length).toBe(calm[0].length);
    for (const loop of [calm, sky]) {
      const peak = loop.reduce((most, channel) => channel.reduce((m, v) => Math.max(m, Math.abs(v)), most), 0);
      expect(peak).toBeGreaterThan(0.1);
      expect(peak).toBeLessThanOrEqual(1);
    }
  }, 60_000);

  // A missing or mistyped one would make its layer silent, and no test renders them all.
  it('has a loudness for each of its ten layers', () => {
    const { trims } = OWN[song];
    const layers = ['calm', 'tense', 'battle', 'onslaught', 'cataclysm'];
    expect(Object.keys(trims).sort()).toEqual([...layers, ...layers.map((l) => 'heaven' + l[0]!.toUpperCase() + l.slice(1))].sort());
    expect(Object.values(trims).every((n) => Number.isFinite(n) && n > 0)).toBe(true);
  });
});

describe('every song', () => {
  it('is the same each time it is made', () => {
    expect(renderTrack('calm@tavern')[0]).toEqual(renderTrack('calm@tavern')[0]);
  }, 60_000);

  it('plays at the speed it was made for', () => {
    expect(MUSIC_RATE).toBe(synth.MUSIC_RATE);
  });
});
