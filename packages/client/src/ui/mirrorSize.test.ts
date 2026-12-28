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
