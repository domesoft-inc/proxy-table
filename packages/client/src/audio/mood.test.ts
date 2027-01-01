import type { CardView } from '@proxytable/shared';
import { describe, expect, it } from 'vitest';
import { makeView, playerSummary } from '../testing/tableKit.js';
import { MoodTracker, noHeat, phasesPlayed, stakesOf, standingOf, lossesOf, stirOf, type Stir } from './mood.js';

/** One whole turn, in phases. */
const TURN = 7;
/** The half-life at a table of two, and of one not told. */
const HALF = 2 * TURN;

const stir = (change: Partial<Stir>): Stir => ({ ...noHeat(), ...change });
const fine = { heart: false, heaven: false };

describe('how heated the game is', () => {
  it('turns tense at the first attack and builds to battle under repeated ones', () => {
    const mood = new MoodTracker();
    mood.note(stir({ otherArrivals: 1 }), 0);
    expect(mood.level(0, fine)).toBe(0);
    mood.note(stir({ attacksOnMe: 1 }), 0);
    expect(mood.level(0, fine)).toBe(1);
    mood.note(stir({ attacksOnMe: 1, myLoss: 3 }), 0);
    expect(mood.level(0, fine)).toBe(2);
  });

  it('has an onslaught above 12 and a cataclysm above 18, up to 24', () => {
    const mood = new MoodTracker();
    mood.note(stir({ attacksOnMe: 4 }), 0);
    expect(mood.level(0, fine)).toBe(2);
    mood.note(stir({ attacksOnMe: 1 }), 0);
    expect(mood.level(0, fine)).toBe(3);
    mood.note(stir({ attacksOnMe: 40 }), 0);
    expect(mood.level(0, fine)).toBe(4);
    // 24 at most: two half-lives leave 6, under what holds a battle's onslaught.
    expect(mood.level(HALF, fine)).toBe(3);
    expect(mood.level(2 * HALF, fine)).toBe(2);
  });

  it('cools off as the turns go by, one step at a time', () => {
    const mood = new MoodTracker();
    mood.note(stir({ attacksOnMe: 3 }), 0);
    expect(mood.level(0, fine)).toBe(2);
    expect(mood.level(TURN, fine)).toBe(2);
    expect(mood.level(HALF + TURN, fine)).toBe(1);
    expect(mood.level(8 * HALF, fine)).toBe(0);
  });

  it('lasts a whole round of a bigger table', () => {
    const mood = new MoodTracker();
    mood.seats = 4;
    mood.note(stir({ attacksOnMe: 5 }), 0);
    mood.level(4 * TURN, fine);
    expect((mood as unknown as { heat: number }).heat).toBe(7.5);
  });

  it('keeps the heat of a dangerous or a long game', () => {
    const game = (lives: number[], number = 1) => ({
      started: true,
      players: lives.map((life, seat) => playerSummary(seat, {}, { life })),
      turn: { number, phase: 'Main1' as const, activeSeat: 0 },
      settings: { startingLife: 40 } as never,
    });
    const level = (floor: number) => new MoodTracker().level(0, fine, floor);
    expect(level(stakesOf(game([40, 21])))).toBe(0);
    expect(level(stakesOf(game([40, 20])))).toBe(1);
    expect(level(stakesOf(game([10, 40])))).toBe(2);
    // A player who is out no longer counts.
    expect(level(stakesOf(game([0, 40])))).toBe(0);
    expect(level(stakesOf(game([40, 40], 12)))).toBe(0);
    expect(level(stakesOf(game([40, 40], 13)))).toBe(1);
  });

  it('takes from a rules game who is still in it and what the turn bar counts', () => {
    const game = (life: number[], number: number) => ({
      started: true, turn: { number, phase: 'Main1' as const, activeSeat: 0 }, settings: { startingLife: 40 } as never,
      players: life.map((l, seat) => ({ ...playerSummary(seat), life: l })),
    });
    const playing = { status: 'playing' }, gone = { status: 'lost' };
    // Conceding leaves the life total as it was.
    expect(stakesOf(game([5, 40, 40], 1), { players: [gone, playing, playing], turn: {} })).toBe(0);
    // A player a card keeps alive at 0 life or less is still in it.
    expect(stakesOf(game([0, 40, 40], 1), { players: [playing, playing, playing], turn: {} })).toBe(stakesOf(game([1, 40, 40], 1)));
    // Turn 13 with 6 passed over is table turn 7, as the turn bar shows it.
    expect(stakesOf(game([40, 40, 40], 13), { players: [playing, playing, gone], turn: { offset: 6 } })).toBeGreaterThan(0);
  });

  it('is as hot as it was while nobody moves the turn on, and after an undo', () => {
    const at = (number: number, phase: 'Combat' | 'Main1') => phasesPlayed({ number, phase, activeSeat: 0 } as never);
    const mood = new MoodTracker();
    mood.note(stir({ attacksOnMe: 4 }), at(9, 'Combat'));
    for (let i = 0; i < 100; i++) expect(mood.level(at(9, 'Combat'), fine)).toBe(2);
    expect(mood.level(at(9, 'Main1'), fine)).toBe(2);
    expect(mood.level(at(40, 'Main1'), fine)).toBe(0);
    expect(phasesPlayed(null)).toBe(0);
  });

  it('reacts to a lot of cards reaching graveyards or exile, not to one', () => {
    const one = new MoodTracker();
    one.note(stir({ otherCards: 1 }), 0);
    expect(one.level(0, fine)).toBe(0);
    const wipe = new MoodTracker();
    wipe.note(stir({ otherCards: 20, myCards: 6 }), 0);
    expect(wipe.level(0, fine)).toBe(3);
  });

  it('does not cool twice for phases played again after an undo, and starts afresh in a new game', () => {
    const after = (steps: number[]): number => {
      const mood = new MoodTracker();
      mood.note(stir({ attacksOnMe: 5 }), 10 * TURN);
      for (const now of steps) mood.level(now, fine);
      return (mood as unknown as { heat: number }).heat;
    };
    const straight = after([10 * TURN + 2]);
    expect(after([10 * TURN + 2, 10 * TURN, 10 * TURN + 1, 10 * TURN + 2])).toBe(straight);
    expect(after([10 * TURN + 2, TURN, TURN + HALF])).toBeCloseTo(straight / 2);
  });

  it('is only nudged by what happens to others', () => {
    const mood = new MoodTracker();
    mood.note(stir({ otherAttacks: 1, otherLoss: 4 }), 0);
    expect(mood.level(0, fine)).toBe(0);
  });

  it('is at least tense while you are close to dying', () => {
    expect(new MoodTracker().level(0, { heart: true, heaven: false })).toBe(1);
  });
});

