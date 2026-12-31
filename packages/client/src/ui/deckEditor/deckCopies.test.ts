// The deck editor in the desktop app: files go where the player says, and nowhere unasked.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useFakeDom } from '../../testing/tableKit.js';
import type { FakeElement } from '../../testing/fakeDom.js';

const app = vi.hoisted(() => ({ folder: null as string | null, exported: [] as string[], refuse: false }));
vi.mock('../../net/serverAddress.js', async (real) => ({ ...(await real<object>()), isDesktopApp: () => true }));
vi.mock('../../desktop/deckCopies.js', () => ({ chosenDeckFolder: () => app.folder }));
vi.mock('../../desktop/deckFolder.js', () => ({
  chooseDeckFolder: async () => {
    if (app.refuse) throw new Error('That folder belongs to Cockatrice');
    app.folder = 'D:\\Decks';
  },
  stopDeckCopies: async () => void (app.folder = null),
}));
vi.mock('../../desktop/exportDecks.js', () => ({ exportToFolder: async (files: { name: string }[]) => (app.exported.push(...files.map((f) => f.name)), app.folder) }));
import { exportAll, exportFile, openDeckDialog } from './dialogs.js';
import { emptyDeck } from '../../data/myDecks.js';
import { makeCtx } from './testKit.js';

useFakeDom();
const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 20));
const row = (layer: FakeElement): string => layer.elements().find((el) => el.tagName === 'p' && el.textContent.includes('cop') && el.classList.contains('de-dim'))!.textContent;
beforeEach(() => Object.assign(app, { folder: null, exported: [], refuse: false }));

describe('in the desktop app', () => {
  it('says where copies are kept, and lets the player choose, or stop', async () => {
    const { ctx, layer, toasts } = makeCtx();
    openDeckDialog(ctx);
    expect(row(layer)).toContain('No other copies are kept');
    app.refuse = true;
    layer.button('Also keep copies in a folder…').click();
    await settle();
    expect(toasts).toEqual(['That folder belongs to Cockatrice']);
    app.refuse = false;
    layer.button('Also keep copies in a folder…').click();
    await settle();
    expect(row(layer)).toContain('D:\\Decks');
    layer.button('Stop keeping copies').click();
    await settle();
    expect(row(layer)).toContain('No other copies are kept');
  });

  it('says a file was saved only when it was', async () => {
    const said: string[] = [];
    const toast = (text: string): void => void said.push(text);
    await exportFile({ toast, download: async () => false }, 'Harbor.cod', 'x');
    expect(said).toEqual([]);
    await exportFile({ toast, download: async () => true }, 'Harbor.cod', 'x');
    await exportFile({ toast, download: () => Promise.reject(new Error('disk full')) }, 'Harbor.cod', 'x');
    expect(said).toEqual(['Saved “Harbor.cod”.', 'Could not save “Harbor.cod”: disk full']);
  });

  it('exports all decks to one folder, and says nothing when that is cancelled', async () => {
    const { ctx, state, toasts } = makeCtx();
    for (const name of ['Harbor', 'harbor']) await state.decks.save({ ...emptyDeck(name, 1), entries: [{ zone: 'main', count: 1, name: 'Plains', set: '', num: '' }] });
    await exportAll(ctx);
    expect(app.exported.map((n) => n.toLowerCase()).sort()).toEqual(['harbor (2).cod', 'harbor.cod']);
    expect(toasts).toEqual([]);
    app.folder = 'D:\\Out';
    await exportAll(ctx);
    expect(toasts).toEqual(['Exported 2 decks to D:\\Out.']);
  });

  it('exports decks whose long names begin alike, each to a file of its own', async () => {
    const { ctx, state } = makeCtx();
    for (const end of ['one', 'two', 'three']) await state.decks.save({ ...emptyDeck('x'.repeat(100) + end, 1), entries: [{ zone: 'main', count: 1, name: 'Plains', set: '', num: '' }] });
    await exportAll(ctx);
    expect(new Set(app.exported).size).toBe(3);
    expect(app.exported.every((name) => name.endsWith('.cod'))).toBe(true);
  });
});
