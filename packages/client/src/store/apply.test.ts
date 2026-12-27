import { afterEach, describe, expect, it, vi } from 'vitest';
import { freshProfile } from '@proxytable/shared';
import { closeProfile, openProfile } from '../progress/profile.js';
import { FakeElement } from '../testing/fakeDom.js';
import { startCosmetics } from './apply.js';
import { ITEMS } from './catalog.js';
import { toggle } from './wallet.js';

const broken = vi.hoisted(() => ({ id: '' }));
vi.mock('./themeStage.js', () => ({
  SCENE_CSS: '.scene{}',
  mountScene: (_host: unknown, theme: { id: string }) => {
    if (theme.id === broken.id) throw new Error('no picture');
  },
}));

afterEach(() => {
  closeProfile();
  vi.restoreAllMocks();
});

describe('a theme that throws', () => {
  it('leaves the app in its ordinary look, says so once, and another theme can be put on', async () => {
    const [bad, good] = ITEMS.filter((i) => i.category === 'theme').map((i) => i.id) as [string, string];
    broken.id = bad;
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    await openProfile({ read: async () => JSON.stringify({ ...freshProfile(), owned: [bad, good], equipped: { theme: [bad] } }), write: async () => {} });
    const body = new FakeElement('body');
    const byId = (id: string) => body.elements().find((el) => el.id === id) ?? null;
    const doc = { body, createElement: (tag: string) => new FakeElement(tag), getElementById: byId };
    expect(() => startCosmetics(doc as unknown as Document)).not.toThrow();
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
