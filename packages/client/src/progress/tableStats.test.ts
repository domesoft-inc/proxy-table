// The end-of-match screen of someone who only watched: each player's statistics and receipt.
import { noStats, type AdvancedStats } from '@proxytable/shared';
import { describe, expect, it } from 'vitest';
import { emitServerMessage } from '../net/serverBus.js';
import { useFakeDom } from '../testing/tableKit.js';
import type { FakeElement } from '../testing/fakeDom.js';
import { showTableResults } from './scoreboard.js';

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
    emitServerMessage({ t: 'tableReceipts', gameId: 'g2', rows: [{ seat: 0, name: 'Cam', level: 3, won: true, stats: noStats(), advanced }] }, () => true);
    showTableResults('g2');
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
