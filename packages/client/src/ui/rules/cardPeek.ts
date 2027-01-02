// The picture of a card named in a pop-up, beside the pointer, for a choice made by a name the
// player does not know by heart. It follows the pointer and is never in the way of a click.
import './cardPeek.css';
import type { CardView } from '@proxytable/shared';
import { cardSize } from '../cardSize.js';
import { buildPreview, hoverZoomPref, previewSize } from '../hoverZoom.js';
import { findNames } from '../logNames.js';
import type { Ui } from '../uiTypes.js';
import type { Names } from './words.js';

/** What of a pop-up is one thing to point at. */
const THING = 'button, li, label, p, .r-chip, .r-amount-name, .r-prompt-for, .r-prompt-title';
const GAP = 18;

let shown: HTMLElement | null = null;
let shownName = '';

export function hidePeek(): void {
  shown?.remove();
  shown = null;
  shownName = '';
}

/** Every card this player may see, by name: the table's own printing first, then what the game names. */
export function peekable(view: Ui['view'], names: Names): Map<string, CardView> {
  const out = new Map<string, CardView>();
  const add = (card: CardView): void => {
    if (card.ref && !card.faceDown && !out.has(card.ref.name)) out.set(card.ref.name, card);
  };
  for (const player of view.players) for (const zone of Object.values(player.zones ?? {}) as CardView[][]) zone.forEach(add);
  for (const card of [...(view.hand ?? []), ...(view.looking ?? []), ...(view.revealed ?? []).map((r) => r.card)]) add(card);
  const named = [...[...names.objects.values()].map((o) => o.def?.name), ...names.stack.map((s) => s.source?.name)];
  for (const name of named) {
    if (name) add({ iid: name, ref: { name, set: '', num: '' }, owner: 0, tapped: false, faceDown: false, counters: {}, token: false, commander: false });
  }
  return out;
}

/** Where the picture goes: right of the pointer, or left of it when there is no room; always on screen. */
export function peekPlace(pointer: { x: number; y: number }, size: { width: number; height: number }, viewport: { width: number; height: number }): { left: number; top: number } {
  const right = pointer.x + GAP;
  const left = right + size.width <= viewport.width ? right : Math.max(0, pointer.x - GAP - size.width);
  return { left, top: Math.max(0, Math.min(viewport.height - size.height, pointer.y - size.height / 2)) };
}

/**
 * The card a thing pointed at names. A choice that names none ("Red", or a word printed on the card)
 * is about the card that asks: that one is shown, with what the choice means printed on it.
 */
export function peekName(thing: Element, known: (name: string) => boolean, asking: string | null = null): string | null {
  const own = findNames(thing.textContent ?? '', known).find((p) => p.card)?.text;
  if (own) return own;
  return asking !== null && known(asking) && thing.tagName.toLowerCase() === 'button' && thing.closest('.r-prompt-body') ? asking : null;
}

/** Called for each pop-up drawn (null: none is open any more). asking: the name of the card the question comes from. */
export function peekCards(panel: HTMLElement | null, ui: Ui, names: Names, asking: string | null = null): void {
  hidePeek();
  if (!panel?.addEventListener) return;
  panel.addEventListener('pointermove', (e: PointerEvent) => {
    if (e.pointerType === 'touch' || e.buttons !== 0 || !hoverZoomPref().on) return hidePeek();
    // A picture is enlarged as any card on the table is (hoverZoom.ts).
    if ((e.target as Element).closest?.('.r-pick-grid')) return hidePeek();
    const thing = (e.target as Element).closest?.(THING);
    const cards = thing ? peekable(ui.view, names) : null;
    const name = cards ? peekName(thing!, (n) => cards.has(n), asking) : null;
    if (!name) return hidePeek();
    const viewport = { width: document.documentElement.clientWidth, height: document.documentElement.clientHeight };
    // A size down from the table's enlarged card: the other choices stay in view beside it.
    const size = previewSize(cardSize(viewport.height) * 0.75, viewport);
    if (name !== shownName || !shown?.isConnected) {
      hidePeek();
      shown = buildPreview(ui, cards!.get(name)!, size);
      shown.classList.add('r-peek', 'still');
      shownName = name;
      document.body.append(shown);
    }
    const at = peekPlace({ x: e.clientX, y: e.clientY }, size, viewport);
    Object.assign(shown.style, { left: `${at.left}px`, top: `${at.top}px` });
  });
  panel.addEventListener('pointerleave', hidePeek);
}
