// The compare tab: this deck beside another of your decks, or beside itself a few changes ago.
// What each has that the other does not, how their numbers differ, and one press to take a card
// across or leave it out.
import type { DeckEntry } from '@proxytable/shared';
import type { MyDeckInfo, StoredDeck } from '../../data/myDecks.js';
import { h, setChildren } from '../dom.js';
import { CURVE_TOP, deckNumbers, sizeOf, type Report } from './deckReport.js';
import type { EditorCtx } from './kit.js';
import { MAIN, MAX_COMMANDERS, addCard, addCommander, changeCount, commandersOf, entryKey, type Change } from './model.js';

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

/** Shown only when either deck has such cards: they are in "Cards" and in no other number. */
const UNKNOWN: (typeof NUMBERS)[number] = ['Not in your card database', (r) => sizeOf(r.unknown)];

interface Other {
  name: string;
  /** Absent for one of My decks until it is chosen: only then is it read from storage. */
  entries?: readonly DeckEntry[];
}

export class CompareView {
  readonly element: HTMLElement;
  private readonly picker = h('select', { 'aria-label': 'Compare with' });
  private readonly body = h('div.de-an-scroll');
  private others = new Map<string, Other>();
  /** My decks as they were listed when the tab was last shown, and the ones read since. */
  private saved: MyDeckInfo[] = [];
  private readonly read = new Map<string, readonly DeckEntry[]>();
  /** The readings under way since the list was read, by deck: an edit meanwhile waits for the same one. */
  private readonly reading = new Map<string, Promise<StoredDeck | undefined>>();
  private chosen = '';
  /** What the picker lists, to leave it alone while that stays the same. */
  private listed = '';
  private deckId = '';
  private visible = false;
  /** Which reading of the list, and which drawing, is the latest: an older one that ends late is dropped. */
  private listing = 0;
  private drawing = 0;
  /** A number for each snapshot of this deck, so that a choice stays on the same one as more are made. */
  private readonly snapshots = new WeakMap<object, number>();
  private nextSnapshot = 0;
  private readonly offs: (() => void)[] = [];

  constructor(private readonly ctx: EditorCtx) {
    this.picker.addEventListener('change', () => {
      this.chosen = this.picker.value;
      void this.show();
    });
    this.element = h('section.de-compare', { 'aria-label': 'Compare' }, h('div.de-db-tools', null, h('label.de-inline', null, 'Compare this deck with', this.picker)), this.body);
    // An edit reads nothing from storage; another deck being opened is the tab shown anew.
    this.offs.push(ctx.state.onDeck(() => this.visible && void (ctx.state.deck.id === this.deckId ? this.deckChanged() : this.refresh())));
  }

  setVisible(visible: boolean): void {
    this.visible = visible;
    if (visible) void this.refresh();
  }

  /** Reads the list of My decks (not the decks themselves), then draws. Called when the tab is shown. */
  async refresh(): Promise<void> {
    const { state } = this.ctx;
    const turn = ++this.listing;
    const saved = await state.decks.list();
    // A later call overtook this one while the list was being read.
    if (turn !== this.listing) return;
    this.saved = saved;
    this.read.clear();
    this.reading.clear();
    this.deckId = state.deck.id;
    await this.deckChanged();
  }

  /** What there is to compare with, from what is in hand: My decks as listed, and this deck's earlier versions. */
  private deckChanged(): Promise<void> {
    const { state } = this.ctx;
    const others = new Map<string, Other>();
    for (const info of [...this.saved].filter((d) => d.id !== state.deck.id).sort((a, b) => b.updatedAt - a.updatedAt)) {
      const entries = this.read.get(info.id);
      others.set('deck:' + info.id, { name: info.name || 'Unnamed deck', ...(entries ? { entries } : {}) });
    }
    for (const v of state.history.versions().slice(0, 15)) {
      const id = this.snapshots.get(v.deck) ?? ++this.nextSnapshot;
      this.snapshots.set(v.deck, id);
      others.set('was:' + id, { name: 'This deck before “' + v.reason + '”', entries: v.deck.entries });
    }
    this.others = others;
    if (!others.has(this.chosen)) this.chosen = others.keys().next().value ?? '';
    const listed = [...others].map(([key, o]) => key + '\x01' + o.name).join('\x02');
    if (listed !== this.listed) {
      this.listed = listed;
      setChildren(
        this.picker,
        [...others].map(([key, o]) => h('option', { value: key }, o.name)),
      );
    }
    this.picker.value = this.chosen;
    this.picker.disabled = others.size === 0;
    return this.show();
  }

