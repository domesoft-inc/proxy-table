import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CASINO_LEVEL, freshProfile, noStats } from '@proxytable/shared';
import { PRICE, ITEMS } from '../store/catalog.js';
import { buy, coins, owns } from '../store/wallet.js';
import { closeProfile, noteBotGame, openProfile, parseBackup, payGame, practiceReceipt, profile, profileState, replaceProfile, resetLocal, saved, type GameResultMsg, type ProfileBacking } from './profile.js';

function disk(text: string | null = null) {
  const file = { text, writes: 0 };
  const backing: ProfileBacking = {
    read: async () => file.text,
    write: async (next) => {
      file.text = next;
      file.writes += 1;
    },
  };
  return { file, backing };
}

const result = (gameId: string): GameResultMsg => ({ t: 'gameResult', gameId, stats: noStats(), won: true, draw: false, players: 2, place: 1, deck: null, table: [], seconds: 0 });
const cheap = ITEMS.find((i) => i.category === 'border' && i.rarity === 'common')!;

beforeEach(() => resetLocal());
afterEach(() => closeProfile());

describe('the profile on this computer', () => {
  it('starts fresh without a file, and saves every change', async () => {
    const { file, backing } = disk();
    await openProfile(backing);
    expect(profile()).toEqual(freshProfile());
    expect(profileState()).toMatchObject({ test: false, problem: null });
    expect(file.writes).toBe(0);
    payGame(result('a'));
    await saved();
    expect(JSON.parse(file.text!)).toEqual(profile());
  });

  it('drops no scratch card for a game against only computer players', async () => {
    const { backing } = disk();
    await openProfile(backing);
    const won = { ...result('bots'), stats: { ...noStats(), recurred: 100 } };
    // At the level where cards drop at all.
    replaceProfile({ ...freshProfile(), level: CASINO_LEVEL, unlocked: ['casino'] });
    noteBotGame(won);
    await saved();
    expect(practiceReceipt(won).cards).toBeUndefined();
    expect(profile().scratchCards ?? []).toEqual([]);
    // A win against a person does drop one.
    expect(payGame(result('people'))!.cards).toBe(1);
  });

  it('writes each paid game into the match history', async () => {
    const { file, backing } = disk();
    await openProfile(backing);
    const table = [
      { name: 'Ann', deck: 'Invented Leader', life: 12, won: true, you: true },
      { name: 'Bo', deck: '', life: 0, won: false, you: false },
    ];
    const before = Date.now();
    const receipt = payGame({ ...result('a'), table, seconds: 754, stats: { ...noStats(), damage: 9 } })!;
    payGame({ ...result('a'), table, seconds: 754 });
    payGame({ ...result('b'), won: false, place: 2 });
    payGame({ ...result('c'), won: false, draw: true });
    await saved();
    const { matches } = profile();
    expect(matches.map((m) => [m.id, m.outcome])).toEqual([['a', 'win'], ['b', 'loss'], ['c', 'draw']]);
    expect(matches[0]).toMatchObject({ seconds: 754, table, players: 2, place: 1, xp: receipt.totalXp, rolls: receipt.rolls, score: receipt.score, stats: { damage: 9 } });
    expect(matches[0]!.at).toBeGreaterThanOrEqual(before);
    expect(JSON.parse(file.text!).matches).toEqual(matches);
  });

  it('pays and records a result from a server that sends no table or duration', async () => {
    await openProfile(disk().backing);
    const { table: _t, seconds: _s, ...old } = result('a');
    expect(payGame(old as GameResultMsg)).not.toBeNull();
    expect(profile().matches[0]).toMatchObject({ id: 'a', table: [], seconds: 0 });
  });

  it('pays a game once, also after a restart', async () => {
    const { file, backing } = disk();
    await openProfile(backing);
    expect(payGame(result('a'))?.rolls).toBe(100);
    expect(payGame(result('a'))).toBeNull();
    await saved();
    closeProfile();
    await openProfile(disk(file.text).backing);
    expect(payGame(result('a'))).toBeNull();
    expect(coins()).toBe(100);
    expect(profile().games).toBe(1);
  });

  it('takes back what a superseded result paid and pays the real one in its place', async () => {
    await openProfile(disk().backing);
    const wrong = payGame({ ...result('a'), stats: { ...noStats(), damage: 9 } })!;
    expect(profile()).toMatchObject({ games: 1, streak: 1, rolls: wrong.rolls });
    // The players took that ending back, and the game ended again: this player lost it.
    const real = payGame({ ...result('b'), supersedes: 'a', won: false, place: 2 })!;
    expect(real).toMatchObject({ won: false, streak: 0, multiplier: 1 });
    const p = profile();
    expect(p).toMatchObject({ games: 1, streak: 0, rolls: real.rolls });
    expect(p.matches.map((m) => [m.id, m.outcome, m.xp, m.rolls])).toEqual([['b', 'loss', real.totalXp, real.rolls]]);
    // Neither is ever paid again.
    expect(payGame(result('a'))).toBeNull();
    expect(payGame({ ...result('b'), supersedes: 'a' })).toBeNull();
    expect(profile().games).toBe(1);
  });

  it('hands over the unlocks again with the result that replaces the one that brought them', async () => {
    await openProfile(disk().backing);
    expect(payGame(result('a'))!.unlocks).toEqual(['sportsbook']);
    expect(payGame({ ...result('b'), supersedes: 'a' })!.unlocks).toEqual(['sportsbook']);
    expect(profile().unlocked).toEqual(['sportsbook']);
  });

  it('pays a superseding result as a new game when the one it names was never paid here', async () => {
    await openProfile(disk().backing);
    expect(payGame({ ...result('b'), supersedes: 'a' })).not.toBeNull();
    expect(profile()).toMatchObject({ games: 1, streak: 1 });
    expect(profile().matches.map((m) => m.id)).toEqual(['b']);
  });

  it('never pays twice when the old payment can no longer be taken back: the history is put right and a lost streak ends', async () => {
    await openProfile(disk().backing);
    const wrong = payGame(result('a'))!;
    payGame(result('x')); // something else happened to the profile since
    const before = profile();
    const { rolls, xp, level, games } = before;
    expect(before.streak).toBe(2);
    expect(payGame({ ...result('b'), supersedes: 'a', won: false, place: 2, seconds: 99 })).toBeNull();
    const p = profile();
    expect([p.rolls, p.xp, p.level, p.games, p.streak]).toEqual([rolls, xp, level, games, 0]);
    // The entry says how the game really went, and what was in fact paid for it.
    expect(p.matches.map((m) => [m.id, m.outcome])).toEqual([['b', 'loss'], ['x', 'win']]);
    expect(p.matches[0]).toMatchObject({ place: 2, seconds: 99, xp: wrong.totalXp, rolls: wrong.rolls });
    expect(payGame({ ...result('b'), supersedes: 'a' })).toBeNull();
    expect(payGame(result('a'))).toBeNull();
  });

  it('replaces whichever earlier ending it was paid for, when the game was corrected more than once', async () => {
    await openProfile(disk().backing);
    payGame(result('a'));
    // Away while that ending was taken back twice: 'b' never arrived here.
    const real = payGame({ ...result('c'), supersedes: 'b', replaces: ['a', 'b'], won: false, place: 2 })!;
    expect(real).toMatchObject({ won: false, streak: 0 });
    expect(profile()).toMatchObject({ games: 1, streak: 0, rolls: real.rolls });
    expect(profile().matches.map((m) => [m.id, m.outcome])).toEqual([['c', 'loss']]);
    // And once more, now from the newest one paid.
    const last = payGame({ ...result('d'), supersedes: 'c', replaces: ['a', 'b', 'c'] })!;
    expect(profile()).toMatchObject({ games: 1, streak: 1, rolls: last.rolls });
    expect(profile().matches.map((m) => m.id)).toEqual(['d']);
    for (const id of ['a', 'c', 'd']) expect(payGame(result(id))).toBeNull();
  });

  it('never pays an older ending again when it can no longer be taken back', async () => {
    await openProfile(disk().backing);
    payGame(result('a'));
    payGame(result('x'));
    const { rolls, games } = profile();
    expect(payGame({ ...result('c'), supersedes: 'b', replaces: ['a', 'b'], won: false, place: 2 })).toBeNull();
    expect(profile()).toMatchObject({ rolls, games, streak: 0 });
    expect(profile().matches.map((m) => [m.id, m.outcome])).toEqual([['c', 'loss'], ['x', 'win']]);
  });

  it('drops the standout card of a superseded game when the real ending has none', async () => {
    await openProfile(disk().backing);
    const mvp = { name: 'Invented Card', headline: 'did the most' } as NonNullable<GameResultMsg['mvp']>;
    payGame({ ...result('a'), mvp });
    payGame({ ...result('k'), mvp });
    payGame(result('x'));
    expect(profile().matches[0]!.mvp).toMatchObject({ name: 'Invented Card' });
    payGame({ ...result('b'), supersedes: 'a', mvp: null });
    expect(profile().matches.map((m) => [m.id, m.mvp?.name])).toEqual([['b', undefined], ['k', 'Invented Card'], ['x', undefined]]);
    // One that has a new standout card shows that one.
    payGame({ ...result('l'), supersedes: 'k', mvp: { ...mvp, name: 'Another Card' } });
    expect(profile().matches.map((m) => [m.id, m.mvp?.name])).toEqual([['b', undefined], ['l', 'Another Card'], ['x', undefined]]);
  });

  it('takes up the deck a game was played with as it pays it, and leaves the deck alone for a game already paid', async () => {
    await openProfile(disk().backing);
    const deck = (name: string) => ({ name, cards: [], colors: [], types: {} });
    payGame({ ...result('a'), deck: deck('First') });
    payGame({ ...result('b'), deck: deck('Second') });
    expect(profile().deck?.name).toBe('Second');
    const before = JSON.stringify(profile());
    // Sent again, as on every return to the finished room.
    expect(payGame({ ...result('a'), deck: deck('First') })).toBeNull();
    expect(JSON.stringify(profile())).toBe(before);
    expect(profile().matches.map((m) => m.deck)).toEqual(['First', 'Second']);
  });

  it('records which of the player’s own decks a game was played with, when the lobby says', async () => {
    await openProfile(disk().backing);
    const deck = { name: 'First', cards: [], colors: [], types: {} };
    payGame({ ...result('a'), deck: { ...deck, id: 'deck-1' } });
    // A deck from the card folder has no id.
    payGame({ ...result('b'), deck });
    expect(profile().matches.map((m) => [m.deck, m.deckId])).toEqual([['First', 'deck-1'], ['First', undefined]]);
  });

  it('never writes over a file it cannot read', async () => {
    for (const bad of ['', '{"level": 3, "rol', 'null', '[]', '{}']) {
      const { file, backing } = disk(bad);
      await openProfile(backing);
      expect(profileState().problem).toMatch(/could not be read/);
      payGame(result('a'));
      await saved();
      expect(file).toEqual({ text: bad, writes: 0 });
    }
    const locked = disk('x');
    await openProfile({ ...locked.backing, read: () => Promise.reject(new Error('locked')) });
    payGame(result('b'));
    await saved();
    expect(locked.file.writes).toBe(0);
  });

  it('keeps the profile when a write fails, and writes it all at the next change', async () => {
    const { file, backing } = disk();
    let broken = true;
    await openProfile({ read: backing.read, write: (text) => (broken ? Promise.reject(new Error('full')) : backing.write(text)) });
    payGame(result('a'));
    await saved();
    expect(profileState().problem).toMatch(/could not be saved/);
    expect(coins()).toBe(100);
    broken = false;
    payGame(result('b'));
    await saved();
    expect(profileState().problem).toBeNull();
    expect(JSON.parse(file.text!).paidGames).toEqual(['a', 'b']);
  });

  it('does not let writes overlap', async () => {
    let busy = 0;
    let most = 0;
    await openProfile({
      read: async () => null,
      write: async () => {
        most = Math.max(most, ++busy);
        await Promise.resolve();
        busy -= 1;
      },
    });
    payGame(result('a'));
    payGame(result('b'));
    await saved();
    expect(most).toBe(1);
  });

  it('buys with no server, and leaves the test profile alone', async () => {
    const { file, backing } = disk(JSON.stringify({ ...freshProfile(), rolls: PRICE[cheap.rarity]! }));
    await openProfile(backing);
    expect(await buy(cheap.id)).toBe('bought');
    await saved();
    expect(JSON.parse(file.text!)).toMatchObject({ rolls: 0, owned: [cheap.id] });
    closeProfile();
    expect(owns(cheap.id)).toBe(false);
  });

  it('takes a backup, and refuses what is not one without touching the profile', async () => {
    const { file, backing } = disk();
    await openProfile(backing);
    payGame(result('a'));
    const copy = JSON.stringify(profile());
    for (const junk of ['', 'hello', '{}', '[1]', '{"level": 2}', '{"name": "deck", "cards": []}']) expect(parseBackup(junk)).toBeNull();
    expect(JSON.stringify(profile())).toBe(copy);
    replaceProfile(freshProfile());
    replaceProfile(parseBackup(copy)!);
    await saved();
    expect(coins()).toBe(100);
    expect(JSON.parse(file.text!)).toEqual(JSON.parse(copy));
  });
});
