// The list of cards in a Card Anvil export, to tick the ones to add to the set on screen.
import type { AnvilCard, AnvilExport } from '../../workshop/anvil.js';
import { h } from '../dom.js';
import { costPips } from './parts.js';

export interface AnvilDialogDeps {
  found: AnvilExport;
  set: string;
  /** Whether the set already has each card of the export. */
  has: readonly boolean[];
  /** The set's own groups. */
  groups?: readonly string[];
  /** `into`: the group of the set for these cards; none keeps Card Anvil's. */
  add(cards: AnvilCard[], into?: string): void;
  /** The list is gone, added or cancelled. */
  closed?(): void;
}

const text = (tag: `span.${string}`, words: string): HTMLElement => {
  const el = h(tag);
  el.append(document.createTextNode(words));
  return el;
};

export function anvilDialog({ found, set, has, groups: own = [], add, closed }: AnvilDialogDeps): HTMLElement {
  const ticked = new Set<number>();
  let group = '';
  const list = h('div.ws-import-list');
  const confirm = h('button.ws-btn.primary', { type: 'button' }, 'Add');
  const shown = (): number[] => found.cards.map((_, i) => i).filter((i) => group === '' || found.cards[i]!.group === group);
  const count = (): void => {
    const replacing = [...ticked].filter((i) => has[i]).length;
    // With nothing ticked there may still be groups and colours to bring over for the cards already here.
    const here = has.filter(Boolean).length;
    confirm.disabled = ticked.size === 0 && here === 0;
    if (ticked.size === 0) return void (confirm.textContent = here === 0 ? 'Add' : `Update groups and colors of the ${here} already in ${set}`);
    confirm.textContent = `Add ${ticked.size - replacing} new${replacing ? ` and replace ${replacing}` : ''} in ${set}`;
  };
  const draw = (): void => {
    list.replaceChildren(
      ...shown().map((i) => {
        const card = found.cards[i]!;
        const box = h('input', { type: 'checkbox', checked: ticked.has(i) });
        box.addEventListener('change', () => {
          if (box.checked) ticked.add(i);
          else ticked.delete(i);
          count();
        });
        return h(
          'label.ws-import-row',
          null,
          box,
          h('span.ws-row-main', null, text('span.ws-row-name', card.fields.name), text('span.ws-row-type', card.fields.typeLine)),
          has[i] ? h('span.ws-tag.changed', null, 'already in set') : null,
          card.check ? h('span.ws-tag.warn', { title: 'Lines were joined by guesswork, or it has two faces' }, 'check this') : null,
          h('span.ws-row-cost', null, ...costPips(card.fields.manaCost)),
        );
      }),
    );
    count();
  };
  /** The new cards of the chosen group, ticked. */
  const reset = (): void => {
    ticked.clear();
    for (const i of shown()) if (!has[i]) ticked.add(i);
    draw();
  };
  const groups = h('select.ws-input', { 'aria-label': 'Card Anvil group' }, h('option', { value: '' }, `All groups (${found.cards.length})`), ...found.groups.map((g) => h('option', { value: g.id }, `${g.name} (${found.cards.filter((c) => c.group === g.id).length})`)));
  groups.addEventListener('change', () => {
    group = groups.value;
    reset();
  });
  const bulk = (label: string, act: () => void): HTMLElement => {
    const b = h('button.ws-chip', { type: 'button' }, label);
    b.addEventListener('click', () => {
      act();
      draw();
    });
    return b;
  };
  const into = h('select.ws-input', { 'aria-label': 'Group in the set' }, h('option', { value: '' }, "Keep Card Anvil's groups"), ...own.map((name) => h('option', { value: `g:${name}` }, name)), h('option', { value: 'new' }, 'New group…'));
  const newName = h('input.ws-input', { type: 'text', placeholder: 'Name the new group', 'aria-label': 'Name of the new group', hidden: true });
  into.addEventListener('change', () => {
    newName.hidden = into.value !== 'new';
    problem.textContent = '';
    if (!newName.hidden) newName.focus();
  });
  const cancel = h('button.ws-btn', { type: 'button' }, 'Cancel');
  const problem = h('p.ws-hint', { role: 'alert' });
  const element = h(
    'div.ws-import',
    { role: 'dialog', 'aria-label': 'Add from Card Anvil' },
    h(
      'div.ws-import-box',
      null,
      h('h3', null, 'Add from Card Anvil'),
      h('p.ws-hint', null, `These go into the set ${set}. To use another set, cancel and choose it first.`),
      h('label.ws-label', null, 'From Card Anvil group'),
      groups,
      h('label.ws-label', null, `Put them in this group of ${set}`),
      into,
      newName,
      h('div.ws-chips', null, bulk('Tick all shown', () => shown().forEach((i) => ticked.add(i))), bulk('Untick all', () => ticked.clear())),
      list,
      problem,
      h('div.ws-actions', null, cancel, confirm),
    ),
  );
  const shut = (): void => {
    element.remove();
    closed?.();
  };
  cancel.addEventListener('click', shut);
  confirm.addEventListener('click', () => {
    try {
      const name = into.value === 'new' ? newName.value.trim() : into.value.startsWith('g:') ? into.value.slice(2) : '';
      if (into.value === 'new' && name === '') return void (problem.textContent = 'Name the new group first.');
      add([...ticked].sort((a, b) => a - b).map((i) => found.cards[i]!), name || undefined);
      shut();
    } catch (error) {
      problem.textContent = error instanceof Error ? error.message : String(error);
    }
  });
  reset();
  return element;
}
