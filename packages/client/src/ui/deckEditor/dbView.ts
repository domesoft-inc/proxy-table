// The card database tab: every card of the player's folder, as a table or as pictures, with the
// search box, the colour buttons, the filter buttons and the sort controls above it.
//
// What the tab shows and how it behaves follow Cockatrice's deck editor
// (https://github.com/Cockatrice/Cockatrice, licensed GPL-2.0):
//   cockatrice/src/interface/widgets/visual_database_display/*.cpp (layout, colour buttons, filter buttons, mouse)
//   cockatrice/src/interface/widgets/deck_editor/deck_editor_database_display_widget.cpp (search box keys, menu)
//   cockatrice/src/interface/widgets/deck_editor/deck_editor_filter_dock_widget.cpp (the filter builder)
// The switches beside them (custom sets only, tokens, fits my commander, not in the deck), the
// quick filters, the chips naming what is in use and the copy buttons on each card are ours.
import type { CardRef } from '@proxytable/shared';
import { h, manaCostEl, setChildren, setText } from '../dom.js';
import { relatedTokenNames } from '../viewModel.js';
import { DB_COLUMNS, type DbCard, type DbColumn, type DbSort } from './cardDb.js';
import { facetCount, noFacets, refine, type Refined } from './dbFacets.js';
import { ROLES, TYPE_KEYS, buildReport, goalsOf, type ReportRow, type Role, type TypeKey } from './deckReport.js';
import { parseFilterString } from './filterString.js';
import { COLOR_MODES, COLOR_MODE_HELP, FILTER_ATTRS, FILTER_TYPES, FilterTree, applyColorFilter, type ColorMode, type FilterAttr, type FilterType } from './filterTree.js';
import { cardBox, closePopover, colorPips, draggable, menu, plural, popover, select, slider, type EditorCtx, type MenuItem } from './kit.js';
import { MAIN, MAYBE, SIDE, changeCount, commandersOf, copiesOf, entryKey, type ZoneRef } from './model.js';
import { SEARCH_HELP, SEARCH_HELP_INTRO } from './searchHelp.js';
import { VirtualList } from './virtual.js';

const ROW_HEIGHT = 28;
const TILE_GAP = 8;
/** Width over height of a card picture. */
const CARD_RATIO = 1.396;

const now = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now());

export class DbView {
  readonly element: HTMLElement;
  readonly search = h('input.de-search', {
    type: 'search',
    placeholder: 'Search by card name (or search expressions)',
    autocomplete: 'off',
    spellcheck: false,
    'aria-label': 'Search the card database',
  });
  readonly tree = new FilterTree();
  results: DbCard[] = [];
  current = -1;
  /** How long the last search took, in milliseconds (for the performance check). */
  lastSearchMs = 0;
  private sort: DbSort = { column: 'Name', descending: false };
  private colors: string[] = [];
  private colorMode: ColorMode = 'Includes';
  private customOnly = false;
  private hideTokens = false;
  private fitsCommander = false;
  private notInDeck = false;
  private readonly facets = noFacets();
  private counted: Refined | null = null;
  private readonly chipRow = h('div.de-db-active', { hidden: true, 'aria-label': 'Filters in use' });
  private readonly refinePanel = h('div.de-db-refine');
  private readonly none = h(
    'div.de-db-none',
    { hidden: true },
    h('p', null, 'No card matches all of that.'),
    h('button.btn.mini', { type: 'button', onclick: () => this.clearAll() }, 'Clear the filters'),
  );
  private columns = 1;
  private readonly list: VirtualList;
  private readonly header = h('div.de-thead', { role: 'row' });
  private readonly count = h('span.de-db-count', { 'aria-live': 'polite' });
  private readonly error = h('p.de-search-error', { hidden: true, role: 'status' });
  private readonly filterButtons = h('div.de-filter-buttons');
  private readonly colorRow = h('div.de-color-filter', { role: 'group', 'aria-label': 'Filter by colour' });
  private readonly viewToggle = h('button.btn.mini.de-view-toggle', { type: 'button', onclick: () => this.setView(this.visual ? 'Table' : 'Visual') });
  private readonly sizeSlider: HTMLElement;
  private readonly sortRow = h('div.de-sort');
  private readonly body = h('div.de-db-body');
  /** Sorting and the card size, for the picture view (the table sorts by its headings). */
  private readonly visualTools = h('div.de-db-tools.third');
  private resize: ResizeObserver | null = null;

