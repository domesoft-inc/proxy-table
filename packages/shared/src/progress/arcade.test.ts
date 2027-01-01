import { describe, expect, it } from 'vitest';
import { ARCADE, ARCADE_GAMES, HORSES, arcadePays, arcadeStars, horsePays, pickHorse } from './arcade.js';
import { applyAction, freshProfile, normalizeProfile } from './profile.js';

const random = (): number => 0.5;

describe('the arcade', () => {
  it('takes the price, pays by the score and keeps the best', () => {
    const p = { ...freshProfile(), rolls: 25 };
    expect(applyAction(p, { k: 'arcade', game: 'hoops' }, 0, random).ok).toBe(true);
    expect(p.rolls).toBe(15);
    expect(applyAction(p, { k: 'arcadeEnd', game: 'hoops', run: 1, score: 85 }, 0, random)).toEqual({ ok: true, prize: 60 });
    expect(p.rolls).toBe(75);
    // Paid once only.
    expect(applyAction(p, { k: 'arcadeEnd', game: 'hoops', run: 1, score: 85 }, 0, random).ok).toBe(false);
    applyAction(p, { k: 'arcade', game: 'hoops' }, 0, random);
    expect(applyAction(p, { k: 'arcadeEnd', game: 'hoops', run: 2, score: 5 }, 0, random)).toEqual({ ok: true, prize: 0 });
    expect(p.casinoStats?.hoops).toEqual({ plays: 2, spent: 20, gained: 60, best: 85 });
    expect(normalizeProfile(JSON.parse(JSON.stringify(p))).casinoStats?.hoops?.best).toBe(85);
  });

  it('gives a chest with Platinum, and with nothing less', () => {
    const p = { ...freshProfile(), rolls: 20 };
    const had = p.chests.length;
    const [, , gold, platinum] = ARCADE.swarm.goals;
    applyAction(p, { k: 'arcade', game: 'swarm' }, 0, random);
    applyAction(p, { k: 'arcadeEnd', game: 'swarm', run: 1, score: gold }, 0, random);
    expect(p.chests).toHaveLength(had);
    applyAction(p, { k: 'arcade', game: 'swarm' }, 0, random);
    expect(applyAction(p, { k: 'arcadeEnd', game: 'swarm', run: 2, score: platinum }, 0, random)).toEqual({ ok: true, prize: 120 });
    expect(p.chests.slice(had)).toEqual(['chest-universal']);
  });

  it('has goals that rise, and refuses what is no game or cannot be paid', () => {
    for (const game of ARCADE_GAMES) {
      const [a, b, c, d] = ARCADE[game].goals;
      expect(a < b && b < c && c < d).toBe(true);
      expect([arcadeStars(game, 0), arcadeStars(game, c), arcadeStars(game, d)]).toEqual([0, 3, 4]);
      expect([1, 2, 3].map((stars) => arcadePays(game, stars) / ARCADE[game].cost)).toEqual([3, 6, 12]);
    }
    const p = freshProfile();
    expect(applyAction(p, { k: 'arcade', game: 'hoops' }, 0, random).ok).toBe(false);
    expect(applyAction(p, { k: 'arcade', game: 'toString' as 'hoops' }, 0, random).ok).toBe(false);
  });
});

describe('the horses', () => {
  it('win as often as they should, and never pay back more than is bet over time', () => {
    expect(HORSES.reduce((sum, h) => sum + h.chance, 0)).toBe(100);
    HORSES.forEach((h, i) => expect((h.chance / 100) * horsePays(i)).toBeLessThan(0.95));
    expect([pickHorse(() => 0), pickHorse(() => 0.9999)]).toEqual([0, HORSES.length - 1]);
  });

  it('pay a bet on the winner', () => {
    const p = { ...freshProfile(), rolls: 100 };
    const came = applyAction(p, { k: 'horses', bet: 10, horse: 0 }, 0, () => 0);
    expect(came.horses).toEqual({ winner: 0, win: 38 });
    expect(p.rolls).toBe(128);
    expect(applyAction(p, { k: 'horses', bet: 10, horse: 99 }, 0, random).ok).toBe(false);
  });

  it('take any whole bet up to a thousand that can be paid', () => {
    const p = { ...freshProfile(), rolls: 5000 };
    for (const bet of [0, -5, 2.5, 1001, NaN]) expect(applyAction(p, { k: 'horses', bet, horse: 0 }, 0, random).ok, String(bet)).toBe(false);
    expect(p.rolls).toBe(5000);
    expect(applyAction(p, { k: 'horses', bet: 1000, horse: 0 }, 0, () => 0).horses).toEqual({ winner: 0, win: 3800 });
    expect(applyAction({ ...freshProfile(), rolls: 400 }, { k: 'horses', bet: 500, horse: 0 }, 0, random).ok).toBe(false);
  });
});
