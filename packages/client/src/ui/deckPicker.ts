// Choose a deck and its commander(s): one built in the deck editor ("My decks", kept in this
// browser) or one from the Cockatrice `decks` folder. Both are read and sent the same way. Used by the join form and the waiting
// room. The decks are a searchable list; each is read in the background (on this computer only) to
// show its commanders, picture, card count, colours and any cards missing from the card database.
import { LIMITS, type CardRef, type Color } from '@proxytable/shared';
import type { CardIndex } from '../data/cardIndex.js';
import { imageUrl } from '../data/imageResolver.js';
import { myDeckId } from '../data/myDecks.js';
import { loadEvil } from '../data/evilList.js';
import { h, setChildren, setText } from './dom.js';
import { setEvil, summaryEvil } from './evilShare.js';
import {
  commanderChoices, deckColors, deckMatches, deckProblem, missingWords, selectDeck, settleDeck, summarizeDeck,
  type DeckSelection, type DeckSummary,
} from './lobbyModel.js';
import './lobby.css';

const describe = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** What the list knows of one deck file. */
type Preview =
  | { state: 'reading' }
  | { state: 'ok'; summary: DeckSummary; colors: Color[]; commanders: string[] }
  | { state: 'bad'; problem: string };

/** Whose picture and colours stand for the deck: its commanders, else its banner card. */
const leadersOf = (summary: DeckSummary): CardRef[] => (summary.commanderZone.length > 0 ? summary.commanderZone : summary.distinct.filter((d) => d.banner).map((d) => d.ref));

interface Row {
  file: string;
  name: string;
  /** Built in the deck editor, not a file of the decks folder. */
  mine: boolean;
  item: HTMLLIElement;
  button: HTMLButtonElement;
  /** How evil the deck is; not there until that is known. */
  evil: HTMLElement;
}

/** Colour pips for a colour identity; colourless gets its own. */
export function colorPips(colors: readonly Color[]): HTMLElement {
  const names: Record<Color, string> = { W: 'white', U: 'blue', B: 'black', R: 'red', G: 'green' };
  const label = colors.length === 0 ? 'Colourless' : 'Colours: ' + colors.map((c) => names[c]).join(', ');
  return h(
    'span.ptl-pips',
    { title: label, 'aria-label': label, role: 'img' },
    ...(colors.length === 0 ? ['C'] : colors).map((c) => h('span.ptl-pip', { dataset: { c } })),
  );
}

export class DeckPicker {
  readonly element: HTMLElement;
  private readonly search = h('input.deck-search', {
    type: 'search',
    placeholder: 'Search decks or commanders',
    autocomplete: 'off',
    spellcheck: false,
    'aria-label': 'Search your decks',
  });
  private readonly count = h('span.ptl-deck-count');
  private readonly list = h('ul.ptl-deck-list', { 'aria-label': 'Your decks' });
  private readonly empty = h('p.ptl-hint.ptl-deck-none', { hidden: true }, 'No deck matches that search.');
  private readonly info = h('div.deck-info');
  private readonly commanders = h('div.commanders');
  private rows: Row[] = [];
  private readonly previews = new Map<string, Preview>();
  /** The deck in force: the last one that could be used. */
  private current: DeckSelection | null = null;
  /** The file being read for the player, if any. */
  private reading: string | null = null;
  private loading = false;
  /** Listing the decks on the way to restoring one. */
  private opening = false;
  /** Bumped by every load, so a slow one cannot overwrite a newer choice. */
  private loads = 0;
  private warming = false;
  /** The list has both the player's own decks and folder decks. */
  private mixed = false;

  constructor(
    private readonly index: CardIndex,
    /** `byPlayer` is true when the player put a different deck or commander in force. */
    private readonly onChange: (selection: DeckSelection | null, byPlayer: boolean) => void,
  ) {
    this.element = h(
      'div.deck-picker',
      null,
      h('div.ptl-deck-tools', null, this.search, this.count),
      this.list,
      this.empty,
      this.info,
      this.commanders,
    );
    this.search.addEventListener('input', () => this.filter());
    this.search.addEventListener('keydown', (event: Event) => {
      const key = (event as KeyboardEvent).key;
      if (key === 'ArrowDown' || key === 'Enter') {
        event.preventDefault();
        this.visibleRows()[0]?.button.focus();
      }
    });
    this.list.addEventListener('keydown', (event: Event) => this.arrows(event as KeyboardEvent));
  }

