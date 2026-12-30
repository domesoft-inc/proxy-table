// The sample hand tab: a hand drawn from the shuffled main deck, played as far as you like (mulligans
// and a card a turn), what the hand holds, how likely such hands are, and the odds of drawing what
// you are looking for.
//
// The hand and the odds table follow Cockatrice (https://github.com/Cockatrice/Cockatrice, licensed
// GPL-2.0):
//   cockatrice/src/interface/widgets/visual_deck_editor/visual_deck_editor_sample_hand_widget.cpp
//   cockatrice/src/interface/widgets/deck_analytics/analyzer_modules/draw_probability/draw_probability_widget.cpp
// Different on purpose: the commanders are left out of the hand and of the odds (they start in the
// command zone).
import { MANA_LETTERS, drawProbability, isLand, parseManaCost, type CardRef, type Color, type DeckEntry, type ManaLetter } from '@proxytable/shared';
import type { IndexCard } from '../../data/cardIndex.js';
import { h, setChildren } from '../dom.js';
import { chances, pip, type ChartHost } from './charts.js';
import { buildReport, costsOf, deckNumbers, sizeOf, subtypesOf, type DeckNumbers, type ReportRow } from './deckReport.js';
import { cardBox, plural, select, unknownNote, type EditorCtx } from './kit.js';
import { MAX_COPIES, commandersOf } from './model.js';

const CRITERIA = ['Card Name', 'Type', 'Subtype', 'Mana Value'] as const;
type Criterion = (typeof CRITERIA)[number];
const AMOUNTS = ['At least', 'Exactly'] as const;
const OPENING = 7;

interface LibraryCard {
  ref: CardRef;
  card: IndexCard | undefined;
}

/** A card in the hand: the turn it was drawn on, 0 for the opening hand. */
interface Held extends LibraryCard {
  turn: number;
}

/** The odds table's rows: each category of the criterion with its copies in the library. */
export function oddsRows(library: readonly LibraryCard[], criterion: Criterion, quantity: number, drawn: number, exactly: boolean): { category: string; qty: number; odds: number }[] {
  const counts = new Map<string, number>();
  const count = (category: string): void => void counts.set(category, (counts.get(category) ?? 0) + 1);
  for (const { ref, card } of library) {
    if (criterion === 'Card Name') count(ref.name);
    else if (!card) continue;
    else if (criterion === 'Type') count(card.mainType === '' ? 'unknown' : card.mainType);
    else if (criterion === 'Mana Value') count(String(Math.trunc(card.cmc)));
    else {
      for (const subtype of new Set(subtypesOf(card.typeLine))) count(subtype);
    }
  }
  return [...counts]
    .map(([category, qty]) => ({ category, qty, odds: drawProbability(library.length, qty, drawn, quantity, exactly) * 100 }))
    .sort((a, b) => b.odds - a.odds || (criterion === 'Mana Value' ? Number(a.category) - Number(b.category) : a.category.localeCompare(b.category, 'en')));
}

/** A row for every card, known to the card database or not: an unknown card is still drawn. */
const toRows = (cards: readonly LibraryCard[]): ReportRow[] => cards.map(({ ref, card }) => ({ card, name: ref.name, set: ref.set, num: ref.num, count: 1 }));

export interface HandSummary {
  lands: number;
  spells: number;
  /** The average mana value of the cards that are not lands. */
  average: number;
  /** The colors the lands in hand make. */
  makes: ManaLetter[];
  /** Colors the spells in hand ask for that no land in hand makes. */
  missing: ManaLetter[];
  ramp: number;
  draw: number;
  /** Two to four lands is the usual rule of thumb. It is advice, not a rule. */
  verdict: 'keep' | 'few' | 'many';
}

