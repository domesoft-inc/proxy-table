// The mana panel: a summary of untapped sources, and the list of the viewer's permanents the
// parser cannot read, where the player says what each one makes (stored per card name). Any other
// permanent can be set too, from its card menu; it stays listed once it has an override.
import type { ManaChoice } from '@proxytable/shared';
import { saveFile } from '../data/saveFile.js';
import { manaSummary, unknownSources } from './castable.js';
import { h, setChildren, setText } from './dom.js';
import { describeProfile, overrideFromPicks } from './overrides.js';
import type { Ui } from './uiTypes.js';

type Mana = ManaChoice[number];
const TYPES: readonly Mana[] = ['W', 'U', 'B', 'R', 'G', 'C'];

interface Editing {
  name: string;
  picks: Set<Mana>;
  amount: number;
}

/** How long an import note stays up. */
const NOTE_MS = 6000;

export class SourcesPanel {
  readonly element = h('section.sources');
  private editing: Editing | null = null;
  private note = '';
  private noteTimer: ReturnType<typeof setTimeout> | undefined;
  /** What each part shows, so a state update redraws only the parts that differ. A part that did
   *  not change is left alone: a click that lands on its buttons during a redraw would be lost. */
  private drawnHead = '';
  private drawnList = '';
  private readonly head = h('div.panel-head', {
    title: 'Untapped permanents that make mana. Summoning sickness is ignored for mana abilities.',
  });
  private readonly list = h('div.src-list');
  private readonly empty = h('div.muted.src-empty', null, 'Every mana source on your battlefield is understood.');
  private readonly noteEl = h('span.muted');
  private readonly fileInput = h('input', {
    type: 'file',
    accept: '.json,application/json',
    hidden: true,
  });
  private readonly foot: HTMLElement;

  constructor(private readonly ui: () => Ui) {
    this.fileInput.addEventListener('change', () => void this.importFile(this.fileInput));
    this.foot = h(
      'div.src-foot',
      null,
      h(
        'button.mini',
        {
          type: 'button',
          title: 'Save every override as a JSON file',
          onclick: () => void this.exportFile(),
        },
        'Export',
      ),
      h(
        'button.mini',
        {
          type: 'button',
          title: 'Load overrides from a JSON file',
          onclick: () => this.fileInput.click(),
        },
        'Import',
      ),
      this.fileInput,
      this.noteEl,
    );
    this.noteEl.hidden = true;
  }

  /** The table is going away. */
  destroy(): void {
    clearTimeout(this.noteTimer);
  }

  render(): void {
    const ui = this.ui();
    const summary = manaSummary(ui.view, ui.index, ui.overrides);
    const list = unknownSources(ui.view, ui.index, ui.overrides, this.editing?.name);
    this.renderHead(summary);
    this.renderList(list);
    setText(this.noteEl, this.note);
    this.noteEl.hidden = this.note === '';
    setChildren(this.element, [this.head, list.length > 0 ? this.list : this.empty, this.foot]);
  }

  private renderHead(summary: ReturnType<typeof manaSummary>): void {
    const signature = JSON.stringify(summary);
    if (signature === this.drawnHead) return;
    this.drawnHead = signature;
    const pips = h('span.summary-pips');
    for (const t of TYPES) {
      const n = summary.colors[t];
      if (n)
        pips.append(
          h(
            'span.pip',
            {
              dataset: { c: t },
              title: `${n} untapped source${n === 1 ? '' : 's'} can make {${t}}`,
            },
            String(n),
          ),
        );
    }
    this.head.replaceChildren(
      h('span.panel-title', null, 'Mana'),
      h('span.muted', null, `${summary.sources} source${summary.sources === 1 ? '' : 's'}`),
      pips,
      ...(summary.unknown > 0 ? [h('span.unknown-count', null, `+${summary.unknown} unknown`)] : []),
    );
  }

