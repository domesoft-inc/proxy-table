// The Cut Helper tab: two cards of the deck at a time, keep one, until the deck is down to size. The
// card not kept goes to the maybeboard, one copy at a time, and can be undone.
import type { DeckEntry } from '@proxytable/shared';
import { isLand } from '@proxytable/shared';
import { h, setChildren } from '../dom.js';
import { cardBox, plural, type EditorCtx } from './kit.js';
import { MAIN, MAYBE, addCard, changeCount, entryKey } from './model.js';

export class CutView {
  readonly element: HTMLElement;
  private readonly body = h('div.de-an-scroll');
  private readonly target = h('input.de-num', { type: 'number', min: '1', max: '500', value: '100', 'aria-label': 'Cards to keep' });
  private readonly lands = h('input', { type: 'checkbox' });
  private pair: string[] = [];
  private visible = false;
  private readonly offs: (() => void)[] = [];

  constructor(private readonly ctx: EditorCtx, private readonly random: () => number = Math.random) {
    this.target.addEventListener('input', () => this.draw());
    this.lands.addEventListener('change', () => ((this.pair = []), this.draw()));
    this.element = h(
      'section.de-extra',
      { 'aria-label': 'Cut Helper' },
      h('div.de-db-tools', null, h('label.de-inline', null, 'Cut down to', this.target, 'cards'), h('label.de-inline', null, this.lands, 'Include lands')),
      this.body,
    );
    this.offs.push(ctx.state.onDeck(() => this.visible && this.draw()));
  }

  setVisible(visible: boolean): void {
    this.visible = visible;
    if (visible) this.draw();
  }

  /** The main deck's rows that may be offered for cutting: one for each card, its first printing. */
  private candidates(): DeckEntry[] {
    const { state } = this.ctx;
    const found = new Map<string, DeckEntry>();
    for (const e of state.deck.entries) {
      const card = state.cardOf(e);
      if (e.zone === 'main' && e.count > 0 && !found.has(e.name) && (this.lands.checked || !card || !isLand(card))) found.set(e.name, e);
    }
    return [...found.values()];
  }

  private draw(): void {
    const { state } = this.ctx;
    const size = state.deck.entries.reduce((n, e) => n + (e.zone === 'main' || e.zone === 'commander' ? e.count : 0), 0);
    const over = size - Math.max(1, Math.floor(Number(this.target.value)) || 100);
    const rows = this.candidates();
    if (over <= 0 || rows.length < 2) {
      setChildren(this.body, [
        h('p.de-empty', null, over <= 0 ? 'Nothing to cut: the deck has ' + plural(size, 'card') + '.' : 'There are not two different cards to choose between.'),
      ]);
      return;
    }
    const keys = rows.map((e) => entryKey(e));
    // The pair stays put while both are still offered.
    if (this.pair.length !== 2 || !this.pair.every((k) => keys.includes(k))) {
      const first = Math.floor(this.random() * keys.length);
      const second = (first + 1 + Math.floor(this.random() * (keys.length - 1))) % keys.length;
      this.pair = [keys[first]!, keys[second]!];
    }
    const choice = (key: string, other: string): HTMLElement => {
      const entry = rows.find((e) => entryKey(e) === key)!;
      const ref = { name: entry.name, set: entry.set, num: entry.num };
      const art = cardBox(this.ctx, ref, state.cardOf(entry), 'de-extra-card');
      art.addEventListener('mouseenter', () => state.show(ref));
      return h('div.de-extra-choice', null, art, h('button.btn.primary', { type: 'button', onclick: () => this.cut(other) }, 'Keep ' + entry.name));
    };
    const [a, b] = this.pair as [string, string];
    setChildren(this.body, [
      h('p.de-extra-note', null, plural(over, 'card') + ' to cut. Keep one; a copy of the other moves to the maybeboard (Undo brings it back).'),
      h('div.de-extra-pair', null, choice(a, b), choice(b, a)),
      h('button.btn', { type: 'button', onclick: () => ((this.pair = []), this.draw()) }, 'Skip these two'),
    ]);
  }

  private cut(key: string): void {
    const { state } = this.ctx;
    const entry = state.deck.entries.find((e) => entryKey(e) === key && e.zone === MAIN.zone);
    if (!entry) return;
    const less = changeCount(state.deck, key, -1);
    if (!less) return;
    const moved = addCard(less.deck, { name: entry.name, set: entry.set, num: entry.num, isToken: false, ...(entry.uuid ? { uuid: entry.uuid } : {}) }, MAYBE);
    this.pair = [];
    state.apply({ deck: moved?.deck ?? less.deck, reason: 'Cut 1 × "' + entry.name + '" to the maybeboard' });
  }

  dispose(): void {
    for (const off of this.offs) off();
  }
}
