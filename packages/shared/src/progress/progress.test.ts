import { beforeEach, describe, expect, it } from 'vitest';
import { CHESTS } from './catalog.js';
import { BOARD_SIZE, boardSize, capFor, TEMPLATES, advance, deal, fits, templateOf, textOf, type Challenge, type DeckProfile } from './challenges.js';
import { costOf, dividerStep, dividers } from './levels.js';
import { applyAction, freshProfile, normalizeProfile, type Profile, type ProfileAction } from './profile.js';
import { CASINO_LEVEL, REFRESH_WINDOW_MS, draft, finishGame, freshProgress, grantXp, hasCasino, hasSportsbook, hasStoreKey, refreshChallenge, refreshesLeft, setDeck, type LevelUp } from './state.js';
import { baseXpFor, factorsOf, noStats, placementOf, rollsFor, scoreOf, type MatchStats } from './stats.js';

const DECK: DeckProfile = { name: 'Test', cards: ['Llanowar Elves', 'Shock'], colors: ['R', 'G'], types: { creature: 20, instant: 6 } };
const huge = (): MatchStats => Object.assign(noStats(), { draws: 999, hits: 999, damage: 999, exiled: 999, graveyard: 999, recurred: 999, spells: 999, lands: 999 });
const seeded = (seed = 7) => () => (seed = (seed * 48271) % 2147483647) / 2147483647;

let p: Profile;
beforeEach(() => {
  p = freshProfile();
});

describe('payouts', () => {
  const duel = (place: number) => ({ players: 2, place });
  const pod = (place: number) => ({ players: 4, place });

  it('counts only so much of anything towards the match score, more of it against more opponents', () => {
    expect([2, 4].map((players) => scoreOf(huge(), players))).toEqual([610, 810]);
    const combo = Object.assign(noStats(), { damage: 2e12, hits: 2e12, draws: 7 });
    expect(scoreOf(combo, 2)).toBe(107);
    expect(factorsOf(combo, 3).filter((f) => f.count)).toEqual([
      { key: 'draws', label: 'Cards drawn', count: 7, points: 7 },
      { key: 'hits', label: 'Times damage was dealt', count: 2e12, counted: 80, points: 120 },
      { key: 'damage', label: 'Total damage dealt', count: 2e12, counted: 160, points: 80 },
    ]);
  });

  it('pays a quick duel 100 rolls and 50 XP for the win, 10 and 10 for the loss', () => {
    expect([rollsFor(noStats(), duel(1)), baseXpFor(noStats(), duel(1))]).toEqual([100, 50]);
    expect([rollsFor(noStats(), duel(2)), baseXpFor(noStats(), duel(2))]).toEqual([10, 10]);
  });

  it('pays every place at a four-player table more than the one below it', () => {
    const paid = [1, 2, 3, 4].map((place) => baseXpFor(noStats(), pod(place)));
    expect(paid).toEqual([100, 73, 47, 20]);
    expect(rollsFor(noStats(), pod(1))).toBeGreaterThan(rollsFor(noStats(), duel(1)));
  });

  it('pays a longer game more, counting rounds rather than turns', () => {
    const long = (turns: number) => Object.assign(noStats(), { turns });
    expect(placementOf(long(20), duel(1))).toMatchObject({ rounds: 10, length: 2, xp: 100, rolls: 200 });
    expect(placementOf(long(40), pod(1))).toMatchObject({ rounds: 10, xp: 200, rolls: 400 });
    expect([120, 400].map((turns) => placementOf(long(turns), duel(1)))).toMatchObject([{ rounds: 60, length: 7 }, { rounds: 200, length: 7 }]);
  });

  it('adds the match score on top', () => {
    const stats = Object.assign(noStats(), { damage: 60 });
    expect(rollsFor(stats, duel(1))).toBe(130);
    expect(baseXpFor(stats, duel(2))).toBe(40);
  });
});

