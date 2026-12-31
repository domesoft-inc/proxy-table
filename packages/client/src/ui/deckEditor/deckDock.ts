// The deck panel: the deck's name, comments, format, banner card and tags; the commander slots; the
// card list in zones and groups with a count on every row; and the undo history.
//
// The fields, the buttons, the list's layout and its keys follow Cockatrice's deck dock
// (https://github.com/Cockatrice/Cockatrice, licensed GPL-2.0):
//   cockatrice/src/interface/widgets/deck_editor/deck_editor_deck_dock_widget.cpp
//   cockatrice/src/interface/widgets/deck_editor/deck_list_history_manager_widget.cpp
// The commander slots, the typed counts, the large card total and dragging are ours.
import { codFileName } from '@proxytable/shared';
import { evilLabel } from '../../data/evil.js';
import { evilOfDeck } from '../../data/evilList.js';
import { h, manaCostEl, setChildren, setText } from '../dom.js';
import { deckNumbers } from './deckReport.js';
import { GROUP_BYS, groupDeck, type DeckRow, type SortKey } from './deckGroups.js';
import { draggable, dropTarget, menu, popover, select, type DragPayload, type EditorCtx, type MenuItem } from './kit.js';
import {
  COMMANDER, MAIN, MAX_COMMANDERS, MAYBE, SIDE, addCard, addCommander, changeCount, commandersOf, entryKey, moveEntry, removeEntry, setBannerCard, setComments, setCommander, setCount,
  setFormat, setName, setTags, swapEntry, zoneCount, type ZoneRef,
} from './model.js';

const FORMATS = ['', 'commander', 'standard', 'pioneer', 'modern', 'legacy', 'vintage', 'pauper', 'brawl', 'oathbreaker'];
const SORT_WORDS: Record<string, SortKey[]> = { Name: ['Name'], 'Mana value': ['Mana Cost', 'Name'] };

export class DeckDock {
  readonly element: HTMLElement;
  private readonly name = h('input.de-deck-name', { type: 'text', maxLength: 255, placeholder: 'Untitled deck', 'aria-label': 'Deck name' });
  private readonly comments = h('textarea.de-deck-comments', { rows: 2, placeholder: 'Comments', 'aria-label': 'Comments' });
  private readonly format = h('select.de-select', { 'aria-label': 'Format' });
  private readonly banner = h('select.de-select', { 'aria-label': 'Banner card' });
  private readonly tags = h('div.de-tags');
  private readonly total = h('div.de-total', { 'aria-live': 'polite' });
  private readonly slots = h('div.de-commanders');
  private readonly tree = h('div.de-tree', { role: 'tree', tabIndex: 0, 'aria-label': 'Deck list' });
  private readonly rowButtons = h('div.de-row-buttons', { role: 'toolbar', 'aria-label': 'Selected card' });
  private readonly undo = h('button.btn.mini', { type: 'button', title: 'Undo (Ctrl+Z)', onclick: () => this.ctx.state.undo() }, 'Undo');
  private readonly redo = h('button.btn.mini', { type: 'button', title: 'Redo (Ctrl+Y)', onclick: () => this.ctx.state.redo() }, 'Redo');
  private readonly details = h('details.de-deck-details');
  private readonly evil = h('button.de-evil-bar', { type: 'button', onclick: () => this.showEvil() });
  /** The deck the score was last worked out for: drawing again for a sort does not. */
  private scored: unknown;
  private rows: DeckRow[] = [];
  private sortWords = 'Name';
  private readonly offs: (() => void)[] = [];

