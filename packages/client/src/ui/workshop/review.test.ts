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

it('does not shrink the cost when adding past 999', () => {
  const said: string[] = [];
  const root = asFake(manaBox('999', false, (c) => said.push(c)).element);
  root.find('more', (e) => e.title === 'One more').dispatch('click');
  expect(said).toEqual(['999']);
});

it('keeps the import list open when adding fails', () => {
  const card = { group: '', check: false, painted: '', fields: { name: 'A', typeLine: '', manaCost: '' } as CardFields };
  const element = anvilDialog({ found: { groups: [], cards: [card] }, set: 'S', has: [false], add: () => { throw new Error('This set file has no list of cards.'); } });
  const under = asFake(document.createElement('div') as unknown as HTMLElement);
  (under as unknown as { append(n: unknown): void }).append(element);
  asFake(element).find('add', (e) => e.tagName === 'button' && e.textContent.startsWith('Add ')).dispatch('click');
  expect(under.textContent).toContain('no list of cards');
});

it('hands the chosen group of the set to the import', () => {
  const card = { group: '', check: false, painted: '', fields: { name: 'A', typeLine: '', manaCost: '' } as CardFields };
  const said: (string | undefined)[] = [];
  const open = () => asFake(anvilDialog({ found: { groups: [], cards: [card] }, set: 'S', has: [false], groups: ['Goblins'], add: (_, into) => void said.push(into) }));
  const press = (root: ReturnType<typeof open>): void => root.find('add', (e) => e.tagName === 'button' && e.textContent.startsWith('Add ')).dispatch('click');
  press(open());
  const picked = open();
  const select = picked.find('into', (e) => e.getAttribute('aria-label') === 'Group in the set');
  select.value = 'g:Goblins';
  select.dispatch('change');
  press(picked);
  expect(said).toEqual([undefined, 'Goblins']);
});