describe('levels', () => {
  it('costs 100 for level 2, 200 for level 3 and so on', () => {
    expect([1, 2, 3, 4].map(costOf)).toEqual([50, 100, 200, 300]);
  });

  it('keeps the dividers from cluttering the bar', () => {
    expect([dividerStep(100), dividerStep(2000), dividerStep(8000)]).toEqual([50, 100, 1000]);
    for (let level = 1; level < 200; level++) expect(dividers(costOf(level)).length).toBeLessThanOrEqual(30);
  });

  it('takes the first game to level 1 whether won or lost, with the key and a first chest', () => {
    expect(hasStoreKey(p)).toBe(false);
    const receipt = finishGame(p, noStats(), { won: false }, seeded());
    expect(p.level).toBe(1);
    expect(hasStoreKey(p)).toBe(true);
    expect(receipt.levels[0]).toMatchObject({ level: 1, storeKey: true, chest: 'chest-universal' });
    expect(receipt.totalXp).toBe(50);
    expect(p.rolls).toBe(10);
  });

  it('offers three different chests on every even level', () => {
    grantXp(p, 50 + 100 + 200 + 300, seeded());
    expect(p.level).toBe(4);
    expect(p.drafts).toHaveLength(2);
    const random = seeded(3);
    for (let i = 0; i < 300; i++) {
      const three = draft(random);
      expect(new Set(three).size).toBe(3);
      expect(three.every((id) => CHESTS.some((c) => c.id === id && c.theme !== 'universal'))).toBe(true);
    }
  });

  it('multiplies XP by the win streak and drops it on a loss', () => {
    const random = seeded();
    expect(finishGame(p, noStats(), { won: true }, random).matchXp).toBe(50);
    expect(finishGame(p, noStats(), { won: true }, random).matchXp).toBe(100);
    expect(finishGame(p, noStats(), { won: true }, random).matchXp).toBe(150);
    expect(finishGame(p, noStats(), { won: false }, random).multiplier).toBe(1);
    expect(p.streak).toBe(0);
  });
});