  /** What Join would use: nothing while a file is being read. */
  get selection(): DeckSelection | null {
    return this.loading ? null : this.current;
  }

  /** A deck file is being read, or is about to be. */
  get busy(): boolean {
    return this.loading || this.opening;
  }

  /** The deck in force, also while another is being read. */
  get inForce(): DeckSelection | null {
    return this.current;
  }

  /** Lists the decks and restores an earlier choice if that file is still there. */
  async open(initial?: { file: string | null; commanders?: CardRef[] | undefined }): Promise<void> {
    this.opening = Boolean(initial?.file);
    const files = await this.listDecks();
    this.opening = false;
    if (!initial?.file || !files.includes(initial.file)) {
      this.onChange(this.current, false);
    } else {
      await this.load(initial.file, initial.commanders, false);
    }
    void this.warm();
  }

  /** Shows a deck that is already in force (the one the server holds) without reading it again. */
  async show(selection: DeckSelection): Promise<void> {
    this.current = selection;
    this.remember(selection.file, selection.summary);
    this.render(null);
    // The file may have gone or been renamed since it was read; it is still the deck in force.
    const files = await this.listDecks();
    if (!files.includes(selection.file)) this.addRow(selection.file, selection.summary.name, myDeckId(selection.file) !== null);
    this.mark();
    void this.warm();
  }

  /** Picks a deck as the player would (for the list's buttons). */
  choose(file: string): void {
    void this.load(file, undefined, true);
  }

  private async listDecks(): Promise<string[]> {
    try {
      const decks = await this.index.listDecks();
      for (const d of decks) if (!this.rows.some((r) => r.file === d.file)) this.addRow(d.file, d.name, d.source === 'mine');
      this.mixed = this.rows.some((r) => r.mine) && this.rows.some((r) => !r.mine);
      for (const row of this.rows) this.drawRow(row);
      if (decks.length === 0 && !this.current) {
        this.info.replaceChildren(h('p.ptl-alert.warn', null, 'No decks yet. Build one in the deck editor, or save one in Cockatrice and reload this page.'));
      }
      this.filter();
      return decks.map((d) => d.file);
    } catch (error) {
      this.info.replaceChildren(h('p.form-error.ptl-alert.danger', null, `Could not list the decks: ${describe(error)}`));
      return [];
    }
  }

  private addRow(file: string, name: string, mine = false): void {
    const button = h('button.ptl-deck', { type: 'button', dataset: { file }, tabIndex: -1, onclick: () => this.choose(file) });
    const item = h('li', null, button);
    this.rows.push({ file, name, mine, item, button, evil: h('span.ptl-tag.evil', { hidden: true }) });
    this.list.append(item);
    const row = this.rows.at(-1)!;
    this.drawRow(row);
    // The deck in force was read before there were rows.
    const read = this.previews.get(file);
    if (read?.state === 'ok') this.dress(row, read.summary);
  }

  /** Reads every listed deck once, one at a time, for the list's details. Never for the server. */
  private async warm(): Promise<void> {
    if (this.warming) return;
    this.warming = true;
    for (const row of this.rows) {
      if (this.previews.has(row.file)) continue;
      this.previews.set(row.file, { state: 'reading' });
      try {
        this.remember(row.file, summarizeDeck(row.file, await this.index.loadDeck(row.file), this.index));
      } catch (error) {
        this.previews.set(row.file, { state: 'bad', problem: deckProblem(error) });
      }
      this.drawRow(row);
      this.filter();
    }
    this.warming = false;
  }

  private remember(file: string, summary: DeckSummary): void {
    const commanders = leadersOf(summary);
    this.previews.set(file, {
      state: 'ok',
      summary,
      colors: deckColors(summary, commanders, this.index),
      commanders: commanders.map((c) => c.name),
    });
    const row = this.rows.find((r) => r.file === file);
    if (!row) return;
    this.drawRow(row);
    this.dress(row, summary);
  }

  /** The picture and the evil score of a deck that was read. */
  private dress(row: Row, summary: DeckSummary): void {
    const first = leadersOf(summary)[0];
    if (first) void this.art(row, first);
    this.score(row, summary);
  }

