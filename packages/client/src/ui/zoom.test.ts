// The Card tab: its art can be made bigger than its text.
import { beforeEach, describe, expect, it } from 'vitest';
import { setPref } from '../prefs.js';
import { LAYOUT_PREF, loadPrefs } from './layout/sizes.js';
import type { FakeElement } from '../testing/fakeDom.js';
import { cardView, indexCard, lookup, useFakeDom } from '../testing/tableKit.js';
import type { Ui } from './uiTypes.js';
import { ZoomPanel } from './zoom.js';

useFakeDom(true);
beforeEach(() => setPref('zoomArt', undefined));

function all(el: FakeElement, cls: string): FakeElement[] {
  const own = el.classList.contains(cls) ? [el] : [];
  return [...own, ...el.childNodes.flatMap((c) => ('classList' in c ? all(c as FakeElement, cls) : []))];
}

const drake = indexCard('Lantern Drake', 'Creature — Drake', '{2}{U}', 'Flying, ward {2}\nWhen Lantern Drake enters, scry 1. Exile it if you have no first-strike.', { pt: '2/2' });

function zoom() {
  const ui = { index: lookup([drake]), images: { peek: () => null, load: () => Promise.resolve(null), markBroken: () => {}, markLoaded: () => {} }, view: { seat: 0 }, casts: new Map(), send: () => {} };
  const panel = new ZoomPanel(() => ui as unknown as Ui);
  panel.show(cardView('Lantern Drake'), 'hand');
  return panel.element as unknown as FakeElement;
}

describe('the card art', () => {
  const drag = (handle: FakeElement, from: number, to: number): void => {
    handle.dispatch('pointerdown', { button: 0, pointerId: 1, clientY: from, preventDefault: () => {} });
    handle.dispatch('pointermove', { pointerId: 1, clientY: to });
    handle.dispatch('pointerup', { pointerId: 1 });
  };

  it('grows when the bar under it is dragged down, stays that size, and double-click resets it', () => {
    const root = zoom();
    const bar = all(root, 'zoom-split')[0]!;
    expect(root.dataset.art).toBe('232');
    drag(bar, 300, 440);
    expect(root.dataset.art).toBe('332');
    expect(zoom().dataset.art).toBe('332');
    bar.dispatch('dblclick', {});
    expect(root.dataset.art).toBe('232');
    drag(bar, 300, -900);
    expect(root.dataset.art).toBe('140');
  });
});

describe('art wider than the side panel', () => {
  it('widens the panel with it, so one drag is enough', () => {
    setPref(LAYOUT_PREF, undefined);
    const root = zoom();
    Object.defineProperty(root, 'clientWidth', { value: 300 });
    const bar = all(root, 'zoom-split')[0]!;
    bar.dispatch('pointerdown', { button: 0, pointerId: 1, clientY: 0, preventDefault: () => {} });
    bar.dispatch('pointermove', { pointerId: 1, clientY: 28 }); // 232 -> 252: still fits
    expect(loadPrefs().side).toBeUndefined();
    bar.dispatch('pointermove', { pointerId: 1, clientY: 235 }); // 232 -> 400
    bar.dispatch('pointerup', { pointerId: 1 });
    expect(loadPrefs().side).toBe(424);
  });
});
