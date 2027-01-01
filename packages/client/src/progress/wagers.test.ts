import { beforeEach, describe, expect, it, vi } from 'vitest';
import { applyAction, freshProfile, type Profile, type ServerMsg } from '@proxytable/shared';

const held = vi.hoisted(() => ({ profile: undefined as unknown as Profile, heard: [] as ((m: ServerMsg) => void)[] }));
vi.mock('./profile.js', async (original) => ({
  ...await original(),
  profile: () => held.profile,
  profileState: () => ({ test: false }),
  act: async (action: Parameters<typeof applyAction>[1]) => applyAction(held.profile, action, 1000, Math.random),
}));
vi.mock('../net/serverBus.js', async (original) => ({ ...await original(), onServerMessage: (fn: (m: ServerMsg) => void) => void held.heard.push(fn) }));

import { showGameWagers } from './wagers.js';
import type { FakeElement } from '../testing/fakeDom.js';
import { useFakeDom } from '../testing/tableKit.js';

useFakeDom();

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));
const names = ['Ann', 'Bo'];
const game = { room: 'QWER', names, turn: 8, rules: true, life: [12, 0], libraryCounts: [40, 40], watching: true };

describe("a watcher's wagers", () => {
  beforeEach(() => {
    held.profile = { ...freshProfile(), rolls: 100, unlocked: ['sportsbook'] };
    applyAction(held.profile, { k: 'wagerPlace', room: 'QWER', amount: 100, kind: 'winner', seat: 0, pick: 0, names, mine: -1, startingLife: 20 }, 0, Math.random);
  });

  it('are settled from the end-of-match rows, once the game shown is over', async () => {
    showGameWagers(game);
    await settle();
    // Nothing of the bets is on the table while the game runs.
    expect((document.body as unknown as FakeElement).textContent).not.toMatch(/wager/i);
    const rows = names.map((name, seat) => ({ seat, name, level: 1, won: seat === 0, seconds: 600 }));
    for (const hear of held.heard) hear({ t: 'tableReceipts', gameId: 'g', rows });
    await settle();
    expect(held.profile.wagers).toHaveLength(1);
    showGameWagers({ ...game, over: true });
    await settle();
    expect(held.profile.wagers).toBeUndefined();
    expect(held.profile.rolls).toBeGreaterThan(100);
    // A tenth of the 180 it paid.
    expect(held.profile.xp).toBe(18);
  });

  it('judges a free table by what it shows when the button is pressed', async () => {
    held.profile = { ...freshProfile(), rolls: 100, unlocked: ['sportsbook'] };
    applyAction(held.profile, { k: 'wagerPlace', room: 'FREE', amount: 100, kind: 'life', seat: 1, pick: 0, names, mine: -1, startingLife: 20 }, 0, Math.random);
    const table = { room: 'FREE', names, turn: 5, rules: false, life: [20, 20], libraryCounts: [40, 40] };
    showGameWagers(table);
    await settle();
    const click = (label: RegExp) => (document.body as unknown as FakeElement).find(String(label), (el) => el.tagName === 'button' && label.test(el.textContent)).click();
    click(/Settle wagers/);
    showGameWagers({ ...table, life: [20, 0] });
    click(/game is over/);
    await settle();
    expect(held.profile.wagers).toBeUndefined();
    expect(held.profile.rolls).toBeGreaterThan(0);
  });
});

