// What the cards of the deck view wear while its tab is not the one on the screen.
import { grantItem, wear } from '@proxytable/shared';
import { beforeEach, expect, it, vi } from 'vitest';
import { LOOKED_FOR } from '../../cosmetics/worn.js';
import { createMemoryStore } from '../../data/kvStore.js';
import { changeLocal, resetLocal } from '../../progress/profile.js';
import { BORDERS } from '../../set/index.js';
import { fakeCanvas } from '../../testing/fakeCanvas.js';
import { asFake, FakeElement } from '../../testing/fakeDom.js';
import { useFakeDom } from '../../testing/tableKit.js';
import { loadKeywordHelp } from '../keywordPanel.js';
import { openDeckEditor } from './index.js';
import { flush, manualTimers, testIndex } from './testKit.js';

useFakeDom();
// The card panel explains keywords once their dictionary is there; not after a test's page is gone.
beforeEach(async () => void (await loadKeywordHelp()));

let frames: ((now: number) => void)[];
let now: number;
const frame = (times = 1): void => {
  for (let i = 0; i < times; i++) {
    now += 40;
    for (const fn of frames.splice(0)) fn(now);
  }
};

beforeEach(() => {
  frames = [];
  now = performance.now();
  vi.stubGlobal('requestAnimationFrame', (fn: (now: number) => void) => frames.push(fn));
  resetLocal();
  changeLocal((p) => {
    for (const name of ['Dawn Recruit', 'Tidecaller Adept']) {
      grantItem(p, BORDERS[0]!.id);
      wear(p, name, 'border', BORDERS[0]!.id);
    }
  });
});

async function editor() {
  const page = document.body as unknown as FakeElement;
  // Every element has a size, and is connected only while it is on the page: a hidden tab is not.
  document.createElement = ((tag: string) =>
    Object.defineProperties(new FakeElement(tag), {
      isConnected: { get(this: FakeElement) { return page.contains(this); } },
      clientWidth: { value: 60 },
      clientHeight: { value: 84 },
      getContext: { value: () => fakeCanvas().ctx },
    })) as unknown as typeof document.createElement;
  const host = document.createElement('div');
  document.body.append(host);
  const close = openDeckEditor(host, { index: testIndex(), store: createMemoryStore(), onClose: () => {}, timers: manualTimers() });
  await flush();
  const root = asFake(host).find('editor', (x) => x.classList.contains('de'));
  const tiles = (): FakeElement[] => root.elements().filter((x) => x.classList.contains('de-stack-card'));
  return {
    close,
    tiles,
    /** How many pictures each card's border is drawn on: two when it is dressed once. */
    canvases: (): number[] => tiles().map((x) => x.elements().filter((y) => y.tagName === 'canvas').length),
    open: (tab: 'Visual Deck View' | 'Visual Database Display') => root.button(tab).click(),
    add(name: string): void {
      const search = root.find('search', (x) => x.classList.contains('de-search'));
      search.value = name;
      search.dispatch('input');
      search.dispatch('keydown', { key: 'Enter', ctrlKey: false, metaKey: false, altKey: false, shiftKey: false });
    },
  };
}

it('dresses cards drawn while another tab was open when the deck view is shown, each once', async () => {
  const e = await editor();
  // An empty deck opens at the database.
  e.add('Dawn Recruit');
  frame(LOOKED_FOR + 1);
  e.open('Visual Deck View');
  frame();
  expect(e.canvases()).toEqual([2]);

  // Away for long and back: the same border, not a second one over it.
  e.open('Visual Database Display');
  frame(LOOKED_FOR + 1);
  e.open('Visual Deck View');
  frame();
  expect(e.canvases()).toEqual([2]);

  e.open('Visual Database Display');
  e.add('Tidecaller Adept');
  frame(LOOKED_FOR + 1);
  e.open('Visual Deck View');
  frame();
  expect(e.canvases()).toEqual([2, 2]);
  e.close();
});

it('dresses cards whose tab was left before a frame was drawn, and forgotten since, when it is shown again', async () => {
  const e = await editor();
  e.add('Dawn Recruit');
  e.open('Visual Deck View');
  const [tile] = e.tiles();
  e.open('Visual Database Display');
  frame(LOOKED_FOR + 1);
  // Nothing is waited for any more.
  expect(frames).toHaveLength(0);
  e.open('Visual Deck View');
  frame();
  expect(e.tiles()).toEqual([tile]);
  expect(e.canvases()).toEqual([2]);
  e.close();
});