describe('challenges', () => {
  it('has over twenty-two thousand, worth up to 1,000,000 XP, each with words', () => {
    expect(TEMPLATES.length).toBeGreaterThanOrEqual(22_303);
    expect(BOARD_SIZE).toBe(3);
    expect([2, 9, 10, 19, 20, 69, 70, 100, 1_000_000].map(boardSize)).toEqual([3, 3, 4, 4, 5, 9, 10, 10, 10]);
    expect(new Set(TEMPLATES.map((t) => t.id)).size).toBe(TEMPLATES.length);
    expect(Math.max(...TEMPLATES.map((t) => t.xp))).toBe(1_000_000);
    expect(Math.min(...TEMPLATES.map((t) => t.xp))).toBeGreaterThanOrEqual(50);
    for (const t of TEMPLATES) expect(textOf({ key: '', template: t.id, card: 'X', progress: 0 })).not.toMatch(/undefined|Unknown/);
  });

  it('deals only what the deck can do', () => {
    const random = seeded(11);
    for (let i = 0; i < 500; i++) {
      const c = deal(i % BOARD_SIZE, [], DECK, random);
      expect(fits(templateOf(c)!, DECK)).toBe(true);
      expect([templateOf(c)!.metric, templateOf(c)!.also?.metric]).not.toContain('mana-U');
    }
  });

  it('opens at level 2 and refills as soon as one is done', () => {
    setDeck(p, DECK, seeded());
    expect(p.board).toHaveLength(0);
    grantXp(p, 150, seeded());
    expect(p.board).toHaveLength(BOARD_SIZE);
    const stats = Object.assign(noStats(), { damage: 9999, hits: 9999, draws: 9999, spells: 9999, lands: 9999, turns: 1 });
    const before = p.board.map((c) => c.key);
    const receipt = finishGame(p, stats, { won: true }, seeded(5));
    const after = p.board;
    // That much XP passes several levels of ten, each with a new entry.
    expect(after).toHaveLength(boardSize(p.level));
    expect(after.filter((c) => !before.includes(c.key))).toHaveLength(receipt.challenges.length + after.length - before.length);
  });

  it('adds up over games, or keeps the best single game', () => {
    const total: Challenge = { key: 'a', template: TEMPLATES.find((t) => t.metric === 'damage' && t.shape === 'total' && t.target > 40)!.id, progress: 0 };
    const stats = Object.assign(noStats(), { damage: 15 });
    expect(advance(advance(total, stats, false, 2).challenge, stats, false, 2).challenge.progress).toBe(30);
    const single: Challenge = { key: 'b', template: TEMPLATES.find((t) => t.metric === 'damage' && t.shape === 'single' && t.target > 30)!.id, progress: 0 };
    expect(advance(advance(single, stats, false, 2).challenge, stats, false, 2).challenge.progress).toBe(15);
  });

  it('wants both halves of a two-part challenge in the same game', () => {
    const t = TEMPLATES.find((x) => x.also?.metric === 'draws' && x.metric === 'damage' && x.shape === 'single')!;
    const c: Challenge = { key: 'p', template: t.id, progress: 0 };
    const half = advance(c, Object.assign(noStats(), { damage: 999 }), false, 2);
    expect(half.done).toBe(false);
    expect(advance(half.challenge, Object.assign(noStats(), { draws: 999 }), false, 2).done).toBe(false);
    expect(advance(c, Object.assign(noStats(), { damage: 999, draws: 999 }), false, 2).done).toBe(true);
  });

  it('adds a two-part haul up over games', () => {
    const t = TEMPLATES.find((x) => x.also?.metric === 'draws' && x.metric === 'damage' && x.shape === 'total')!;
    const c: Challenge = { key: 'h', template: t.id, progress: 0 };
    const one = advance(c, Object.assign(noStats(), { damage: 60 }), false, 2);
    expect(one.done).toBe(false);
    expect(advance(one.challenge, Object.assign(noStats(), { draws: 99 }), false, 2).done).toBe(true);
  });

  it('moves a challenge over many games on by only so much in one, and one for a single game by all of it', () => {
    const at = (metric: string, shape: string, least: number): Challenge => ({ key: 'c', template: TEMPLATES.find((t) => t.metric === metric && t.shape === shape && !t.also && t.target >= least)!.id, progress: 0 });
    const combo = Object.assign(noStats(), { damage: 1e12, turns: 1e6, mana: { ...noStats().mana, G: 1e9 } });
    const moved = (c: Challenge, players: number): number => advance(c, combo, true, players).challenge.progress;
    expect([moved(at('damage', 'total', 900), 2), moved(at('damage', 'total', 900), 4)]).toEqual([80, 240]);
    expect([moved(at('mana-G', 'total', 400), 2), moved(at('turns', 'total', 400), 2)]).toEqual([100, 120]);
    expect(advance(at('mana', 'single', 101), combo, false, 2).done).toBe(true);
  });

  it('keeps rewards within the level\'s cap, and harder as levels climb', () => {
    expect([1, 10, 11, 20, 21, 500].map(capFor)).toEqual([1000, 1000, 2000, 2000, 3000, 50_000]);
    expect(capFor(1_000_000)).toBe(1_000_000);
    for (const level of [2, 3, 15, 95]) {
      for (let i = 0; i < 40; i++) {
        const board: Challenge[] = [];
        for (let slot = 0; slot < BOARD_SIZE; slot++) board.push(deal(slot, board, null, Math.random, level));
        const xp = board.map((c) => templateOf(c)!.xp);
        expect(Math.max(...xp)).toBeLessThanOrEqual(capFor(level));
        expect(xp[2]).toBeGreaterThanOrEqual(capFor(level) * 0.6);
      }
    }
  });

  it('has three refreshes per twelve hours', () => {
    grantXp(p, 150, seeded());
    const swap = (at: number) => refreshChallenge(p, p.board[0]!.key, at, seeded(9));
    expect([swap(1000), swap(2000), swap(3000), swap(4000)]).toEqual([true, true, true, false]);
    expect(refreshesLeft(p, 5000).left).toBe(0);
    expect(refreshesLeft(p, 1000 + REFRESH_WINDOW_MS).left).toBe(3);
  });
});

