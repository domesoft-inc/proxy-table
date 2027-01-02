// The stack, in the rail above the dock: newest on top, each spell or ability with a small picture,
// who controls it and what it targets. Pointing at one shows its source and targets on the table;
// clicking it shows the card. Hidden while the stack is empty.
import type { StackItemView } from '@proxytable/rules';
import { cardArt } from '../cardFace.js';
import { h, setChildren, setText } from '../dom.js';
import { openMenu } from '../menus.js';
import type { Ui } from '../uiTypes.js';
import type { RulesController } from './controller.js';
import { openFixPanel } from './fixPanel.js';
import { reportEntry } from './reportDialog.js';
import { bigNumber } from '../bigNumber.js';
import { objName, seatName, stackKindWord, targetName } from './words.js';

export interface StackPanelHooks {
  /** The pointer is over this item (null: over none). */
  hover(id: string | null): void;
  /** The item was clicked: show its card. */
  show(item: StackItemView): void;
}

export class StackPanel {
  private readonly list = h('ol.r-stack-list');
  private readonly count = h('span.r-stack-count');
  readonly element = h(
    'section.r-stack',
    { ariaLabel: 'The stack', dataset: { aim: 'stack' } },
    h('div.r-stack-head', null, h('span.panel-title', null, 'Stack'), this.count, h('span.r-stack-note', null, 'top resolves first')),
    this.list,
  );
  private key = '';

  constructor(
    private readonly ui: Ui,
    private readonly rules: RulesController,
    private readonly hooks: StackPanelHooks,
  ) {
    this.element.hidden = true;
  }

  /** The element of one item, for the arrows. */
  item(id: string): HTMLElement | null {
    for (const node of Array.from(this.list.childNodes)) if ((node as HTMLElement).dataset?.id === id) return node as HTMLElement;
    return null;
  }

  render(): void {
    const view = this.rules.view;
    if (!view) return;
    const names = this.rules.names;
    // The printings too: a source that left the battlefield may lose its own while its name stays.
    const prints = view.stack.map((item) => (item.source ? this.rules.printOf(item.id, item.source.name) : null));
    const key = JSON.stringify([view.stack, prints]) + '|' + names.players.join(',') + '|' + this.rules.spectator;
    this.element.hidden = view.stack.length === 0;
    if (key === this.key) return;
    this.key = key;
    if (view.stack.length === 0) this.hooks.hover(null);
    setText(this.count, String(view.stack.length));
    setChildren(this.list, view.stack.map((item, i) => this.build(item, i === 0)));
  }

  private build(item: StackItemView, top: boolean): HTMLElement {
    const { ui, rules } = this;
    const names = rules.names;
    const name = objName(names, item.id);
    const targets = item.targets.flat();
    const ref = item.source && { name: item.source.name, ...rules.printOf(item.id, item.source.name) };
    const thumb = h('div.r-stack-thumb.card', null, ref ? cardArt(ref, ui.index.findCard(ref), ui.images, undefined, 'table') : h('div.card-back'));
    const el = h(
      'li.r-stack-item',
      { dataset: { kind: item.kind, id: item.id, seat: String(item.controller % 6) }, class: top ? 'top' : '', title: item.text },
      thumb,
      h(
        'div.r-stack-main',
        null,
        h('div.r-stack-line', null, h('span.r-stack-name', null, name), item.many !== undefined ? h('span.r-tag.many', { title: 'This triggered ' + item.many.toLocaleString('en-US') + ' times. Once everyone passes, all of them resolve. To act on the way, right-click it and split it first.' }, '×' + bigNumber(item.many)) : null, h('span.r-stack-who', { dataset: { seat: String(item.controller % 6) } }, seatName(names, item.controller))),
        item.text ? h('div.r-stack-text', null, item.text) : null,
        targets.length > 0 ? h('div.r-stack-targets', null, '→ ' + targets.map((t) => targetName(names, t)).join(', ')) : null,
        h(
          'div.r-stack-tags',
          null,
          h('span.r-tag.kind', null, stackKindWord(item)),
          top ? h('span.r-tag.next', { title: 'This resolves first' }, 'next') : null,
          item.x !== null ? h('span.r-tag', null, 'X=' + item.x) : null,
          item.inProgress ? h('span.r-tag.warn', null, 'being cast') : null,
          item.confidence !== 'understood' ? h('span.r-tag.hand', { title: 'The game cannot do all of this by itself: its controller does it with fixes' }, 'by hand') : null,
          item.kind === 'triggered' && !rules.spectator
            ? h('button.btn.small.r-stack-skip', { type: 'button', title: item.many !== undefined ? 'Take all of these triggers off the stack; they do nothing more' : 'Take this trigger off the stack; it does nothing more', onclick: (e: MouseEvent) => {
                e.stopPropagation();
                void rules.fix({ op: 'removeStackItem', obj: item.id, to: 'graveyard' });
              } }, 'Skip')
            : null,
        ),
      ),
    );
    el.addEventListener('mouseenter', () => this.hooks.hover(item.id));
    el.addEventListener('mouseleave', () => this.hooks.hover(null));
    el.addEventListener('click', () => this.hooks.show(item));
    el.addEventListener('contextmenu', (e: MouseEvent) => {
      e.preventDefault();
      const report = reportEntry(ui, item.id);
      if (rules.spectator && report.length === 0) return;
      openMenu(e.clientX, e.clientY, [
        { header: name },
        ...(rules.spectator
          ? []
          : [
              ...(item.many !== undefined ? [{ label: 'Split it, to act on the way…', action: () => void openFixPanel(rules, { kind: 'separate', values: { obj: item.id } }) }] : []),
              { label: 'Take it off the stack', action: () => void rules.fix({ op: 'removeStackItem', obj: item.id, to: 'graveyard' }) },
              { label: 'More fixes…', action: () => void openFixPanel(rules, { kind: 'removeStackItem', values: { obj: item.id } }) },
            ]),
        ...report,
      ]);
    });
    return el;
  }
}
