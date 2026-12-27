import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as BackArt from './backArt.js';

/** How many card-back pictures have been finished: each ends in one call of `svg`. */
const finished = vi.hoisted(() => ({ count: 0 }));
vi.mock('./backArt.js', async (original) => {
  const real = await original<typeof BackArt>();
  return { ...real, svg: (body: string) => (finished.count++, real.svg(body)) };
});

beforeEach(() => {
  vi.resetModules();
  finished.count = 0;
});

describe('card-back pictures', () => {
  it('are not drawn by loading the catalogue or the table, only when one is shown, and then once', async () => {
    const { BACKS } = await import('./backs.js');
    const { ITEMS } = await import('../catalog.js');
    const { backCss } = await import('../../ui/cardBacks.js');
    expect(BACKS).toHaveLength(150);
    expect(ITEMS.filter((i) => i.category === 'back')).toHaveLength(150);
    expect(finished.count).toBe(0);
    const worn = BACKS[3]!;
    const css = backCss(new Map([[0, worn.id]]));
    expect(css).toContain('data:image/svg+xml');
    expect(finished.count).toBe(1);
    backCss(new Map([[0, worn.id], [1, worn.id]]));
    expect(worn.svg).toBe(worn.svg);
    expect(finished.count).toBe(1);
  });

  it('are each a whole drawing when asked for, and a copy of a back carries its picture', async () => {
    const { BACKS } = await import('./backs.js');
    for (const back of BACKS) {
      expect(back.svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 280"')).toBe(true);
      expect(back.svg.endsWith('</svg>')).toBe(true);
      expect(back.svg).not.toMatch(/undefined|NaN|\[object|=>/);
    }
    expect(finished.count).toBe(150);
    expect(new Set(BACKS.map((b) => b.svg)).size).toBe(150);
    const copy = { ...BACKS[0]! };
    expect(copy.svg).toBe(BACKS[0]!.svg);
    expect(Object.keys(copy)).toContain('svg');
  });
});
