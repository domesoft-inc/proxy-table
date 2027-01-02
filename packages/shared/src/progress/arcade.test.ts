import { describe, expect, it } from 'vitest';
import { ARCADE, ARCADE_CHEST_HOURS, ARCADE_GAMES, HORSES, arcadeChestWait, arcadePays, arcadeStars, horsePays, pickHorse } from './arcade.js';
import { applyAction, freshProfile, normalizeProfile } from './profile.js';

const random = (): number => 0.5;

describe('the arcade', () => {
  it('takes the price, pays by the score and keeps the best', () => {
    const p = { ...freshProfile(), rolls: 45 };
    expect(applyAction(p, { k: 'arcade', game: 'hoops' }, 0, random).ok).toBe(true);
    expect(p.rolls).toBe(15);
    expect(applyAction(p, { k: 'arcadeEnd', game: 'hoops', run: 1, score: 85 }, 0, random)).toEqual({ ok: true, prize: 60 });
    expect(p.rolls).toBe(75);
    // Paid once only.
    expect(applyAction(p, { k: 'arcadeEnd', game: 'hoops', run: 1, score: 85 }, 0, random).ok).toBe(false);
    applyAction(p, { k: 'arcade', game: 'hoops' }, 0, random);
    expect(applyAction(p, { k: 'arcadeEnd', game: 'hoops', run: 2, score: 5 }, 0, random)).toEqual({ ok: true, prize: 0 });
    expect(p.casinoStats?.hoops).toEqual({ plays: 2, spent: 60, gained: 60, best: 85 });
    expect(normalizeProfile(JSON.parse(JSON.stringify(p))).casinoStats?.hoops?.best).toBe(85);
  });

  it('gives a chest with Platinum, and with nothing less', () => {
    const p = { ...freshProfile(), rolls: 60 };
    const had = p.chests.length;
    const [, , gold, platinum] = ARCADE.swarm.goals;
    applyAction(p, { k: 'arcade', game: 'swarm' }, 0, random);
    applyAction(p, { k: 'arcadeEnd', game: 'swarm', run: 1, score: gold }, 0, random);
    expect(p.chests).toHaveLength(had);
    applyAction(p, { k: 'arcade', game: 'swarm' }, 0, random);
    expect(applyAction(p, { k: 'arcadeEnd', game: 'swarm', run: 2, score: platinum }, 0, random)).toEqual({ ok: true, prize: 120, chest: true });
    expect(p.chests.slice(had)).toEqual(['chest-universal']);
  });

  it('gives the next chest six hours later, each game by itself, and pays the Pizza Rolls meanwhile', () => {
    let p = { ...freshProfile(), rolls: 100 };
    const start = Date.UTC(2026, 5, 1);
    const wait = ARCADE_CHEST_HOURS * 60 * 60 * 1000;
    const win = (game: 'swarm' | 'hoops', now: number): unknown => {
      applyAction(p, { k: 'arcade', game }, now, random);
      return applyAction(p, { k: 'arcadeEnd', game, run: p.casinoStats![game]!.plays, score: ARCADE[game].goals[3] }, now, random);
    };
    const chest = { ok: true, prize: 120, chest: true };
    expect(win('swarm', start)).toEqual(chest);
    // It is kept through a restart.
    p = normalizeProfile(JSON.parse(JSON.stringify(p)));
    expect(win('swarm', start + 1000)).toEqual({ ok: true, prize: 120 });
    expect(win('swarm', start + wait - 1)).toEqual({ ok: true, prize: 120 });
    expect(win('hoops', start + 1000)).toEqual(chest);
    // What was played for meanwhile does not make the wait longer.
    expect(win('swarm', start + wait)).toEqual(chest);
    expect(arcadeChestWait(p.arcadeChests, 'swarm', start + wait)).toBe(wait);
  });

  it('does not wait for a chest given at a time still to come, nor trust a broken save', () => {
    expect(arcadeChestWait({ hoops: 5000 }, 'hoops', 1000)).toBe(0);
    expect(normalizeProfile({ ...freshProfile(), arcadeChests: { hoops: 'soon', nothing: 5, swarm: 7 } }).arcadeChests).toEqual({ swarm: 7 });
  });

  it('has goals that rise, and refuses what is no game or cannot be paid', () => {
    for (const game of ARCADE_GAMES) {
      const [a, b, c, d] = ARCADE[game].goals;
      expect(a < b && b < c && c < d).toBe(true);
      expect([arcadeStars(game, 0), arcadeStars(game, c), arcadeStars(game, d)]).toEqual([0, 3, 4]);
      expect([1, 2, 3].map((stars) => arcadePays(game, stars) / ARCADE[game].cost)).toEqual([1, 2, 4]);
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
