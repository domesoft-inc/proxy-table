// "A card you own from outside the game": the player searches their own card files, inside the question,
// and the pick is sent with its data (rulesProtocol.ts rulesOutside). What is searched and seen here stays on
// this computer. The search and the engine's filter are fetched when a game first asks.
import type { CardIndex, IndexCard } from '../../data/cardIndex.js';
import { outsideCardData } from '../../net/rulesCards.js';
import { cardArt } from '../cardFace.js';
import { h } from '../dom.js';
import type { Ui } from '../uiTypes.js';
import type { PromptDraft } from './draft.js';
import type { OutsideCards, OutsideQuestion } from './outsideReader.js';

/** Pictures drawn at once; more are found by searching. */
export const MAX_SHOWN = 60;

type Reader = typeof import('./outsideReader.js');
let reader: Reader | null = null;
let loading: Promise<boolean> | null = null;
/** The cards of the folder last searched: reading them takes a moment, and a game may ask again. */
let of: { index: CardIndex; cards: OutsideCards } | null = null;

/** Fetches the search, once; false when it cannot be had (the next question tries again). */
export function loadOutsideReader(): Promise<boolean> {
  return (loading ??= import('./outsideReader.js').then(
    (found) => ((reader = found), true),
    (error: unknown) => {
      loading = null;
      console.warn('The card search cannot be loaded', error);
      return false;
    },
  ));
}

/** What was typed and how far the cards were scrolled, for one question: drawing it again keeps both. */
const kept = { prompt: '', search: '', anyColor: false, scroll: 0, failed: false };

export interface OutsideChoices {
  ui: Ui;
  prompt: string;
  question: OutsideQuestion;
  draft: PromptDraft;
  redraw(): void;
}

export function outsideChoices(c: OutsideChoices): HTMLElement[] {
  const { ui, draft, question } = c;
  if (kept.prompt !== c.prompt) Object.assign(kept, { prompt: c.prompt, search: '', anyColor: false, scroll: 0, failed: false });
  if (!reader) {
    if (kept.failed) return [h('p.r-problem', null, 'Your cards could not be searched. Choose none, or bring the card in with a fix.')];
    void loadOutsideReader().then((ok) => {
      kept.failed = !ok;
      if (kept.prompt === c.prompt) c.redraw();
    });
    return [h('p.muted', null, 'Looking through your cards…')];
  }
  const { OutsideCards, preferredRef } = reader;
  if (of?.index !== ui.index) of = { index: ui.index, cards: new OutsideCards(ui.index) };
  const mine = of.cards;

  const tile = (card: IndexCard): HTMLElement => {
    const ref = preferredRef(card);
    const at = draft.brought.findIndex((b) => b.ref.name === card.name);
    const label = h('span.r-card-name', null, card.name + (question.max > 1 && at >= 0 ? ' #' + (at + 1) : ''));
    const pick = (): void => {
      draft.toggleBrought({ ref, cards: outsideCardData(ref, ui.index) }, question.max);
      c.redraw();
    };
    return h('button.r-card', { type: 'button', class: at >= 0 ? 'on' : '', ariaPressed: String(at >= 0), title: card.name, onclick: pick }, cardArt(ref, card, ui.images), label);
  };

  const grid = h('div.r-cards');
  const said = h('p.muted.r-outside-count');
  const any = h('input', { type: 'checkbox', checked: kept.anyColor });
  const anyText = h('span');
  const anyRow = h('label.r-field.r-outside-any', null, any, anyText);
  const fill = (): void => {
    const found = mine.find(question, kept.search, kept.anyColor);
    const shown = found.cards.slice(0, MAX_SHOWN).map(tile);
    // The number keys go to the first nine.
    shown.slice(0, 9).forEach((el, i) => (el.dataset.n = String(i + 1)));
    grid.replaceChildren(...shown);
    const n = found.cards.length;
    said.textContent = found.error ?? (n === 0 ? 'None of your cards fits.' : n > MAX_SHOWN ? `The first ${MAX_SHOWN} of ${n} cards. Search to see others.` : n === 1 ? '1 card.' : n + ' cards.');
    anyText.textContent = ` Also show cards in colors your commander does not have (${found.offColor})`;
    anyRow.hidden = found.offColor === 0 && !kept.anyColor;
  };
  const box = h('input.search.r-cards-filter', { type: 'search', placeholder: 'Search your cards: a name, or t:elf, mv<=3, o:draw', ariaLabel: 'Search your cards', value: kept.search });
  box.addEventListener('input', () => {
    kept.search = box.value;
    kept.scroll = 0;
    fill();
  });
  any.addEventListener('change', () => {
    kept.anyColor = any.checked;
    fill();
  });
  fill();
  // Drawn again on every change to the game: the cursor stays where it was, so that typing carries on.
  const old = document.activeElement as HTMLInputElement | null;
  if (old?.className?.includes?.('r-cards-filter')) {
    const { selectionStart, selectionEnd } = old;
    queueMicrotask(() => {
      box.focus();
      box.setSelectionRange?.(selectionStart, selectionEnd);
    });
  }
  grid.addEventListener('scroll', () => (kept.scroll = grid.scrollTop));
  queueMicrotask(() => (grid.scrollTop = kept.scroll));
  return [box, grid, said, anyRow];
}
