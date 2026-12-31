// The picture view of the deck: every copy as a small card, in zones and groups, with a box to
// find a card by name and add it.
//
// What it shows and its mouse follow Cockatrice's Visual Deck View
// (https://github.com/Cockatrice/Cockatrice, licensed GPL-2.0):
//   cockatrice/src/interface/widgets/visual_deck_editor/visual_deck_editor_widget.cpp
//   cockatrice/src/interface/widgets/visual_deck_editor/visual_deck_display_options_widget.cpp
//   cockatrice/src/interface/widgets/cards/card_group_display_widgets/*.cpp (overlapped and flat groups)
// The summary strip, highlighting, folding and card buttons are this app's own.
import { lookOf, type Card, type CardRef } from '@proxytable/shared';
import { dress, isDressed } from '../../cosmetics/worn.js';
import { onProfile, profile } from '../../progress/profile.js';
import { h, setChildren } from '../dom.js';
import type { DbCard } from './cardDb.js';
import { GROUP_BYS, SORT_KEYS, groupDeck, type DeckGroup, type DeckSection, type SortKey } from './deckGroups.js';
import { deckNumbers, sizeOf } from './deckReport.js';
import { MANA_NAME, cardBox, draggable, dropTarget, menu, plural, select, slider, type EditorCtx, type MenuItem } from './kit.js';
import { MAIN, SIDE, changeCount, entryKey, isPlayed, removeEntry, setCommander, swapEntry } from './model.js';

const CARD_RATIO = 1.396;
const SUGGESTIONS = 15;
const COLORS = (['W', 'U', 'B', 'R', 'G', 'C'] as const).map((letter) => [letter, MANA_NAME[letter].toLowerCase()] as const);
type ColorFilter = (typeof COLORS)[number][0];

interface Tile {
  element: HTMLElement;
  name: string;
  card: Card | undefined;
}

const hasColor = (card: Card, letter: ColorFilter): boolean => (letter === 'C' ? card.colors.length === 0 : card.colors.includes(letter));

export class DeckView {
  readonly element: HTMLElement;
  readonly quick = h('input.de-search', {
    type: 'search',
    placeholder: 'Type a card name here for suggestions from the database...',
    autocomplete: 'off',
    spellcheck: false,
    'aria-label': 'Quick search and add card',
  });
  private readonly suggestions = h('div.de-suggest', { role: 'listbox', hidden: true });
  private readonly body = h('div.de-stacks');
  private readonly layouts = h('div.de-seg', { role: 'group', 'aria-label': 'Layout' });
  private readonly summary = h('div.de-dv-summary');
  private readonly find = h('input.de-search.de-dv-find', { type: 'search', placeholder: 'Highlight: name, type or text', autocomplete: 'off', spellcheck: false, 'aria-label': 'Highlight cards in this deck' });
  private readonly chips = h('div.de-dv-chips');
  private readonly matched = h('span.de-dim.de-dv-matched');
  private readonly bar = h('div.de-dv-bar', { hidden: true });
  private readonly wanted = new Set<ColorFilter>();
  private found: DbCard[] = [];
  private picked = 0;
  /** The card pictures now on screen, to mark the selected one without drawing them again. */
  private tiles: Tile[] = [];
  private readonly offs: (() => void)[] = [];
  private visible = false;

