// The end-of-match screen of someone who only watched: each player's statistics and receipt.
import { noStats } from '@proxytable/shared';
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
  });
});
