// The deck editor in the desktop app: files go where the player says, and nowhere unasked.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useFakeDom } from '../../testing/tableKit.js';
import type { FakeElement } from '../../testing/fakeDom.js';

const app = vi.hoisted(() => ({ folder: null as string | null, exported: [] as string[], shown: [] as string[], refuse: false, found: async (): Promise<void> => {} }));
vi.mock('../../net/serverAddress.js', async (real) => ({ ...(await real<object>()), isDesktopApp: () => true }));
vi.mock('../../desktop/deckCopies.js', () => ({ chosenDeckFolder: () => app.folder }));
vi.mock('../../desktop/deckFolder.js', () => ({
  chooseDeckFolder: async () => {
    if (app.refuse) throw new Error('That folder belongs to Cockatrice');
    app.folder = 'D:\\Decks';
  },
  folderRead: () => app.found(),
  stopDeckCopies: async () => void (app.folder = null),
  showDeckFile: async (_store: unknown, id?: string) => void app.shown.push(id ?? 'folder'),
  showLibraryDecks: async () => {
    throw new Error('gone');
  },
}));
vi.mock('../../desktop/exportDecks.js', () => ({ exportToFolder: async (files: { name: string }[]) => (app.exported.push(...files.map((f) => f.name)), app.folder) }));
import { exportAll, exportFile, openDeckDialog } from './dialogs.js';
import { emptyDeck } from '../../data/myDecks.js';
import { makeCtx } from './testKit.js';

useFakeDom();
const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 20));
const row = (layer: FakeElement): string => layer.elements().find((el) => el.tagName === 'p' && el.textContent.includes('.cod file') && el.classList.contains('de-dim'))!.textContent;
beforeEach(() => Object.assign(app, { folder: null, exported: [], shown: [], refuse: false, found: async () => {} }));

describe('in the desktop app', () => {
  it('opens the folder of decks, one deck’s file, and says when it cannot', async () => {
    const { ctx, state, layer, toasts } = makeCtx();
    await state.decks.save({ ...emptyDeck('Harbor', 1), id: 'harbor', entries: [{ zone: 'main', count: 1, name: 'Plains', set: '', num: '' }] });
    openDeckDialog(ctx);
    await settle();
    const [mine, library] = layer.elements().filter((el) => el.tagName === 'button' && el.textContent === 'Open folder');
    mine!.click();
    await settle();
    expect(app.shown).toEqual(['folder']);
    layer.elements().find((el) => el.tagName === 'button' && el.title === 'More for Harbor')!.click();
    layer.button('Show file in folder').click();
    await settle();
    expect(app.shown).toEqual(['folder', 'harbor']);
    library!.click();
    await settle();
    expect(toasts).toEqual(['The folder could not be opened: gone']);
  });

  it('says where copies are kept, and lets the player choose, or go back to the app’s own', async () => {
    const { ctx, state, layer, toasts } = makeCtx();
    openDeckDialog(ctx);
    await settle();
    expect(row(layer)).toContain('the app’s own folder');
    app.refuse = true;
    layer.button('Choose another folder…').click();
    await settle();
    expect(toasts).toEqual(['That folder belongs to Cockatrice']);
    app.refuse = false;
    // A deck that is in the folder already is listed as soon as it has been read.
    app.found = () => state.decks.save({ ...emptyDeck('Lantern', 1), id: 'lantern', entries: [{ zone: 'main', count: 1, name: 'Plains', set: '', num: '' }] }).then(() => undefined);
    expect(layer.textContent).not.toContain('Lantern');
    layer.button('Choose another folder…').click();
    await settle();
    expect(row(layer)).toContain('D:\\Decks');
    expect(layer.textContent).toContain('Lantern');
    layer.button('Use the app’s own folder').click();
    await settle();
    expect(row(layer)).toContain('the app’s own folder');
    expect(toasts).toHaveLength(1);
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
