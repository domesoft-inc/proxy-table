import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { CardView } from '@proxytable/shared';
import { setPref } from '../prefs.js';
import type { FakeElement } from '../testing/fakeDom.js';
import { cardView, indexCard, lookup, useFakeDom } from '../testing/tableKit.js';
import { fillKeywordList, KEYWORD_PANEL_PREF, KeywordPanel, loadKeywordHelp, placeKeywords, setKeywordPanel } from './keywordPanel.js';
import { sectionsIn } from './settingsDialog.js';
import './hoverZoom.js';
import type { Ui } from './uiTypes.js';

useFakeDom();
beforeEach(async () => void (await loadKeywordHelp()));
afterEach(() => setPref(KEYWORD_PANEL_PREF, undefined));

const viewport = { width: 1600, height: 900 };
const small = { left: 600, top: 300, width: 100, height: 140 };
const large = { left: 712, top: 146, width: 320, height: 448 };
const index = lookup([
  indexCard('Lantern Moth', 'Creature — Moth', '{1}{U}', 'Flying, ward {2}\nWhen Lantern Moth enters, scry 2.'),
  indexCard('Plain Moth', 'Creature — Moth', '{U}', 'When Plain Moth enters, draw a card.'),
]);
const ui = (rules?: unknown) => ({ index, rules }) as unknown as Pick<Ui, 'index' | 'rules'>;
const panels = (): FakeElement[] => (document.body as unknown as FakeElement).elements().filter((e) => e.classList.contains('kw-help'));
const names = (el: FakeElement): string[] => el.elements().filter((e) => e.tagName === 'strong').map((e) => e.textContent);
const show = (card: CardView, panel = new KeywordPanel(), rules?: unknown): FakeElement | undefined => {
  panel.show(ui(rules), card, large, small, viewport);
  return panels()[0];
};
/** As if every box were 100 high and the "more" line 20. */
const tall = (el: HTMLElement): number => Array.from(el.childNodes).reduce((sum, c) => sum + ((c as HTMLElement).className === 'kw-help-more' ? 20 : 100), 0);

describe('where the panel goes', () => {
  const inside = (at: { left: number; width: number } | null, width: number): void => {
    expect(at!.left).toBeGreaterThanOrEqual(0);
    expect(at!.left + at!.width).toBeLessThanOrEqual(width);
  };

  it('is beside the enlarged card, away from the small one', () => {
    expect(placeKeywords(large, small, viewport)).toEqual({ left: 712 + 320 + 8, width: 211 });
    // The enlarged card on the left of the small one: further left.
    const at = placeKeywords({ ...large, left: 1000 }, { ...small, left: 1400 }, viewport)!;
    expect(at.left + at.width).toBe(1000 - 8);
  });

  it('is past the small card when there is no room on the outer side', () => {
    const at = placeKeywords({ ...large, left: 1260 }, { ...small, left: 1148 }, viewport)!;
    expect(at.left + at.width).toBe(1148 - 8);
  });

  it('is beside the copy above a card in the hand', () => {
    expect(placeKeywords({ ...large, left: 490 }, { ...small, top: 750 }, viewport)!.left).toBe(490 + 320 + 8);
    expect(placeKeywords({ ...large, left: 1272 }, { ...small, left: 1490, top: 750 }, viewport)!.left).toBe(1272 - 8 - 211);
  });

  it('is never off the screen, and is left out where there is no room', () => {
    for (const width of [640, 800, 1000, 1366]) for (let left = 0; left + 100 <= width; left += 50) {
      const preview = { ...large, width: 280, left: left + 112 + 280 <= width - 8 ? left + 112 : Math.max(8, left - 292) };
      const at = placeKeywords(preview, { ...small, left }, { width, height: 700 });
      if (!at) continue;
      inside(at, width);
      expect(at.left >= preview.left + preview.width || at.left + at.width <= preview.left).toBe(true);
    }
    expect(placeKeywords({ ...large, left: 60 }, { ...small, left: 200, top: 700 }, { width: 440, height: 900 })).toBeNull();
  });
});

