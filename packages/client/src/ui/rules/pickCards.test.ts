// A question about cards that are not on the table is one window: the cards as pictures inside the
// question, by name for a search, with the library panel kept away.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Prompt } from '@proxytable/rules';
import type { FakeElement } from '../../testing/fakeDom.js';
import { mountRulesView, obj, prompt, rulesPlayer, seatView } from '../../testing/rulesKit.js';
import { useFakeDom } from '../../testing/tableKit.js';

import { keepsPicture } from './pickCards.js';

useFakeDom();

const lib = (id: string, name: string) => obj(id, name, { zone: 'library' });
const LIBRARY = [lib('l1', 'Plains'), lib('l2', 'Grave Whisperer'), lib('l3', 'Forest'), lib('l4', 'Dawn Recruit'), lib('l5', 'Amber Idol')];
type Choose = Extract<Prompt['body'], { k: 'chooseObjects' }>;

let table: ReturnType<typeof mountRulesView> | null = null;
let asked = 0;
const ask = (title: string, body: Partial<Choose>, extra: Parameters<typeof seatView>[0] = {}) => {
  const p: Prompt = { ...prompt({ k: 'chooseObjects', from: ['l1', 'l2', 'l3', 'l4'], min: 0, max: 1, text: 'Choose up to 1 of these from your library.', ...body }, { k: 'chooseObjects', objs: [] }), title, id: 'pick' + asked++ }; // a question's id is its own
  const view = seatView({ revealed: LIBRARY, players: [rulesPlayer(0), rulesPlayer(1)], myPrompt: p, ...extra });
  table = mountRulesView(view);
  return { t: table, view };
};
beforeEach(() => {
  table = null;
});
afterEach(() => table?.close());

const has = (name: string) => (el: FakeElement): boolean => el.classList.contains(name);
const tiles = (root: FakeElement): FakeElement[] => root.elements().filter(has('r-pick-card'));
const ids = (root: FakeElement): (string | undefined)[] => tiles(root).map((el) => el.elements().find(has('card'))?.dataset.iid);
const panelHidden = (root: FakeElement): boolean => root.find('look panel', has('look-panel')).hidden;
const box = (root: FakeElement): FakeElement => root.find('filter', has('r-pick-filter'));

