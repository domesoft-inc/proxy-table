// A watched player's window is laid out at the player's own size and then scaled, so that its cards
// wrap into the same rows on a watcher's screen of another size.
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { parseMirror, type MirrorPanel } from '@proxytable/shared';
import { asFake, type FakeElement, fakeGlobals } from '../testing/fakeDom.js';
import { MirrorLayer } from './mirror.js';

beforeAll(() => {
  for (const [name, value] of Object.entries(fakeGlobals())) vi.stubGlobal(name, value);
  vi.stubGlobal('innerWidth', 800);
  vi.stubGlobal('innerHeight', 900);
});

/** The player's window is 1600 by 900: their panel is 800 by 450 there. */
const panel: MirrorPanel = { x: 0.25, y: 0.1, w: 0.5, h: 0.5, vw: 1600, vh: 900, card: 102, node: { g: 'div', c: 'look-panel' } };
const styleOf = (layer: MirrorLayer): Record<string, string> => (asFake(layer.element).childNodes[0] as FakeElement).style;

describe('a mirrored window', () => {
  it("is laid out at the player's size and card size, then shrunk to the watcher's screen", () => {
    const layer = new MirrorLayer();
    layer.show([panel], 'Ann', () => document.createElement('div'));
    const style = styleOf(layer);
    expect([style['width'], style['maxHeight']]).toEqual(['800px', '450px']);
    expect(style['transform']).toBe('scale(0.5)');
    expect(style['--pt-card-w']).toBe('102px');
  });

  it("stays over the watcher's table, clear of their side panel", () => {
    // Both side panels are 300 wide: the tables are 1300 on the player's screen and 500 on the watcher's.
    const side = { getBoundingClientRect: () => ({ width: 300 }) };
    Object.assign(document, { querySelector: (selector: string) => (selector === 'aside.side' ? side : null) });
    const layer = new MirrorLayer();
    layer.show([{ ...panel, x: 0, w: 0.8125 }], 'Ann', () => document.createElement('div'));
    Object.assign(document, { querySelector: undefined });
    // The whole of the player's table, so the whole of the watcher's.
    expect([styleOf(layer)['left'], styleOf(layer)['width'], styleOf(layer)['transform']]).toEqual(['0px', '1300px', `scale(${500 / 1300})`]);
  });

  it('a drop-down shows the option the player picked', () => {
    const layer = new MirrorLayer();
    layer.show([{ ...panel, node: { g: 'div', c: 'fix-panel', k: [{ g: 'select', v: 'Create tokens' }] } }], 'Ann', () => document.createElement('div'));
    const select = asFake(layer.element).elements().find((el) => el.tagName === 'select')!;
    expect(select.elements().filter((el) => el.tagName === 'option').map((el) => el.textContent)).toEqual(['Create tokens']);
  });

  it('a menu is shown whole, however tall its copy turns out, and kept on the screen', () => {
    const layer = new MirrorLayer();
    layer.show([{ ...panel, node: { g: 'div', c: 'menu' } }], 'Ann', () => document.createElement('div'));
    const item = asFake(layer.element).childNodes[0] as FakeElement;
    expect(item.style['maxHeight']).toBe('none');
    Object.assign(item, { getBoundingClientRect: () => ({ top: 700, bottom: 1000, height: 300 }) });
    layer.show([{ ...panel, node: { g: 'div', c: 'menu' } }], 'Ann', () => document.createElement('div'));
    expect(item.style['top']).toBe('596px');
  });

  it('is placed again only when the player\'s windows or this screen changed, not at every move of a pointer', () => {
    const layer = new MirrorLayer();
    const show = (p = panel) => layer.show([p], 'Ann', () => document.createElement('div'));
    show();
    // Whatever a pointer message brings, the copy is not written to again.
    styleOf(layer)['width'] = 'untouched';
    show();
    show();
    expect(styleOf(layer)['width']).toBe('untouched');
    // The watcher's window is made larger.
    vi.stubGlobal('innerWidth', 1600);
    show();
    vi.stubGlobal('innerWidth', 800);
    expect([styleOf(layer)['width'], styleOf(layer)['transform']]).toEqual(['800px', 'scale(1)']);
    show();
    expect(styleOf(layer)['transform']).toBe('scale(0.5)');
    // The player moved the window.
    show({ ...panel, x: 0.5 });
    expect(styleOf(layer)['left']).toBe('50%');
  });

  it('follows the watcher\'s own side panel when that alone moves', () => {
    let top = 100;
    const rail = { getBoundingClientRect: () => ({ left: 500, top, width: 300, height: 40, bottom: top + 40 }) };
    Object.assign(document, { querySelector: (selector: string) => (selector === 'aside.side .rail-tabs' ? rail : null) });
    const layer = new MirrorLayer();
    const show = () => layer.show([{ ...panel, node: { g: 'div', c: 'rail-tabs' } }], 'Ann', () => document.createElement('div'));
    show();
    expect(styleOf(layer)['top']).toBe('100px');
    top = 160;
    show();
    Object.assign(document, { querySelector: undefined });
    expect(styleOf(layer)['top']).toBe('160px');
  });

  it('is drawn as fractions of the screen when the player did not say their size', () => {
    const layer = new MirrorLayer();
    const { vw: _w, vh: _h, card: _c, ...plain } = panel;
    layer.show([plain], 'Ann', () => document.createElement('div'));
    expect([styleOf(layer)['width'], styleOf(layer)['transform']]).toEqual(['50%', '']);
  });

  it('keeps the sizes through the server, and refuses nonsense', () => {
    expect(parseMirror([panel])).toEqual([panel]);
    for (const bad of [{ vw: 0 }, { vh: 1e9 }, { card: 'wide' }]) expect(parseMirror([{ ...panel, ...bad }])).toBeUndefined();
  });
});
