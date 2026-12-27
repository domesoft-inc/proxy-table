import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CardView } from '@proxytable/shared';
import { asElement, fakeGlobals, FakeElement } from '../../testing/fakeDom.js';
import { cardView, indexCard, lookup } from '../../testing/tableKit.js';
import type { Ui } from '../uiTypes.js';

let body: FakeElement;
let fx: typeof import('./card.js');
let worn: typeof import('../../cosmetics/worn.js');

const ui = { index: lookup([indexCard('Sky Runner', 'Creature', '{1}{W}', 'Flying, haste'), indexCard('Plain Bear', 'Creature', '{1}{G}', '')]) } as unknown as Ui;
const layers = (el: FakeElement): string[] => el.elements().filter((c) => c.classList.contains('fx')).map((c) => c.className);
const icons = (el: FakeElement): number => el.elements().filter((c) => c.classList.contains('kwicon')).length;
const looks = (el: FakeElement): string[] => el.className.split(' ').filter((c) => c.startsWith('has-fx-'));
function shown(name: string, view: CardView = cardView(name)): FakeElement {
  const el = new FakeElement('div');
  el.className = 'card';
  body.append(el);
  fx.showKeywords(ui, asElement(el), view, 'battlefield', false);
  return el;
}

beforeEach(async () => {
  const globals = fakeGlobals();
  body = globals.document.body;
  Object.assign(globals.document, { querySelectorAll: () => body.elements().filter((el) => el.classList.contains('card') && el.dataset.fx !== undefined) });
  for (const [name, value] of Object.entries(globals)) vi.stubGlobal(name, value);
  vi.resetModules();
  worn = await import('../../cosmetics/worn.js');
  fx = await import('./card.js');
  worn.setEffectsOn(true);
});
afterEach(() => {
  worn.setEffectsOn(true);
  vi.unstubAllGlobals();
});

describe('keyword looks and the "Card effects" setting', () => {
  it('draws the looks of a card with printed keywords, and nothing on one without', () => {
    const flyer = shown('Sky Runner');
    expect(looks(flyer)).toEqual(['has-fx-flying', 'has-fx-haste']);
    expect(layers(flyer)).toEqual(['fx fx-flying', 'fx fx-haste']);
    expect(icons(flyer)).toBe(2);
    expect(shown('Plain Bear').childNodes).toHaveLength(0);
  });

  it('draws only the icons while the effects are off', () => {
    worn.setEffectsOn(false);
    const flyer = shown('Sky Runner');
    expect(looks(flyer)).toEqual([]);
    expect(layers(flyer)).toEqual([]);
    expect(flyer.elements().some((c) => c.classList.contains('kwfx'))).toBe(false);
    expect(icons(flyer)).toBe(2);
  });

  it('takes the looks off the cards on the table the moment the effects are turned off', () => {
    const [one, two] = [shown('Sky Runner'), shown('Sky Runner')];
    worn.setEffectsOn(false);
    for (const el of [one, two]) {
      expect(looks(el)).toEqual([]);
      expect(layers(el)).toEqual([]);
      expect(icons(el)).toBe(2);
    }
  });

  it('puts them back when the card is next drawn with the effects on, and not twice', () => {
    const view = cardView('Sky Runner');
    const el = shown('Sky Runner', view);
    worn.setEffectsOn(false);
    fx.showKeywords(ui, asElement(el), view, 'battlefield', false);
    expect(layers(el)).toEqual([]);
    expect(icons(el)).toBe(2);
    worn.setEffectsOn(true);
    fx.showKeywords(ui, asElement(el), view, 'battlefield', false);
    fx.showKeywords(ui, asElement(el), view, 'battlefield', false);
    expect(layers(el)).toEqual(['fx fx-flying', 'fx fx-haste']);
    expect(icons(el)).toBe(2);
  });
});
