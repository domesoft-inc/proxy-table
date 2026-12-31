// A choice among cards that are not on the table (a library search, a graveyard): one question with
// the cards as pictures, in an order that says nothing about where they lie.
import type { Prompt } from '@proxytable/rules';
import { describe, expect, it, vi } from 'vitest';
import { demoIndex } from '../../demo/demoCards.js';
import { ImageCache } from '../cardFace.js';
import { asFake, FakeElement } from '../../testing/fakeDom.js';
import { fakeRules, obj, prompt, rulesUi, seatView } from '../../testing/rulesKit.js';
import { useFakeDom } from '../../testing/tableKit.js';
import { renderPrompt } from './promptPanel.js';

useFakeDom();

const inLibrary = (id: string, name: string) => obj(id, name, { zone: 'library' });
// The library's own order: a land, a creature, an instant, a land, a creature.
const library = [inLibrary('l1', 'Plains'), inLibrary('l2', 'Grave Whisperer'), inLibrary('l3', 'Ember Volley'), inLibrary('l4', 'Island'), inLibrary('l5', 'Dawn Recruit')];

function panel(body: Extract<Prompt['body'], { k: 'chooseObjects' }>) {
  const f = fakeRules(seatView({ revealed: library, myPrompt: prompt(body, { k: 'chooseObjects', objs: [] }) }));
  const draw = (): FakeElement => asFake(renderPrompt(ui, () => {})!);
  const ui = rulesUi(f.controller, { index: demoIndex(), images: new ImageCache(async () => null), rerender: () => (root = draw()) });
  let root = draw();
  return {
    ...f,
    get root() {
      return root;
    },
  };
}

const tiles = (root: FakeElement): FakeElement[] => root.elements().filter((el) => el.tagName === 'button' && el.className.includes('r-card'));
const names = (els: FakeElement[]): string[] => els.map((el) => el.find('name', (x) => x.className === 'r-card-name').textContent);
const search = { k: 'chooseObjects' as const, from: ['l1', 'l2', 'l4', 'l5'], min: 0, max: 1, text: 'Search your library' };

describe('choosing among cards in a library', () => {
  it('draws each as a picture, by type and then name, the ones that cannot be chosen last', () => {
    const p = panel(search);
    expect(names(tiles(p.root))).toEqual(['Dawn Recruit', 'Grave Whisperer', 'Island', 'Plains']);
    expect(names(p.root.elements().filter((el) => el.className === 'r-card off'))).toEqual(['Ember Volley']);
    expect(p.root.elements().some((el) => el.className.split(' ').includes('r-chips'))).toBe(false);
    expect(tiles(p.root).map((el) => el.dataset.n)).toEqual(['1', '2', '3', '4']);
  });

  it('a click on a picture picks it, and the big button sends the pick', () => {
    const p = panel(search);
    tiles(p.root)[2]!.click();
    expect(tiles(p.root)[2]!.className).toContain('on');
    p.controller.primary(null);
    expect(p.sent.at(-1)).toMatchObject({ action: { answer: { k: 'chooseObjects', objs: ['l4'] } } });
  });

  it('gives the number keys to what the filter leaves', () => {
    const p = panel(search);
    const box = p.root.find('filter', (el) => el.tagName === 'input');
    box.value = 'plains';
    box.dispatch('input');
    expect(tiles(p.root).filter((el) => !el.hidden).map((el) => el.dataset.n)).toEqual(['1']);
    expect(tiles(p.root).filter((el) => el.hidden).every((el) => el.dataset.n === undefined)).toBe(true);
  });

  it('keeps the cursor in the filter when the panel is drawn again', () => {
    const p = panel(search);
    const box = (): FakeElement => p.root.find('filter', (el) => el.tagName === 'input');
    (document as unknown as { activeElement: unknown }).activeElement = box();
    const focused: FakeElement[] = [];
    vi.spyOn(FakeElement.prototype, 'focus').mockImplementation(function (this: FakeElement) {
      focused.push(this);
    });
    tiles(p.root)[0]!.click();
    return Promise.resolve().then(() => expect(focused).toEqual([box()]));
  });

  it('shows cards being put back in their order, numbered', () => {
    const from = ['l1', 'l5'];
    const p = fakeRules(seatView({ revealed: [library[0]!, library[4]!], myPrompt: prompt({ k: 'chooseObjects', from, min: 2, max: 2, text: 'Put them back' }, { k: 'chooseObjects', objs: from }) }));
    const root = asFake(renderPrompt(rulesUi(p.controller, { index: demoIndex(), images: new ImageCache(async () => null), rerender: () => {} }), () => {})!);
    expect(names(tiles(root))).toEqual(['Plains #1', 'Dawn Recruit #2']);
  });

  it('shows the cards of a scry top first, as the ones left stay in that order', () => {
    const from = ['l1', 'l5'];
    const body = { k: 'chooseObjects' as const, from, min: 0, max: 2, text: 'Choose' };
    // Another card of the library is known from before.
    const p = fakeRules(seatView({ revealed: [library[0]!, library[4]!, library[2]!], myPrompt: { ...prompt(body, { k: 'chooseObjects', objs: [] }), title: 'scrying' } }));
    const root = asFake(renderPrompt(rulesUi(p.controller, { index: demoIndex(), images: new ImageCache(async () => null), rerender: () => {} }), () => {})!);
    expect(names(tiles(root))).toEqual(['Plains', 'Dawn Recruit']);
    expect(root.textContent).toContain('top first');
  });

  it('the filter hides what does not match and is kept when the panel is drawn again', () => {
    const p = panel(search);
    const box = (): FakeElement => p.root.find('filter', (el) => el.tagName === 'input');
    box().value = 'isl';
    box().dispatch('input');
    expect(names(tiles(p.root).filter((el) => !el.hidden))).toEqual(['Island']);
    tiles(p.root)[2]!.click();
    expect(box().value).toBe('isl');
    expect(names(tiles(p.root).filter((el) => !el.hidden))).toEqual(['Island']);
  });
});
