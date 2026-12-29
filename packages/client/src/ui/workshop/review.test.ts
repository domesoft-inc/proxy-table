// One test for each thing the pull request review found on the workshop screen.
import { beforeEach, expect, it } from 'vitest';
import { asFake, FakeText } from '../../testing/fakeDom.js';
import { useFakeDom } from '../../testing/tableKit.js';
import { anvilDialog } from './anvilDialog.js';
import { groupHead } from './groupList.js';
import { livePreview, manaBox } from './parts.js';
import type { CardFields } from '../../workshop/fields.js';

useFakeDom();
beforeEach(() => void Object.assign(document, { createTextNode: (data: string) => new FakeText(data) }));

it('restores the heading before renaming', () => {
  const root = asFake(groupHead('Frogs', 1, false, { toggle: () => {}, drop: () => {}, rename: () => {} }));
  root.find('edit', (e) => e.title === 'Rename Frogs').dispatch('click');
  const input = root.find('input', (e) => e.tagName === 'input');
  input.value = '';
  input.dispatch('keydown', { key: 'Enter' });
  expect(root.elements().some((e) => e.tagName === 'input')).toBe(false);
});

it('draws nested parentheses as written', () => {
  const fields = { name: 'A', manaCost: '', typeLine: '', text: '(A (B) C)', flavorText: '', power: '', toughness: '', loyalty: '', rarity: '', number: '' } as CardFields;
  expect(asFake(livePreview(fields, '')).textContent).toContain('(A (B) C)');
});
