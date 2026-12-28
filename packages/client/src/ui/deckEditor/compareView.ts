// The compare tab: this deck beside another of your decks, or beside itself a few changes ago.
// What each has that the other does not, how their numbers differ, and one press to take a card
// across or leave it out.
import type { Color, DeckEntry } from '@proxytable/shared';
import type { StoredDeck } from '../../data/myDecks.js';
import { h, setChildren } from '../dom.js';
import { CURVE_TOP, buildReport, sizeOf, type Report, type ReportRow } from './deckReport.js';
import type { EditorCtx } from './kit.js';
import { MAIN, changeCount, entryKey } from './model.js';

export interface Difference {
  name: string;
  /** Copies played in this deck and in the other: main deck and commanders. */
  here: number;
  there: number;
}

const playing = (e: DeckEntry): boolean => e.zone === 'main' || e.zone === 'commander';

export function compareDecks(here: readonly DeckEntry[], there: readonly DeckEntry[]): Difference[] {
  const found = new Map<string, Difference>();
  const count = (entries: readonly DeckEntry[], side: 'here' | 'there'): void => {
    for (const e of entries.filter(playing)) {
      const d = found.get(e.name) ?? { name: e.name, here: 0, there: 0 };
      d[side] += e.count;
      found.set(e.name, d);
    }
  };
  count(here, 'here');
  count(there, 'there');
  return [...found.values()].sort((a, b) => a.name.localeCompare(b.name, 'en'));
}

const NUMBERS: [string, (r: Report) => number][] = [
  ['Cards', (r) => r.cards],
  ['Lands', (r) => r.lands],
  ['Creatures', (r) => r.creatures.count],
  ['Average mana value', (r) => Math.round(r.avgManaValueNonland * 100) / 100],
  ['Ramp', (r) => sizeOf(r.roles.get('Ramp'))],
  ['Card draw', (r) => sizeOf(r.roles.get('Card draw'))],
  ['Removal', (r) => sizeOf(r.roles.get('Removal'))],
  ['Board wipes', (r) => sizeOf(r.roles.get('Board wipes'))],
];

interface Other {
  name: string;
  entries: readonly DeckEntry[];
}

export class CompareView {
  readonly element: HTMLElement;
  private readonly picker = h('select', { 'aria-label': 'Compare with' });
  private readonly body = h('div.de-an-scroll');
  private others = new Map<string, Other>();
  private chosen = '';
  private visible = false;
  private drawing = 0;
  /** A number for each snapshot of this deck, so that a choice stays on the same one as more are made. */
  private readonly snapshots = new WeakMap<object, number>();
  private nextSnapshot = 0;
  private readonly offs: (() => void)[] = [];

  constructor(private readonly ctx: EditorCtx) {
    this.picker.addEventListener('change', () => {
      this.chosen = this.picker.value;
      this.draw();
    });
    this.element = h('section.de-compare', { 'aria-label': 'Compare' }, h('div.de-db-tools', null, h('label.de-inline', null, 'Compare this deck with', this.picker)), this.body);
    this.offs.push(ctx.state.onDeck(() => this.visible && void this.refresh()));
  }

  setVisible(visible: boolean): void {
    this.visible = visible;
    if (visible) void this.refresh();
  }

  /** Reads what there is to compare with, then draws. */
  async refresh(): Promise<void> {
    const { state } = this.ctx;
    const turn = ++this.drawing;
    const others = new Map<string, Other>();
    const saved = (await state.decks.list()).filter((d) => d.id !== state.deck.id).sort((a, b) => b.updatedAt - a.updatedAt);
    for (const info of saved) {
      const deck: StoredDeck | undefined = (await state.decks.load(info.id)) ?? undefined;
      if (deck) others.set('deck:' + deck.id, { name: deck.name || 'Unnamed deck', entries: deck.entries });
    }
    for (const v of state.history.versions().slice(0, 15)) {
      const id = this.snapshots.get(v.deck) ?? ++this.nextSnapshot;
      this.snapshots.set(v.deck, id);
      others.set('was:' + id, { name: 'This deck before “' + v.reason + '”', entries: v.deck.entries });
    }
    // A later call overtook this one while the decks were being read.
    if (turn !== this.drawing) return;
    this.others = others;
    if (!others.has(this.chosen)) this.chosen = others.keys().next().value ?? '';
    setChildren(
      this.picker,
      [...others].map(([key, o]) => h('option', { value: key }, o.name)),
    );
    this.picker.value = this.chosen;
    this.picker.disabled = others.size === 0;
    this.draw();
  }

  private rows(entries: readonly DeckEntry[]): ReportRow[] {
    return entries.filter(playing).flatMap((e) => {
      const card = this.ctx.state.cardOf(e);
      return card ? [{ card, set: e.set, num: e.num, count: e.count, commander: e.zone === 'commander' }] : [];
    });
  }

