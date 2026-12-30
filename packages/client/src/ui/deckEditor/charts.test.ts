// The charts of the analytics tab on the fake DOM.
import { describe, expect, it, vi } from 'vitest';
import { asFake } from '../../testing/fakeDom.js';
import { useFakeDom } from '../../testing/tableKit.js';
import { heatmap } from './charts.js';

useFakeDom();

describe('the table of numbers', () => {
  it('opens a table cell from a button', () => {
    const open = vi.fn();
    const table = asFake(heatmap('', ['1'], [{ head: ['W'], cells: [{ text: '3', strength: 1, title: 'Three cards', open }] }], { tip: () => {}, drill: () => {} }));
    table.button('3').click();
    expect(open).toHaveBeenCalledOnce();
  });
});