  constructor(
    private readonly ctx: EditorCtx,
    private readonly options: { viewportHeight?: () => number; viewportWidth?: () => number } = {},
  ) {
    this.list = new VirtualList({
      rowHeight: ROW_HEIGHT,
      renderRow: (i) => (this.visual ? this.tileRow(i) : this.tableRow(i)),
      className: 'de-db-list',
      ...(options.viewportHeight ? { viewportHeight: options.viewportHeight } : {}),
    });
    this.list.element.tabIndex = 0;
    this.list.element.setAttribute('role', 'grid');
    this.list.element.setAttribute('aria-label', 'Cards');
    this.sizeSlider = slider('Card Size', 50, 250, ctx.state.prefs.dbCardSize, (value) => {
      ctx.state.setPref('dbCardSize', value);
      this.layout();
    });
    const help = h('button.btn.mini.de-help', { type: 'button', title: 'Search syntax help', 'aria-label': 'Search syntax help', onclick: () => this.showHelp(help) }, '?');
    const clear = h('button.btn.mini', { type: 'button', title: 'Clear the search', 'aria-label': 'Clear the search', onclick: () => this.setQuery('') }, '×');
    this.element = h(
      'section.de-db',
      { 'aria-label': 'Card database' },
      h('div.de-db-tools', null, this.colorRow, h('div.de-search-wrap', null, this.search, clear, help), this.viewToggle),
      h('div.de-db-tools.second', null, this.filterButtons, this.count),
      this.chipRow,
      this.refinePanel,
      this.visualTools,
      this.error,
      this.body,
    );
    this.search.addEventListener('input', () => this.runSearch());
    this.search.addEventListener('keydown', (event: Event) => this.keys(event as KeyboardEvent, true));
    this.list.element.addEventListener('keydown', (event: Event) => this.keys(event as KeyboardEvent, false));
    this.visualTools.append(this.sortRow, this.sizeSlider);
    this.drawColorRow();
    this.drawSortRow();
    this.drawFilterButtons();
    this.drawHeader();
    this.setView(ctx.state.prefs.dbView, false);
    if (typeof ResizeObserver === 'function') {
      this.resize = new ResizeObserver(() => this.layout());
      this.resize.observe(this.list.element);
    }
    this.runSearch();
  }

  private get visual(): boolean {
    return this.ctx.state.prefs.dbView === 'Visual';
  }

  focusSearch(selectAll = true): void {
    this.search.focus();
    if (selectAll && typeof this.search.select === 'function') this.search.select();
  }

  setQuery(query: string): void {
    this.search.value = query;
    this.runSearch();
    this.search.focus();
  }

  /** The deck changed: the copies shown beside each card, and the commander filter, follow. */
  deckChanged(): void {
    if (this.fitsCommander || this.notInDeck) this.runSearch(true);
    else {
      this.list.refresh();
      this.drawRefine();
    }
  }

  // ---- searching ----

  private commanderIdentity(): string | null {
    const commanders = commandersOf(this.ctx.state.deck);
    if (commanders.length === 0) return null;
    return [...new Set(commanders.flatMap((c) => this.ctx.state.findCard(c)?.colorIdentity ?? []))].join('');
  }

  /** Filters the database by the search box and every filter; keeps the current card when it is still there. */
  runSearch(keepPlace = false): void {
    const started = now();
    const parsed = parseFilterString(this.search.value);
    const tree = this.tree.matcher();
    const treeEmpty = this.tree.isEmpty;
    const identity = this.fitsCommander ? this.commanderIdentity() : null;
    const { customOnly, hideTokens } = this;
    const held = this.notInDeck ? new Set(this.ctx.state.deck.entries.map((e) => e.name)) : null;
    const plain = parsed.empty && treeEmpty && !customOnly && !hideTokens && identity === null && held === null;
    const accept = plain
      ? null
      : (card: DbCard): boolean => {
          if (hideTokens && card.card.isToken) return false;
          if (customOnly && !card.card.isCustom) return false;
          if (held?.has(card.name)) return false;
          if (identity !== null) for (const letter of card.colorIdentity) if (!identity.includes(letter)) return false;
          return parsed.accept(card) && (treeEmpty || tree(card));
        };
    const before = keepPlace ? this.results[this.current] : undefined;
    const at = this.current;
    this.counted = refine(this.ctx.state.db.search(accept, this.sort), this.facets);
    this.results = this.counted.results;
    this.lastSearchMs = now() - started;
    this.element.dataset.searchMs = this.lastSearchMs.toFixed(1);
    this.error.hidden = parsed.error === null;
    setText(this.error, parsed.error ?? '');
    setText(this.count, this.results.length === this.ctx.state.db.cards.length ? plural(this.results.length, 'card') : this.results.length + ' of ' + plural(this.ctx.state.db.cards.length, 'card'));
    const kept = before ? this.results.indexOf(before) : -1;
    // As in Cockatrice: after a search the first card is current.
    // A card that left the list (added while "Not in deck" is on) leaves its place to the next one.
    this.current = kept >= 0 ? kept : this.results.length > 0 ? (keepPlace ? Math.max(0, Math.min(at, this.results.length - 1)) : 0) : -1;
    if (!keepPlace) this.list.scrollToTop();
    this.none.hidden = this.results.length > 0;
    this.drawChips();
    this.drawRefine();
    this.layout();
    if (!this.visual || keepPlace) this.showCurrent(false);
    else if (this.current >= 0) this.showCurrent(false);
  }

  private layout(): void {
    if (this.visual) {
      const width = this.options.viewportWidth ? this.options.viewportWidth() : this.list.element.clientWidth;
      const tile = this.tileWidth();
      this.columns = Math.max(1, Math.floor((Math.max(0, width - 16) + TILE_GAP) / (tile + TILE_GAP)));
      this.list.setCount(Math.ceil(this.results.length / this.columns), Math.round(tile * CARD_RATIO) + TILE_GAP);
    } else {
      this.columns = 1;
      this.list.setCount(this.results.length, ROW_HEIGHT);
    }
    if (this.current >= 0) this.list.reveal(Math.floor(this.current / this.columns));
  }

  private tileWidth(): number {
    return Math.round(1.5 * this.ctx.state.prefs.dbCardSize);
  }

