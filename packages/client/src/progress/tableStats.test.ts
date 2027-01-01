// Each player's statistics and receipt on the end-of-match screen, and a computer player's statistics.
import { finishGame, freshProfile, noStats, type AdvancedStats } from '@proxytable/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { emitServerMessage } from '../net/serverBus.js';
import { useFakeDom } from '../testing/tableKit.js';
import type { FakeElement } from '../testing/fakeDom.js';
import { showScoreboard, showTableResults } from './scoreboard.js';

useFakeDom();

describe("a watcher's end-of-match screen", () => {
  it('shows the picked player\'s match statistics, before their receipt has arrived', () => {
    const rows = [{ seat: 0, name: 'Ann', level: 3, won: true, stats: { ...noStats(), damage: 37 }, seconds: 90 }];
    emitServerMessage({ t: 'tableReceipts', gameId: 'g1', rows }, () => true);
    showTableResults('g1');
    const body = document.body as unknown as FakeElement;
    const tab = body.elements().find((el) => el.tagName === 'button' && el.textContent.includes('Ann'))!;
    tab.click();
    expect(body.textContent).toContain('Ann’s match statistics');
    expect(body.textContent).toContain('Damage dealt37');
    expect(body.textContent).toContain('1 min 30 s');
    // From a server too old to count them.
    expect(body.textContent).not.toContain('Advanced Statistics');
  });

  it('opens the advanced statistics at the press of their button, and closes them again', () => {
    const advanced: AdvancedStats = {
      values: { dealt10Turn: true, toPlayers: 1234, topDamage: { name: 'Ember Drake', n: 9 }, firstCreature: 3, attackSuccess: 67, thinkingTime: 75 },
      versus: [{ name: 'Bob', dealt: 21, taken: 0, attacksOn: 4, attacksFrom: 0, bestHit: 9, worstHit: 0, targetedThem: 2, targetedYou: 0, turnsAhead: 5, lifeGap: -3 }],
    };
    emitServerMessage({ t: 'tableReceipts', gameId: 'g9', rows: [{ seat: 0, name: 'Cam', level: 3, won: true, stats: noStats(), advanced }] }, () => true);
    showTableResults('g9');
    const body = document.body as unknown as FakeElement;
    const press = (label: string): void => body.elements().filter((el) => el.tagName === 'button' && el.textContent.includes(label)).at(-1)!.click();
    press('Cam');
    expect(body.textContent).not.toContain('Card awards');
    press('Advanced Statistics');
    for (const text of ['Yes-or-no moments', 'Dealt 10 or more damage in one turnYes', '1,234', 'Ember Drake (9)', 'First creatureTurn 3', 'First planeswalkerNever', '67%', '1 min 15 s', 'Against Bob', 'Damage you dealt them21', 'Life gap at the end-3']) expect(body.textContent).toContain(text);
    const grid = (): FakeElement => body.elements().filter((el) => el.className === 'sb-groups').at(-1)!;
    expect(grid().hidden).toBe(false);
    press('Advanced Statistics');
    expect(grid().hidden).toBe(true);
  });
});

describe('a computer player on the end-of-match screen', () => {
  let body: FakeElement;
  beforeEach(() => {
    body = document.body as unknown as FakeElement;
    // Less motion: the numbers are there at once, and nothing is painted.
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
  });
  const rows = [
    { seat: 0, name: 'Ann', level: 3, won: false, stats: noStats(), seconds: 90 },
    { seat: 1, name: 'Robot', bot: true as const, won: true, stats: { ...noStats(), damage: 41 }, seconds: 90 },
  ];
  const pick = (): FakeElement => {
    const tab = body.elements().find((el) => el.tagName === 'button' && el.textContent.includes('Robot'))!;
    tab.click();
    return body.elements().find((el) => el.tagName === 'button' && el.textContent.includes('Robot'))!;
  };
  const expectNoLevelOrReceipt = (tab: FakeElement): void => {
    expect(tab.textContent).toBe('♛ Robot');
    expect(body.textContent).toContain('Robot’s match statistics');
    expect(body.textContent).toContain('Damage dealt41');
    expect(body.textContent).not.toContain('receipt has not arrived');
  };

  it('has its name, its win and its statistics for a watcher, with no level and no receipt', () => {
    emitServerMessage({ t: 'tableReceipts', gameId: 'g2', rows }, () => true);
    showTableResults('g2');
    expectNoLevelOrReceipt(pick());
    expect(body.textContent).not.toContain('Experience receipt');
  });

  it('has the same for a player, whose own receipt is the only one', () => {
    emitServerMessage({ t: 'tableReceipts', gameId: 'g3', rows }, () => true);
    const table = rows.map((r, i) => ({ name: r.name, deck: '', life: 0, won: r.won, you: i === 0 }));
    showScoreboard(finishGame(freshProfile(), noStats(), { won: false }), undefined, { stats: noStats(), table, gameId: 'g3' });
    const levels = body.elements().filter((el) => el.classList.contains('sb-lv') && el.dataset.player !== undefined);
    expect(levels.map((el) => [el.dataset.player, el.textContent])).toEqual([['Ann', 'Lv 3'], ['Robot', '']]);
    expectNoLevelOrReceipt(pick());
    expect(body.textContent.split('Experience receipt')).toHaveLength(2);
  });
});