describe('what a player may ask', () => {
  const act = (action: ProfileAction) => applyAction(p, action, 1000, seeded());

  it('opens only a chest that is held, once', () => {
    const chest = 'chest-universal';
    expect(act({ k: 'openChest', chest }).ok).toBe(false);
    p.chests.push(chest);
    const result = act({ k: 'openChest', chest });
    expect(result.pull?.duplicate).toBe(false);
    expect(p.owned).toEqual([result.pull!.item]);
    expect(p.chests).toEqual([]);
    expect(act({ k: 'openChest', chest }).ok).toBe(false);
  });

  it('refuses what cannot be paid for or worn', () => {
    expect(act({ k: 'buy', item: 'no-such-thing' }).ok).toBe(false);
    expect(act({ k: 'equip', item: 'no-such-thing' }).ok).toBe(false);
    expect(act({ k: 'refresh', key: 'none' }).ok).toBe(false);
    expect(act({ k: 'pickDraft', index: 0, chest: 'chest-magic' }).ok).toBe(false);
    expect(p).toEqual(freshProfile());
  });
});

describe('a stored profile', () => {
  it('is read back as it was', () => {
    grantXp(p, 1000, seeded());
    p.rolls = 42;
    expect(normalizeProfile(JSON.parse(JSON.stringify(p)))).toEqual(p);
  });

  it('turns a chest saved with a tier into its theme’s chest', () => {
    const old = normalizeProfile({ chests: ['chest-hoops-epic', 'chest-original-rare'], drafts: [['chest-usa-legendary']] });
    expect(old.chests).toEqual(['chest-hoops', 'chest-universal']);
    expect(old.drafts).toEqual([['chest-usa']]);
  });

  it('takes off what is not owned, such as the old free starters', () => {
    expect(normalizeProfile({ equipped: { emote: ['gone-1', 'emote-magic-2-0'], sound: ['sound-swish'] }, owned: [] }).equipped).toEqual({ emote: [], sound: [] });
  });

  it('repairs only what a hand edit broke', () => {
    const bad = normalizeProfile({ level: 4, rolls: 'lots', chests: ['chest-magic', 'junk'], board: [{ key: 'a', template: 'gone', progress: 1 }], owned: 7 });
    expect(bad).toMatchObject({ level: 4, rolls: 0, chests: ['chest-magic'], board: [], owned: [] });
    expect(normalizeProfile(null)).toEqual(freshProfile());
  });

  it('gives every waiting draft an id of its own: the same one at every load of a file saved without, and kept from then on', () => {
    const same = ['chest-magic', 'chest-scrolls', 'chest-hoops'];
    const old = { level: 4, drafts: [same, same] };
    const loaded = normalizeProfile(old);
    expect(loaded.drafts).toEqual([same, same]);
    expect(new Set(loaded.draftIds).size).toBe(2);
    // Another open copy reading the same file calls them the same.
    expect(normalizeProfile(old).draftIds).toEqual(loaded.draftIds);
    const [first, second] = loaded.draftIds as [string, string];
    expect(applyAction(loaded, { k: 'pickDraft', index: 0, chest: 'chest-hoops' }, 0, Math.random).ok).toBe(true);
    expect(loaded.draftIds).toEqual([second]);
    const again = normalizeProfile(JSON.parse(JSON.stringify(loaded)));
    expect(again.draftIds).toEqual([second]);
    // A new offer is never called what one before it was.
    grantXp(again, 10_000_000, seeded());
    expect(again.draftIds).toHaveLength(again.drafts.length);
    expect(new Set(again.draftIds).size).toBe(again.drafts.length);
    expect(again.draftIds![0]).toBe(second);
    expect(again.draftIds).not.toContain(first);
    // A hand edit that repeats an id, or drops some, is put right.
    expect(new Set(normalizeProfile({ drafts: [same, same, same], draftIds: ['x', 'x'] }).draftIds).size).toBe(3);
    expect(normalizeProfile({ level: 4 })).not.toHaveProperty('draftIds');
  });
});