  private setView(view: 'Visual' | 'Table', store = true): void {
    if (store) this.ctx.state.setPref('dbView', view);
    setText(this.viewToggle, view === 'Visual' ? 'Table' : 'Visual');
    this.viewToggle.title = view === 'Visual' ? 'Show the cards as a table' : 'Show the cards as pictures';
    this.element.dataset.view = view;
    this.visualTools.hidden = view !== 'Visual';
    setChildren(this.body, view === 'Visual' ? [this.none, this.list.element] : [this.header, this.none, this.list.element]);
    this.layout();
  }

  // ---- the current card ----

  private refOf(card: DbCard): CardRef {
    return this.ctx.state.printingOf(card.card);
  }

  setCurrent(index: number, reveal = true): void {
    if (this.results.length === 0) return;
    const next = Math.max(0, Math.min(this.results.length - 1, index));
    const old = this.current;
    this.current = next;
    for (const i of new Set([old, next])) {
      if (i < 0) continue;
      if (this.visual) this.list.refreshRow(Math.floor(i / this.columns));
      else this.list.rowElement(i)?.classList.toggle('current', i === next);
    }
    if (reveal) this.list.reveal(Math.floor(next / this.columns));
    this.showCurrent(true);
  }

  private showCurrent(_byPlayer: boolean): void {
    const card = this.results[this.current];
    if (card) this.ctx.state.show(this.refOf(card));
  }

  get currentCard(): DbCard | undefined {
    return this.results[this.current];
  }

  // ---- adding ----

  add(card: DbCard | undefined, zone: ZoneRef): void {
    if (!card) return;
    this.ctx.state.add(card.card, zone);
  }
  decrement(card: DbCard | undefined, zone: ZoneRef): void {
    if (!card) return;
    this.ctx.state.decrement(card.card, zone);
  }

  private keys(event: KeyboardEvent, inSearch: boolean): void {
    const { key } = event;
    const mod = event.ctrlKey || event.metaKey;
    const card = this.currentCard;
    const done = (): void => {
      event.preventDefault();
      event.stopPropagation();
    };
    if (key === 'Enter') {
      done();
      this.add(card, mod || event.shiftKey ? SIDE : MAIN);
      // As in Cockatrice: the search text is selected, so that typing starts the next search.
      if (inSearch && typeof this.search.select === 'function') this.search.select();
      return;
    }
    if (mod && event.altKey) {
      if (key === '=' || key === '+') return done(), this.add(card, MAIN);
      if (key === ']') return done(), this.add(card, SIDE);
      if (key === '-') return done(), this.decrement(card, MAIN);
      if (key === '[') return done(), this.decrement(card, SIDE);
    }
    const page = this.list.pageSize * this.columns;
    const step: Record<string, number> = { ArrowDown: this.columns, ArrowUp: -this.columns, PageDown: page, PageUp: -page };
    if (key in step) {
      done();
      return this.setCurrent(this.current + (step[key] ?? 0));
    }
    if ((key === 'Home' || key === 'End') && (!inSearch || this.search.value === '')) {
      done();
      return this.setCurrent(key === 'Home' ? 0 : this.results.length - 1);
    }
    if (inSearch) {
      if (key === 'Escape' && this.search.value === '') this.list.element.focus();
      return;
    }
    if (this.visual && (key === 'ArrowLeft' || key === 'ArrowRight')) {
      done();
      return this.setCurrent(this.current + (key === 'ArrowRight' ? 1 : -1));
    }
    if (mod || event.altKey) return;
    if (key === '+' || key === '=') return done(), this.add(card, MAIN);
    if (key === '-') return done(), this.decrement(card, MAIN);
    // Typing goes to the search box.
    if (key.length === 1 && key !== ' ') {
      done();
      this.search.value += key;
      this.search.focus();
      this.runSearch();
    } else if (key === 'Backspace') {
      done();
      this.search.value = this.search.value.slice(0, -1);
      this.search.focus();
      this.runSearch();
    }
  }

  private cardMenu(card: DbCard, at: { x: number; y: number }): void {
    const { state } = this.ctx;
    const related = [...new Set([...card.card.related.map((r) => r.name), ...relatedTokenNames(card.card)])].slice(0, 8);
    const items: MenuItem[] = [
      { label: 'Add to Deck', hint: 'Enter', run: () => this.add(card, MAIN) },
      { label: 'Add to Sideboard', hint: 'Ctrl+Enter', run: () => this.add(card, SIDE) },
      { label: 'Add to Maybeboard', run: () => this.add(card, MAYBE) },
      { label: 'Set as commander', disabled: card.card.isToken, run: () => state.addAsCommander(card.card) },
      { label: 'Remove one from Deck', separator: true, hint: 'Ctrl+Alt+-', disabled: copiesOf(state.deck, card.name) === 0, run: () => this.decrement(card, MAIN) },
      ...related.map((name, i): MenuItem => ({ label: 'Show related: ' + name, separator: i === 0, run: () => state.show({ name, set: '', num: '' }) })),
    ];
    menu(this.ctx, at, items);
  }

  // ---- rows ----

