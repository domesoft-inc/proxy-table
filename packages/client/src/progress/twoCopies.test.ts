import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { freshProfile, noStats } from '@proxytable/shared';
import { ITEMS, PRICE } from '../store/catalog.js';
import type { GameResultMsg, ProfileBacking } from './profile.js';

type Copy = typeof import('./profile.js');
const result = (gameId: string): GameResultMsg => ({ t: 'gameResult', gameId, stats: noStats(), won: true, draw: false, players: 2, place: 1, deck: null, table: [], seconds: 0 });
const theme = ITEMS.find((i) => i.category === 'theme' && i.rarity === 'common')!.id;
const emotes = ITEMS.filter((i) => i.category === 'emote').map((i) => i.id);

let file: { text: string | null };
let changed: (() => void)[];
/** One open copy of the app: its own memory, the same saved profile. */
async function open(watch = false): Promise<Copy> {
  vi.resetModules();
  const copy = await import('./profile.js');
  const backing: ProfileBacking = { read: async () => file.text, write: async (text) => void (file.text = text) };
  if (watch) backing.watch = (fn) => void changed.push(fn);
  await copy.openProfile(backing);
  return copy;
}
const onDisk = () => JSON.parse(file.text!);

beforeEach(() => {
  file = { text: JSON.stringify({ ...freshProfile(), rolls: PRICE.common!, owned: [theme, ...emotes.slice(0, 2)] }) };
  changed = [];
});
afterEach(() => vi.resetModules());