export function handSummary(hand: readonly LibraryCard[], identity?: readonly Color[]): HandSummary {
  const report = buildReport(toRows(hand), identity);
  const makes = MANA_LETTERS.filter((c) => sizeOf(report.landSources[c]) > 0);
  const asked = new Set<ManaLetter>();
  for (const { card } of hand) {
    if (!card || isLand(card)) continue;
    for (const symbol of costsOf(card).flatMap((cost) => parseManaCost(cost) ?? [])) {
      if (symbol.kind === 'color') asked.add(symbol.c);
      else if (symbol.kind === 'colorless') asked.add('C');
      // A hybrid asks for a color only when no way of paying it is here. Life pays a Phyrexian one.
      else if (symbol.kind === 'hybrid' && !symbol.options.some((o) => typeof o === 'number' || makes.includes(o))) for (const o of symbol.options) if (typeof o === 'string') asked.add(o);
    }
  }
  const lands = report.lands;
  return {
    lands,
    spells: hand.length - lands,
    average: report.avgManaValueNonland,
    makes,
    missing: MANA_LETTERS.filter((c) => asked.has(c) && !makes.includes(c)),
    ramp: sizeOf(report.roles.get('Ramp')),
    draw: sizeOf(report.roles.get('Card draw')),
    verdict: lands < 2 ? 'few' : lands > 4 ? 'many' : 'keep',
  };
}

const VERDICT: Record<HandSummary['verdict'], string> = { keep: 'Looks keepable', few: 'Light on lands', many: 'Heavy on lands' };

export class SampleHand {
  readonly element: HTMLElement;
  private readonly hand = h('div.de-hand');
  private readonly summary = h('div.de-hand-summary', { 'aria-live': 'polite' });
  private readonly prompt = h('div.de-hand-prompt');
  private readonly opening = h('div.de-hand-opening');
  private readonly odds = h('div.de-odds');
  private readonly mulliganBtn: HTMLButtonElement;
  private readonly drawBtn: HTMLButtonElement;
  private size = OPENING;
  private criterion: Criterion = 'Card Name';
  private amount: (typeof AMOUNTS)[number] = 'At least';
  private quantity = 1;
  private drawn = OPENING;
  private find = '';
  private visible = false;
  private readonly offs: (() => void)[] = [];

  // The game being tried.
  private held: Held[] = [];
  private library_: LibraryCard[] = [];
  private mulligans = 0;
  private turn = 0;
  /** The deck the hand was drawn from. */
  private deckId = '';
  private bottoming = false;
  private readonly marked = new Set<Held>();
  private refocus: Held | null = null;
  /** The cards already drawn on screen: only a new one is seen arriving. */
  private readonly dealt = new WeakSet<Held>();

  constructor(
    private readonly ctx: EditorCtx,
    private readonly random: () => number = Math.random,
  ) {
    const size = this.number('Sample hand size', 1, 60, this.size, (value) => {
      this.size = value;
    });
    const draw = h('button.btn.primary', { type: 'button', onclick: () => this.draw() }, 'Draw a new sample hand');
    this.mulliganBtn = h('button.btn', { type: 'button', title: 'Shuffle the hand back and draw again', onclick: () => this.mulligan() }, 'Mulligan');
    this.drawBtn = h('button.btn', { type: 'button', title: 'Play on: draw the next turn’s card', onclick: () => this.drawOne() }, 'Draw a card');
    const sentence = h(
      'p.de-odds-form',
      null,
      'Probability of drawing ',
      select('What to look for', CRITERIA, this.criterion, (value) => ((this.criterion = value), this.drawOdds())),
      ' ',
      select('How many', AMOUNTS, this.amount, (value) => ((this.amount = value), this.drawOdds())),
      ' ',
      this.number('Number of cards wanted', 1, 60, this.quantity, (value) => ((this.quantity = value), this.drawOdds())),
      ' card(s) having drawn at least ',
      this.number('Number of cards drawn', 1, 60, this.drawn, (value) => ((this.drawn = value), this.drawOdds())),
      ' cards',
    );
    const find = h('input.de-odds-find', { type: 'search', placeholder: 'Find in the list', autocomplete: 'off', spellcheck: false, 'aria-label': 'Find in the odds' });
    find.addEventListener('input', () => {
      this.find = find.value;
      this.drawOdds();
    });
    this.element = h(
      'section.de-sample',
      { 'aria-label': 'Sample Hand' },
      h('div.de-db-tools', null, draw, this.mulliganBtn, this.drawBtn, h('label.de-inline', null, 'Hand size', size)),
      h(
        'div.de-an-scroll',
        null,
        h('section.de-hand-table', { 'aria-label': 'Your hand' }, this.prompt, this.hand),
        this.summary,
        this.opening,
        h('section.de-an-panel', null, h('header', null, h('h3', null, 'Draw Probability'), find), sentence, this.odds),
      ),
    );
    this.offs.push(ctx.state.onDeck(() => this.visible && this.deckChanged()));
  }