  /** The card's copies with a button either side. The signs are drawn by the style sheet. */
  private copies(card: DbCard): HTMLElement {
    const { deck } = this.ctx.state;
    const held = deck.entries.filter((e) => e.name === card.name);
    // Tokens and the maybeboard are not played, but they are what there is to take out.
    const count = copiesOf(deck, card.name) || held.reduce((sum, e) => sum + e.count, 0);
    const where = held.map((e) => e.count + ' in ' + ({ main: 'the deck', side: 'the sideboard', maybe: 'the maybeboard', tokens: 'tokens', commander: 'the command zone' }[e.zone])).join(', ');
    const button = (cls: `button.${string}`, label: string, run: () => void, disabled = false): HTMLElement =>
      h(cls, {
        type: 'button',
        tabIndex: -1,
        title: label,
        'aria-label': label,
        disabled,
        // The list keeps the keyboard while its buttons are clicked.
        onmousedown: (event: Event) => event.preventDefault(),
        // The row and the picture have their own clicks; these keep to themselves.
        onclick: (event: Event) => (event.stopPropagation?.(), run()),
        ondblclick: (event: Event) => event.stopPropagation?.(),
      });
    return h(
      count > 0 ? 'span.de-copies.held' : 'span.de-copies',
      null,
      button('button.de-less', 'Take out a copy of ' + card.name, () => this.takeOut(card.name), count === 0),
      count > 0 ? h('span.de-indeck', { title: where }, '×' + count) : h('span.de-nocopy', null),
      button('button.de-more', 'Add a copy of ' + card.name, () => this.add(card, MAIN)),
    );
  }

  /** One copy fewer, from the main deck first, whatever printing it is. */
  private takeOut(name: string): void {
    const { state } = this.ctx;
    const held = state.deck.entries.filter((e) => e.name === name);
    const entry = (['main', 'side', 'maybe'] as const).flatMap((zone) => held.filter((e) => e.zone === zone))[0] ?? held[0];
    if (entry) state.apply(changeCount(state.deck, entryKey(entry), -1));
  }

  // ---- quick filters ----

  private drawRefine(): void {
    const { state } = this.ctx;
    this.refinePanel.hidden = !state.prefs.dbRefine;
    const made = this.counted;
    if (this.refinePanel.hidden || !made) return;
    const flip = <T,>(set: Set<T>, value: T): void => {
      if (!set.delete(value)) set.add(value);
      this.filtersChanged();
    };
    const choice = <T,>(set: Set<T>, value: T, label: string, n: number | null): HTMLElement => {
      const button = h('button.de-db-pick', { type: 'button', onclick: () => flip(set, value), ...(n === null ? {} : { dataset: { n: String(n) }, title: plural(n, 'card') }) }, label);
      button.setAttribute('aria-pressed', String(set.has(value)));
      return button;
    };
    const top = made.manaValues.length - 1;
    const tallest = Math.max(1, ...made.manaValues);
    const curve = h(
      'div.de-db-curve',
      { role: 'group', 'aria-label': 'Filter by mana value' },
      ...made.manaValues.map((n, value) => {
        const button = h(
          'button.de-db-bar',
          { type: 'button', title: plural(n, 'spell') + ' at mana value ' + value + (value === top ? ' or more' : ''), 'aria-label': 'Mana value ' + value + (value === top ? ' or more' : ''), onclick: () => flip(this.facets.manaValues, value) },
          h('span.de-db-track', null, h('span.de-db-fill', { style: { height: (n / tallest) * 100 + '%' } })),
          h('span', null, value === top ? value + '+' : String(value)),
        );
        button.setAttribute('aria-pressed', String(this.facets.manaValues.has(value)));
        return button;
      }),
    );
    const types = TYPE_KEYS.filter((t) => (made.types.get(t) ?? 0) > 0 || this.facets.types.has(t));
    const group = (label: string, ...children: (HTMLElement | null)[]): HTMLElement => h('div.de-db-group', null, h('h4', null, label), h('div.de-db-picks', null, ...children));
    const needs = this.needs();
    setChildren(this.refinePanel, [
      h('div.de-db-group.curve', null, h('h4', null, 'Mana value'), curve),
      h(
        'div.de-db-groups',
        null,
        group('Type', ...types.map((t: TypeKey) => choice(this.facets.types, t, t, made.types.get(t) ?? 0))),
        group('What it does', ...ROLES.map((role: Role) => choice(this.facets.jobs, role, role, null))),
        needs.length > 0 ? group('Your deck is short of', ...needs) : null,
      ),
    ]);
  }

  /** The jobs (and lands) the deck has fewer of than the usual rule of thumb. */
  private needs(): HTMLElement[] {
    const { state } = this.ctx;
    const rows: ReportRow[] = state.deck.entries.flatMap((e) => {
      const card = e.zone === 'main' || e.zone === 'commander' ? state.cardOf(e) : undefined;
      return card ? [{ card, set: e.set, num: e.num, count: e.count, commander: e.zone === 'commander' }] : [];
    });
    if (rows.length === 0) return [];
    return goalsOf(buildReport(rows))
      .filter((goal) => goal.state === 'low')
      .map((goal) =>
        h(
          'button.de-db-need',
          {
            type: 'button',
            title: 'You have ' + goal.value + '; ' + goal.low + ' to ' + goal.high + ' is usual. Show cards for this.',
            onclick: () => {
              this.facets.jobs.clear();
              this.facets.types.clear();
              // A land has no mana value to filter by.
              if (goal.label === 'Lands') (this.facets.manaValues.clear(), this.facets.types.add('Land'));
              else this.facets.jobs.add(goal.label as Role);
              if (this.commanderIdentity() !== null) this.fitsCommander = true;
              this.filtersChanged();
            },
          },
          goal.label + ' ' + goal.value + '/' + goal.low,
        ),
      );
  }

