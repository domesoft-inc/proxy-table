// A theme whose place cannot be built while the themes file loads: the file still loads, with that
// theme in the app's ordinary look, and says so once.
import { afterEach, describe, expect, it, vi } from 'vitest';
import type * as Places from './worlds/places.js';

vi.mock('./worlds/places.js', async (original) => {
  const real = await original<typeof Places>();
  const bad = real.PLACES.magic.map((place, i) => (i === 3 ? { ...place, build: () => { throw new Error('this place cannot be drawn'); } } : place));
  return { ...real, PLACES: { ...real.PLACES, magic: bad } };
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('a theme that fails while the themes are loading', () => {
  it('leaves every other theme as it was, wears the ordinary look itself, and is reported once', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { THEMES, themeFailed } = await import('./uiThemes.js');
    const { cosmeticCss, loadThemes } = await import('../store/apply.js');
    const kit = await loadThemes();
    expect(kit).toBeDefined();
    expect(THEMES).toHaveLength(280);
    const failed = THEMES.filter((t) => themeFailed(t.id));
    expect(failed.length).toBeGreaterThan(0);
    expect(failed.every((t) => t.flavour === 'magic' && t.place === 3)).toBe(true);
    expect(THEMES.filter((t) => t.flavour === 'magic' && t.place === 3)).toEqual(failed);
    expect(errors).toHaveBeenCalledTimes(1);
    // The ordinary look: the scene's own rules and nothing of the theme's.
    expect(cosmeticCss(failed[0]!.id, kit)).toBe(cosmeticCss(undefined, kit));
    const fine = THEMES.find((t) => !themeFailed(t.id))!;
    expect(cosmeticCss(fine.id, kit)).toContain('--pt-accent');
  });

  it('is still shown in the store, in the ordinary look with no scene, while a theme that draws has its scene', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    // Only what a preview asks of the page.
    interface Part { className: string; textContent: string; parts: Part[]; style: { setProperty(): void }; ownerDocument: unknown; setAttribute(): void; append(...more: Part[]): void }
    const page = {
      createElement: (): Part => {
        const parts: Part[] = [];
        return { className: '', textContent: '', parts, style: { setProperty: () => {} }, ownerDocument: page, setAttribute: () => {}, append: (...more) => void parts.push(...more) };
      },
    };
    vi.stubGlobal('document', page);
    const { THEMES, themeFailed } = await import('./uiThemes.js');
    const { ITEMS } = await import('../store/catalog.js');
    const { preview } = await import('../store/preview.js');
    const shown = (failed: boolean): string[] => {
      const item = ITEMS.find((i) => i.id === THEMES.find((t) => themeFailed(t.id) === failed)!.id)!;
      const mock = (preview(item).element as unknown as Part).parts[0]!;
      return mock.parts.map((p) => p.className);
    };
    expect(shown(true)).toEqual(['st-mock-bar', 'st-mock-cards', 'st-mock-buttons']);
    expect(shown(false)).toEqual(['pts', 'st-mock-bar', 'st-mock-cards', 'st-mock-buttons']);
  });
});
