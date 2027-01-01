import { describe, expect, it } from 'vitest';
import { SPY_ITEMS, SPY_PAGES } from '@proxytable/shared/tables';
import { BOOKS, PAGE_H, PAGE_W, findAt, findsOf, layOut } from './pages.js';

describe('the I Spy books', () => {
  it('are five books of ten pages with eight things to find on each', () => {
    expect(BOOKS.length).toBe(5);
    for (const book of BOOKS) {
      expect(book.pages.length).toBe(SPY_PAGES);
      for (const page of book.pages) {
        const signs = findsOf(page).map((f) => f.sign);
        expect([page.name, signs.length]).toEqual([page.name, SPY_ITEMS]);
        expect([page.name, new Set(signs).size]).toEqual([page.name, SPY_ITEMS]);
        // Nothing to find also lies about, where a click on it would not count.
        expect([page.name, signs.filter((s) => page.clutter.includes(s))]).toEqual([page.name, []]);
      }
    }
  });

  it('use only signs that Windows 10 can draw', () => {
    // It has the signs up to Emoji 12; anything later is an empty box there.
    const later = /[\u{1FA74}-\u{1FA77}\u{1FA7B}-\u{1FA7F}\u{1FA83}-\u{1FA8F}\u{1FA96}-\u{1FAFF}\u{1F6D6}-\u{1F6DF}\u{1F6FB}-\u{1F6FF}\u{1F90C}\u{1F972}\u{1F977}\u{1F978}\u{1F9A3}\u{1F9A4}\u{1F9AB}-\u{1F9AD}\u{1F9CB}]|🐈\u200d|🐻\u200d|🐦\u200d/u;
    expect(BOOKS.flatMap((b) => b.pages).filter((p) => later.test(p.clutter + p.riddle)).map((p) => p.name)).toEqual([]);
  });

  it('can be solved: each thing is on the page, in the open, and counts where it lies', () => {
    BOOKS.forEach((book, b) => book.pages.forEach((page, p) => {
      const lying = layOut(b, p);
      expect(lying).toEqual(layOut(b, p));
      for (let item = 0; item < SPY_ITEMS; item++) {
        const it = lying.find((l) => l.item === item)!;
        expect(it.x > 30 && it.x < PAGE_W - 30 && it.y > 30 && it.y < PAGE_H - 30).toBe(true);
        expect([page.name, item, findAt(lying, it.x, it.y)]).toEqual([page.name, item, item]);
      }
    }));
  });
});