  /** Every filter in use as a chip that takes itself off. */
  private drawChips(): void {
    const chips: [label: string, off: () => void][] = [];
    const typed = this.search.value.trim();
    if (typed !== '') chips.push(['Search: ' + typed, () => ((this.search.value = ''), this.runSearch())]);
    if (this.colors.length > 0) chips.push(['Colors: ' + this.colors.join('') + ' (' + this.colorMode + ')', () => ((this.colors = []), this.colorsChanged())]);
    for (const [source, label] of [['name', 'Names'], ['maintype', 'Main type'], ['subtype', 'Sub type'], ['set', 'Sets']] as const) {
      const terms = this.termsOf(source);
      if (terms.length === 0) continue;
      const shown = terms.length > 3 ? terms.slice(0, 3).join(', ') + ' +' + (terms.length - 3) : terms.join(', ');
      chips.push([label + ': ' + shown, () => (this.tree.removeSource(source), this.filtersChanged())]);
    }
    for (const term of this.tree.terms) {
      if (term.source !== undefined || !term.enabled) continue;
      chips.push([term.attr + ' ' + term.type + ' ' + term.term, () => (this.tree.remove(term), this.filtersChanged())]);
    }
    const switches: [boolean, string, () => void][] = [
      [this.customOnly, 'Custom only', () => (this.customOnly = false)],
      [this.hideTokens, 'No tokens', () => (this.hideTokens = false)],
      [this.fitsCommander, 'Fits commander', () => (this.fitsCommander = false)],
      [this.notInDeck, 'Not in deck', () => (this.notInDeck = false)],
    ];
    for (const [on, label, off] of switches) if (on) chips.push([label, () => (off(), this.filtersChanged())]);
    for (const value of this.facets.manaValues) chips.push(['Mana value ' + value + (value === 7 ? '+' : ''), () => (this.facets.manaValues.delete(value), this.filtersChanged())]);
    for (const type of this.facets.types) chips.push([type, () => (this.facets.types.delete(type), this.filtersChanged())]);
    for (const job of this.facets.jobs) chips.push([job, () => (this.facets.jobs.delete(job), this.filtersChanged())]);
    this.chipRow.hidden = chips.length === 0;
    setChildren(
      this.chipRow,
      chips.map(([label, off]) => h('button.de-db-chip', { type: 'button', title: 'Remove this filter', 'aria-label': 'Remove ' + label, onclick: off }, label, h('span', { 'aria-hidden': 'true' }, '×'))),
    );
  }

  private tableRow(i: number): HTMLElement {
    const card = this.results[i];
    if (!card) return h('div.de-row');
    const row = h(
      'div.de-row',
      { role: 'row', dataset: { name: card.name, color: card.colors.length > 1 ? 'M' : card.colors || 'C' }, 'aria-rowindex': String(i + 1) },
      h('span.de-cell.name', { role: 'gridcell', title: card.name }, this.copies(card), card.name, card.card.isCustom ? h('span.de-custom', { title: 'From a custom set' }, '★') : null),
      h('span.de-cell.sets', { role: 'gridcell', title: card.sets }, card.sets),
      h('span.de-cell.cost', { role: 'gridcell' }, card.card.manaCost === '' ? null : manaCostEl(card.card.manaCost)),
      h('span.de-cell.pt', { role: 'gridcell' }, card.card.pt ?? ''),
      h('span.de-cell.type', { role: 'gridcell', title: card.card.typeLine }, card.card.typeLine),
      h('span.de-cell.colors', { role: 'gridcell' }, card.colors === '' ? null : colorPips(card.colors)),
    );
    if (i === this.current) row.classList.add('current');
    row.addEventListener('click', () => {
      this.setCurrent(i, false);
    });
    row.addEventListener('dblclick', (event: Event) => {
      const e = event as MouseEvent;
      this.add(card, e.ctrlKey || e.metaKey ? SIDE : MAIN);
    });
    row.addEventListener('contextmenu', (event: Event) => {
      const e = event as MouseEvent;
      event.preventDefault();
      this.setCurrent(i, false);
      this.cardMenu(card, { x: e.clientX, y: e.clientY });
    });
    draggable(row, () => ({ kind: 'card', ref: this.refOf(card) }));
    return row;
  }

  private tileRow(rowIndex: number): HTMLElement {
    const row = h('div.de-tile-row', { role: 'row' });
    const width = this.tileWidth();
    for (let c = 0; c < this.columns; c++) {
      const i = rowIndex * this.columns + c;
      const card = this.results[i];
      if (!card) break;
      const ref = this.refOf(card);
      const tile = cardBox(this.ctx, ref, card.card, 'de-tile');
      tile.style.width = width + 'px';
      tile.style.height = Math.round(width * CARD_RATIO) + 'px';
      tile.setAttribute('role', 'gridcell');
      tile.dataset.name = card.name;
      if (i === this.current) tile.classList.add('current');
      tile.append(this.copies(card));
      // Cockatrice's mouse: a click adds (Ctrl to the sideboard, Shift to the maybeboard), a right click takes one out.
      const zoneOf = (e: MouseEvent): ZoneRef => (e.ctrlKey || e.metaKey ? SIDE : e.shiftKey ? MAYBE : MAIN);
      tile.addEventListener('click', (event: Event) => {
        this.current = i;
        this.ctx.state.show(ref);
        this.add(card, zoneOf(event as MouseEvent));
      });
      tile.addEventListener('contextmenu', (event: Event) => {
        event.preventDefault();
        this.decrement(card, zoneOf(event as MouseEvent));
      });
      tile.addEventListener('mouseenter', () => this.ctx.state.show(ref));
      draggable(tile, () => ({ kind: 'card', ref }));
      row.append(tile);
    }
    return row;
  }