  constructor(private readonly ctx: EditorCtx) {
    const { state } = ctx;
    this.sortWords = state.prefs.sortBy === 'Mana Cost' ? 'Mana value' : 'Name';
    const historyButton = h('button.btn.mini', { type: 'button', title: 'Undo/Redo history', onclick: () => this.showHistory(historyButton) }, 'History');
    const groupBy = select('Group by', GROUP_BYS, state.prefs.groupBy, (value) => {
      state.setPref('groupBy', value);
      this.draw();
    });
    const sortBy = select('Sort cards in a group by', ['Name', 'Mana value'], this.sortWords, (value) => {
      this.sortWords = value;
      state.setPref('sortBy', value === 'Name' ? 'Name' : 'Mana Cost');
      this.draw();
    });
    // Unfolded where there is room for it; the player's own choice is remembered.
    this.details.open = state.prefs.detailsOpen ?? (typeof window !== 'undefined' && window.innerHeight >= 900);
    this.details.addEventListener('toggle', () => {
      if (state.prefs.detailsOpen !== this.details.open) state.setPref('detailsOpen', this.details.open);
    });
    this.details.append(
      h('summary', null, 'Deck details'),
      h('label.de-field', null, h('span', null, 'Comments:'), this.comments),
      h('div.de-field-row', null, h('label.de-field', null, h('span', null, 'Format:'), this.format), h('label.de-field', null, h('span', null, 'Banner Card'), this.banner)),
      h('div.de-field', null, h('span', null, 'Tags'), this.tags),
    );
    this.element = h(
      'section.de-deck',
      { 'aria-label': 'Deck' },
      h('div.de-panel-head', null, h('h2', null, 'Deck'), h('div.de-history', null, this.undo, this.redo, historyButton)),
      h('div.de-deck-top', null, h('label.de-field.grow', null, h('span', null, 'Deck name:'), this.name), this.total),
      this.evil,
      this.details,
      this.slots,
      h('div.de-tree-tools', null, h('label.de-inline', null, 'Group by:', groupBy), h('label.de-inline', null, 'Sort:', sortBy), this.rowButtons),
      this.tree,
    );
    this.name.addEventListener('change', () => state.apply(setName(state.deck, this.name.value)));
    this.comments.addEventListener('change', () => state.apply(setComments(state.deck, this.comments.value)));
    this.format.addEventListener('change', () => state.apply(setFormat(state.deck, this.format.value)));
    this.banner.addEventListener('change', () => state.apply(setBannerCard(state.deck, this.banner.value)));
    this.tree.addEventListener('keydown', (event: Event) => this.keys(event as KeyboardEvent));
    // Anything dropped on the list goes to the main deck; the zone headings take drops for their zone.
    dropTarget(this.tree, (payload) => this.dropOn(payload, MAIN));
    this.offs.push(state.onDeck(() => this.draw()), state.onCurrent(() => this.markCurrent()));
    this.draw();
  }

  /** Puts a dragged database card or deck row into a zone. */
  private dropOn(payload: DragPayload, zone: ZoneRef, slot?: number): void {
    const { state } = this.ctx;
    if (payload.kind === 'row') {
      state.apply(zone.zone === 'commander' ? setCommander(state.deck, payload.key, slot) : moveEntry(state.deck, payload.key, zone));
      return;
    }
    const card = state.findCard(payload.ref);
    const toAdd = { ...payload.ref, isToken: card?.isToken === true };
    state.apply(zone.zone === 'commander' ? addCommander(state.deck, toAdd, slot) : addCard(state.deck, toAdd, zone));
  }

  draw(): void {
    const { state } = this.ctx;
    const deck = state.deck;
    if (this.name.value !== deck.name) this.name.value = deck.name;
    if (this.comments.value !== deck.comments) this.comments.value = deck.comments;
    const formats = FORMATS.includes(deck.format) ? FORMATS : [...FORMATS, deck.format];
    setChildren(this.format, formats.map((f) => h('option', { value: f, selected: f === deck.format }, f === '' ? '(none)' : f)));
    this.format.value = deck.format;
    const names = [...new Set(deck.entries.filter((e) => e.zone !== 'tokens').map((e) => e.name))].sort((a, b) => a.localeCompare(b, 'en'));
    const bannerNames = deck.bannerCard !== '' && !names.includes(deck.bannerCard) ? [deck.bannerCard, ...names] : names;
    setChildren(this.banner, [h('option', { value: '' }, '-'), ...bannerNames.map((n) => h('option', { value: n, selected: n === deck.bannerCard }, n))]);
    this.banner.value = deck.bannerCard;
    this.drawTags();
    this.drawTotal();
    this.drawEvil();
    this.drawSlots();
    this.drawTree();
    this.undo.disabled = !state.history.canUndo;
    this.redo.disabled = !state.history.canRedo;
  }

