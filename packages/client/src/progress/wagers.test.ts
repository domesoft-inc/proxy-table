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

import { showGameWagers, showLobbyWagers } from './wagers.js';
import type { FakeElement } from '../testing/fakeDom.js';
import { useFakeDom } from '../testing/tableKit.js';

useFakeDom();

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));
const names = ['Ann', 'Bo'];
const game = { room: 'QWER', names, turn: 8, rules: true, life: [12, 0], libraryCounts: [40, 40], watching: true };

describe("a watcher's wagers", () => {
  beforeEach(() => {
    held.profile = { ...freshProfile(), rolls: 100, unlocked: ['sportsbook'] };
    applyAction(held.profile, { k: 'wagerPlace', room: 'QWER', amount: 100, legs: [{ kind: 'winner', seat: 0, pick: 0 }], names, mine: -1, startingLife: 20 }, 0, Math.random);
  });

  it('are settled from the end-of-match rows, once the game shown is over', async () => {
    showGameWagers(game);
    await settle();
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
    applyAction(held.profile, { k: 'wagerPlace', room: 'FREE', amount: 100, legs: [{ kind: 'life', seat: 1, pick: 0 }], names, mine: -1, startingLife: 20 }, 0, Math.random);
    const table = { room: 'FREE', names, turn: 5, rules: false, life: [20, 20], libraryCounts: [40, 40] };
    showGameWagers(table);
    await settle();
    const click = (label: RegExp) => (document.body as unknown as FakeElement).find(String(label), (el) => el.tagName === 'button' && label.test(el.textContent)).click();
    click(/locked/);
    showGameWagers({ ...table, life: [20, 0] });
    click(/game is over/);
    await settle();
    expect(held.profile.wagers).toBeUndefined();
    expect(held.profile.rolls).toBeGreaterThan(0);
  });
});


describe('the parlay slip', () => {
  const lobby = { room: 'SLIP', names, mine: 0, startingLife: 20, rules: true };
  const open = (room: string) => {
    held.profile = { ...freshProfile(), rolls: 100, unlocked: ['sportsbook'] };
    const slot = document.createElement('div');
    document.body.append(slot);
    const at = { ...lobby, room };
    showLobbyWagers(slot, at);
    const page = slot as unknown as FakeElement;
    const click = (label: RegExp) => page.find(String(label), (el) => el.tagName === 'button' && label.test(el.getAttribute('aria-label') ?? el.textContent)).click();
    if (!page.textContent.includes('Parlay slip')) click(/Open the Sportsbook/);
    click(/^Add Bo, /);
    return { slot, page, at, click };
  };

  it('drops a pick on a seat that someone else has taken', () => {
    const t = open('SEAT');
    expect(t.page.textContent).toContain('Parlay slip (1 leg)');
    showLobbyWagers(t.slot, { ...t.at, names: ['Ann', 'Cy'] });
    expect(t.page.textContent).toContain('Parlay slip (0 legs)');
  });

  it('is emptied by a placed bet though the room was told of again meanwhile', async () => {
    const t = open('SAME');
    t.click(/^Place bet$/);
    showLobbyWagers(t.slot, { ...t.at });
    await settle();
    expect(held.profile.wagers).toHaveLength(1);
    expect(t.page.textContent).toContain('Parlay slip (0 legs)');
  });
});
