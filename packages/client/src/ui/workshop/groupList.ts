// The headings of the card list: one a group, each folding its cards away, taking dropped cards,
// and renamed or removed from its own buttons.
import { h } from '../dom.js';

export interface GroupHeadDeps {
  toggle(): void;
  drop(): void;
  /** Absent for the cards in no group, which is no group of its own. */
  rename?: (to: string) => void;
  remove?: () => void;
}

/** Lets cards be dropped on `el`. */
export function dropTarget(el: HTMLElement, drop: () => void): void {
  el.addEventListener('dragover', (e) => {
    e.preventDefault();
    el.classList.add('over');
  });
  el.addEventListener('dragleave', () => el.classList.remove('over'));
  el.addEventListener('drop', (e) => {
    e.preventDefault();
    el.classList.remove('over');
    drop();
  });
}

export function groupHead(name: string, count: number, folded: boolean, deps: GroupHeadDeps): HTMLElement {
  const label = h('span.ws-group-name');
  label.append(document.createTextNode(name));
  const toggle = h('button.ws-group-toggle', { type: 'button', ariaExpanded: String(!folded) }, h('span.ws-group-arrow', { 'aria-hidden': 'true' }, folded ? '▸' : '▾'), label, h('span.ws-group-count', null, String(count)));
  toggle.addEventListener('click', deps.toggle);
  const head = h('div.ws-group', null, toggle);
  dropTarget(head, deps.drop);
  const { rename, remove } = deps;
  if (rename) {
    const edit = h('button.ws-group-tool', { type: 'button', title: `Rename ${name}`, 'aria-label': `Rename ${name}` }, '✎');
    edit.addEventListener('click', () => {
      const input = h('input.ws-input', { type: 'text', value: name, 'aria-label': 'Group name' });
      let done = false;
      const finish = (save: boolean): void => {
        if (done) return;
        done = true;
        // Back first: a name that is refused leaves the heading as it was.
        head.replaceChildren(...kept);
        if (save && input.value.trim() !== name) rename(input.value);
      };
      const kept = [...head.childNodes];
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') finish(true);
        else if (e.key === 'Escape') finish(false);
      });
      input.addEventListener('blur', () => finish(true));
      head.replaceChildren(input);
      input.focus();
      input.select();
    });
    head.append(edit);
  }
  if (remove) {
    const del = h('button.ws-group-tool', { type: 'button', title: `Remove the group ${name}`, 'aria-label': `Remove the group ${name}` }, '✕');
    del.addEventListener('click', remove);
    head.append(del);
  }
  return head;
}