  private drawTotal(): void {
    const deck = this.ctx.state.deck;
    const main = zoneCount(deck, 'main');
    const commander = deck.format === 'commander';
    const side = zoneCount(deck, 'side');
    const maybe = zoneCount(deck, 'maybe');
    const extra = [side > 0 ? side + ' sideboard' : '', maybe > 0 ? maybe + ' maybe' : ''].filter(Boolean).join(' · ');
    setChildren(this.total, [
      h('span.de-total-n', { dataset: { state: !commander ? 'plain' : main === 100 ? 'ok' : main > 100 ? 'over' : 'under' } }, String(main)),
      commander ? h('span.de-total-of', null, ' / 100') : h('span.de-total-of', null, main === 1 ? ' card' : ' cards'),
      extra !== '' ? h('span.de-total-extra', null, extra) : null,
    ].filter((x): x is HTMLElement => x !== null));
    this.total.title = commander ? 'A Commander deck has 100 cards with its commander' : 'Cards in the main deck';
  }

  private drawEvil(): void {
    const { state } = this.ctx;
    if (this.scored === state.deck) return;
    this.scored = state.deck;
    // The cards that are played, as in the analytics and the waiting room.
    const { score, title } = evilOfDeck(deckNumbers(state.deck.entries, state.cardOf).rows);
    const label = evilLabel(title, score);
    setText(this.evil, label);
    this.evil.title = label + ' (how annoying the deck is to play against, 0 to 100). Click to see why.';
  }

  /** Opens the analytics at their evil section, by the buttons a player would press. */
  private showEvil(): void {
    const press = (selector: string, words: string): void => [...(this.ctx.layer.querySelectorAll?.<HTMLElement>(selector) ?? [])].find((b) => b.textContent === words)?.click();
    press('button.de-tab', 'Deck Analytics');
    press('.de-an-nav button', 'Evil score');
  }

  private drawTags(): void {
    const { state } = this.ctx;
    const input = h('input.de-tag-input', { type: 'text', placeholder: 'Add a tag', 'aria-label': 'Add a tag', maxLength: 40 });
    input.addEventListener('keydown', (event: Event) => {
      if ((event as KeyboardEvent).key !== 'Enter' || input.value.trim() === '') return;
      event.preventDefault();
      state.apply(setTags(state.deck, [...state.deck.tags, input.value]));
    });
    setChildren(this.tags, [
      ...state.deck.tags.map((tag) =>
        h('span.de-chip', null, tag, h('button.de-chip-x', { type: 'button', 'aria-label': 'Remove the tag ' + tag, onclick: () => state.apply(setTags(state.deck, state.deck.tags.filter((t) => t !== tag))) }, '×')),
      ),
      input,
    ]);
  }

  private drawSlots(): void {
    const { state } = this.ctx;
    const commanders = commandersOf(state.deck);
    const slots: HTMLElement[] = [];
    for (let slot = 0; slot < MAX_COMMANDERS; slot++) {
      const entry = commanders[slot];
      let el: HTMLElement;
      if (entry) {
        const key = entryKey(entry);
        const card = state.cardOf(entry);
        el = h(
          'div.de-slot.filled',
          { tabIndex: 0, title: entry.name, onclick: () => this.select(key), onfocus: () => this.select(key) },
          h('span.de-slot-label', null, slot === 0 ? 'Commander' : 'Partner'),
          h('span.de-slot-name', null, entry.name),
          card && card.manaCost !== '' ? manaCostEl(card.manaCost) : null,
          h('button.btn.mini', { type: 'button', title: 'Back to the main deck', 'aria-label': 'Move ' + entry.name + ' back to the main deck', onclick: (event: Event) => (event.stopPropagation(), state.apply(swapEntry(state.deck, key))) }, '×'),
        );
        el.dataset.key = key;
        if (state.currentRow === key) el.classList.add('current');
        draggable(el, () => ({ kind: 'row', key }));
      } else {
        if (slot === 1 && commanders.length === 0) continue;
        el = h('div.de-slot.empty', null, h('span.de-slot-label', null, slot === 0 ? 'Commander' : 'Partner (optional)'), h('span.de-dim', null, slot === 0 ? 'Drag a card here, or select one and press “Set as commander”' : 'Drag a second commander here'));
      }
      dropTarget(el, (payload) => this.dropOn(payload, COMMANDER, slot), (payload) => payload.kind === 'card' || payload.key !== (entry ? entryKey(entry) : ''));
      slots.push(el);
    }
    setChildren(this.slots, slots);
  }