  // ---- the tools above the cards ----

  private drawHeader(): void {
    const classes: Record<DbColumn, string> = { Name: 'name', Sets: 'sets', 'Mana cost': 'cost', 'P/T': 'pt', 'Card type': 'type', 'Color(s)': 'colors' };
    setChildren(
      this.header,
      DB_COLUMNS.map((column) => {
        const on = this.sort.column === column;
        const button = h(
          'button.de-th',
          { class: classes[column], type: 'button', role: 'columnheader', title: 'Sort by ' + column.toLowerCase(), onclick: () => this.setSort(column, on ? !this.sort.descending : false) },
          column,
          on ? h('span.de-sort-mark', { 'aria-hidden': 'true' }, this.sort.descending ? ' ▼' : ' ▲') : null,
        );
        button.setAttribute('aria-sort', on ? (this.sort.descending ? 'descending' : 'ascending') : 'none');
        return button;
      }),
    );
  }

  setSort(column: DbColumn, descending: boolean): void {
    this.sort = { column, descending };
    this.drawHeader();
    this.drawSortRow();
    this.runSearch(true);
  }

  private drawSortRow(): void {
    const order = ['Name', 'Sets', 'Mana cost', 'Card type', 'P/T', 'Color(s)'] as const;
    setChildren(this.sortRow, [
      select('Sort by', order, this.sort.column, (column) => this.setSort(column, this.sort.descending)),
      h('button.btn.mini', { type: 'button', title: 'Change the sort direction', onclick: () => this.setSort(this.sort.column, !this.sort.descending) }, this.sort.descending ? 'Descending' : 'Ascending'),
    ]);
  }

  private drawColorRow(): void {
    const names: Record<string, string> = { W: 'White', U: 'Blue', B: 'Black', R: 'Red', G: 'Green', C: 'Colorless' };
    const buttons = [...'WUBRGC'].map((color) => {
      const on = this.colors.includes(color);
      const button = h(
        'button.de-color',
        {
          type: 'button',
          title: names[color] ?? color,
          'aria-label': names[color] ?? color,
          onclick: () => {
            this.colors = on ? this.colors.filter((c) => c !== color) : [...this.colors, color];
            this.colorsChanged();
          },
        },
        h('span.mana-cost', null, h('span.pip', { dataset: { c: color } }, color)),
      );
      button.setAttribute('aria-pressed', String(on));
      return button;
    });
    const mode = select('Colour filter mode', COLOR_MODES, this.colorMode, (value) => {
      this.colorMode = value;
      this.colorsChanged();
    });
    mode.title = COLOR_MODE_HELP[this.colorMode];
    setChildren(this.colorRow, [...buttons, mode]);
  }

  private colorsChanged(): void {
    applyColorFilter(this.tree, this.colors, this.colorMode);
    this.drawColorRow();
    this.filtersChanged();
  }

  private filtersChanged(): void {
    this.drawFilterButtons();
    this.runSearch();
  }

  private termsOf(source: string): string[] {
    return this.tree.terms.filter((t) => t.source === source && t.type !== 'AND NOT').map((t) => t.term);
  }

  private drawFilterButtons(): void {
    const button = (label: string, count: number, openIt: (anchor: HTMLElement) => void): HTMLElement => {
      const el = h('button.btn.mini.de-filter-btn', { type: 'button', onclick: () => openIt(el) }, label, count > 0 ? h('span.de-badge', null, String(count)) : null);
      if (count > 0) el.classList.add('on');
      el.setAttribute('aria-haspopup', 'dialog');
      return el;
    };
    const toggle = (label: string, title: string, on: boolean, flip: () => void): HTMLElement => {
      const el = h('button.btn.mini.de-toggle', { type: 'button', title, onclick: flip }, label);
      el.setAttribute('aria-pressed', String(on));
      return el;
    };
    const builder = this.tree.terms.filter((t) => t.source === undefined).length;
    const any = !this.tree.isEmpty || this.search.value !== '' || this.customOnly || this.hideTokens || this.fitsCommander || this.notInDeck || facetCount(this.facets) > 0;
    setChildren(this.filterButtons, [
      button('Name', this.termsOf('name').length, (a) => this.namePopup(a)),
      button('Main Type', this.termsOf('maintype').length, (a) => this.typePopup(a, 'maintype')),
      button('Sub Type', this.termsOf('subtype').length, (a) => this.typePopup(a, 'subtype')),
      button('Sets', this.termsOf('set').length, (a) => this.typePopup(a, 'set')),
      button('Filters', builder, (a) => this.builderPopup(a)),
      toggle('Custom only', 'Show only the cards of your custom sets', this.customOnly, () => {
        this.customOnly = !this.customOnly;
        this.filtersChanged();
      }),
      toggle('No tokens', 'Leave tokens out of the list', this.hideTokens, () => {
        this.hideTokens = !this.hideTokens;
        this.filtersChanged();
      }),
      toggle('Fits commander', 'Show only cards whose colour identity fits the commander(s) of this deck', this.fitsCommander, () => {
        this.fitsCommander = !this.fitsCommander;
        if (this.fitsCommander && this.commanderIdentity() === null) this.ctx.toast('This deck has no commander yet, so every card fits.');
        this.filtersChanged();
      }),
      toggle('Not in deck', 'Leave out the cards this deck already has', this.notInDeck, () => {
        this.notInDeck = !this.notInDeck;
        this.filtersChanged();
      }),
      toggle('Refine', 'Show or hide the quick filters: mana value, type and what a card does', this.ctx.state.prefs.dbRefine, () => {
        this.ctx.state.setPref('dbRefine', !this.ctx.state.prefs.dbRefine);
        this.drawFilterButtons();
        this.drawRefine();
        this.layout();
      }),
      h('button.btn.mini.de-clear', { type: 'button', title: 'Clear all filters and the search', disabled: !any, onclick: () => this.clearAll() }, 'Clear all'),
    ]);  }

