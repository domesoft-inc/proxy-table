// A mana code in any text the page writes ("{B}") is drawn as its coloured symbol.
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { asFake, type FakeElement, fakeGlobals, type FakeNode } from '../testing/fakeDom.js';
import { h, manaCostEl, setText } from './dom.js';

beforeAll(() => {
  for (const [name, value] of Object.entries(fakeGlobals())) vi.stubGlobal(name, value);
});

const elements = (node: FakeNode): FakeElement[] => ((node as FakeElement).childNodes ?? []).flatMap((c) => ('tagName' in c ? [c as FakeElement, ...elements(c)] : []));
const pips = (el: HTMLElement): [string, string][] => elements(asFake(el)).filter((e) => e.classList.contains('pip')).map((e) => [e.textContent ?? '', e.className]);

describe('mana codes in text', () => {
  it('draws each code as a symbol of its colour and keeps the words around it', () => {
    const el = h('p', null, 'Pay {2}{B}: add {G}.');
    expect(pips(el)).toEqual([
      ['2', 'pip pip-N'],
      ['B', 'pip pip-B'],
      ['G', 'pip pip-G'],
    ]);
    expect(el.textContent).toBe('Pay 2B: add G.');
  });

  it('draws hybrid, tap and unfamiliar braces', () => {
    const el = h('p', null, '{W/U}, {T}: see {the notes}');
    expect(pips(el)).toEqual([
      ['W/U', 'pip pip-H'],
      ['↷', 'pip pip-O'],
    ]);
    expect(el.textContent).toBe('W/U, ↷: see {the notes}');
  });

  it('keeps one element round the text, so a button that spaces its children does not split the words', () => {
    const button = h('button', null, 'Pay {R}');
    expect(asFake(button).childNodes).toHaveLength(1);
  });

  it('leaves a choice in a drop-down list as text, which is all it can hold', () => {
    expect(h('option', null, 'Add {U}').textContent).toBe('Add {U}');
  });

  it('draws them in text set later, without redrawing what has not changed', () => {
    const el = h('span', null, 'Pass');
    setText(el, 'Pay {W}');
    expect(pips(el)).toEqual([['W', 'pip pip-W']]);
    const drawn = asFake(el).childNodes[0];
    setText(el, 'Pay {W}');
    expect(asFake(el).childNodes[0]).toBe(drawn);
    setText(el, 'Pass');
    expect(pips(el)).toEqual([]);
    expect(el.textContent).toBe('Pass');
  });

  it('goes back to plain text that reads the same as the symbol did', () => {
    const el = h('span', null, '');
    setText(el, '{W}');
    setText(el, 'W');
    expect(pips(el)).toEqual([]);
    expect(el.textContent).toBe('W');
  });

  it('marks the symbols of a card cost by colour the same way', () => {
    expect(pips(manaCostEl('{1}{U}'))).toEqual([
      ['1', 'pip pip-N'],
      ['U', 'pip pip-U'],
    ]);
  });
});