  private drawTree(): void {
    const { state } = this.ctx;
    const sections = groupDeck(state.deck.entries, state.cardOf, state.prefs.groupBy, SORT_WORDS[this.sortWords] ?? ['Name']).filter((s) => s.zone !== 'commander');
    this.rows = sections.flatMap((s) => s.groups.flatMap((g) => g.rows));
    if (state.currentRow !== null && !state.deck.entries.some((e) => entryKey(e) === state.currentRow)) state.currentRow = null;
    const children: HTMLElement[] = [];
    if (state.deck.entries.length === 0) {
      children.push(h('p.de-empty', null, 'This deck is empty. Find a card in the database and press Enter, double-click it, or drag it here.'));
    }
    // The three boards always show, so that each can take a drop.
    const boards: [string, ZoneRef, 'main' | 'side' | 'maybe'][] = [['Maindeck', MAIN, 'main'], ['Sideboard', SIDE, 'side'], ['Maybeboard', MAYBE, 'maybe']];
    const zoneHead = (title: string, count: number, zone: ZoneRef | null): HTMLElement => {
      const head = h('div.de-zone-head', { role: 'presentation' }, h('span', null, title), h('span.de-count', null, String(count)));
      if (zone) dropTarget(head, (payload) => this.dropOn(payload, zone));
      return head;
    };
    for (const [title, ref, zone] of boards) {
      const section = sections.find((s) => s.zone === zone && s.customZone === undefined);
      children.push(zoneHead(title, zone === 'main' ? zoneCount(state.deck, 'main') : (section?.count ?? 0), ref));
      if (zone === 'maybe' && !section) children.push(h('p.de-zone-note', null, 'Cards you are still thinking about. They are kept with the deck but not played.'));
      for (const group of section?.groups ?? []) {
        children.push(h('div.de-group-head', { role: 'presentation' }, h('span', null, group.name), h('span.de-count', null, String(group.count))));
        for (const row of group.rows) children.push(this.row(row));
      }
      // Zones of the deck's own inside this board, other than the commanders (shown in their slots).
      for (const custom of sections.filter((s) => s.zone === zone && s.customZone !== undefined)) {
        children.push(h('div.de-group-head.custom', { role: 'presentation' }, h('span', null, custom.title), h('span.de-count', null, String(custom.count))));
        for (const row of custom.groups.flatMap((g) => g.rows)) children.push(this.row(row));
      }
    }
    const tokens = sections.find((s) => s.zone === 'tokens');
    if (tokens) {
      children.push(zoneHead('Tokens', tokens.count, null));
      for (const row of tokens.groups.flatMap((g) => g.rows)) children.push(this.row(row));
    }
    setChildren(this.tree, children);
    this.drawRowButtons();
  }

