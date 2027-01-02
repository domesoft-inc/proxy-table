// Cards picked with Ctrl+Click belong to the table they were picked at.
import { describe, expect, it } from 'vitest';
import { mountTable } from '../testing/mountKit.js';
import { cardView, documentListeners, makeView, playerSummary, useFakeDom } from '../testing/tableKit.js';
import { isSelected, selectionSize, toggleSelection } from './selection.js';
import type { Ui } from './uiTypes.js';

useFakeDom();

describe('leaving a table with cards picked', () => {
  it('lets go of them, and of the page-wide click it listened for', () => {
    const table = mountTable();
    const before = documentListeners('click');
    const card = cardView('Zz Bear');
    const ui = { view: makeView({ players: [playerSummary(0, { battlefield: [card] })] }), rerender: () => {} } as unknown as Ui;
    toggleSelection(ui, [card]);
    expect(isSelected(card.iid)).toBe(true);
    expect(documentListeners('click')).toBe(before + 1);
    table.close();
    // The next table numbers its cards from the start again: the same id must not show as picked there.
    expect(isSelected(card.iid)).toBe(false);
    expect(selectionSize()).toBe(0);
    expect(documentListeners('click')).toBeLessThan(before + 1);
  });
});