  private score(row: Row, summary: DeckSummary): void {
    // The rest of what a deck says does not wait for the list of scores.
    void loadEvil().then(() => {
      // With the commanders chosen for the deck in force, as the waiting room is told. Of the others a banner card
      // alone is no commander: the same score as in the deck editor.
      const leads = this.current?.file === row.file ? this.current.commanders : summary.commanderZone;
      setEvil(row.evil, summaryEvil(summary, leads, this.index).score);
      row.evil.hidden = false;
    });
  }

  /** The score of a deck whose commanders were chosen, or that is no longer the one in force. */
  private scoreAgain(file: string | undefined): void {
    const row = this.rows.find((r) => r.file === file);
    const read = file === undefined ? undefined : this.previews.get(file);
    if (row && read?.state === 'ok') this.score(row, read.summary);
  }

  /** The commander's picture on the row, when this computer has one. */
  private async art(row: Row, commander: CardRef): Promise<void> {
    if (!this.index.images) return;
    const url = await imageUrl(this.index, commander).catch(() => null);
    const box = row.button.querySelector('.ptl-deck-art');
    if (!url || !box) return;
    box.replaceChildren(h('img', { src: url, alt: '', decoding: 'async' }));
    box.classList.add('has-art');
  }

  private drawRow(row: Row): void {
    const preview = this.previews.get(row.file);
    const initials = row.name.replace(/[^\p{L}\p{N}]+/gu, ' ').split(' ').filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('');
    const art = row.button.querySelector('.ptl-deck-art') ?? h('span.ptl-deck-art', { 'aria-hidden': 'true' }, initials || '?');
    const meta: (HTMLElement | null)[] = [];
    // Where the deck lives, said on every row once the list has both kinds.
    if (row.mine) meta.push(h('span.ptl-tag.you', { title: 'Built in the deck editor and saved in this browser' }, 'My deck'));
    else if (this.mixed) meta.push(h('span.ptl-tag', { title: 'A file in your Cockatrice decks folder' }, 'Cockatrice folder'));
    let sub: HTMLElement;
    if (preview?.state === 'ok') {
      const { summary } = preview;
      sub = h('span.ptl-deck-sub', null, preview.commanders.length > 0 ? preview.commanders.join(' & ') : 'No commander in the file');
      meta.push(colorPips(preview.colors), h('span.ptl-deck-cards', null, `${summary.cards.length} cards`), row.evil);
      if (summary.missing.length > 0) {
        meta.push(h('span.ptl-tag.warn', { title: missingWords(summary.missing) ?? '' }, `${summary.missing.length} missing`));
      }
    } else if (preview?.state === 'bad') {
      sub = h('span.ptl-deck-sub', null, 'Cannot be read');
      meta.push(h('span.ptl-tag.danger', { title: preview.problem }, 'Problem'));
    } else {
      sub = h('span.ptl-deck-sub.dim', null, preview?.state === 'reading' ? 'Reading…' : '');
    }
    setChildren(row.button, [
      art,
      h('span.ptl-deck-body', null, h('span.ptl-deck-name', null, row.name), sub, h('span.ptl-deck-meta', null, ...meta)),
      h('span.ptl-deck-check', { 'aria-hidden': 'true' }),
    ]);
    const missing = preview?.state === 'ok' ? missingWords(preview.summary.missing) : preview?.state === 'bad' ? preview.problem : null;
    row.button.title = missing ?? '';
  }

  private visibleRows(): Row[] {
    return this.rows.filter((r) => !r.item.hidden);
  }

  private filter(): void {
    const query = this.search.value.trim();
    for (const row of this.rows) {
      const preview = this.previews.get(row.file);
      row.item.hidden = !deckMatches(query, row.name, preview?.state === 'ok' ? preview.commanders : []);
    }
    const shown = this.visibleRows().length;
    setText(this.count, query === '' ? `${this.rows.length} deck${this.rows.length === 1 ? '' : 's'}` : `${shown} of ${this.rows.length}`);
    this.empty.hidden = !(query !== '' && shown === 0);
    this.search.hidden = this.rows.length === 0;
    this.mark();
  }

  /** The chosen row stands out, and is the one Tab lands on (the others are reached with the arrows). */
  private mark(): void {
    const chosen = this.reading ?? this.current?.file ?? null;
    const visible = this.visibleRows();
    const tabStop = visible.find((r) => r.file === chosen) ?? visible[0];
    for (const row of this.rows) {
      const on = row.file === chosen;
      row.button.classList.toggle('chosen', on);
      row.button.classList.toggle('reading', on && this.reading !== null);
      row.button.setAttribute('aria-pressed', String(on));
      row.button.tabIndex = row === tabStop ? 0 : -1;
    }
  }