  private row(row: DeckRow): HTMLElement {
    const { state } = this.ctx;
    const { entry, card } = row;
    const key = entryKey(entry);
    const count = h('input.de-row-count', { type: 'text', inputMode: 'numeric', value: String(entry.count), 'aria-label': 'Copies of ' + entry.name, tabIndex: -1 });
    count.addEventListener('change', () => {
      const typed = Number(count.value.trim());
      if (!state.apply(setCount(state.deck, key, typed))) count.value = String(entry.count);
    });
    count.addEventListener('keydown', (event: Event) => event.stopPropagation());
    count.addEventListener('focus', () => typeof count.select === 'function' && count.select());
    const step = (label: string, title: string, delta: number): HTMLElement =>
      h('button.de-step', { type: 'button', tabIndex: -1, title, 'aria-label': title + ': ' + entry.name, onclick: (event: Event) => (event.stopPropagation(), this.select(key), state.apply(changeCount(state.deck, key, delta))) }, label);
    const el = h(
      'div.de-deck-row',
      { role: 'treeitem', dataset: { key, name: entry.name }, title: entry.name + (entry.set !== '' ? ' (' + entry.set + ') ' + entry.num : '') },
      step('−', 'One fewer', -1),
      count,
      step('+', 'One more', 1),
      h('span.de-row-name', null, entry.name),
      card ? (card.manaCost !== '' ? manaCostEl(card.manaCost) : null) : h('span.de-missing', { title: 'Not in your card database' }, '?'),
      entry.set !== '' ? h('span.de-row-set', null, entry.set) : null,
    );
    if (!card) el.classList.add('missing');
    if (state.currentRow === key) {
      el.classList.add('current');
      el.setAttribute('aria-selected', 'true');
    }
    el.addEventListener('click', () => this.select(key));
    el.addEventListener('dblclick', (event: Event) => {
      if (event.target === count) return;
      state.apply(swapEntry(state.deck, key));
    });
    el.addEventListener('mouseenter', () => {
      if (state.currentRow === null) state.show({ name: entry.name, set: entry.set, num: entry.num });
    });
    el.addEventListener('contextmenu', (event: Event) => {
      event.preventDefault();
      this.select(key);
      const e = event as MouseEvent;
      menu(this.ctx, { x: e.clientX, y: e.clientY }, this.rowMenu(key));
    });
    draggable(el, () => ({ kind: 'row', key }));
    return el;
  }

  private rowMenu(key: string): MenuItem[] {
    const { state } = this.ctx;
    const entry = state.deck.entries.find((e) => entryKey(e) === key);
    if (!entry) return [];
    const token = entry.zone === 'tokens';
    const move = (label: string, zone: ZoneRef): MenuItem => ({ label, disabled: token || (entry.zone === zone.zone && entry.customZone === undefined), run: () => state.apply(moveEntry(state.deck, key, zone)) });
    return [
      { label: 'Increment number', hint: '+', run: () => state.apply(changeCount(state.deck, key, 1)) },
      { label: 'Decrement number', hint: '−', run: () => state.apply(changeCount(state.deck, key, -1)) },
      { label: 'Remove row', hint: 'Del', run: () => state.apply(removeEntry(state.deck, key)) },
      { label: 'Swap card to/from sideboard', hint: 'Shift+S', disabled: token, run: () => state.apply(swapEntry(state.deck, key)) },
      { ...move('Move to zone: Maindeck', MAIN), separator: true },
      move('Move to zone: Sideboard', SIDE),
      move('Move to zone: Maybeboard', MAYBE),
      { label: 'Set as commander', separator: true, disabled: token || entry.zone === 'commander', run: () => state.apply(setCommander(state.deck, key)) },
      { label: 'Set as banner card', disabled: state.deck.bannerCard === entry.name, run: () => state.apply(setBannerCard(state.deck, entry.name)) },
    ];
  }

  private drawRowButtons(): void {
    const { state } = this.ctx;
    const key = state.currentRow;
    const entry = key === null ? undefined : state.deck.entries.find((e) => entryKey(e) === key);
    const button = (label: string, title: string, run: () => void, disabled = false): HTMLElement =>
      h('button.btn.mini', { type: 'button', title, 'aria-label': title, disabled: !entry || disabled, onclick: run }, label);
    const k = key ?? '';
    setChildren(this.rowButtons, [
      button('+', 'Increment number', () => state.apply(changeCount(state.deck, k, 1)), entry?.zone === 'commander'),
      button('−', 'Decrement number', () => state.apply(changeCount(state.deck, k, -1))),
      button('Remove', 'Remove row', () => state.apply(removeEntry(state.deck, k))),
      button('Swap', 'Swap card to/from sideboard', () => state.apply(swapEntry(state.deck, k)), entry?.zone === 'tokens'),
      button('Commander', 'Set as commander', () => state.apply(setCommander(state.deck, k)), entry?.zone === 'tokens' || entry?.zone === 'commander'),
    ]);
  }