  /** Cockatrice's "Clear all filters": every filter and the search text. */
  clearAll(): void {
    this.tree.clear();
    this.colors = [];
    this.customOnly = false;
    this.hideTokens = false;
    this.fitsCommander = false;
    this.notInDeck = false;
    this.facets.manaValues.clear();
    this.facets.types.clear();
    this.facets.jobs.clear();
    this.search.value = '';
    closePopover();
    this.drawColorRow();
    this.filtersChanged();
  }

  // ---- popups ----

  private showHelp(anchor: HTMLElement): void {
    const sections = SEARCH_HELP.map((section) =>
      h(
        'section.de-help-section',
        null,
        h('h4', null, section.title),
        section.note ? h('p.de-help-note', null, section.note) : null,
        h(
          'dl',
          null,
          ...section.examples.flatMap((example) => [
            h('dt', null, h('button.de-help-example', { type: 'button', title: 'Try this search', onclick: () => this.setQuery(example.query) }, example.query)),
            h('dd', null, example.means),
          ]),
        ),
      ),
    );
    popover(this.ctx, anchor, h('div.de-help-body', null, h('h3', null, 'Search syntax'), h('p', null, SEARCH_HELP_INTRO), ...sections), { className: 'de-help-pop' });
  }

  private namePopup(anchor: HTMLElement): void {
    const chips = h('div.de-chips');
    const input = h('input', { type: 'text', placeholder: 'Filter by name... (Exact match)', 'aria-label': 'Card name' });
    const draw = (): void => {
      setChildren(
        chips,
        this.tree.terms.filter((t) => t.source === 'name').map((term) =>
          h('span.de-chip', null, term.term, h('button.de-chip-x', { type: 'button', 'aria-label': 'Remove ' + term.term, onclick: () => (this.tree.remove(term), draw(), this.filtersChanged()) }, '×')),
        ),
      );
    };
    const addName = (name: string): void => this.tree.add('Name (Exact)', 'OR', name, 'name');
    input.addEventListener('keydown', (event: Event) => {
      if ((event as KeyboardEvent).key !== 'Enter') return;
      const typed = input.value.trim();
      // The exact name, or the one card the typed text names.
      const hit = this.ctx.state.index.byName.get(typed)?.name ?? this.ctx.state.db.cards.find((c) => c.nameLower === typed.toLowerCase())?.name;
      if (!hit) return void this.ctx.toast('No card is called exactly "' + typed + '".');
      addName(hit);
      input.value = '';
      draw();
      this.filtersChanged();
    });
    const fromDeck = h('button.btn.mini', { type: 'button', onclick: () => {
      for (const entry of this.ctx.state.deck.entries) addName(entry.name);
      draw();
      this.filtersChanged();
    } }, 'Load from Deck');
    const clear = h('button.btn.mini', { type: 'button', onclick: () => (this.tree.removeSource('name'), draw(), this.filtersChanged()) }, 'Clear');
    draw();
    popover(this.ctx, anchor, h('div.de-pop-body', null, h('h3', null, 'Name'), input, chips, h('div.de-pop-actions', null, fromDeck, clear)));
    input.focus();
  }

  private exact: Record<string, boolean> = {};
  private threshold: number | null = null;