  private number(label: string, min: number, max: number, value: number, onChange: (value: number) => void): HTMLInputElement {
    const input = h('input.de-num', { type: 'number', min: String(min), max: String(max), value: String(value), title: label, 'aria-label': label });
    input.addEventListener('input', () => onChange(Math.max(min, Math.min(max, Math.floor(Number(input.value)) || min))));
    return input;
  }

  setVisible(visible: boolean): void {
    this.visible = visible;
    if (!visible) return;
    if (this.held.length === 0) this.draw();
    else this.deckChanged();
  }

  /** The library as it was last laid out, and the entries it was laid out from. */
  private laidOut: { entries: readonly DeckEntry[]; cards: LibraryCard[] } | null = null;

  /** The main deck, a card per copy, without the commanders. Laid out once for a deck; never changed in place. */
  private library(): readonly LibraryCard[] {
    const { state } = this.ctx;
    if (this.laidOut?.entries === state.deck.entries) return this.laidOut.cards;
    const cards = state.deck.entries
      .filter((e) => e.zone === 'main')
      .flatMap((e) => {
        const item = { ref: { name: e.name, set: e.set, num: e.num }, card: state.cardOf(e) };
        return Array.from({ length: Math.min(e.count, MAX_COPIES) }, () => item);
      });
    this.laidOut = { entries: state.deck.entries, cards };
    return cards;
  }

  /** The deck's numbers, worked out once for every view that asks. */
  private numbers(): DeckNumbers {
    return deckNumbers(this.ctx.state.deck.entries, this.ctx.state.cardOf);
  }

  private identity(): Color[] | undefined {
    return this.numbers().identity;
  }

  /** A multiplayer game gives the first mulligan free (CR 103.5c). */
  private free(): number {
    const { deck } = this.ctx.state;
    return deck.format === 'commander' || commandersOf(deck).length > 0 ? 1 : 0;
  }

  /** The cards owed to the bottom of the library for the mulligans taken. */
  private owed(): number {
    return Math.min(this.held.length, Math.max(0, this.mulligans - this.free()));
  }

  /** A new game: no mulligans, turn zero. */
  draw(): void {
    this.mulligans = 0;
    this.deal();
  }

  private mulligan(): void {
    this.mulligans++;
    this.deal();
  }

  private deal(): void {
    const library = [...this.library()];
    // Fisher-Yates.
    for (let i = library.length - 1; i > 0; i--) {
      const j = Math.floor(this.random() * (i + 1));
      [library[i], library[j]] = [library[j] as LibraryCard, library[i] as LibraryCard];
    }
    this.held = library
      .splice(0, this.size)
      .sort((a, b) => (a.card?.cmc ?? 0) - (b.card?.cmc ?? 0) || a.ref.name.localeCompare(b.ref.name, 'en'))
      .map((c) => ({ ...c, turn: 0 }));
    this.library_ = library;
    this.deckId = this.ctx.state.deck.id;
    this.turn = 0;
    this.marked.clear();
    this.bottoming = this.owed() > 0;
    this.drawAll();
  }

  private drawOne(): void {
    // While cards are still owed to the bottom nothing is taken from the top.
    const next = this.bottoming ? undefined : this.library_.shift();
    if (!next) return;
    this.turn++;
    this.held.push({ ...next, turn: this.turn });
    this.drawAll();
  }

  private keep(): void {
    if (this.marked.size !== this.owed()) return;
    this.library_.push(...this.held.filter((c) => this.marked.has(c)));
    this.held = this.held.filter((c) => !this.marked.has(c));
    this.marked.clear();
    this.bottoming = false;
    this.drawAll();
  }

  /** The deck was edited under the hand: the odds are read again, and held cards take their new art. */
  private deckChanged(): void {
    // Another deck is another game.
    if (this.deckId !== this.ctx.state.deck.id) return this.draw();
    const now = this.library();
    this.held = this.held.map((c) => {
      const same = now.find((n) => n.ref.name === c.ref.name && n.ref.set === c.ref.set && n.ref.num === c.ref.num);
      const other = same ?? now.find((n) => n.ref.name === c.ref.name);
      return other && !same ? { ...c, ref: other.ref } : c;
    });
    // The rest of the library: what the deck has now, less the hand, in the order it was shuffled.
    const pool = [...now];
    const take = (name: string): LibraryCard | undefined => {
      const i = pool.findIndex((n) => n.ref.name === name);
      return i < 0 ? undefined : pool.splice(i, 1)[0];
    };
    // A held card the deck no longer has leaves the hand: hand and library are never more than the deck.
    this.held = this.held.filter((c) => take(c.ref.name) !== undefined);
    // Nothing left of the hand: another game, as when the tab is opened with no hand.
    if (this.held.length === 0) return this.draw();
    const rest = this.library_.flatMap((c) => take(c.ref.name) ?? []);
    for (const added of pool) rest.splice(Math.floor(this.random() * (rest.length + 1)), 0, added);
    this.library_ = rest;
    this.marked.clear();
    this.drawAll();
  }