  private arrows(event: KeyboardEvent): void {
    const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
    if (step === 0) return;
    const visible = this.visibleRows();
    const at = visible.findIndex((r) => r.button === event.target);
    if (at < 0) return;
    event.preventDefault();
    if (at + step < 0) return this.search.focus();
    visible[Math.min(visible.length - 1, at + step)]?.button.focus();
  }

  private async load(file: string, commanders: CardRef[] | undefined, byPlayer: boolean): Promise<void> {
    const load = ++this.loads;
    let attempt: DeckSelection | Error | null = null;
    if (file) {
      this.loading = true;
      this.reading = file;
      this.mark();
      this.commanders.replaceChildren();
      this.info.replaceChildren(h('p.ptl-hint', null, 'Reading the deck…'));
      this.onChange(this.current, false);
      try {
        attempt = await selectDeck(this.index, file, commanders);
      } catch (error) {
        attempt = new Error(deckProblem(error));
      }
      if (load !== this.loads) return;
    }
    this.loading = false;
    this.reading = null;
    if (attempt instanceof Error) this.previews.set(file, { state: 'bad', problem: attempt.message });
    else if (attempt) this.remember(attempt.file, attempt.summary);
    const row = this.rows.find((r) => r.file === file);
    if (row) this.drawRow(row);
    const settled = settleDeck(this.current, attempt);
    const before = this.current?.file;
    this.current = settled.selection;
    if (before !== this.current?.file) this.scoreAgain(before);
    this.mark();
    this.render(settled.problem);
    this.onChange(this.current, byPlayer && settled.changed);
  }

  /** The deck in force and, if the last change was not made, why. */
  private render(problem: string | null): void {
    const notes: HTMLElement[] = [];
    if (this.current) {
      const { cards, missing, name } = this.current.summary;
      notes.push(h('p.ptl-deck-chosen', null, h('span.ptl-dim', null, 'Playing '), h('strong', null, name), ` · ${cards.length} cards`));
      const words = missingWords(missing);
      if (words) notes.push(h('p.ptl-alert.warn', null, words));
    }
    if (problem) notes.push(h('p.form-error.ptl-alert.danger', { role: 'alert' }, problem));
    setChildren(this.info, notes);
    if (this.current) this.showCommanders();
    else this.commanders.replaceChildren();
  }

  private setCommanders(commanders: CardRef[]): void {
    if (!this.current) return;
    this.current = { ...this.current, commanders };
    this.scoreAgain(this.current.file);
    this.render(null);
    this.onChange(this.current, true);
  }

  private showCommanders(): void {
    const { summary, commanders } = this.current!;
    const chips = commanders.map((c, i) =>
      h(
        'span.ptl-chip',
        null,
        c.name,
        h(
          'button.ptl-chip-x',
          { type: 'button', title: `Remove ${c.name}`, 'aria-label': `Remove ${c.name}`, onclick: () => this.setCommanders(commanders.filter((_, at) => at !== i)) },
          '×',
        ),
      ),
    );
    const { likely, rest } = commanderChoices(summary, commanders);
    const offered = [...likely, ...rest];
    const add = h(
      'select.commander-select',
      { disabled: commanders.length >= LIMITS.maxCommanders, 'aria-label': 'Add a commander' },
      h('option', { value: '' }, commanders.length === 0 ? 'No commander (pick one…)' : 'Add another…'),
      likely.length > 0 ? h('optgroup', { label: 'Likely commanders' }, ...likely.map((c, i) => h('option', { value: String(i) }, c.name))) : null,
      rest.length > 0 ? h('optgroup', { label: 'Other cards' }, ...rest.map((c, i) => h('option', { value: String(likely.length + i) }, c.name))) : null,
    );
    add.addEventListener('change', () => {
      const picked = add.value === '' ? undefined : offered[Number(add.value)];
      if (picked) this.setCommanders([...commanders, picked]);
    });
    this.commanders.replaceChildren(h('span.ptl-label', null, commanders.length > 1 ? 'Commanders' : 'Commander'), h('div.ptl-chips', null, ...chips, add));
  }
}
