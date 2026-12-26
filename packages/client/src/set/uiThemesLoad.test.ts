// A theme whose place cannot be built while the themes file loads: the file still loads, with that
// theme in the app's ordinary look, and says so once.
import { afterEach, describe, expect, it, vi } from 'vitest';
import type * as Places from './worlds/places.js';

vi.mock('./worlds/places.js', async (original) => {
  const real = await original<typeof Places>();
  const bad = real.PLACES.magic.map((place, i) => (i === 3 ? { ...place, build: () => { throw new Error('this place cannot be drawn'); } } : place));
  return { ...real, PLACES: { ...real.PLACES, magic: bad } };
});

afterEach(() => vi.restoreAllMocks());

describe('a theme that fails while the themes are loading', () => {
  it('leaves every other theme as it was, wears the ordinary look itself, and is reported once', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { THEMES, themeFailed } = await import('./uiThemes.js');
    const { cosmeticCss } = await import('../store/apply.js');
    expect(THEMES).toHaveLength(280);
    const failed = THEMES.filter((t) => themeFailed(t.id));
    expect(failed.length).toBeGreaterThan(0);
    expect(failed.every((t) => t.flavour === 'magic' && t.place === 3)).toBe(true);
    expect(THEMES.filter((t) => t.flavour === 'magic' && t.place === 3)).toEqual(failed);
    expect(errors).toHaveBeenCalledTimes(1);
    // The ordinary look: the scene's own rules and nothing of the theme's.
    expect(cosmeticCss(failed[0]!.id)).toBe(cosmeticCss(undefined));
    const fine = THEMES.find((t) => !themeFailed(t.id))!;
    expect(cosmeticCss(fine.id)).toContain('--pt-accent');
  });
});
