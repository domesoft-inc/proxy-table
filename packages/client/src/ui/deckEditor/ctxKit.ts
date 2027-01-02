// What a deck editor panel is handed in a test. Apart from testKit.ts because it loads the rules
// engine's card reader, which takes longer than most test files run.
import type { CardIndex } from '../../data/cardIndex.js';
import { createMemoryStore, type KeyValueStore } from '../../data/kvStore.js';
import type { FakeElement } from '../../testing/fakeDom.js';
import { ImageCache } from '../cardFace.js';
import { RulesReader } from './rulesRead.js';
import { EditorState } from './state.js';
import { manualTimers, testIndex } from './testKit.js';

/** What a panel is handed, on the fake DOM: a memory store, no pictures, toasts kept in a list. */
export function makeCtx(index: CardIndex = testIndex(), store: KeyValueStore = createMemoryStore()) {
  const timers = manualTimers();
  const state = new EditorState(index, store, timers);
  const toasts: string[] = [];
  const downloads: [string, string][] = [];
  const layer = document.createElement('div');
  const ctx = {
    state,
    images: new ImageCache(async () => null),
    reader: new RulesReader(index),
    layer,
    toast: (text: string) => void toasts.push(text),
    folderDecks: index,
    download: async (name: string, text: string) => downloads.push([name, text]) > 0,
  };
  return { ctx, state, timers, toasts, downloads, store, layer: layer as unknown as FakeElement };
}
