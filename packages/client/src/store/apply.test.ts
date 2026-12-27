import { afterEach, describe, expect, it, vi } from 'vitest';
import { freshProfile } from '@proxytable/shared';
import { closeProfile, openProfile } from '../progress/profile.js';
import { FakeElement } from '../testing/fakeDom.js';
import { guardedThemes, startCosmetics, type ThemeKit } from './apply.js';
import { ITEMS } from './catalog.js';
import { toggle } from './wallet.js';

const broken = vi.hoisted(() => ({ id: '' }));
vi.mock('./sceneCss.js', () => ({ SCENE_CSS: '.scene{}' }));
vi.mock('./themeStage.js', () => ({
  mountScene: (_host: unknown, theme: { id: string }) => {
    if (theme.id === broken.id) throw new Error('no picture');
  },
}));

/** What stops each started copy following the profile, so one test's page is not redrawn in the next. */
const stops: (() => void)[] = [];
const start = (...args: Parameters<typeof startCosmetics>): void => void stops.push(startCosmetics(...args));

afterEach(() => {
  for (const stop of stops.splice(0)) stop();
  closeProfile();
  vi.restoreAllMocks();
});

/** A page of fake elements, with what the cosmetics look up in it. */
function page() {
  const body = new FakeElement('body');
  const byId = (id: string) => body.elements().find((el) => el.id === id) ?? null;
  const doc = { body, createElement: (tag: string) => new FakeElement(tag), getElementById: byId } as unknown as Document;
  return { doc, byId };
}
const wearing = (owned: string[], theme: string[]) =>
  openProfile({ read: async () => JSON.stringify({ ...freshProfile(), owned, equipped: { theme } }), write: async () => {} });
const themeIds = (): string[] => ITEMS.filter((i) => i.category === 'theme').map((i) => i.id);

describe('themes that cannot be loaded', () => {
  it('leave the app started in its ordinary look, say so once, and are not asked for again', async () => {
    const [worn, other] = themeIds() as [string, string];
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    await wearing([worn, other], [worn]);
    let fetched = 0;
    // What a theme file with an error at its top level does to the import of it.
    const load = guardedThemes(async (): Promise<ThemeKit> => {
      fetched += 1;
      throw new SyntaxError('the themes file does not load');
    });
    const { doc, byId } = page();
    expect(() => start(doc, load)).not.toThrow();
    // At once, before the themes have answered: the app is not kept waiting for them.
    expect(byId('pt-cosmetics')!.textContent).toBe('.scene{}');
    await expect(load()).resolves.toBeUndefined();
    expect(byId('pt-cosmetics')!.textContent).toBe('.scene{}');
    expect(byId('pt-scene')).toBeNull();
    expect(errors).toHaveBeenCalledTimes(1);
    expect(String(errors.mock.calls[0]![0])).toContain('could not be loaded');
    await toggle(other);
    expect(byId('pt-cosmetics')!.textContent).toBe('.scene{}');
    expect([fetched, errors.mock.calls.length]).toEqual([1, 1]);
  });

  it('are not fetched at all while no theme is worn, and are when one is put on', async () => {
    const [theme] = themeIds() as [string];
    await wearing([theme], []);
    let fetched = 0;
    const real = guardedThemes();
    const load = (): Promise<ThemeKit | undefined> => {
      fetched += 1;
      return real();
    };
    const { doc, byId } = page();
    start(doc, load);
    expect(fetched).toBe(0);
    await toggle(theme);
    expect(fetched).toBe(1);
    await real();
    await Promise.resolve();
    expect(byId('pt-cosmetics')!.textContent).toContain(':root');
    expect(byId('pt-scene')).not.toBeNull();
  });
});

describe('a theme that throws', () => {
  it('leaves the app in its ordinary look, says so once, and another theme can be put on', async () => {
    const [bad, good] = ITEMS.filter((i) => i.category === 'theme').map((i) => i.id) as [string, string];
    broken.id = bad;
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    await wearing([bad, good], [bad]);
    const { doc, byId } = page();
    const load = guardedThemes();
    expect(() => start(doc, load)).not.toThrow();
    // The themes arrive, and the one worn is put on: it throws.
    await load();
    await Promise.resolve();
    expect(byId('pt-scene')).toBeNull();
    expect(byId('pt-cosmetics')!.textContent).toBe('.scene{}');
    expect(errors).toHaveBeenCalledTimes(1);
    await toggle(good);
    expect(byId('pt-scene')).not.toBeNull();
    expect(byId('pt-cosmetics')!.textContent).toContain(':root');
    await toggle(bad);
    expect(errors).toHaveBeenCalledTimes(1);
  });
});