  constructor(private readonly ctx: EditorCtx) {
    const { state } = ctx;
    const sortOrder = (first: SortKey): SortKey[] => [first, ...SORT_KEYS.filter((k) => k !== first)];
    const tools = h(
      'div.de-db-tools.second',
      null,
      h('label.de-inline', null, 'Group by:', select('Group by', GROUP_BYS, state.prefs.groupBy, (value) => (state.setPref('groupBy', value), this.draw()))),
      h('label.de-inline', null, 'Sort by:', select('Sort by', SORT_KEYS, state.prefs.sortBy, (value) => (state.setPref('sortBy', value), this.draw()))),
      this.layouts,
      slider('Card Size', 50, 250, state.prefs.deckCardSize, (value) => (state.setPref('deckCardSize', value), this.draw())),
    );
    const add = h('button.btn.mini', { type: 'button', onclick: () => this.addPicked(false) }, 'Quick search and add card');
    this.element = h('section.de-deckview', { 'aria-label': 'Visual Deck View' }, h('div.de-db-tools', null, h('div.de-search-wrap.de-quick', null, this.quick, this.suggestions), add), this.summary, tools, h('div.de-dv-filters', null, this.find, this.chips, this.matched), this.body, this.bar);
    this.find.addEventListener('input', () => this.markMatches());
    this.sortOrder = sortOrder;
    this.quick.addEventListener('input', () => this.suggest());
    this.quick.addEventListener('keydown', (event: Event) => this.quickKeys(event as KeyboardEvent));
    this.quick.addEventListener('blur', () => setTimeout(() => (this.suggestions.hidden = true), 150));
    dropTarget(this.body, (payload) => {
      if (payload.kind !== 'card') return;
      const card = state.findCard(payload.ref);
      if (card) state.add(card, MAIN, payload.ref);
    }, (payload) => payload.kind === 'card');
    // A click that did not come from a card unselects.
    this.body.addEventListener('click', (event: Event) => {
      for (let at = event.target as Node | null; at && at !== this.body; at = at.parentNode) {
        if ((at as HTMLElement).classList?.contains('de-stack-card')) return;
      }
      state.setCurrentRow(null);
    });
    this.offs.push(state.onDeck(() => this.draw()), state.onCurrent(() => this.markCurrent()), onProfile(() => this.draw()));
    this.draw();
  }

  private readonly sortOrder: (first: SortKey) => SortKey[];

  private drawLayouts(): void {
    const { state } = this.ctx;
    setChildren(
      this.layouts,
      ([['Overlap', 'Stacks', 'The cards of a group overlap'], ['Flat', 'Grid', 'The cards lie side by side']] as const).map(([layout, label, title]) => {
        const button = h('button.de-seg-btn', { type: 'button', title, onclick: () => (state.setPref('deckLayout', layout), this.draw()) }, label);
        button.setAttribute('aria-selected', String(state.prefs.deckLayout === layout));
        return button;
      }),
    );
  }

  // ---- the numbers over the pictures ----

  private drawSummary(): void {
    const { state } = this.ctx;
    const { report } = deckNumbers(state.deck.entries, state.cardOf);
    const creatures = report.creatures.count;
    const stat = (value: string, label: string): HTMLElement => h('div.de-dv-stat', null, h('b', null, value), h('span', null, label));
    const tallest = Math.max(1, ...report.curve.map((c) => c.total));
    const curve = h(
      'div.de-dv-curve',
      { role: 'img', 'aria-label': 'Mana curve of the spells: ' + report.curve.map((c, i) => c.total + ' at ' + i).join(', ') },
      ...report.curve.map((column, i) =>
        h(
          'div.de-dv-col',
          { title: plural(column.total, 'spell') + ' at mana value ' + i + (i === report.curve.length - 1 ? ' or more' : '') },
          h('div.de-dv-track', null, h('div.de-dv-fill', { style: { height: (column.total / tallest) * 100 + '%' } })),
          h('span', null, i === report.curve.length - 1 ? i + '+' : String(i)),
        ),
      ),
    );
    setChildren(this.summary, [
      stat(String(report.cards), 'cards'),
      stat(String(report.lands), 'lands'),
      stat(String(creatures), 'creatures'),
      stat(String(Math.round(report.avgManaValueNonland * 100) / 100), 'average mana value'),
      ...(report.unknown.size > 0 ? [stat(String(sizeOf(report.unknown)), 'not in your card database')] : []),
      curve,
    ]);
    this.summary.hidden = report.cards === 0;
  }

