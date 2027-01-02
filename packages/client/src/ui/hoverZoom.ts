// The enlarged view of the card under the pointer: a large copy beside the card, never off the
// screen, with the picture or, when there is none, the card written out (name, cost, type, text,
// power and toughness), and nothing under it. In a rules game a permanent's power and toughness, damage and
// counters as they are now lie over its corner. Beside it are its keywords explained (keywordPanel.ts), and what else there is to say is in the Card tab. It is drawn on top of the page and takes no pointer events, so clicks, menus
// and drop targets work as if it were not there. It shows only what the table already shows the
// viewer: another player's hidden card is never enlarged.
import './hoverZoom.css';
import type { CardView } from '@proxytable/shared';
import { cardArt, cardBack } from './cardFace.js';
import { cardInfo, setCardInfo } from './cards.js';
import { badgeEl, type Badge } from './badges.js';
import { cardSize, CARD_SIZE_PREF } from './cardSize.js';
import { h } from './dom.js';
import { KEYWORD_PANEL_PREF, KeywordPanel, keywordPanelOn, setKeywordPanel } from './keywordPanel.js';
import { getPref, onPref, setPref } from '../prefs.js';
import { registerSettingsSection } from './settingsDialog.js';
import { registerTableFeature } from './tableFeatures.js';
import type { Ui } from './uiTypes.js';
import { faceOf } from './rules/adapter.js';
import { standingLabels } from './rules/cardRules.js';

const PREF = 'hoverZoom';
const DELAY_MS = 140;
const EDGE = 8;
const GAP = 12;
/** The enlarged card is this many battlefield cards wide. */
export const ZOOM_FACTOR = 3.2;
const CARD_RATIO = 1.4;

export interface HoverZoomPref {
  on: boolean;
}

export function hoverZoomPref(): HoverZoomPref {
  const stored = getPref<Partial<HoverZoomPref>>(PREF, {});
  return { on: stored.on !== false };
}

/** Face-up cards, and face-down ones of the viewer's own. Never another player's hidden card. */
export function canMagnify(card: Element): boolean {
  // A name in the log: the log says only what everyone may read.
  if (card.classList.contains('mine') || card.classList.contains('log-card')) return true;
  const art = card.childNodes[0] as Element | undefined;
  return !card.classList.contains('facedown') && !art?.classList.contains('card-back');
}

/**
 * Whether a scroll takes the card out from beside its enlarged copy. A name in the log is left: the
 * log scrolls a little by itself as old lines leave, and a name scrolled away sends a pointerout.
 */
export function hidesOnScroll(current: Element, scrolled: Node): boolean {
  return !current.classList.contains('log-card') && scrolled.contains(current);
}

export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** The size of the enlarged card for this card size, kept small enough for the window. */
export function previewSize(cardWidth: number, viewport: { width: number; height: number }): { width: number; height: number } {
  const wanted = Math.min(440, Math.max(220, cardWidth * ZOOM_FACTOR));
  const width = Math.max(120, Math.round(Math.min(wanted, (viewport.height - EDGE * 2) / CARD_RATIO, viewport.width * 0.45)));
  return { width, height: Math.round(width * CARD_RATIO) };
}

/**
 * Where the enlarged card goes: beside the card it enlarges (to the right, or to the left when
 * there is no room), or above it for a card in the hand, and always wholly inside the window.
 */
export function placePreview(
  anchor: Box,
  size: { width: number; height: number },
  viewport: { width: number; height: number },
  prefer: 'side' | 'above' = 'side',
): { left: number; top: number } {
  const clamp = (at: number, extent: number, limit: number): number => Math.max(EDGE, Math.min(at, limit - extent - EDGE));
  const centreX = anchor.left + anchor.width / 2;
  const centreY = anchor.top + anchor.height / 2;
  if (prefer === 'above' && anchor.top - GAP - size.height >= EDGE) {
    return { left: clamp(centreX - size.width / 2, size.width, viewport.width), top: anchor.top - GAP - size.height };
  }
  const right = anchor.left + anchor.width + GAP;
  const left = anchor.left - GAP - size.width;
  const top = clamp(centreY - size.height / 2, size.height, viewport.height);
  if (right + size.width <= viewport.width - EDGE) return { left: right, top };
  if (left >= EDGE) return { left, top };
  // No room on either side: the side with more of it, over the card's edge if it must.
  const roomRight = viewport.width - (anchor.left + anchor.width);
  return { left: clamp(roomRight >= anchor.left ? right : left, size.width, viewport.width), top };
}

/**
 * The card's tooltips, and its badges', moved off the page while it is enlarged: the browser would
 * pop them up over the large copy. Returns a way to put them back. An empty title on the card also
 * silences the tooltip of whatever holds it (a pile's "click to look through it"). A badge that shortens a number
 * keeps its own: nowhere else is the whole number.
 */
export function takeTooltips(card: HTMLElement): () => void {
  const found: { el: HTMLElement; text: string }[] = [];
  const walk = (el: HTMLElement): void => {
    if (el.title && el.dataset?.exact === undefined) found.push({ el, text: el.title });
    for (const child of Array.from(el.childNodes) as HTMLElement[]) if (child.childNodes) walk(child);
  };
  walk(card);
  for (const { el } of found) el.title = '';
  card.title = '';
  return () => {
    // The table may have written a newer one since.
    for (const { el, text } of found) if (el.title === '') el.title = text;
  };
}

