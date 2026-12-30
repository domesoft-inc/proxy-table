// The Flashcards tab: a card's name, you say what it does, then turn it over. Cards you did not know
// come round again. Nothing is kept: it starts over with the next visit or "Start over".
import { isLand, type CardRef } from '@proxytable/shared';
import { h, setChildren } from '../dom.js';
import { cardBox, plural, type EditorCtx } from './kit.js';
import { shuffle } from './deckReport.js';

export class FlashView {
  readonly element: HTMLElement;
  private readonly body = h('div.de-an-scroll');
  private queue: CardRef[] = [];
  private shown = false;
  /** The deck the queue was made from; null: make a new one. */
  private madeFor: string | null = null;
  /** The names already queued, those answered among them. */
  private readonly dealt = new Set<string>();
  private visible = false;
  private readonly offs: (() => void)[] = [];

  constructor(private readonly ctx: EditorCtx, private readonly random: () => number = Math.random) {
    this.element = h(
      'section.de-extra',
      { 'aria-label': 'Flashcards' },
      h('div.de-db-tools', null, h('button.btn', { type: 'button', onclick: () => ((this.madeFor = null), this.draw()) }, 'Start over'), h('span.de-dim', null, 'Say what the card does, then check.')),
      this.body,
    );
    this.offs.push(ctx.state.onDeck(() => this.visible && this.draw()));
  }

  setVisible(visible: boolean): void {
    if (visible && !this.visible) this.madeFor = null;
    this.visible = visible;
    if (visible) this.draw();
  }

  /** One of each card in the main deck and command zone, lands without rules of note left out. */
  private cards(): CardRef[] {
    const { state } = this.ctx;
    const found = new Map<string, CardRef>();
    for (const e of state.deck.entries) {
      const card = e.zone === 'main' || e.zone === 'commander' ? state.cardOf(e) : undefined;
      if (!card || (isLand(card) && /\bBasic\b/.test(card.typeLine))) continue;
      found.set(e.name, { name: e.name, set: e.set, num: e.num });
    }
    return [...found.values()];
  }

  /** Brings the queue in line with the deck: cards that left are dropped, new ones come at the end, the rest keep their place. */
  private follow(cards: readonly CardRef[]): void {
    const { id } = this.ctx.state.deck;
    if (this.madeFor !== id) {
      this.madeFor = id;
      this.shown = false;
      this.queue = [];
      this.dealt.clear();
    }
    const now = new Map(cards.map((c) => [c.name, c]));
    const asking = this.queue[0]?.name;
    this.queue = this.queue.flatMap(({ name }) => {
      const ref = now.get(name);
      // Not answered yet: it is asked after all if it comes back.
      if (!ref) this.dealt.delete(name);
      return ref ?? [];
    });
    if (this.queue[0]?.name !== asking) this.shown = false;
    this.queue.push(...shuffle(cards.filter((c) => !this.dealt.has(c.name)), this.random));
    for (const c of cards) this.dealt.add(c.name);
  }

  private draw(): void {
    const cards = this.cards();
    this.follow(cards);
    const ref = this.queue[0];
    if (!ref) {
      setChildren(this.body, [h('p.de-empty', null, cards.length === 0 ? 'Add cards to the deck to quiz yourself on them.' : 'All done: you knew every card.')]);
      return;
    }
    const card = this.ctx.state.findCard(ref);
    const button = (label: string, run: () => void, primary = false): HTMLElement => h(primary ? 'button.btn.primary' : 'button.btn', { type: 'button', onclick: run }, label);
    const next = (again: boolean): void => {
      const first = this.queue.shift()!;
      if (again) this.queue.push(first);
      this.shown = false;
      this.draw();
    };
    setChildren(this.body, [
      h('p.de-extra-note', null, plural(this.queue.length, 'card') + ' to go'),
      h('h3.de-flash-name', null, ref.name),
      ...(this.shown
        ? [
            h('div.de-extra-pair', null, cardBox(this.ctx, ref, card, 'de-extra-card'), h('div.de-flash-answer', null, h('p', null, card?.typeLine ?? ''), h('p', null, card?.manaCost ?? ''), h('p.de-flash-text', null, card?.text || 'No rules text.'), card?.pt ? h('p', null, card.pt) : null)),
            h('div.de-extra-actions', null, button('Ask me again', () => next(true)), button('I knew it', () => next(false), true)),
          ]
        : [h('div.de-extra-actions', null, button('Show answer', () => ((this.shown = true), this.draw()), true))]),
    ]);
  }

  dispose(): void {
    for (const off of this.offs) off();
  }
}
