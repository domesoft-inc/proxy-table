// A list scrolled part way: the player's window and the watcher's copy of it must number the same
// choices, or the pointer lands on another card's button.
import { describe, expect, it, vi } from 'vitest';
import { capture, choicesIn } from './mirror.js';
import type { MirrorNode } from '@proxytable/shared';

interface Box { tagName: string; className: string; dataset: object; hidden: boolean; childNodes: Box[]; children: Box[]; parentElement: Box | null; textContent: string; scrollTop: number; scrollHeight: number; clientHeight: number; [key: string]: unknown }

/** An element from `top` to `bottom` on screen. */
function box(tag: string, cls: string, top: number, bottom: number, ...children: Box[]): Box {
  const el: Box = {
    tagName: tag, className: cls, dataset: {}, hidden: false, childNodes: children, children, parentElement: null, textContent: cls, scrollTop: 0, scrollHeight: 0, clientHeight: 0,
    getBoundingClientRect: () => ({ top, bottom, left: 0, width: 100, height: bottom - top }),
    closest: (selector: string) => (selector === '[hidden]' ? null : selector.includes('.look-panel') ? panelOf(el) : null),
    contains: () => true,
  };
  for (const child of children) child.parentElement = el;
  return el;
}
const panelOf = (el: Box): Box | null => (el.className === 'look-panel' ? el : el.parentElement && panelOf(el.parentElement));
const all = (el: Box): Box[] => el.childNodes.flatMap((c) => [c, ...all(c)]);
const buttons = (node: MirrorNode): number => (node.g === 'button' ? 1 : 0) + (node.k ?? []).reduce((n, child) => n + buttons(child), 0);

describe("the player's card width", () => {
  it('keeps its fraction of a pixel: rounded up, the copy would wrap its rows differently', () => {
    const panel = box('DIV', 'look-panel', 0, 400);
    const card = { offsetWidth: 104 };
    Object.assign(panel, { querySelectorAll: () => [], querySelector: () => card });
    vi.stubGlobal('getComputedStyle', (el: unknown) => (el === card ? { width: '103.5px' } : { overflowY: 'visible', paddingTop: '0px' }));
    const sent = capture({ querySelectorAll: () => [panel] } as unknown as Document, { width: 800, height: 600 });
    vi.unstubAllGlobals();
    expect(sent[0]!.card).toBe(103.5);
  });
});

describe('a list scrolled part way', () => {
  it('numbers on the player\'s window every button the copy has, and no other', () => {
    // The grid shows 100 to 300. One tile is partly above it: its first button is out of sight, its second is not.
    const gone = box('BUTTON', 'hand', 60, 80);
    const seen = box('BUTTON', 'exile', 110, 130);
    const tile = box('DIV', 'look-tile', 20, 140, box('DIV', 'look-btns', 60, 130, gone, seen));
    const above = box('DIV', 'look-tile', 0, 40, box('BUTTON', 'far', 10, 30));
    const grid = box('DIV', 'card-grid', 100, 300, above, tile);
    Object.assign(grid, { scrollHeight: 900, clientHeight: 200 });
    const panel = box('DIV', 'look-panel', 0, 400, grid);
    Object.assign(panel, { querySelectorAll: () => all(panel).filter((el) => el.tagName === 'BUTTON') });
    vi.stubGlobal('getComputedStyle', () => ({ overflowY: 'auto', paddingTop: '0px' }));

    const sent = capture({ querySelectorAll: () => [panel] } as unknown as Document, { width: 800, height: 600 });
    const numbered = choicesIn(panel as unknown as Element);
    vi.unstubAllGlobals();

    expect(numbered).toHaveLength(buttons(sent[0]!.node));
    expect(numbered).toEqual([gone, seen]);
  });
});