describe('where you stand', () => {
  const at = (life: number, counters: Record<string, number> = {}) => playerSummary(0, {}, { life, counters });

  it('beats like a heart when you are close to dying', () => {
    expect(standingOf(at(6))).toEqual(fine);
    expect(standingOf(at(5))).toEqual({ heart: true, heaven: false });
    expect(standingOf(at(30, { poison: 8 }))).toEqual({ heart: true, heaven: false });
    expect(standingOf(at(30, { 'cmdr:1': 17 }))).toEqual({ heart: true, heaven: false });
  });

  it('turns heavenly past the point of dying while you are still in the game', () => {
    expect(standingOf(at(0))).toEqual({ heart: false, heaven: true });
    expect(standingOf(at(-4))).toEqual({ heart: false, heaven: true });
    expect(standingOf(at(20), { status: 'playing', keptAliveBy: 'Some Angel' })).toEqual({ heart: false, heaven: true });
  });

  it('counts commander damage one commander at a time in a rules game', () => {
    // The counters sum a seat's two commanders; neither alone has done enough.
    const both = at(30, { 'cmdr:1': 21 });
    expect(standingOf(both, { status: 'playing', commanderDamage: { a: 11, b: 10 } })).toEqual(fine);
    expect(standingOf(both, { status: 'playing', commanderDamage: { a: 17, b: 4 } })).toEqual({ heart: true, heaven: false });
    expect(standingOf(both, { status: 'playing', commanderDamage: { a: 21 } })).toEqual({ heart: false, heaven: true });
  });

  it('is neither once you are out, or only watching', () => {
    expect(standingOf(at(-4), { status: 'lost' })).toEqual(fine);
    expect(standingOf(undefined)).toEqual(fine);
  });
});

describe('what a change of the table stirs up', () => {
  const card = (iid: string): CardView => ({ iid, owner: 0, ref: null, tapped: false, faceDown: false, token: false, commander: false, counters: {} });
  const table = (mine: Parameters<typeof playerSummary>[2] = {}, theirs: Parameters<typeof playerSummary>[2] = {}, log: string[] = []) =>
    makeView({ log, players: [playerSummary(0, {}, { name: 'Ann', life: 40, ...mine }), playerSummary(1, {}, { name: 'Bea', life: 40, ...theirs })] });
  const zones = (graveyard: string[], exile: string[] = []) => ({ ...playerSummary(0).zones, graveyard: graveyard.map(card), exile: exile.map(card) });

  it('counts life lost and cards newly in graveyards and exile, mine apart from others', () => {
    const next = table({ life: 35, zones: zones(['a', 'b'], ['c']) }, { life: 38, zones: zones(['d']) });
    expect(stirOf(lossesOf(table(), next), 0)).toEqual(stir({ myLoss: 5, otherLoss: 2, myCards: 3, otherCards: 1 }));
    // The same change to the other player, and to nobody in particular.
    expect(stirOf(lossesOf(table(), next), 1)).toEqual(stir({ myLoss: 2, otherLoss: 5, myCards: 1, otherCards: 3 }));
    expect(stirOf(lossesOf(table(), next), null)).toEqual(stir({ otherLoss: 7, otherCards: 4 }));
  });

  it('counts a token that died, not one that changed controller', () => {
    const field = (...ids: string[]) => ({ zones: { ...playerSummary(0).zones, battlefield: ids.map((id) => ({ ...card(id), token: true })) } });
    expect(stirOf(lossesOf(table(field('t1', 't2')), table(field(), field('t1', 't2'))), 0)).toEqual(noHeat());
    expect(stirOf(lossesOf(table(field('t1', 't2')), table(field(), field('t1'))), 0)).toEqual(stir({ myCards: 1 }));
  });

  it('counts cards newly on the battlefield, not ones that moved across it', () => {
    const field = (...ids: string[]) => ({ zones: { ...playerSummary(0).zones, battlefield: ids.map(card) } });
    expect(stirOf(lossesOf(table(field('a')), table(field('b'), field('a', 'c'))), 0)).toEqual(stir({ myArrivals: 1, otherArrivals: 1 }));
  });

  it('ignores the first view, an undo, and life gained', () => {
    expect(stirOf(lossesOf(null, table()), 0)).toEqual(noHeat());
    expect(stirOf(lossesOf(table(), table({ life: 30 }, {}, ['Ann undoes their last action'])), 0)).toEqual(noHeat());
    expect(stirOf(lossesOf(table(), table({ life: 45 })), 0)).toEqual(noHeat());
  });
});