describe('choosing cards that are not on the table', () => {
  it('shows a search as pictures in the question, by name, and keeps the library panel away', () => {
    const { t } = ask('searching their library', {});
    expect(ids(t.root)).toEqual(['l4', 'l3', 'l2', 'l1']);
    expect(tiles(t.root).map((el) => el.dataset.n)).toEqual(['1', '2', '3', '4']);
    expect(panelHidden(t.root)).toBe(true);
    expect(t.root.elements().filter(has('r-chip'))).toEqual([]);
  });

  it('keeps nothing of the question, and so of the table, once it is answered or the table is closed', () => {
    const first = ask('searching their library', {});
    expect(keepsPicture()).toBe(true);
    first.t.arrive({ t: 'rulesView', view: seatView({ v: 9 }), v: 9 });
    expect(keepsPicture()).toBe(false);
    first.t.close();
    const second = ask('searching their library', {});
    expect(keepsPicture()).toBe(true);
    second.t.close();
    expect(keepsPicture()).toBe(false);
  });

  it('lists a search the same way whatever order the library is in', () => {
    const first = ask('searching their library', {});
    const order = ids(first.t.root);
    first.t.close();
    expect(ids(ask('searching their library', { from: ['l4', 'l2', 'l1', 'l3'] }, { revealed: [...LIBRARY].reverse() }).t.root)).toEqual(order);
  });

  it('picks by a click on the picture and by the number key, and sends the pick', () => {
    const { t } = ask('searching their library', {});
    tiles(t.root)[1]!.elements().find(has('card'))!.click({ clientX: 1, clientY: 1 });
    expect(t.root.textContent).toContain('Chosen: Forest');
    tiles(t.root)[0]!.click(); // what the key 1 presses
    expect(t.root.textContent).toContain('Chosen: Dawn Recruit');
    t.primary().click();
    expect(t.sent.at(-1)).toMatchObject({ action: { t: 'answer', answer: { k: 'chooseObjects', objs: ['l4'] } } });
  });

  it('filters by name, and keeps what was typed and what was picked', () => {
    const { t } = ask('searching their library', {});
    tiles(t.root)[0]!.click();
    box(t.root).value = 'forest';
    box(t.root).dispatch('input');
    expect(ids(t.root)).toEqual(['l3']);
    expect(t.root.textContent).toContain('Chosen: Dawn Recruit');
    tiles(t.root)[0]!.click();
    expect(box(t.root).value).toBe('forest');
    expect(t.root.textContent).toContain('Chosen: Forest');
  });

  it('shows the rest of the library when asked, not to be chosen', () => {
    const { t } = ask('searching their library', {});
    const all = t.root.find('show all', (el) => el.tagName === 'input' && el.type === 'checkbox' && has('r-pick-all')(el.parentNode as FakeElement));
    all.checked = true;
    all.dispatch('change');
    expect(ids(t.root)).toEqual(['l4', 'l3', 'l2', 'l1', 'l5']);
    expect(tiles(t.root)[4]!.tagName).toBe('div');
  });

  it('keeps the order of cards looked at, and shows those that cannot be taken', () => {
    const { t } = ask('looking at the top of their library', { from: ['l3', 'l1'] });
    // The engine lists a library from the bottom up: l5 is the top card.
    expect(ids(t.root)).toEqual(['l5', 'l4', 'l3', 'l2', 'l1']);
    expect(tiles(t.root).map((el) => el.tagName)).toEqual(['div', 'div', 'button', 'div', 'button']);
  });

  it('keeps that order also when every card looked at can be taken, in whatever order the engine names them', () => {
    const three = LIBRARY.slice(0, 3);
    expect(ids(ask('choosing for an effect', { from: ['l1', 'l2', 'l3'] }, { revealed: three }).t.root)).toEqual(['l3', 'l2', 'l1']);
  });

  it('shows the cards looked at also when none can be taken, whatever the question is called', () => {
    const { t } = ask('choosing a card to cast', { from: [], max: 0, text: 'You are looking at these cards. None of them can be cast.' }, { revealed: LIBRARY.slice(0, 3) });
    expect(ids(t.root)).toEqual(['l3', 'l2', 'l1']);
    expect(panelHidden(t.root)).toBe(true);
  });

  it('says that cards looked at lie top first, and nothing of the kind for a search', () => {
    expect(ask('scrying', { from: ['l1', 'l2'], max: 2 }, { revealed: LIBRARY.slice(0, 2) }).t.root.textContent).toContain('2 cards, top first');
    table?.close();
    expect(ask('searching their library', {}).t.root.textContent).not.toContain('top first');
  });

  it('numbers the picks in their order when there may be several, and again when one is taken back', () => {
    const { t } = ask('searching their library', { max: 3 });
    const said = (): string[] => tiles(t.root).map((el) => /chosen #\d/.exec(el.textContent)?.[0] ?? '');
    tiles(t.root)[2]!.click();
    tiles(t.root)[0]!.click();
    expect(said()).toEqual(['chosen #2', '', 'chosen #1', '']);
    tiles(t.root)[2]!.click();
    expect(said()).toEqual(['chosen #1', '', '', '']);
  });

  it('leaves the tiles on the page when the table is drawn again', () => {
    const { t, view } = ask('searching their library', {});
    const before = tiles(t.root);
    // The same state again, as after a chat line or a card pointed at.
    t.arrive({ t: 'rulesView', view: { ...view }, v: view.v });
    expect(tiles(t.root).every((el, i) => el === before[i])).toBe(true);
    expect(ids(t.root)).toEqual(['l4', 'l3', 'l2', 'l1']);
  });

  it('goes on without a card that was moved by hand meanwhile', () => {
    expect(ids(ask('searching their library', { from: ['l1', 'l2', 'gone'] }).t.root)).toEqual(['l2', 'l1']);
  });

  it('offers no known card of the library while only the graveyard is searched', () => {
    const { t } = ask('searching their graveyard', { from: ['g1'] }, { revealed: [lib('l1', 'Swamp')], graveyards: [[obj('g1', 'Plains', { zone: 'graveyard' })], []] });
    expect(t.root.find('show all', has('r-pick-all')).hidden).toBe(true);
  });

  it('says so when a search finds nothing', () => {
    const { t } = ask('searching their library', { from: [], max: 0 });
    expect(t.root.textContent).toContain('No card here can be chosen.');
    expect(panelHidden(t.root)).toBe(true);
  });

  it('does not bring the library panel up once the question is answered', () => {
    const { t, view } = ask('scrying', { from: ['l1', 'l2'] }, { revealed: LIBRARY.slice(0, 2) });
    t.arrive({ t: 'rulesView', view: { ...view, myPrompt: null, v: 6 }, v: 6 });
    expect(panelHidden(t.root)).toBe(true);
  });

  it('shows the library that is searched, and not what is known of the player\'s own', () => {
    const theirs = [obj('o1', 'Plains', { zone: 'library', owner: 1 }), obj('o2', 'Amber Idol', { zone: 'library', owner: 1 }), obj('o3', 'Forest', { zone: 'library', owner: 1 })];
    const { t } = ask('looking at the top of a library', { from: ['o3', 'o1'] }, { revealed: [lib('l1', 'Swamp'), ...theirs] });
    expect(ids(t.root)).toEqual(['o3', 'o2', 'o1']);
  });

  it('covers an open library panel for a question about other cards, and gives it back after', () => {
    const { t, view } = ask('choosing a card', { from: ['g1'] }, { revealed: [lib('l1', 'Swamp')], graveyards: [[obj('g1', 'Plains', { zone: 'graveyard' })], []] });
    expect(ids(t.root)).toEqual(['g1']);
    expect(panelHidden(t.root)).toBe(true);
    t.arrive({ t: 'rulesView', view: { ...view, myPrompt: null, v: 6 }, v: 6 });
    expect(panelHidden(t.root)).toBe(false);
  });

  it('leaves cards in the hand to be clicked in the hand', () => {
    const { t } = ask('choosing what to discard', { from: ['h1'] }, { revealed: [], hand: [obj('h1', 'Plains', { zone: 'hand' })] });
    expect(tiles(t.root)).toEqual([]);
    expect(t.root.button('Plains').className).toContain('r-chip');
  });
});