  /** Makes a row current and shows its card. */
  select(key: string): void {
    const { state } = this.ctx;
    const entry = state.deck.entries.find((e) => entryKey(e) === key);
    if (!entry) return;
    state.show({ name: entry.name, set: entry.set, num: entry.num });
    state.setCurrentRow(key);
  }

  private markCurrent(): void {
    const key = this.ctx.state.currentRow;
    for (const el of [...Array.from(this.tree.childNodes), ...Array.from(this.slots.childNodes)] as HTMLElement[]) {
      if (el.dataset?.key === undefined) continue;
      el.classList.toggle('current', el.dataset.key === key);
      if (el.dataset.name !== undefined) el.setAttribute('aria-selected', String(el.dataset.key === key));
    }
    this.drawRowButtons();
  }

  private keys(event: KeyboardEvent): void {
    const { state } = this.ctx;
    const { key } = event;
    const keysOfRows = this.rows.map((r) => entryKey(r.entry));
    const at = state.currentRow === null ? -1 : keysOfRows.indexOf(state.currentRow);
    const done = (): void => event.preventDefault();
    if (key === 'ArrowDown' || key === 'ArrowUp') {
      done();
      const next = keysOfRows[Math.max(0, Math.min(keysOfRows.length - 1, at + (key === 'ArrowDown' ? 1 : -1)))];
      if (next !== undefined) {
        this.select(next);
        this.reveal(next);
      }
      return;
    }
    const current = state.currentRow;
    if (current === null) return;
    const mod = event.ctrlKey || event.metaKey;
    // Cockatrice's keys, and plain + and - besides.
    if (key === 'Enter' || (event.shiftKey && key === 'ArrowRight') || (mod && event.altKey && (key === '=' || key === '+')) || (!mod && (key === '+' || key === '='))) {
      done();
      state.apply(changeCount(state.deck, current, 1));
    } else if ((event.shiftKey && key === 'ArrowLeft') || (mod && event.altKey && key === '-') || (!mod && key === '-')) {
      done();
      state.apply(changeCount(state.deck, current, -1));
    } else if (key === 'Delete' || key === 'Backspace') {
      done();
      const next = keysOfRows[at + 1] ?? keysOfRows[at - 1] ?? null;
      if (state.apply(removeEntry(state.deck, current)) && next !== null) this.select(next);
    } else if (event.shiftKey && (key === 'S' || key === 's')) {
      done();
      state.apply(swapEntry(state.deck, current));
    }
  }

  private reveal(key: string): void {
    const el = (Array.from(this.tree.childNodes) as HTMLElement[]).find((node) => node.dataset?.key === key);
    if (el && typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'nearest' });
  }

  private showHistory(anchor: HTMLElement): void {
    const { state } = this.ctx;
    const entries = state.history.entries();
    const firstUndo = entries.findIndex((e) => e.kind === 'undo');
    const list = h(
      'div.de-history-list',
      null,
      h('p.de-dim', null, 'Click on an entry to revert to that point in the history.'),
      entries.length === 0 ? h('p.de-dim', null, 'Nothing has been changed yet.') : null,
      ...entries.flatMap((entry, i) => [
        i === firstUndo && i > 0 ? h('div.de-menu-sep') : null,
        h('button.de-menu-item', { type: 'button', dataset: { kind: entry.kind }, onclick: () => (state.travel(entry.kind, entry.steps), this.showHistory(anchor)) }, '[' + entry.kind + '] ' + entry.reason),
      ]),
    );
    popover(this.ctx, anchor, h('div.de-pop-body', null, h('h3', null, 'Undo/Redo history'), list), { className: 'de-history-pop' });
  }

  /** The file name the deck would be exported under (for the menu). */
  get fileName(): string {
    return codFileName(this.ctx.state.deck.name);
  }

  focusName(): void {
    this.name.focus();
    if (typeof this.name.select === 'function') this.name.select();
  }

  dispose(): void {
    for (const off of this.offs) off();
    setText(this.total, '');
  }
}