  // ---- highlighting ----

  private drawChips(): void {
    const { state } = this.ctx;
    setChildren(
      this.chips,
      COLORS.flatMap(([letter, name]) => {
        const shown = state.deck.entries.filter((e) => {
          const card = state.cardOf(e);
          return card !== undefined && hasColor(card, letter);
        });
        // A color only the sideboard has can still be highlighted there.
        if (shown.length === 0 && !this.wanted.has(letter)) return [];
        // The cards counted are those of the numbers above: the main deck and the commanders.
        const count = shown.reduce((sum, e) => sum + (isPlayed(e) ? e.count : 0), 0);
        const chip = h('button.de-dv-chip', { type: 'button', title: plural(count, name + ' card'), 'aria-label': 'Highlight ' + name + ' cards', onclick: () => this.toggleColor(letter) }, '{' + letter + '}', h('span', null, String(count)));
        chip.setAttribute('aria-pressed', String(this.wanted.has(letter)));
        return [chip];
      }),
    );
  }

  private toggleColor(letter: ColorFilter): void {
    if (!this.wanted.delete(letter)) this.wanted.add(letter);
    this.drawChips();
    this.markMatches();
  }

  /** Dims what does not match; nothing moves, so the deck keeps its shape. */
  private markMatches(): void {
    const typed = this.find.value.trim().toLowerCase();
    const filtering = typed !== '' || this.wanted.size > 0;
    let matches = 0;
    for (const { element, name, card } of this.tiles) {
      const words = [name, card?.typeLine ?? '', card?.text ?? ''].join('\n').toLowerCase();
      const match = words.includes(typed) && (this.wanted.size === 0 || (card !== undefined && [...this.wanted].some((c) => hasColor(card, c))));
      element.classList.toggle('dim', !match);
      if (match) matches++;
    }
    this.matched.textContent = filtering ? matches + ' of ' + plural(this.tiles.length, 'card') : '';
  }

  // ---- actions on a card ----

  private actions(key: string): (MenuItem & { short: string })[] {
    const { state } = this.ctx;
    const entry = state.deck.entries.find((e) => entryKey(e) === key);
    if (!entry) return [];
    const token = entry.zone === 'tokens';
    const commander = entry.zone === 'commander';
    // As swapEntry decides it.
    const swap = entry.zone === 'main' && entry.customZone === undefined ? 'Move to sideboard' : 'Move to maindeck';
    return [
      { label: 'Add one', short: '+', disabled: commander, run: () => state.apply(changeCount(state.deck, key, 1)) },
      { label: 'Remove one', short: '−', run: () => state.apply(changeCount(state.deck, key, -1)) },
      { label: swap, short: swap, disabled: token, run: () => state.apply(swapEntry(state.deck, key)) },
      { label: 'Set as commander', short: 'Commander', disabled: token || commander, run: () => state.apply(setCommander(state.deck, key)) },
      { label: 'Remove all copies', short: 'Remove', separator: true, run: () => state.apply(removeEntry(state.deck, key)) },
    ];
  }

  private drawBar(): void {
    const { state } = this.ctx;
    const key = state.currentRow;
    const entry = key === null ? undefined : state.deck.entries.find((e) => entryKey(e) === key);
    this.bar.hidden = !entry;
    setChildren(
      this.bar,
      entry && key !== null
        ? [
            h('span.de-dv-name', null, h('b', null, entry.name), h('span.de-dim', null, ' ×' + entry.count)),
            ...this.actions(key).map((a) => h('button.btn.mini', { type: 'button', title: a.label, 'aria-label': a.label, disabled: a.disabled === true, onclick: () => a.run?.() }, a.short)),
          ]
        : [],
    );
  }

  // ---- folding ----

