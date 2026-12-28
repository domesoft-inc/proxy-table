// Behaviour a code review found wrong in the deck editor, one test each.
import { describe, expect, it, vi } from 'vitest';
import { createMemoryStore } from '../../data/kvStore.js';
import { CACHE_VERSION } from '../../data/cardIndex.js';
import { tokenArt } from '../../data/tokenArt.js';
import { FakeElement, asFake } from '../../testing/fakeDom.js';
import { indexCard, useFakeDom } from '../../testing/tableKit.js';
import { heatmap } from './charts.js';
import { CompareView } from './compareView.js';
import { DbView } from './dbView.js';
import { buildReport, type ReportRow } from './deckReport.js';
import { DeckView } from './deckView.js';
import { importDeckFiles } from './dialogs.js';
import { MAIN, SIDE, MAYBE, commandersOf, entryKey } from './model.js';
import { RecordView } from './recordView.js';
import { SampleHand, handSummary } from './sampleHand.js';
import { CARDS, cardNamed, flush, makeCtx, testIndex } from './testKit.js';

useFakeDom();

const made_ = (name: string, typeLine: string, extra: Parameters<typeof indexCard>[4] = {}, cost = '', text = '') => indexCard(name, typeLine, cost, text, extra);
const row = (card: ReportRow['card'], count: number, extra: Partial<ReportRow> = {}): ReportRow => ({ card, set: '', num: '', count, ...extra });
const all = (root: FakeElement, cls: string): FakeElement[] => root.elements().filter((e) => e.classList.contains(cls));
const pick = (select: FakeElement, value: string): void => {
  (select as unknown as { value: string }).value = value;
  select.dispatch('change');
};

it('restores the chosen token art with the settings', async () => {
  const store = createMemoryStore();
  await store.set('deckeditor:prefs', { tokenArt: { Spirit: { set: 'ZZB', num: '2' } } });
  await makeCtx(testIndex(), store).state.loadPrefs();
  expect(tokenArt('Spirit')).toEqual({ set: 'ZZB', num: '2' });
});