  /** The Main Type, Sub Type and Sets popups: a list of values to switch on and off. */
  private typePopup(anchor: HTMLElement, source: 'maintype' | 'subtype' | 'set'): void {
    const { db } = this.ctx.state;
    const attr: FilterAttr = source === 'maintype' ? 'Main Type' : source === 'subtype' ? 'Sub Type' : 'Set';
    const all = source === 'maintype' ? db.mainTypeCounts() : source === 'subtype' ? db.subTypeCounts() : db.setCounts();
    this.threshold ??= db.cards.length > 5000 ? 150 : 1;
    const chosen = new Set(this.termsOf(source));
    const listEl = h('div.de-toggle-list');
    const search = h('input', { type: 'search', placeholder: source === 'set' ? 'Search sets...' : 'Search subtypes...', 'aria-label': 'Search' });
    const shown = (): [string, number][] => {
      if (source === 'maintype') return all.filter(([, n]) => n >= (this.threshold ?? 1));
      const typed = search.value.trim().toLowerCase();
      return all.filter(([value]) => typed === '' || value.toLowerCase().includes(typed)).slice(0, 300);
    };
    const apply = (): void => {
      this.tree.removeSource(source);
      const exact = source === 'maintype' && this.exact[source] === true;
      // As in Cockatrice: main types must all be there; subtypes and sets are any of the chosen.
      for (const value of chosen) this.tree.add(attr, source === 'maintype' ? 'AND' : 'OR', value, source);
      if (exact && chosen.size > 0) for (const [value] of shown()) if (!chosen.has(value)) this.tree.add(attr, 'AND NOT', value, source);
      this.filtersChanged();
    };
    const draw = (): void => {
      setChildren(
        listEl,
        shown().map(([value, n]) => {
          const button = h(
            'button.de-toggle-item',
            { type: 'button', onclick: () => {
              if (chosen.has(value)) chosen.delete(value);
              else chosen.add(value);
              draw();
              apply();
            } },
            h('span', null, value),
            h('span.de-dim', null, String(n)),
          );
          button.setAttribute('aria-pressed', String(chosen.has(value)));
          return button;
        }),
      );
    };
    const head: HTMLElement[] = [h('h3', null, attr === 'Set' ? 'Sets' : attr)];
    if (source === 'maintype') {
      const spin = h('input.de-num', { type: 'number', min: '1', max: '99999', value: String(this.threshold), 'aria-label': 'Fewest cards a main type must have to be listed' });
      spin.addEventListener('input', () => {
        this.threshold = Math.max(1, Number(spin.value) || 1);
        draw();
      });
      const mode = h('button.btn.mini', { type: 'button', onclick: () => {
        this.exact[source] = !this.exact[source];
        setText(mode, this.exact[source] ? 'Mode: Exact Match' : 'Mode: Includes');
        apply();
      } }, this.exact[source] ? 'Mode: Exact Match' : 'Mode: Includes');
      head.push(h('label.de-inline', null, 'Show main types with at least:', spin, ' cards'), mode);
    } else {
      search.addEventListener('input', draw);
      head.push(search);
    }
    const clear = h('button.btn.mini', { type: 'button', onclick: () => (chosen.clear(), draw(), apply()) }, 'Clear');
    draw();
    popover(this.ctx, anchor, h('div.de-pop-body', null, ...head, listEl, h('div.de-pop-actions', null, clear)));
    if (source !== 'maintype') search.focus();
  }

  private builderAttr: FilterAttr = 'Mana Value';
  private builderType: FilterType = 'AND';
  /** Under Mana Value the term is a mana type, picked from a list. */
  private builderMana = 'W';

  /** Cockatrice's filter builder: an attribute, how it joins, and a term; the terms so far below, each with a tick and a delete. */
  private builderPopup(anchor: HTMLElement): void {
    const listEl = h('div.de-term-list');
    const input = h('input', { type: 'text', placeholder: 'Type your filter here', 'aria-label': 'Filter term' });
    const draw = (): void => {
      const terms = this.tree.terms;
      setChildren(
        listEl,
        terms.length === 0
          ? [h('p.de-dim', null, 'No filters yet. Pick what to filter on, then type or choose a term and press Add. Numbers take <, <=, >, >= and =, as in "<=3".')]
          : terms.map((term) => {
              const tick = h('input', { type: 'checkbox', checked: term.enabled, 'aria-label': 'Use this filter' });
              tick.addEventListener('change', () => {
                term.enabled = tick.checked;
                this.filtersChanged();
              });
              return h(
                'div.de-term',
                null,
                h('label', null, tick, h('span.de-term-attr', null, term.attr), h('span.de-term-type', null, term.type), h('span.de-term-text', null, term.term)),
                h('button.btn.mini', { type: 'button', title: 'Delete this filter', 'aria-label': 'Delete ' + term.attr + ' ' + term.term, onclick: () => {
                  this.tree.remove(term);
                  if (term.source === 'colors') this.colors = this.colors.filter((c) => c !== term.term);
                  this.drawColorRow();
                  draw();
                  this.filtersChanged();
                } }, '×'),
              );
            }),
      );
    };
    const manaWords: Record<string, string> = { W: 'White', U: 'Blue', B: 'Black', R: 'Red', G: 'Green', C: 'Colorless' };
    const manaType = select('Mana type', Object.keys(manaWords), this.builderMana, (value) => (this.builderMana = value), (value) => manaWords[value] ?? value);
    const slot = h('span.de-builder-slot');
    const picked = (): boolean => this.builderAttr === 'Mana Value';
    const drawSlot = (): void => setChildren(slot, [picked() ? manaType : input]);
    const add = (): void => {
      if (!picked() && input.value.trim() === '') return;
      // A mana type is matched against the card's colors, as the color buttons match it.
      if (picked()) this.tree.add('Color', this.builderType, this.builderMana);
      else this.tree.add(this.builderAttr, this.builderType, input.value);
      input.value = '';
      draw();
      this.filtersChanged();
    };
    input.addEventListener('keydown', (event: Event) => {
      if ((event as KeyboardEvent).key === 'Enter') add();
    });
    const form = h(
      'div.de-builder-form',
      null,
      select('What to filter on', FILTER_ATTRS, this.builderAttr, (value) => {
        this.builderAttr = value;
        drawSlot();
      }),
      select('How it joins the other filters', FILTER_TYPES, this.builderType, (value) => (this.builderType = value)),
      slot,
      h('button.btn.mini', { type: 'button', onclick: add }, 'Add'),
    );
    draw();
    drawSlot();
    popover(this.ctx, anchor, h('div.de-pop-body.de-builder', null, h('h3', null, 'Filters'), form, listEl, h('div.de-pop-actions', null, h('button.btn.mini', { type: 'button', onclick: () => this.clearAll() }, 'Clear all filters'))));
    if (!picked()) input.focus();
  }

  dispose(): void {
    this.resize?.disconnect();
    this.list.dispose();
  }
}