  /** The zones and groups folded away in each deck, by the deck's id, for as long as the editor is open. */
  private readonly folded = new Map<string, Set<string>>();
  private foldedNow(): Set<string> {
    const { id } = this.ctx.state.deck;
    const folded = this.folded.get(id) ?? new Set<string>();
    this.folded.set(id, folded);
    return folded;
  }

  /** A heading that opens and folds what is under it. */
  private heading(tag: 'h3.de-zone-banner' | 'h4.de-group-banner', id: string, text: string, under: HTMLElement): HTMLElement {
    const folded = this.foldedNow();
    under.hidden = folded.has(id);
    const button = h(
      'button.de-fold',
      {
        type: 'button',
        onclick: (event: Event) => {
          event.stopPropagation?.();
          under.hidden = !under.hidden;
          if (under.hidden) folded.add(id);
          else folded.delete(id);
          button.setAttribute('aria-expanded', String(!under.hidden));
        },
      },
      text,
    );
    button.setAttribute('aria-expanded', String(!under.hidden));
    return h(tag, null, button);
  }

  // ---- quick add ----

  private suggest(): void {
    const typed = this.quick.value.trim().toLowerCase();
    if (typed === '') {
      this.found = [];
      this.suggestions.hidden = true;
      return;
    }
    const starts: DbCard[] = [];
    const contains: DbCard[] = [];
    for (const card of this.ctx.state.db.cards) {
      const at = card.nameLower.indexOf(typed);
      if (at === 0) starts.push(card);
      else if (at > 0 && contains.length < SUGGESTIONS) contains.push(card);
      if (starts.length >= SUGGESTIONS) break;
    }
    this.found = [...starts, ...contains].slice(0, SUGGESTIONS);
    this.picked = 0;
    this.drawSuggestions();
  }

  private drawSuggestions(): void {
    this.suggestions.hidden = this.found.length === 0;
    setChildren(
      this.suggestions,
      this.found.map((card, i) => {
        const option = h('button.de-suggest-item', { type: 'button', role: 'option', tabIndex: -1, onclick: () => ((this.picked = i), this.addPicked(false)) }, h('span', null, card.name), h('span.de-dim', null, card.card.typeLine));
        option.setAttribute('aria-selected', String(i === this.picked));
        option.addEventListener('mouseenter', () => this.ctx.state.show(this.ctx.state.printingOf(card.card)));
        return option;
      }),
    );
    const card = this.found[this.picked];
    if (card) this.ctx.state.show(this.ctx.state.printingOf(card.card));
  }