  private drawAll(): void {
    const summary = this.held.length === 0 ? null : handSummary(this.held, this.identity());
    this.drawHand();
    this.drawPrompt();
    this.drawSummary(summary);
    this.drawOpening(summary);
    this.drawOdds();
  }

  private drawHand(): void {
    const empty = this.library().length === 0;
    this.mulliganBtn.disabled = empty || this.mulligans - this.free() >= this.size - 1;
    this.drawBtn.disabled = empty || this.bottoming || this.library_.length === 0;
    if (empty) return setChildren(this.hand, [h('p.de-empty', null, 'The main deck is empty, so there is no hand to draw.')]);
    const commanders = commandersOf(this.ctx.state.deck).map((e) => {
      const ref = { name: e.name, set: e.set, num: e.num };
      return h('figure.de-hand-slot.command', null, this.tile(ref, this.ctx.state.cardOf(e), 'de-hand-command'), h('figcaption', null, 'Command zone'));
    });
    let back: HTMLElement | undefined;
    setChildren(this.hand, [
      ...this.held.map((held, i) => {
        const tile = this.tile(held.ref, held.card, 'de-hand-card');
        if (!this.dealt.has(held)) {
          this.dealt.add(held);
          tile.classList.add('deal');
          tile.style.animationDelay = (held.turn === 0 ? i * 45 : 0) + 'ms';
        }
        if (this.refocus === held) back = tile;
        const marked = this.marked.has(held);
        if (this.bottoming) {
          tile.setAttribute('role', 'button');
          tile.setAttribute('aria-pressed', String(marked));
          const toggle = (keyboard = false): void => {
            if (!this.marked.delete(held) && this.marked.size < this.owed()) this.marked.add(held);
            // The tiles are made again, so the keyboard is put back on the same card.
            this.refocus = keyboard ? held : null;
            this.drawHand();
            this.drawPrompt();
          };
          tile.addEventListener('click', () => toggle());
          tile.addEventListener('keydown', (e: Event) => {
            const { key } = e as KeyboardEvent;
            if (key !== 'Enter' && key !== ' ') return;
            e.preventDefault();
            toggle(true);
          });
        }
        const slot = h('figure.de-hand-slot', null, tile, held.turn > 0 ? h('figcaption.de-hand-turn', null, 'Turn ' + held.turn) : null);
        if (marked) slot.classList.add('marked');
        return slot;
      }),
      ...commanders,
    ]);
    if (this.refocus) back?.focus();
    this.refocus = null;
  }

  private tile(ref: CardRef, card: IndexCard | undefined, className: string): HTMLElement {
    const tile = cardBox(this.ctx, ref, card, className);
    tile.tabIndex = 0;
    const show = (): void => this.ctx.state.show(ref);
    for (const type of ['click', 'mouseenter', 'focus']) tile.addEventListener(type, show);
    return tile;
  }

  private drawPrompt(): void {
    const owed = this.owed();
    const taken = this.mulligans === 0 ? '' : plural(this.mulligans, 'mulligan') + (this.free() > 0 ? ' (the first is free)' : '');
    setChildren(this.prompt, [
      h('span.de-hand-library', null, plural(this.library_.length, 'card') + ' left in the library' + (this.turn > 0 ? ' · turn ' + this.turn : '') + (taken === '' ? '' : ' · ' + taken)),
      ...(this.bottoming
        ? [
            h('span.de-hand-ask', null, 'Press ' + plural(owed, 'card') + ' to put on the bottom (' + this.marked.size + ' of ' + owed + ').'),
            h('button.btn.mini.primary', { type: 'button', disabled: this.marked.size !== owed, onclick: () => this.keep() }, 'Keep hand'),
          ]
        : []),
    ]);
  }