  private renderList(list: ReturnType<typeof unknownSources>): void {
    const editing = this.editing ? [this.editing.name, [...this.editing.picks], this.editing.amount] : null;
    const signature = JSON.stringify([list, editing]);
    if (signature === this.drawnList) return;
    this.drawnList = signature;
    const rows: HTMLElement[] = [];
    for (const source of list) {
      const status = source.override
        ? h('span.src-status.set', null, `makes ${describeProfile(source.override)}`)
        : source.reads
          ? h('span.src-status.read', null, `reads as ${describeProfile(source.reads)}`)
          : h('span.src-status.unknown', null, source.missing ? 'not in your database' : 'unknown: highlights say check');
      rows.push(
        h(
          'div.src-row',
          null,
          h('span.src-name', { title: source.name }, source.count > 1 ? `${source.name} ×${source.count}` : source.name),
          status,
          h('button.mini', { type: 'button', onclick: () => this.edit(source.name) }, source.override ? 'Change' : 'Set'),
          source.override
            ? h(
                'button.mini',
                {
                  type: 'button',
                  title: 'Forget this override',
                  onclick: () => void this.save(source.name, null),
                },
                'Clear',
              )
            : null,
        ),
      );
      if (this.editing?.name === source.name) rows.push(this.editor(this.editing));
    }
    this.list.replaceChildren(...rows);
  }

  /** Shows a note under the buttons; it goes away by itself. An empty note clears it now. */
  private say(text: string): void {
    clearTimeout(this.noteTimer);
    this.note = text;
    if (text) this.noteTimer = setTimeout(() => this.say(''), NOTE_MS);
    this.render();
  }

  clear(name: string): void {
    void this.save(name, null);
  }

  /** Opens the editor for a card name, listed or not. */
  edit(name: string): void {
    const current = this.ui().overrides.get(name);
    const picks = new Set<Mana>();
    let amount = 1;
    if (current?.kind === 'known') {
      for (const choice of current.choices) if (choice[0]) picks.add(choice[0]);
      amount = current.choices[0]?.length ?? 1;
    }
    this.editing = { name, picks, amount };
    this.render();
    this.element.querySelector('.src-editor')?.scrollIntoView({ block: 'nearest' });
  }

  private editor(state: Editing): HTMLElement {
    const toggles = TYPES.map((t) =>
      h(
        'button.pip-toggle',
        {
          type: 'button',
          class: state.picks.has(t) ? 'on' : '',
          dataset: { c: t },
          title: t === 'C' ? 'Colorless' : `{${t}}`,
          onclick: () => {
            if (state.picks.has(t)) state.picks.delete(t);
            else state.picks.add(t);
            this.render();
          },
        },
        t,
      ),
    );
    const amount = h('select.mini', { title: 'Mana made by one tap' });
    for (let n = 1; n <= 5; n++) amount.append(new Option(`×${n}`, String(n), false, n === state.amount));
    amount.addEventListener('change', () => (state.amount = Number(amount.value)));
    return h(
      'div.src-editor',
      null,
      h('div.src-editor-row', null, h('span.muted', null, 'One tap makes one of:'), ...toggles, amount),
      h(
        'div.src-editor-row',
        null,
        h(
          'button.mini',
          {
            type: 'button',
            onclick: () => void this.save(state.name, overrideFromPicks('any', state.amount)),
          },
          'Any color',
        ),
        h(
          'button.mini',
          {
            type: 'button',
            onclick: () => void this.save(state.name, { kind: 'none' }),
          },
          'No mana',
        ),
        h('span.spacer'),
        h(
          'button.mini',
          {
            type: 'button',
            onclick: () => ((this.editing = null), this.render()),
          },
          'Cancel',
        ),
        h(
          'button.mini.accent',
          {
            type: 'button',
            disabled: state.picks.size === 0,
            onclick: () => void this.save(state.name, overrideFromPicks([...state.picks], state.amount)),
          },
          'Save',
        ),
      ),
    );
  }

  private async save(name: string, profile: Parameters<Ui['overrides']['set']>[1]): Promise<void> {
    if (this.editing?.name === name) this.editing = null;
    try {
      await this.ui().overrides.set(name, profile);
      this.say('');
    } catch (error) {
      this.say(`Could not save: ${error instanceof Error ? error.message : String(error)}`);
    }
    this.ui().rerender();
  }

  private async exportFile(): Promise<void> {
    this.say('');
    try {
      await saveFile(this.ui().overrides.export(), 'proxy-table-mana-overrides.json', { title: 'Save your mana settings', kind: 'Mana settings' });
    } catch (error) {
      this.say(`Could not save: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  private async importFile(input: HTMLInputElement): Promise<void> {
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    try {
      const count = await this.ui().overrides.import(await file.text());
      this.say(`Imported ${count} override${count === 1 ? '' : 's'}.`);
    } catch (error) {
      this.say(`Import failed: ${error instanceof Error ? error.message : String(error)}`);
    }
    this.ui().rerender();
  }
}