  private quickKeys(event: KeyboardEvent): void {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (this.found.length === 0) return;
      this.picked = (this.picked + (event.key === 'ArrowDown' ? 1 : this.found.length - 1)) % this.found.length;
      this.drawSuggestions();
    } else if (event.key === 'Enter') {
      event.preventDefault();
      this.addPicked(event.ctrlKey || event.metaKey || event.shiftKey);
    } else if (event.key === 'Escape') {
      this.suggestions.hidden = true;
    }
  }

  private addPicked(toSideboard: boolean): void {
    if (this.found.length === 0) this.suggest();
    const card = this.found[this.picked];
    if (!card) return void this.ctx.toast('No card name contains "' + this.quick.value.trim() + '".');
    this.ctx.state.add(card.card, toSideboard ? SIDE : MAIN);
    this.suggestions.hidden = true;
    this.quick.focus();
    if (typeof this.quick.select === 'function') this.quick.select();
  }

  // ---- the cards ----

  private markCurrent(): void {
    for (const { element } of this.tiles) element.classList.toggle('current', element.dataset.key === this.ctx.state.currentRow);
    this.drawBar();
  }

  /** Whether this tab is the one on the screen. */
  setVisible(visible: boolean): void {
    this.visible = visible;
    this.dressTiles();
  }

  /**
   * Only what is on the screen is dressed. A card dressed and not shown for long is forgotten (worn.ts),
   * also when the tab was left before a frame was drawn, so what counts is what the card has on it.
   */
  private dressTiles(): void {
    if (!this.visible) return;
    for (const tile of this.tiles) {
      if (!isDressed(tile.element)) dress(tile.element, lookOf(profile(), tile.name), { still: true });
    }
  }

  draw(): void {
    const { state } = this.ctx;
    this.tiles = [];
    const overlap = state.prefs.deckLayout === 'Overlap';
    this.drawLayouts();
    this.drawSummary();
    this.drawChips();
    const width = Math.round(1.2 * state.prefs.deckCardSize);
    const height = Math.round(width * CARD_RATIO);
    this.body.dataset.layout = overlap ? 'overlap' : 'flat';
    this.body.style.setProperty?.('--de-stack-w', width + 'px');
    this.body.style.setProperty?.('--de-stack-h', height + 'px');
    const sections = groupDeck(state.deck.entries, state.cardOf, state.prefs.groupBy, this.sortOrder(state.prefs.sortBy));
    if (sections.length === 0) {
      setChildren(this.body, [h('p.de-empty', null, 'Add cards using the search bar or database tab to have them appear here')]);
      this.matched.textContent = '';
      this.drawBar();
      return;
    }
    setChildren(this.body, sections.map((section) => this.zone(section)));
    this.dressTiles();
    this.markMatches();
    this.drawBar();
  }

  private zone(section: DeckSection): HTMLElement {
    // The maindeck and sideboard may each have a zone of one name.
    const id = section.zone + ':' + (section.customZone ?? section.title);
    const groups = h('div.de-stack-groups', null, ...section.groups.map((group) => this.group(id, group)));
    return h('section.de-stack-zone', null, this.heading('h3.de-zone-banner', id, section.title + ' (' + section.count + ')', groups), groups);
  }

  private group(zone: string, group: DeckGroup): HTMLElement {
    const cards = h(
      'div.de-stack-cards',
      null,
      ...group.rows.flatMap((row) => {
        const ref = { name: row.entry.name, set: row.entry.set, num: row.entry.num };
        // Every copy is its own picture, as in Cockatrice.
        return Array.from({ length: Math.min(row.entry.count, 99) }, () => this.tile(entryKey(row.entry), ref, row.card));
      }),
    );
    const label = (group.name === '' ? '' : group.name + ' ') + '(' + group.count + ')';
    return h('div.de-stack-group', null, this.heading('h4.de-group-banner', zone + '/' + group.name, label, cards), cards);
  }

  private tile(key: string, ref: CardRef, card: Card | undefined): HTMLElement {
    const { state } = this.ctx;
    const tile = cardBox(this.ctx, ref, card, 'de-stack-card');
    tile.dataset.key = key;
    tile.tabIndex = -1;
    if (state.currentRow === key) tile.classList.add('current');
    tile.addEventListener('click', (event: Event) => {
      if ((event as MouseEvent).altKey) return void state.apply(changeCount(state.deck, key, 1));
      // A second click on the selected card lets it go.
      state.show(ref);
      state.setCurrentRow(state.currentRow === key ? null : key);
    });
    tile.addEventListener('dblclick', () => state.apply(swapEntry(state.deck, key)));
    tile.addEventListener('contextmenu', (event: Event) => {
      const mouse = event as MouseEvent;
      event.preventDefault();
      if (mouse.altKey) return void state.apply(changeCount(state.deck, key, -1));
      state.show(ref);
      state.setCurrentRow(key);
      menu(this.ctx, { x: mouse.clientX, y: mouse.clientY }, this.actions(key));
    });
    tile.addEventListener('mouseenter', () => {
      if (state.currentRow === null) state.show(ref);
    });
    draggable(tile, () => ({ kind: 'row', key }));
    this.tiles.push({ element: tile, name: ref.name, card });
    return tile;
  }

  dispose(): void {
    for (const off of this.offs) off();
  }
}