/**
 * The enlarged card: its picture when the table has one, else the card written out from the card
 * database. A card the viewer may not see is drawn as a back. `now`: what differs from the printed
 * card for this permanent, laid over the corner where its power and toughness are printed.
 */
export function buildPreview(ui: Pick<Ui, 'index' | 'images'> & Partial<Pick<Ui, 'rules'>>, card: CardView, size: { width: number; height: number }, now: readonly Badge[] = []): HTMLElement {
  const face = card.ref === null ? cardBack() : cardArt(card.ref, faceOf(ui, card), ui.images);
  const big = h('div.card.hover-card', { style: { width: `${size.width}px`, height: `${size.height}px` } }, face);
  // Says which card this is, for a watcher's copy of it (mirror.ts).
  setCardInfo(big, { card, zone: 'battlefield', mine: false });
  const el = h('div.hover-preview', { style: { width: `${size.width}px` } }, big, now.length > 0 ? h('div.hover-now', null, ...now.map(badgeEl)) : null);
  el.setAttribute('aria-hidden', 'true');
  return el;
}

registerTableFeature(({ root }, ui) => {
  /** The card under the pointer, whether or not its enlarged copy is showing. */
  let current: HTMLElement | null = null;
  let shown: HTMLElement | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let dragging = false;
  let giveBack: (() => void) | null = null;
  const keywords = new KeywordPanel();

  const hide = (): void => {
    clearTimeout(timer);
    giveBack?.();
    giveBack = null;
    shown?.remove();
    shown = null;
    keywords.hide();
  };
  const show = (animate: boolean): void => {
    hide();
    if (!hoverZoomPref().on || dragging || !current || !root.contains(current) || !canMagnify(current)) return;
    const info = cardInfo(current);
    if (!info) return;
    const viewport = { width: document.documentElement.clientWidth, height: document.documentElement.clientHeight };
    const size = previewSize(cardSize(viewport.height), viewport);
    const rect = current.getBoundingClientRect();
    giveBack = takeTooltips(current);
    shown = buildPreview(ui, info.card, size, standingLabels(ui, info.card, info.zone));
    document.body.append(shown);
    const at = placePreview({ left: rect.left, top: rect.top, width: rect.width, height: rect.height }, size, viewport, info.zone === 'hand' ? 'above' : 'side');
    Object.assign(shown.style, { left: `${at.left}px`, top: `${at.top}px` });
    if (!animate) shown.classList.add('still');
    keywords.show(ui, info.card, { ...at, ...size }, rect, viewport);
  };

  root.addEventListener('pointerover', (e: PointerEvent) => {
    if (e.pointerType === 'touch' || e.buttons !== 0) return;
    dragging = false; // a drag whose card was redrawn elsewhere never sends dragend
    const card = (e.target as Element).closest<HTMLElement>('.card, .log-card');
    if (card === current) return;
    hide();
    current = card;
    if (card) timer = setTimeout(() => show(true), DELAY_MS);
  });
  root.addEventListener('pointerout', (e: PointerEvent) => {
    if (!current || current.contains(e.relatedTarget as Node | null)) return;
    current = null;
    hide();
  });
  for (const type of ['pointerdown', 'contextmenu']) root.addEventListener(type, hide, true);
  root.addEventListener(
    'dragstart',
    () => {
      dragging = true;
      hide();
    },
    true,
  );
  for (const type of ['dragend', 'drop']) root.addEventListener(type, () => (dragging = false), true);
  // Scrolling moves the card out from beside its copy.
  root.addEventListener(
    'scroll',
    (e: Event) => {
      if (current && hidesOnScroll(current, e.target as Node)) hide();
    },
    true,
  );
  window.addEventListener?.('blur', hide);
  window.addEventListener?.('resize', hide);
  const unsubscribe = [onPref(PREF, hide), onPref(CARD_SIZE_PREF, hide), onPref(KEYWORD_PANEL_PREF, hide)];

  return {
    update() {
      if (current && !root.contains(current)) {
        current = null;
        hide();
      } else if (shown) show(false); // the card may have been tapped, flipped or moved
    },
    destroy() {
      current = null;
      hide();
      for (const stop of unsubscribe) stop();
      window.removeEventListener?.('blur', hide);
      window.removeEventListener?.('resize', hide);
    },
  };
});

registerSettingsSection({
  id: 'hover-zoom',
  title: 'Enlarged card',
  group: 'board',
  order: 20,
  render(body) {
    const pref = hoverZoomPref();
    const on = h('input', { type: 'checkbox', checked: pref.on });
    on.addEventListener('change', () => setPref(PREF, { on: on.checked }));
    const keywords = h('input', { type: 'checkbox', checked: keywordPanelOn() });
    keywords.addEventListener('change', () => setKeywordPanel(keywords.checked));
    body.append(
      h('label.hover-zoom-row', null, on, 'Show a large copy of the card under the pointer'),
      h('label.hover-zoom-row', null, keywords, 'Explain the card\u2019s keywords beside it'),
      h('p.muted', null, 'Its size follows the card size above. With this off, the Card tab on the right still shows the card you point at.'),
    );
  },
});