  private drawSummary(s: HandSummary | null): void {
    if (!s) return setChildren(this.summary, []);
    const stat = (value: (Node | string)[], label: string): HTMLElement => h('div.de-hand-stat', null, h('b', null, ...value), h('span', null, label));
    const pips = (letters: readonly ManaLetter[]): (Node | string)[] => (letters.length === 0 ? ['—'] : letters.map(pip));
    const notes = [plural(s.lands, 'land') + ' and ' + plural(s.spells, 'other card') + (this.turn > 0 ? ' after ' + plural(this.turn, 'draw') : '') + '.'];
    if (s.missing.length > 0) notes.push('Some cards here need a color these lands do not make.');
    // The verdict is on the opening hand; later draws only change the numbers.
    const verdict = this.turn === 0 ? s.verdict : null;
    setChildren(this.summary, [
      h(
        'div.de-hand-verdict',
        { dataset: { verdict: verdict ?? 'playing' } },
        h('b', null, verdict ? VERDICT[verdict] : 'Turn ' + this.turn),
        h('span', null, notes.join(' ')),
      ),
      stat([String(s.lands)], 'lands'),
      stat([s.average.toFixed(1)], 'average mana value'),
      stat(pips(s.makes), 'colors your lands make'),
      stat(pips(s.missing), 'colors still needed'),
      stat([String(s.ramp)], 'ramp'),
      stat([String(s.draw)], 'card draw'),
    ]);
  }

  /** How every opening hand of this deck comes out, worked out exactly. */
  private drawOpening(summary: HandSummary | null): void {
    if (this.library().length === 0) return setChildren(this.opening, []);
    const numbers = this.numbers();
    const unknown = sizeOf(numbers.library().unknown);
    const odds = numbers.odds();
    const host: ChartHost = { tip: (el, text) => void (el.title = text), drill: () => {} };
    const lands = summary && this.turn === 0 && this.held.length === OPENING ? summary.lands : -1;
    const panel = (title: string, note: string, chart: HTMLElement, more: HTMLElement | null = null): HTMLElement => h('section.de-an-panel', null, h('header', null, h('h3', null, title)), h('p.de-dim', null, note), more, chart);
    setChildren(this.opening, [
      panel(
        'Lands in an opening hand',
        Math.round(odds.keepable * 100) + '% of your opening hands have two to four lands.' + (lands >= 0 && lands <= OPENING ? ' This one’s count is lit.' : ''),
        chances(host, odds.openingLands.map((v, n) => ({ label: String(n), value: v, strong: lands < 0 || n === lands, tip: n + ' lands in the opening hand: ' + (v * 100).toFixed(1) + '%' })), '#338ced'),
        unknown > 0 ? h('p.de-unknown', null, unknownNote(unknown)) : null,
      ),
      panel(
        'Making every land drop',
        'The chance of a land on every turn so far, going first.',
        chances(host, odds.landDrops.map((v, i) => ({ label: 'T' + (i + 1), value: v, tip: 'Land drops through turn ' + (i + 1) + ': ' + (v * 100).toFixed(1) + '%' })), '#00a888'),
      ),
    ]);
  }

  private drawOdds(): void {
    const all = oddsRows(this.library(), this.criterion, this.quantity, this.drawn, this.amount === 'Exactly');
    if (all.length === 0) return setChildren(this.odds, [h('p.de-dim', null, 'Add cards to the main deck to see the odds.')]);
    const wanted = this.find.trim().toLowerCase();
    const rows = all.filter((row) => row.category.toLowerCase().includes(wanted));
    if (rows.length === 0) return setChildren(this.odds, [h('p.de-dim', null, 'Nothing by that name.')]);
    setChildren(this.odds, [
      h(
        'table.de-table',
        null,
        h('thead', null, h('tr', null, h('th', null, 'Category'), h('th', null, 'Qty'), h('th', null, 'Odds (%)'), h('th', null, ''))),
        h(
          'tbody',
          null,
          ...rows.map((row) =>
            h('tr', null, h('th.de-odds-name', { scope: 'row' }, row.category), h('td', null, String(row.qty)), h('td', null, row.odds.toFixed(2)), h('td.de-odds-track', null, h('div.de-odds-fill', { style: { width: row.odds.toFixed(1) + '%' } }))),
          ),
        ),
      ),
    ]);
  }

  dispose(): void {
    for (const off of this.offs) off();
  }
}