describe('the keyword panel', () => {
  it('names each keyword with what it means under it, symbols drawn, and takes nothing from the pointer\'s card', () => {
    const el = show(cardView('Lantern Moth'))!;
    expect(names(el)).toEqual(['Flying', 'Ward 2', 'Scry 2']);
    expect(el.childNodes.map((c) => (c as FakeElement).className)).toEqual(['kw-help-entry', 'kw-help-entry', 'kw-help-entry']);
    expect(el.elements().filter((e) => e.classList.contains('pip')).map((e) => e.textContent)).toEqual(['2', '2']);
    expect(el.textContent).toContain('except by creatures with flying or reach');
    expect(el.style).toMatchObject({ left: '1040px', top: '146px', width: '211px' });
  });

  it('is not there for a card without keywords, a card nobody knows, or a hidden card', () => {
    expect(show(cardView('Plain Moth'))).toBeUndefined();
    expect(show(cardView('Nameless Thing'))).toBeUndefined();
    const object = () => ({ zone: 'battlefield', kind: 'card', rules: { keywords: ['flying'], abilities: [], types: ['creature'], subtypes: [] } });
    expect(show(cardView('x', { ref: null, faceDown: true }), undefined, { object })).toBeUndefined();
  });

  it('shows as many as fit and says how many more there are', () => {
    const panel = new KeywordPanel('', tall);
    panel.show(ui(), cardView('Lantern Moth'), { ...large, top: 8 }, small, { width: 1600, height: 250 });
    expect(names(panels()[0]!)).toEqual(['Flying', 'Ward 2']);
    expect((panels()[0]!.childNodes.at(-1) as FakeElement).className).toBe('kw-help-more');
    expect(panels()[0]!.textContent).toMatch(/\+1 more$/);
    // All three fit here, once the panel is moved up from the card's top.
    panel.show(ui(), cardView('Lantern Moth'), { ...large, top: 200 }, small, { width: 1600, height: 400 });
    expect(names(panels()[0]!)).toHaveLength(3);
    expect(panels()[0]!.style.top).toBe('92px');
  });

  it('cuts off a single explanation taller than the window, and stays on the screen', () => {
    const at = (card: string, height: number): FakeElement => {
      new KeywordPanel('', tall).show(ui(), cardView(card), { ...large, top: 60 }, small, { width: 1600, height });
      return panels().at(-1)!;
    };
    const el = at('Lantern Moth', 90);
    expect(names(el)).toEqual(['Flying']);
    expect(el.textContent).toMatch(/\+2 more$/);
    expect([el.classList.contains('cut'), el.style.maxHeight, el.style.top]).toEqual([true, '74px', '8px']);
    expect(at('Lantern Moth', 900).classList.contains('cut')).toBe(false);
  });

  it('lists what a permanent was given in a rules game', () => {
    const card = cardView('Plain Moth');
    const object = (id: string) => (id === card.iid ? { zone: 'battlefield', kind: 'card', rules: { keywords: ['trample'], abilities: [], types: ['creature'], subtypes: ['moth'] } } : undefined);
    expect(names(show(card, undefined, { object })!)).toEqual(['Trample']);
  });

  it('goes when the card does, one at a time', () => {
    const panel = new KeywordPanel();
    show(cardView('Lantern Moth'), panel);
    show(cardView('Lantern Moth'), panel);
    expect(panels()).toHaveLength(1);
    panel.hide();
    expect(panels()).toEqual([]);
  });

  it('can be turned off in the settings, beside the enlarged card\'s own switch', () => {
    const body = document.createElement('div');
    sectionsIn('board').find((s) => s.id === 'hover-zoom')!.render(body);
    const box = (body as unknown as FakeElement).elements().filter((e) => e.tagName === 'input')[1]!;
    expect(box.checked).toBe(true);
    box.checked = false;
    box.dispatch('change');
    expect(show(cardView('Lantern Moth'))).toBeUndefined();
    setKeywordPanel(true);
    expect(show(cardView('Lantern Moth'))).toBeDefined();
  });

  it('fills the deck editor\'s list the same way, and empties it', () => {
    const el = document.createElement('div');
    fillKeywordList(el, index as unknown as Ui['index'], index.byName.get('Lantern Moth')!);
    expect(names(el as unknown as FakeElement)).toEqual(['Flying', 'Ward 2', 'Scry 2']);
    fillKeywordList(el, index as unknown as Ui['index'], null);
    expect(el.childNodes).toHaveLength(0);
  });
});
