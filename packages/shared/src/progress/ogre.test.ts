import { describe, expect, it } from 'vitest';
import { ANVIL, OGRE_CELLS, WHEEL, WILD, ogreRound, ways } from './ogre.js';
import { applyAction, freshProfile } from './profile.js';

const seeded = (seed: number) => () => (seed = (seed * 48271) % 2147483647) / 2147483647;

describe('ogre stomp', () => {
  it('pays symbols from the left, by every way there is to line them up', () => {
    // Chiefs on the first three reels, two of them on the second; boulders stand in.
    const grid = [0, 9, 8, 0, 0, 7, WILD, 6, 5, 9, 8, 7, 1, 2, 3];
    const { win, hits } = ways(grid, 10);
    expect(win).toBe(80);
    expect(hits.sort((a, b) => a - b)).toEqual([0, 3, 4, 6]);
    expect(ways(Array(OGRE_CELLS).fill(ANVIL), 10).win).toBe(0);
  });
  it('pays back a little under what is put in, and adds up', () => {
    const random = seeded(7);
    let paid = 0;
    let wheels = 0;
    const rounds = 400_000;
    // Counted, and looked at once: an expectation in every round takes longer than the rounds.
    const wrong: number[] = [];
    for (let i = 0; i < rounds; i++) {
      const round = ogreRound(100, random);
      const parts = round.base.win + (round.free ?? []).reduce((sum, s) => sum + s.win, 0) + (round.stomps ?? []).reduce((sum, s) => sum + s.win, 0);
      const wedge = round.wheel === undefined ? undefined : WHEEL[round.wheel]!.wedge;
      if (wedge) wheels += 1;
      // A jackpot from the wheel is the one win that is in no spin.
      if (wedge === 'fort' || wedge === 'rockfall' || wedge === 'forge' || !wedge) {
        if (round.win !== parts) wrong.push(i);
      }
      if (!Number.isInteger(round.win)) wrong.push(i);
      paid += round.win;
    }
    expect(wrong.slice(0, 3)).toEqual([]);
    expect(paid / rounds / 100).toBeGreaterThan(0.8);
    expect(paid / rounds / 100).toBeLessThan(1.02);
    expect(rounds / wheels).toBeLessThan(80);
  }, 60_000);
  it('takes the bet and pays the round through the profile', () => {
    const p = { ...freshProfile(), rolls: 100 };
    const { ogre } = applyAction(p, { k: 'ogre', bet: 10 }, 0, seeded(3));
    expect(p.rolls).toBe(90 + ogre!.win);
    expect(p.casinoStats?.slots).toEqual({ plays: 1, spent: 10, gained: ogre!.win });
    expect(applyAction(p, { k: 'ogre', bet: 7 }, 0, seeded(3)).ok).toBe(false);
  });
});
