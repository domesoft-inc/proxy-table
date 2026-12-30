// The Combos tab: name the cards you want together, and see the odds of having every piece by each
// turn. Combos are kept in this browser, for each deck; a .cod file does not carry them.
import type { StoredDeck } from '../../data/myDecks.js';
import { h, setChildren } from '../dom.js';
import { heatmap, type ChartHost } from './charts.js';
import { TURNS } from './deckReport.js';
import type { EditorCtx } from './kit.js';

/** C(n - out, seen) / C(n, seen): the chance that none of `out` cards is among those seen. */
function missAll(n: number, out: number, seen: number): number {
  if (out > n - seen) return out === 0 ? 1 : 0;
  let p = 1;
  for (let i = 0; i < seen; i++) p *= (n - out - i) / (n - i);
  return p;
}

/**
 * For turns 1..TURNS, going first: the chance of having drawn at least one copy of every piece, by
 * inclusion and exclusion. `copies` holds each piece's copies in the library.
 */
export function comboChances(library: number, copies: readonly number[]): number[] {
  return Array.from({ length: TURNS }, (_, turn) => {
    const seen = Math.min(library, 7 + turn);
    let total = 0;
    for (let set = 0; set < 1 << copies.length; set++) {
      let out = 0;
      let sign = 1;
      copies.forEach((c, i) => {
        if (set & (1 << i)) {
          out += c;
          sign = -sign;
        }
      });
      total += sign * missAll(library, out, seen);
    }
    return Math.max(0, Math.min(1, total));
  });
}

export class CombosView {
  readonly element: HTMLElement;
  private readonly body = h('div.de-an-scroll');
  private visible = false;
  /** The combo being put together: the three pickers, and the deck they are for. */
  private pickers: HTMLSelectElement[] = [];
  private pickedFor: string;
  private readonly offs: (() => void)[] = [];

  constructor(private readonly ctx: EditorCtx) {
    this.element = h('section.de-extra', { 'aria-label': 'Combos' }, this.body);
    this.pickedFor = ctx.state.deck.id;
    this.offs.push(ctx.state.onDeck(() => {
      // Also while hidden: a deck or a card that comes back later is not picked again.
      this.forgetGone();
      if (this.visible) this.draw();
    }));
  }

  /** What was picked so far stays, as long as the card is still in this deck. */
  private forgetGone(): void {
    const { deck } = this.ctx.state;
    if (this.pickedFor !== deck.id) this.pickers = [];
    this.pickedFor = deck.id;
    const names = new Set(this.played().map((e) => e.name));
    for (const p of this.pickers) if (!names.has(p.value)) p.value = '';
  }

  private played(): StoredDeck['entries'] {
    return this.ctx.state.deck.entries.filter((e) => e.zone === 'main' || e.zone === 'commander');
  }

  setVisible(visible: boolean): void {
    this.visible = visible;
    if (visible) this.draw();
  }

  private combos(): string[][] {
    return this.ctx.state.prefs.combos[this.ctx.state.deck.id] ?? [];
  }

  private keep(combos: string[][]): void {
    const { state } = this.ctx;
    state.setPref('combos', { ...state.prefs.combos, [state.deck.id]: combos });
    this.draw();
  }

  private draw(): void {
    const played = this.played();
    const names = [...new Set(played.map((e) => e.name))].sort((a, b) => a.localeCompare(b, 'en'));
    const picked = this.pickers.map((p) => p.value);
    const picker = (label: string, none: string, at: number): HTMLSelectElement => {
      const el = h('select.de-select', { 'aria-label': label }, h('option', { value: '' }, none), ...names.map((n) => h('option', { value: n }, n)));
      el.value = picked[at] ?? '';
      return el;
    };
    const pickers = [picker('First card', 'First card…', 0), picker('Second card', 'Second card…', 1), picker('Third card', 'Third card (optional)', 2)];
    this.pickers = pickers;
    const add = h('button.btn.primary', { type: 'button', onclick: () => {
      const pieces = [...new Set(pickers.map((p) => p.value).filter(Boolean))];
      if (pieces.length < 2) return this.ctx.toast('Pick two different cards for a combo.');
      this.pickers = [];
      this.keep([...this.combos(), pieces]);
    } }, 'Add combo');

    const commanders = new Set(played.filter((e) => e.zone === 'commander').map((e) => e.name));
    const copies = (name: string): number => played.reduce((n, e) => n + (e.zone === 'main' && e.name === name ? e.count : 0), 0);
    const library = played.reduce((n, e) => n + (e.zone === 'main' ? e.count : 0), 0);
    const host: ChartHost = { tip: (el, text) => void (el.title = text), drill: () => {} };
    const turns = Array.from({ length: TURNS }, (_, i) => String(i + 1));

    const panels = this.combos().map((pieces, at) => {
      const title = pieces.join(' + ');
      // The commander is in the command zone from the start.
      const drawn = pieces.filter((n) => !commanders.has(n));
      const gone = drawn.filter((n) => copies(n) === 0);
      const chances = gone.length === 0 ? comboChances(library, drawn.map(copies)) : [];
      return h(
        'section.de-an-panel',
        null,
        h('header', null, h('h3', null, title), h('button.btn.mini', { type: 'button', onclick: () => this.keep(this.combos().filter((_, i) => i !== at)) }, 'Remove')),
        gone.length > 0
          ? h('p.de-dim', null, 'No longer in the deck: ' + gone.join(', ') + '.')
          : heatmap('By turn', turns, [{ head: ['All pieces drawn'], cells: chances.map((v, i) => ({ text: (v * 100).toFixed(v > 0 && v < 0.1 ? 1 : 0) + '%', strength: v, title: title + ' by turn ' + (i + 1) + ': ' + (v * 100).toFixed(1) + '%' })) }], host),
      );
    });
    setChildren(this.body, [
      h('div.de-extra-actions', null, ...pickers, add),
      h('p.de-dim', null, 'The chance of having drawn every piece, going first. Tutors, extra draws and mulligans are not counted.'),
      ...(panels.length > 0 ? panels : [h('p.de-empty', null, 'No combos yet. Pick the cards that work together and add them.')]),
    ]);
  }

  dispose(): void {
    for (const off of this.offs) off();
  }
}
