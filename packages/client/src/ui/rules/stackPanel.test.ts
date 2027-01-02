// The stack in the side panel: whose each item is.
import { describe, expect, it } from 'vitest';
import type { StackItemView } from '@proxytable/rules';
import { asFake } from '../../testing/fakeDom.js';
import { useFakeDom } from '../../testing/tableKit.js';
import { StackPanel } from './stackPanel.js';

useFakeDom();

describe('the stack panel', () => {
  it('gives the last seats of the biggest table their own colours', () => {
    const item = (controller: number) => ({ id: 'o' + controller, kind: 'spell', controller, source: null, text: '', targets: [], x: null, inProgress: false, confidence: 'understood' }) as unknown as StackItemView;
    const names = { players: ['Ann', 'Bo', 'Cy', 'Di', 'Ed', 'Flo', 'Gus', 'Hal'], objects: new Map(), stack: [] };
    const rules = { view: { stack: [item(6), item(7)] }, names, spectator: false, printOf: () => null };
    const panel = new StackPanel({} as never, rules as never, { hover: () => {}, show: () => {} });
    panel.render();
    const all = asFake(panel.element).elements().filter((el) => el.className.includes('r-stack-item') || el.className.includes('r-stack-who'));
    expect(all.map((el) => el.dataset.seat)).toEqual(['6', '6', '7', '7']);
  });
});