describe('two open copies of the app', () => {
  it('keep each other\'s rewards, match history and changes', async () => {
    const [a, b] = [await open(), await open()];
    b.payGame(result('b'));
    await b.saved();
    const { rolls } = onDisk();
    await a.act({ k: 'equip', item: theme });
    await a.saved();
    expect(onDisk()).toMatchObject({ rolls, paidGames: ['b'], games: 1, equipped: { theme: [theme] } });
    expect(onDisk().matches.map((m: { id: string }) => m.id)).toEqual(['b']);
    expect(a.profile()).toEqual(onDisk());
    a.payGame(result('a'));
    await a.saved();
    b.payGame(result('c'));
    await b.saved();
    expect(onDisk().paidGames).toEqual(['b', 'a', 'c']);
  });

  it('cannot spend the same Pizza Rolls twice', async () => {
    const [a, b] = [await open(), await open()];
    const [one, two] = ITEMS.filter((i) => i.category === 'border' && i.rarity === 'common').map((i) => i.id) as [string, string];
    await b.act({ k: 'buy', item: one });
    await b.saved();
    await a.act({ k: 'buy', item: two });
    await a.saved();
    expect(onDisk().rolls).toBe(0);
    expect(onDisk().owned).toContain(one);
    expect(onDisk().owned).not.toContain(two);
  });

  it('tell the player what became of a change once the other copy\'s work is counted', async () => {
    const [a, b] = [await open(), await open()];
    const [one, two] = ITEMS.filter((i) => i.category === 'border' && i.rarity === 'common').map((i) => i.id) as [string, string];
    expect(await b.act({ k: 'buy', item: one })).toMatchObject({ ok: true, bought: 'bought' });
    await b.saved();
    // Not the purchase this copy first made on the profile it had: that one did not stand.
    expect(await a.act({ k: 'buy', item: two })).toMatchObject({ ok: false, bought: 'short' });
    expect(a.profile().owned).not.toContain(two);
  });

  it('tell the player what a game paid on top of the other copy\'s, and nothing for one it has paid', async () => {
    const [a, b] = [await open(), await open()];
    b.payGame(result('b'));
    await b.saved();
    const receipt = (await a.payGameSaved(result('a')))!;
    expect(receipt).toMatchObject({ streak: 2, multiplier: 2 });
    expect(onDisk()).toMatchObject({ streak: 2, games: 2 });
    expect(onDisk().matches.at(-1)).toMatchObject({ id: 'a', xp: receipt.totalXp, rolls: receipt.rolls });
    expect(await b.payGameSaved(result('a'))).toBeNull();
    expect(onDisk().games).toBe(2);
  });

  it('never take a draft the player did not choose from', async () => {
    const [first, second] = [['chest-magic', 'chest-scrolls', 'chest-hoops'], ['chest-magic', 'chest-scrolls', 'chest-usa']];
    file.text = JSON.stringify({ ...freshProfile(), drafts: [first, second] });
    const [a, b] = [await open(), await open()];
    expect(await b.act({ k: 'pickDraft', index: 0, chest: 'chest-hoops' })).toMatchObject({ ok: true });
    await b.saved();
    // This copy still shows the first offer, which the other has used up.
    expect(await a.act({ k: 'pickDraft', index: 0, chest: 'chest-magic' })).toMatchObject({ ok: false });
    await a.saved();
    expect(onDisk()).toMatchObject({ drafts: [second], chests: ['chest-hoops'] });
    expect(a.profile()).toEqual(onDisk());
  });

  it('take the draft chosen from, wherever the other copy\'s work has left it', async () => {
    const [first, second] = [['chest-magic', 'chest-scrolls', 'chest-hoops'], ['chest-magic', 'chest-scrolls', 'chest-usa']];
    file.text = JSON.stringify({ ...freshProfile(), drafts: [first, second] });
    const [a, b] = [await open(), await open()];
    await b.act({ k: 'pickDraft', index: 0, chest: 'chest-hoops' });
    await b.saved();
    expect(await a.act({ k: 'pickDraft', index: 1, chest: 'chest-usa' })).toMatchObject({ ok: true });
    await a.saved();
    expect(onDisk()).toMatchObject({ drafts: [], chests: ['chest-hoops', 'chest-usa'] });
  });

  it('bring the same owed chests when a choice is made again on a newer profile', async () => {
    const drafts = [['chest-magic', 'chest-scrolls', 'chest-hoops'], ['chest-magic', 'chest-scrolls', 'chest-usa']];
    file.text = JSON.stringify({ ...freshProfile(), drafts, owed: 1, chests: ['chest-usa'] });
    const [a, b] = [await open(), await open()];
    // The other copy saves something first, so this choice is made here and then again over that.
    expect(await b.act({ k: 'openChest', chest: 'chest-usa' })).toMatchObject({ ok: true });
    await b.saved();
    const picked = a.act({ k: 'pickDraft', index: 0, chest: 'chest-magic' });
    const shown = structuredClone(a.profile().drafts);
    expect(await picked).toMatchObject({ ok: true });
    expect(shown).toHaveLength(2);
    expect(onDisk()).toMatchObject({ drafts: shown, chests: ['chest-magic'] });
  });

  it('never take a second draft that only looks like the one chosen from', async () => {
    const same = ['chest-magic', 'chest-scrolls', 'chest-hoops'];
    // As the released version saved it: the offers have no ids yet.
    file.text = JSON.stringify({ ...freshProfile(), drafts: [same, same] });
    const [a, b] = [await open(), await open()];
    expect(await b.act({ k: 'pickDraft', index: 0, chest: 'chest-hoops' })).toMatchObject({ ok: true });
    await b.saved();
    // This copy chooses from the same offer, which is gone: the one like it is not taken instead.
    expect(await a.act({ k: 'pickDraft', index: 0, chest: 'chest-magic' })).toMatchObject({ ok: false });
    await a.saved();
    expect(onDisk()).toMatchObject({ drafts: [same], chests: ['chest-hoops'] });
    expect(a.profile()).toEqual(onDisk());
    // Chosen from again, now that it is the one shown, it is taken.
    expect(await a.act({ k: 'pickDraft', index: 0, chest: 'chest-magic' })).toMatchObject({ ok: true });
    await a.saved();
    expect(onDisk()).toMatchObject({ drafts: [], chests: ['chest-hoops', 'chest-magic'] });
    expect(onDisk()).not.toHaveProperty('draftIds');
  });

  it('look at what the other copy saved before refusing: a purchase, a chest, something to put on', async () => {
    file.text = JSON.stringify({ ...freshProfile(), rolls: 0 });
    const [a, b] = [await open(), await open()];
    const [one] = ITEMS.filter((i) => i.category === 'border' && i.rarity === 'common').map((i) => i.id) as [string];
    // The other copy is paid a game: Pizza Rolls, and the first level's chest.
    while (b.profile().rolls < PRICE.common! * 2) b.payGame(result(`g${b.profile().games}`));
    await b.saved();
    const { rolls, chests } = onDisk();
    expect(a.profile().rolls).toBe(0);
    expect(await a.act({ k: 'buy', item: one })).toMatchObject({ ok: true, bought: 'bought' });
    expect(await a.act({ k: 'openChest', chest: chests[0] })).toMatchObject({ ok: true });
    await a.saved();
    expect(onDisk().rolls).toBeLessThanOrEqual(rolls - PRICE.common!);
    expect(onDisk().chests).toHaveLength(chests.length - 1);
    // Bought by the one copy, put on by the other, which did not know of it.
    const [, two] = ITEMS.filter((i) => i.category === 'theme' && i.rarity === 'common').map((i) => i.id) as [string, string];
    expect(await a.act({ k: 'buy', item: two })).toMatchObject({ ok: true });
    await a.saved();
    expect(await b.act({ k: 'equip', item: two })).toMatchObject({ ok: true });
    await b.saved();
    expect(onDisk().equipped.theme).toEqual([two]);
    // What still cannot be done is refused as before, and nothing is written for it.
    const before = file.text;
    expect(await b.act({ k: 'buy', item: two })).toMatchObject({ ok: false, bought: 'owned' });
    expect(file.text).toBe(before);
  });

  it('hold back the winnings of falling Plinko balls on the other copy\'s purse too', async () => {
    const bet = { k: 'plinko', bet: 25, unseen: 10 } as const;
    for (const [here, saved, ok] of [[30, 50, true], [20, 30, false], [20, 35, true]] as const) {
      file.text = JSON.stringify({ ...freshProfile(), rolls: here });
      const a = await open();
      file.text = JSON.stringify({ ...freshProfile(), rolls: saved });
      expect((await a.act(bet)).ok, `${here} here, ${saved} saved`).toBe(ok);
    }
  });

  it('do not take a draft the player was never shown, when the other copy has saved one since', async () => {
    file.text = JSON.stringify(freshProfile());
    const a = await open();
    file.text = JSON.stringify({ ...freshProfile(), drafts: [['chest-magic', 'chest-scrolls', 'chest-hoops']], draftIds: ['x'] });
    expect(await a.act({ k: 'pickDraft', index: 0, chest: 'chest-magic' })).toMatchObject({ ok: false });
    expect(a.profile().drafts).toHaveLength(1);
  });

  it('agree when both put the same thing on', async () => {
    const [a, b] = [await open(), await open()];
    await b.act({ k: 'equip', item: theme });
    await b.saved();
    await a.act({ k: 'equip', item: theme });
    await a.saved();
    expect(onDisk().equipped.theme).toEqual([theme]);
  });

  it('show the newest saved profile when told to look, also over one that could not be read', async () => {
    const good = file.text!;
    file.text = '{"level": 3, "rol';
    const a = await open(true);
    expect(a.profileState().unreadable).toBe(true);
    file.text = good;
    changed.forEach((fn) => fn());
    await a.saved();
    expect(a.profileState()).toMatchObject({ unreadable: false, problem: null });
    expect(a.profile().owned).toContain(theme);
  });

  it('saves nothing, and says so, when the file cannot be read again before a write', async () => {
    const a = await open();
    const before = file.text;
    a.closeProfile();
    let reads = 0;
    await a.openProfile({ read: async () => (reads++ === 1 ? Promise.reject(new Error('in use')) : file.text), write: async (text) => void (file.text = text) });
    a.payGame(result('a'));
    await a.saved();
    expect(file.text).toBe(before);
    expect(a.profileState().problem).toMatch(/could not be saved/);
    await a.act({ k: 'equip', item: theme });
    await a.saved();
    expect(onDisk()).toMatchObject({ paidGames: ['a'], equipped: { theme: [theme] } });
  });

  it('a restored backup replaces what is saved, whoever saved last', async () => {
    const [a, b] = [await open(), await open()];
    b.payGame(result('b'));
    await b.saved();
    a.replaceProfile({ ...freshProfile(), rolls: 7 });
    await a.saved();
    expect(onDisk()).toMatchObject({ rolls: 7, paidGames: [] });
  });
});

describe('the player id', () => {
  it('is made once, saved, and the same for both copies afterwards', async () => {
    const a = await open();
    const id = a.myPlayerId();
    await a.saved();
    expect(id).toMatch(/^[0-9a-f]{32}$/);
    expect(onDisk().id).toBe(id);
    expect((await open()).myPlayerId()).toBe(id);
  });

  it('is kept when a backup from before there were ids is restored', async () => {
    const a = await open();
    const id = a.myPlayerId();
    a.replaceProfile(freshProfile());
    await a.saved();
    expect(onDisk().id).toBe(id);
  });

  it('is not made over a profile that cannot be read', async () => {
    file.text = 'not a profile';
    const a = await open();
    expect(a.myPlayerId()).toBeUndefined();
    await a.saved();
    expect(file.text).toBe('not a profile');
  });
});
