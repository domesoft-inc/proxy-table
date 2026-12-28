// The bell beside a player: who can be rung, and who hears it.
import { describe, expect, it } from 'vitest';
import { bellFor, ringFor } from './bell.js';

describe('the bell', () => {
  it('is offered for every other player, to a player only', () => {
    expect(bellFor(1, 0, false)).toBe(true);
    expect(bellFor(0, 0, false)).toBe(false);
    expect(bellFor(1, 0, true)).toBe(false);
  });

  it('chimes for the one rung and the one ringing, rings for whoever watches, and only flashes for the other players', () => {
    const ring = { t: 'cue', cue: 'ding', from: 1, to: 2 } as const;
    expect(ringFor(ring, 2, false)).toEqual({ seat: 2, chime: true });
    expect(ringFor(ring, 1, false)).toEqual({ seat: 2, chime: true });
    expect(ringFor(ring, 0, false)).toEqual({ seat: 2, chime: false });
    expect(ringFor(ring, 0, true)).toEqual({ seat: 2, chime: true });
    expect(ringFor({ t: 'cue', cue: 'shuffle', seat: 0 }, 0, false)).toBeNull();
  });
});
