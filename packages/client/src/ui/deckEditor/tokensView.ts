// The tokens tab: every token the deck's cards can make, which cards make it, and the art you want
// for it. A choice is used whenever you make that token in a game, and the others see it.
import type { CardRef } from '@proxytable/shared';
import type { IndexCard } from '../../data/cardIndex.js';
import { h, setChildren } from '../dom.js';
import { relatedTokenNames } from '../viewModel.js';
import { cardBox, type EditorCtx } from './kit.js';
import { entryKey } from './model.js';

export interface DeckToken {
  name: string;
  /** Undefined when the card database has no card of this name. */
  card: IndexCard | undefined;
  /** The deck's cards that make it, by name. */
  makers: string[];
}

/** The tokens the deck makes: named by its cards, or naming its cards. */
export function deckTokens(names: readonly string[], byName: ReadonlyMap<string, IndexCard>): DeckToken[] {
  const found = new Map<string, Set<string>>();
  const add = (token: string, maker: string): void => {
    const makers = found.get(token) ?? new Set<string>();
    found.set(token, makers.add(maker));
  };
  const inDeck = new Set(names);
  for (const name of inDeck) {
    const card = byName.get(name);
    if (!card) continue;
    for (const token of relatedTokenNames(card)) if (byName.get(token)?.isToken !== false) add(token, name);
  }
  for (const card of byName.values()) {
    if (!card.isToken) continue;
    for (const maker of card.madeBy ?? []) if (inDeck.has(maker)) add(card.name, maker);
  }
  return [...found]
    .map(([name, makers]) => ({ name, card: byName.get(name), makers: [...makers].sort((a, b) => a.localeCompare(b, 'en')) }))
    .sort((a, b) => a.name.localeCompare(b.name, 'en'));
}

export class TokensView {
  readonly element: HTMLElement;
  private readonly head = h('div.de-db-tools');
  private readonly body = h('div.de-an-scroll');
  private visible = false;
  private readonly offs: (() => void)[] = [];

  constructor(private readonly ctx: EditorCtx) {
    this.element = h('section.de-tokens', { 'aria-label': 'Tokens' }, this.head, this.body);
    this.offs.push(ctx.state.onDeck(() => this.visible && this.draw()));
  }

  setVisible(visible: boolean): void {
    this.visible = visible;
    if (visible) this.draw();
  }

  private tokens(): DeckToken[] {
    const { state } = this.ctx;
    const names = state.deck.entries.filter((e) => e.zone === 'main' || e.zone === 'commander').map((e) => e.name);
    return deckTokens(names, state.index.byName);
  }

  /** The deck's own token rows of this name. */
  private listed(name: string): string[] {
    return this.ctx.state.deck.entries.filter((e) => e.zone === 'tokens' && e.name === name).map(entryKey);
  }

  private draw(): void {
    const tokens = this.tokens();
    const known = tokens.flatMap((t) => (t.card ? [t.card] : []));
    const missing = known.filter((c) => this.listed(c.name).length === 0);
    setChildren(this.head, [
      h('b', null, tokens.length + (tokens.length === 1 ? ' token' : ' tokens')),
      h('span.de-dim', null, 'The art you pick here is used when you make the token in a game.'),
      h('button.btn.mini', { type: 'button', disabled: missing.length === 0, title: 'Keep them with the deck, for Cockatrice too', onclick: () => missing.forEach((c) => this.add(c)) }, 'Add all to the deck’s token list'),
    ]);
    setChildren(
      this.body,
      tokens.length === 0 ? [h('p.de-empty', null, 'No card in this deck names a token it makes.')] : tokens.map((t) => this.tile(t)),
    );
  }

  private add(card: IndexCard): void {
    if (this.listed(card.name).length === 0) this.ctx.state.add(card, { zone: 'tokens' }, this.ctx.state.printingOf(card));
  }

  private tile({ name, card, makers }: DeckToken): HTMLElement {
    const { state } = this.ctx;
    const made = h(
      'p.de-token-makers',
      null,
      'Made by ',
      ...makers.map((maker) => {
        const source = state.index.byName.get(maker);
        return h('button.de-token-maker', { type: 'button', onclick: () => source && state.show(state.printingOf(source)) }, maker);
      }),
    );
    if (!card) return h('article.de-token', null, h('div.de-token-art.card-back'), h('div.de-token-main', null, h('h3', null, name), h('p.de-unknown', null, 'Your card database has no token of this name.'), made));
    const uses = state.printingOf(card);
    const art = cardBox(this.ctx, uses, card, 'de-token-art');
    art.tabIndex = 0;
    for (const type of ['click', 'focus']) art.addEventListener(type, () => state.show(uses));
    const rows = this.listed(card.name);
    const random = state.prefs.tokenArt[card.name]?.any !== undefined;
    const any = h('button.de-token-print.random', { type: 'button', title: 'A different art, picked at random, for each one you make', onclick: () => (state.chooseRandomArt(card), this.draw()) }, 'Random');
    any.setAttribute('aria-pressed', String(random));
    const strip = h(
      'div.de-token-prints',
      { role: 'group', 'aria-label': 'Art for ' + name.trim() },
      any,
      ...card.printings.map((p) => {
        const ref: CardRef = { name: card.name, set: p.set, num: p.num };
        const button = h(
          'button.de-token-print',
          { type: 'button', title: p.set + (p.num !== '' ? ' · ' + p.num : ''), 'aria-label': 'Use ' + p.set + ' · ' + p.num, onclick: () => (state.choosePrinting(card, ref), this.draw()) },
          cardBox(this.ctx, ref, card, 'de-token-thumb'),
        );
        button.setAttribute('aria-pressed', String(!random && uses.set === p.set && uses.num === p.num));
        return button;
      }),
    );
    return h(
      'article.de-token',
      null,
      art,
      h(
        'div.de-token-main',
        null,
        h('h3', null, name.trim()),
        h('p.de-dim', null, [card.pt, card.typeLine].filter(Boolean).join(' · ')),
        card.text ? h('p.de-token-text', null, card.text) : null,
        made,
        h(
          'button.btn.mini',
          { type: 'button', onclick: () => (rows.length === 0 ? this.add(card) : rows.forEach((key) => state.remove(key))) },
          rows.length === 0 ? 'Add to the token list' : '✓ In the token list (remove)',
        ),
        card.printings.length > 1 ? strip : null,
      ),
    );
  }

  dispose(): void {
    for (const off of this.offs) off();
  }
}