  private draw(): void {
    const other = this.others.get(this.chosen);
    if (!other) return setChildren(this.body, [h('p.de-empty', null, 'There is nothing to compare with yet. Save a second deck, or change this one.')]);
    const { state } = this.ctx;
    const report = (entries: readonly DeckEntry[]): Report => {
      const rows = this.rows(entries);
      const own = [...new Set(rows.filter((r) => r.commander).flatMap((r) => r.card.colorIdentity))] as Color[];
      return buildReport(rows, own.length > 0 ? own : undefined);
    };
    const mine = report(state.deck.entries);
    const theirs = report(other.entries);
    const all = compareDecks(state.deck.entries, other.entries);
    const panel = (title: string, ...children: HTMLElement[]): HTMLElement => h('section.de-an-panel', null, h('header', null, h('h3', null, title)), ...children);
    const shown = (n: number): string => String(Math.round(n * 100) / 100);

    const numbers = h(
      'table.de-table',
      null,
      h('thead', null, h('tr', null, h('th', null, ''), h('th', null, 'This deck'), h('th', null, 'Other'), h('th', null, 'Difference'))),
      h(
        'tbody',
        null,
        ...NUMBERS.map(([label, of]) => {
          const [a, b] = [of(mine), of(theirs)];
          const d = a - b;
          return h('tr', null, h('th', { scope: 'row' }, label), h('td', null, shown(a)), h('td', null, shown(b)), h('td', { class: d === 0 ? 'de-dim' : 'de-cmp-changed' }, d > 0 ? '+' + shown(d) : shown(d)));
        }),
      ),
    );
    const tallest = Math.max(1, ...mine.curve.map((c) => c.total), ...theirs.curve.map((c) => c.total));
    const curve = h(
      'div.de-cmp-curve',
      { role: 'img', 'aria-label': 'Nonland cards by mana value, this deck beside the other' },
      ...mine.curve.map((column, i) => {
        const there = theirs.curve[i]?.total ?? 0;
        const bar = (n: number, side: string): HTMLElement => h('div.de-cmp-bar.' + side as 'div.de-cmp-bar', { title: n + (side === 'here' ? ' in this deck' : ' in the other'), style: { height: (n / tallest) * 100 + '%' } });
        return h('div.de-cmp-col', null, h('div.de-cmp-bars', null, bar(column.total, 'here'), bar(there, 'there')), h('span.de-curve-mv', null, i === CURVE_TOP ? CURVE_TOP + '+' : String(i)));
      }),
    );
    const legend = h('p.de-cmp-legend', null, h('span.de-swatch.here'), 'This deck ', h('span.de-swatch.there'), 'Other');

    const list = (title: string, items: Difference[], action: (d: Difference) => HTMLElement | null): HTMLElement =>
      panel(
        title + ' (' + items.reduce((n, d) => n + Math.max(1, Math.abs(d.here - d.there)), 0) + ')',
        items.length === 0
          ? h('p.de-dim', null, 'None.')
          : h(
              'ul.de-cmp-list',
              null,
              ...items.map((d) => {
                const card = state.index.byName.get(d.name);
                const name = h('button.de-link', { type: 'button', onclick: () => card && state.show(state.printingOf(card)) }, d.name);
                const counts = d.here > 0 && d.there > 0 ? d.here + ' here, ' + d.there + ' there' : '×' + (d.here || d.there);
                return h('li.de-cmp-row', null, name, h('span.de-dim', null, counts), card ? action(d) : null);
              }),
            ),
      );
    const button = (label: string, title: string, onclick: () => void): HTMLElement => h('button.btn.mini', { type: 'button', title, onclick }, label);
    const take = (d: Difference): HTMLElement | null =>
      d.there > d.here
        ? button('Add here', 'Add ' + (d.there - d.here) + ' to this deck', () => {
            const card = state.index.byName.get(d.name)!;
            for (let i = d.here; i < d.there; i++) state.add(card, MAIN);
          })
        : null;
    const drop = (d: Difference): HTMLElement | null =>
      d.here > d.there
        ? button('Take out', 'Take ' + (d.here - d.there) + ' out of this deck', () => {
            let over = d.here - d.there;
            // The very rows that were counted, the main deck before the command zone.
            const rows = state.deck.entries.filter((e) => e.name === d.name && playing(e)).sort((a, b) => Number(a.zone === 'commander') - Number(b.zone === 'commander'));
            for (const entry of rows) for (let i = 0; i < entry.count && over > 0; i++, over--) state.apply(changeCount(state.deck, entryKey(entry), -1));
          })
        : null;

    const same = all.filter((d) => d.here === d.there);
    setChildren(this.body, [
      h('div.de-cmp-pair', null, panel('Side by side', numbers), panel('Mana curve', curve, legend)),
      h(
        'div.de-cmp-lists',
        null,
        list('Only in this deck', all.filter((d) => d.there === 0), drop),
        list('Only in the other', all.filter((d) => d.here === 0), take),
        list('Different amounts', all.filter((d) => d.here > 0 && d.there > 0 && d.here !== d.there), (d) => take(d) ?? drop(d)),
      ),
      h('p.de-dim', null, same.length + ' cards are the same in both.'),
    ]);
  }

  dispose(): void {
    for (const off of this.offs) off();
  }
}
