import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CardIndex } from './data/cardIndex.js';
import { fakeGlobals, type FakeElement } from './testing/fakeDom.js';

/** Which screens' code has been fetched, and which of them cannot be. */
const fetched: string[] = [];
const broken = new Set<string>();
const opened: { screen: string; close?: () => void }[] = [];
const screen = (name: string, exports: () => Record<string, unknown>) => () => {
  fetched.push(name);
  if (broken.has(name)) throw new Error(`${name} could not be fetched`);
  return exports();
};
/** Registered before each test, so each test fetches every screen for the first time. */
function mockScreens(): void {
  vi.doMock('./ui/deckEditor/index.js', screen('deck editor', () => ({ openDeckEditor: (_: unknown, deps: { onClose: () => void }) => void opened.push({ screen: 'deck editor', close: deps.onClose }) })));
  vi.doMock('./store/store.js', screen('store', () => ({ openStore: (_: unknown, o: { onClose: () => void; show: string }) => void opened.push({ screen: `store ${o.show}`, close: o.onClose }) })));
  vi.doMock('./store/inventory.js', screen('inventory', () => ({ openInventory: (_: unknown, o: { onClose: () => void }) => void opened.push({ screen: 'inventory', close: o.onClose }) })));
  vi.doMock('./progress/hub.js', screen('hub', () => ({ openHub: (_: unknown, close: () => void) => void opened.push({ screen: 'hub', close }) })));
  vi.doMock('./progress/history.js', screen('history', () => ({ openHistory: (_: unknown, close: () => void) => void opened.push({ screen: 'history', close }) })));
  vi.doMock('./progress/scoreboard.js', screen('scoreboard', () => ({ showScoreboard: (_: unknown, done: () => void) => void opened.push({ screen: 'scoreboard', close: done }) })));
  vi.doMock('./progress/mvpCard.js', screen('mvp card', () => ({ mvpCard: () => () => null })));
  vi.doMock('./ui/cardBacks.js', () => ({ backOf: () => undefined }));
}

let body: FakeElement;
let screens: typeof import('./screens.js');
const errors = vi.fn();
const index = {} as CardIndex;
const result = { stats: {}, mvp: null, seconds: 0, table: [] } as unknown as Parameters<typeof import('./screens.js').showScoreboardLater>[2];
const receipt = {} as Parameters<typeof import('./screens.js').showScoreboardLater>[0];

beforeEach(async () => {
  fetched.length = 0;
  opened.length = 0;
  broken.clear();
  errors.mockClear();
  const globals = fakeGlobals();
  body = globals.document.body;
  for (const [name, value] of Object.entries(globals)) vi.stubGlobal(name, value);
  vi.spyOn(console, 'error').mockImplementation(errors);
  vi.resetModules();
  mockScreens();
  screens = await import('./screens.js');
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('the screens over the home screen', () => {
  it('fetch nothing until one is opened, and then only that one', async () => {
    const store = screens.storeOpener();
    const editor = screens.deckEditorOpener(() => index);
    expect(fetched).toEqual([]);
    store('owned');
    // The layer is over the window at once, before the code has come.
    expect(body.childNodes).toHaveLength(1);
    await vi.waitFor(() => expect(opened.map((o) => o.screen)).toEqual(['store owned']));
    expect(fetched).toEqual(['store']);
    editor();
    await vi.waitFor(() => expect(opened).toHaveLength(2));
    expect(fetched).toEqual(['store', 'deck editor']);
  });

  it('open the store and the deck editor once however often the button is pressed, and again after closing', async () => {
    const store = screens.storeOpener();
    store();
    store();
    await vi.waitFor(() => expect(opened).toHaveLength(1));
    expect(body.childNodes).toHaveLength(1);
    opened[0]!.close!();
    expect(body.childNodes).toHaveLength(0);
    store();
    await vi.waitFor(() => expect(opened).toHaveLength(2));
    expect(body.childNodes).toHaveLength(1);
  });

  it('open the Inventory, the hub and the history, each closing its own layer', async () => {
    screens.openInventoryLayer(() => {}, () => {});
    screens.openHubLayer();
    screens.openHistoryLayer();
    await vi.waitFor(() => expect(opened.map((o) => o.screen).sort()).toEqual(['history', 'hub', 'inventory']));
    expect(body.childNodes).toHaveLength(3);
    for (const o of opened) o.close!();
    expect(body.childNodes).toHaveLength(0);
  });

  it('say so when the code cannot be fetched, and let the player close the layer and try again', async () => {
    broken.add('store');
    const store = screens.storeOpener();
    store();
    await vi.waitFor(() => expect(errors).toHaveBeenCalledTimes(1));
    expect(body.textContent).toContain('could not be loaded');
    expect(opened).toEqual([]);
    body.button('Close').click();
    expect(body.childNodes).toHaveLength(0);
    // Not stuck as "open": the button works again.
    broken.clear();
    store();
    expect(body.childNodes).toHaveLength(1);
    await vi.waitFor(() => expect(opened.map((o) => o.screen)).toEqual(['store all']));
  });

  it('show the scoreboard of a paid game, and go on without it when its code cannot be fetched', async () => {
    const done = vi.fn();
    await screens.showScoreboardLater(receipt, done, result, index);
    expect(opened.map((o) => o.screen)).toEqual(['scoreboard']);
    expect(done).not.toHaveBeenCalled();
    broken.add('scoreboard');
    vi.resetModules();
    mockScreens();
    screens = await import('./screens.js');
    await screens.showScoreboardLater(receipt, done, result, index);
    expect(done).toHaveBeenCalledTimes(1);
    expect(opened).toHaveLength(1);
  });
});