  /** One of My decks from storage, read once however often it is asked for meanwhile. A reading that has ended, or failed, is forgotten. */
  private load(id: string): Promise<StoredDeck | undefined> {
    const known = this.reading.get(id);
    if (known) return known;
    const reading = this.ctx.state.decks.load(id).finally(() => {
      if (this.reading.get(id) === reading) this.reading.delete(id);
    });
    this.reading.set(id, reading);
    return reading;
  }

  /** Draws the comparison with the chosen deck, reading it first if it is one of My decks not read yet. */
  private async show(): Promise<void> {
    const key = this.chosen;
    const other = this.others.get(key);
    const turn = ++this.drawing;
    if (other && !other.entries) {
      const id = key.slice('deck:'.length);
      // The last comparison goes at once: its buttons are about another deck than the picker now names.
      setChildren(this.body, [h('p.de-empty', null, 'Reading that deck…')]);
      let deck: StoredDeck | undefined;
      try {
        deck = await this.load(id);
      } catch {
        if (turn === this.drawing) setChildren(this.body, [h('p.de-empty', null, 'That deck could not be read. Choose another, or open this tab again.')]);
        return;
      }
      if (turn !== this.drawing) return;
      if (!deck) {
        // Deleted since the list was read.
        this.saved = this.saved.filter((d) => d.id !== id);
        return this.deckChanged();
      }
      this.read.set(id, deck.entries);
      // The list may have been made again while the deck was being read.
      const now = this.others.get(key);
      if (now) now.entries = deck.entries;
    }
    this.draw();
  }

  private draw(): void {
    const other = this.others.get(this.chosen);
    const there = other?.entries;
    if (!other || !there) return setChildren(this.body, [h('p.de-empty', null, 'There is nothing to compare with yet. Save a second deck, or change this one.')]);
    const { state } = this.ctx;
    const report = (entries: readonly DeckEntry[]): Report => deckNumbers(entries, state.cardOf).report;
    const mine = report(state.deck.entries);
    const theirs = report(there);
    const all = compareDecks(state.deck.entries, there);
    const panel = (title: string, ...children: HTMLElement[]): HTMLElement => h('section.de-an-panel', null, h('header', null, h('h3', null, title)), ...children);
    const shown = (n: number): string => String(Math.round(n * 100) / 100);

    const numbers = h(
      'table.de-table',
      null,
      h('thead', null, h('tr', null, h('th', null, ''), h('th', null, 'This deck'), h('th', null, 'Other'), h('th', null, 'Difference'))),
      h(
        'tbody',
        null,
        ...[...NUMBERS, ...(mine.unknown.size + theirs.unknown.size > 0 ? [UNKNOWN] : [])].map(([label, of]) => {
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
    // A commander of the other deck goes to the command zone here too, while there is a slot for it.
    const asCommander = (d: Difference): boolean => d.here === 0 && there.some((e) => e.name === d.name && e.zone === 'commander') && commandersOf(state.deck).length < MAX_COMMANDERS;
    const take = (d: Difference): HTMLElement | null =>
      d.there > d.here
        ? button('Add here', 'Add ' + (d.there - d.here) + ' to this deck' + (asCommander(d) ? ', as its commander' : ''), () => {
            const card = state.index.byName.get(d.name);
            if (!card) return;
            // Every copy in one change: one step to undo, one redraw.
            let change: Change | null = null;
            let missing = d.there - d.here;
            if (asCommander(d)) {
              change = addCommander(state.deck, state.toAdd(card));
              if (change) missing -= 1;
            }
            if (missing > 0) change = addCard(change?.deck ?? state.deck, state.toAdd(card), MAIN, missing) ?? change;
            state.apply(change);
          })
        : null;
    const drop = (d: Difference): HTMLElement | null =>
      d.here > d.there
        ? button('Take out', 'Take ' + (d.here - d.there) + ' out of this deck', () => {
            const wanted = d.here - d.there;
            let over = wanted;
            let deck = state.deck;
            // The very rows that were counted, the main deck before the command zone; all in one change.
            const rows = state.deck.entries.filter((e) => e.name === d.name && playing(e)).sort((a, b) => Number(a.zone === 'commander') - Number(b.zone === 'commander'));
            for (const entry of rows) {
              const change = over > 0 ? changeCount(deck, entryKey(entry), -Math.min(entry.count, over)) : null;
              if (!change) continue;
              deck = change.deck;
              over -= Math.min(entry.count, over);
            }
            if (deck !== state.deck) state.apply({ deck, reason: 'Removed ' + (wanted - over) + ' × "' + d.name + '"' });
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
