// What the cards of the deck view wear while its tab is not the one on the screen.
import { beforeEach, expect, it, vi } from 'vitest';
import { createMemoryStore } from '../../data/kvStore.js';
import { asFake, type FakeElement } from '../../testing/fakeDom.js';
import { useFakeDom } from '../../testing/tableKit.js';
import { openDeckEditor } from './index.js';
import { flush, manualTimers, testIndex } from './testKit.js';

const dressed = vi.hoisted(() => [] as unknown[]);
vi.mock('../../cosmetics/worn.js', async (original) => ({ ...(await original<object>()), dress: (el: unknown) => void dressed.push(el) }));

useFakeDom();
beforeEach(() => void dressed.splice(0));

it('dresses cards drawn while another tab was open when the deck view is shown, each once', async () => {
  const host = document.createElement('div');
  const close = openDeckEditor(host, { index: testIndex(), store: createMemoryStore(), onClose: () => {}, timers: manualTimers() });
  await flush();
  const root = asFake(host).find('editor', (x) => x.classList.contains('de'));
  const tiles = (): FakeElement[] => root.elements().filter((x) => x.classList.contains('de-stack-card'));
  const add = (name: string): void => {
    const search = root.find('search', (x) => x.classList.contains('de-search'));
    search.value = name;
    search.dispatch('input');
    search.dispatch('keydown', { key: 'Enter', ctrlKey: false, metaKey: false, altKey: false, shiftKey: false });
  };
  // An empty deck opens at the database.
  add('Dawn Recruit');
  expect(dressed).toEqual([]);
  root.button('Visual Deck View').click();
  expect(tiles()).toHaveLength(1);
  expect(dressed).toEqual(tiles());

  root.button('Visual Database Display').click();
  root.button('Visual Deck View').click();
  expect(dressed).toHaveLength(1);

  root.button('Visual Database Display').click();
  add('Tidecaller Adept');
  expect(dressed).toHaveLength(1);
  root.button('Visual Deck View').click();
  expect(tiles()).toHaveLength(2);
  expect(dressed.slice(1)).toEqual(tiles());
  close();
});