describe('a board that grows with the level', () => {
  it('gains an entry every ten levels up to ten entries, and keeps them when saved', () => {
    const p = freshProfile();
    const reach = (level: number): void => {
      while (p.level < level) grantXp(p, costOf(p.level + 1) - p.xp);
    };
    reach(9);
    expect(p.board).toHaveLength(3);
    reach(10);
    expect(p.board).toHaveLength(4);
    reach(20);
    expect(p.board).toHaveLength(5);
    expect(normalizeProfile(JSON.parse(JSON.stringify(p))).board).toHaveLength(5);
    reach(600);
    expect(p.board).toHaveLength(10);
  });

  it('is filled at once however high the level', () => {
    let draws = 0;
    const random = seeded();
    const counted = (): number => {
      draws += 1;
      if (draws > 1000) throw new Error('The board is still being dealt.');
      return random();
    };
    const p = { ...freshProgress(), rolls: 0, level: 1_000_000_000 };
    finishGame(p, noStats(), { won: false }, counted);
    expect(p.board).toHaveLength(10);
  });

  it('loads a longer board saved before there was a limit: ten stay, the rest wait, and nothing else is lost', () => {
    const random = seeded();
    const board: Challenge[] = [];
    for (let slot = 0; slot < 23; slot++) board.push({ ...deal(slot, board, DECK, random, 200), progress: 1 });
    const now = { ...freshProfile(), level: 200, xp: 1234, streak: 4, games: 321, rolls: 98_765, chests: ['chest-magic'], deck: DECK, unlocked: ['sportsbook', 'casino'] };
    const loaded = normalizeProfile(JSON.parse(JSON.stringify({ ...now, board })));
    expect(loaded).toEqual({ ...now, board: board.slice(0, 10), kept: { board: board.slice(10) } });
    expect(normalizeProfile(JSON.parse(JSON.stringify(loaded)))).toEqual(loaded);
    expect(finishGame(loaded, noStats(), { won: true }, random).won).toBe(true);
    expect(loaded.board).toHaveLength(10);
  });
});

describe('the casino', () => {
  it('opens at level 10, which drops a casino chip once', () => {
    const p = freshProgress();
    const below: LevelUp[] = [];
    while (p.level < CASINO_LEVEL - 1) below.push(...grantXp(p, costOf(p.level + 1) - p.xp, () => 0.5));
    expect(hasCasino(p)).toBe(false);
    expect(grantXp(p, costOf(CASINO_LEVEL), () => 0.5)[0]).toMatchObject({ level: CASINO_LEVEL });
    expect(hasCasino(p)).toBe(true);
  });
});

describe('unlocks', () => {
  it('come with the next game to someone already past their level, and only once', () => {
    const p = { ...freshProgress(), rolls: 0, level: 15 };
    expect([hasSportsbook(p), hasCasino(p)]).toEqual([false, false]);
    expect(finishGame(p, noStats(), { won: false }).unlocks).toEqual(['sportsbook', 'casino']);
    expect([hasSportsbook(p), hasCasino(p)]).toEqual([true, true]);
    expect(finishGame(p, noStats(), { won: false }).unlocks).toBeUndefined();
  });
});

describe('a level that adds to the challenge board', () => {
  it('says so, every ten levels until the board is full', () => {
    const p = freshProgress();
    const ups: LevelUp[] = [];
    while (p.level < 100) ups.push(...grantXp(p, costOf(p.level + 1) - p.xp, () => 0.5));
    expect(ups.filter((up) => up.newChallenge).map((up) => up.level)).toEqual([10, 20, 30, 40, 50, 60, 70]);
  });
});
