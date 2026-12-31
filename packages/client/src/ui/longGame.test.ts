// What the table holds must follow what is on it, not how long the game has gone on.
import { describe, expect, it, vi } from 'vitest';
import { asElement, FakeElement } from '../testing/fakeDom.js';
import { cardView, fakeScreen, indexCard, lookup, makeView, playerSummary, useFakeDom } from '../testing/tableKit.js';
import type { CardIndex } from '../data/cardIndex.js';
import type { PictureSize } from '../data/shrinkImage.js';
import { pictureFor } from './cards.js';
import { setCardSize } from './cardSize.js';
import { Overrides } from './overrides.js';
import { disposeTable, renderTable } from './table.js';

useFakeDom(true);

const index = lookup([indexCard('Lantern Moth', 'Creature — Insect', '{1}{U}', 'Flying', { pt: '1/3' })]) as unknown as CardIndex;

function mount() {
  const root = new FakeElement('div');
  const asked: PictureSize[] = [];
  const images = async (_ref: unknown, size: PictureSize): Promise<string> => (asked.push(size), `blob:${size}`);
  const context = { index, overrides: new Overrides(null), root: asElement(root), images, send: () => {} };
  let turn = 0;
  return {
    root,
    asked,
    /** The next turn: every card on the table is a new one. */
    next(): void {
      turn++;
      const cards = () => Array.from({ length: 5 }, () => cardView('Lantern Moth', { tapped: turn % 2 === 0 }));
      renderTable(makeView({ hand: cards(), players: [0, 1, 2, 3].map((seat) => playerSummary(seat, { battlefield: cards().map((c) => ({ ...c, owner: seat })), graveyard: cards() })), log: [`Line ${turn}.`] }), context);
      vi.advanceTimersByTime(2000);
    },
    close: () => disposeTable(asElement(root)),
  };
}

/** The pictures on the page once those asked for have come. */
async function shown(t: ReturnType<typeof mount>): Promise<Set<string>> {
  await vi.advanceTimersByTimeAsync(0);
  return new Set(t.root.elements().map((el) => el.src).filter((src) => src !== ''));
}

describe('a long game', () => {
  it('leaves no more on the page after a hundred turns than after three', () => {
    const t = mount();
    const count = (): number => t.root.elements().length + (document.body as unknown as FakeElement).elements().length;
    for (let i = 0; i < 3; i++) t.next();
    const early = count();
    for (let i = 0; i < 100; i++) t.next();
    expect(count()).toBeLessThanOrEqual(early);
    t.close();
  });

  it('shows table-size pictures on the table', () => {
    const t = mount();
    t.next();
    expect(new Set(t.asked)).toEqual(new Set(['table']));
    t.close();
  });

  it('changes to the full picture at once when cards are made too large for the other, or the screen finer', async () => {
    const resized = new Set<() => void>();
    Object.assign(window, { addEventListener: (type: string, fn: () => void) => type === 'resize' && resized.add(fn), removeEventListener: (_type: string, fn: () => void) => resized.delete(fn) });
    vi.stubGlobal('devicePixelRatio', 2);
    setCardSize(90);
    const t = mount();
    try {
      t.next();
      t.asked.length = 0;
      setCardSize(100);
      expect(t.asked).toEqual([]);
      setCardSize(160);
      expect(new Set(t.asked)).toEqual(new Set(['full']));
      setCardSize(100);
      expect(await shown(t)).toEqual(new Set(['blob:table']));
      vi.stubGlobal('devicePixelRatio', 4);
      for (const fn of resized) fn();
      expect(await shown(t)).toEqual(new Set(['blob:full']));
    } finally {
      t.close();
      setCardSize(null);
    }
    expect(resized.size).toBe(0);
  });

  it('changes to the right picture each time the window moves to a screen of another scale', async () => {
    const screen = fakeScreen(1);
    setCardSize(132);
    const t = mount();
    try {
      t.next();
      expect(await shown(t)).toEqual(new Set(['blob:table']));
      for (const [scale, picture] of [[4, 'full'], [1, 'table'], [1.5, 'table'], [4, 'full']] as const) {
        screen.moveTo(scale);
        expect(await shown(t)).toEqual(new Set([`blob:${picture}`]));
        expect(screen.listeners).toBe(1);
      }
    } finally {
      t.close();
      setCardSize(null);
    }
    expect(screen.listeners).toBe(0);
  });

  it('shows the full picture only where cards are too large for the table-size one to be sharp', () => {
    expect(pictureFor(132, 2)).toBe('table');
    expect(pictureFor(160, 1.5)).toBe('table');
    expect(pictureFor(160, 2)).toBe('full');
  });
});
