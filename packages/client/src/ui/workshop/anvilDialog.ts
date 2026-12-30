// The list of cards in a Card Anvil export, to tick the ones to add to the set on screen.
import type { AnvilCard, AnvilExport } from '../../workshop/anvil.js';
import { h } from '../dom.js';
import { costPips } from './parts.js';

export interface AnvilDialogDeps {
  found: AnvilExport;
  set: string;
  /** Whether the set already has each card of the export. */
  has: readonly boolean[];
  add(cards: AnvilCard[]): void;
  /** The list is gone, added or cancelled. */
  closed?(): void;
}

const text = (tag: `span.${string}`, words: string): HTMLElement => {
  const el = h(tag);
  el.append(document.createTextNode(words));
  return el;
};

export function anvilDialog({ found, set, has, add, closed }: AnvilDialogDeps): HTMLElement {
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
      groups,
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
      add([...ticked].sort((a, b) => a - b).map((i) => found.cards[i]!));
      shut();
    } catch (error) {
      problem.textContent = error instanceof Error ? error.message : String(error);
    }
  });
  reset();
  return element;
}
