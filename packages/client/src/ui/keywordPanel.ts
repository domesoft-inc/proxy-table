// The keyword boxes: beside an enlarged card, a small box for each keyword on it with a line on what it
// means (keywordHelp/). It is drawn like the enlarged card, over the page and without pointer events, and
// says only what is on the card shown there: for a hidden card there is none. The dictionary is
// fetched when the first panel is wanted, not when the app starts.
import './keywordPanel.css';
import type { CardView } from '@proxytable/shared';
import type { Given, Help } from '../keywordHelp/index.js';
import { getPref, setPref } from '../prefs.js';
import { h, setChildren } from './dom.js';
import { faceOf } from './rules/adapter.js';
import type { Ui } from './uiTypes.js';

export const KEYWORD_PANEL_PREF = 'keywordPanel';
const EDGE = 8;
const GAP = 8;
const NARROW = 170;

export const keywordPanelOn = (): boolean => getPref<{ on?: boolean }>(KEYWORD_PANEL_PREF, {}).on !== false;
export const setKeywordPanel = (on: boolean): void => setPref(KEYWORD_PANEL_PREF, { on });

interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

type Explain = typeof import('../keywordHelp/index.js').keywordHelp;
let explain: Explain | null = null;
let coming: Promise<Explain | null> | null = null;

/** Fetches the dictionary once. If that fails there is no panel, and the next card tries again. */
export function loadKeywordHelp(): Promise<Explain | null> {
  coming ??= import('../keywordHelp/index.js').then(
    (m) => (explain = m.keywordHelp),
    (error: unknown) => {
      console.error('The keyword explanations could not be loaded.', error);
      coming = null;
      return null;
    },
  );
  return coming;
}

/** What the panel says of a card: of the very face that is enlarged, and in a rules game also what the permanent was given. */
export function keywordsOn(ui: Pick<Ui, 'index'> & Partial<Pick<Ui, 'rules'>>, card: CardView, explained: Explain): Help[] {
  if (card.ref === null) return [];
  const face = faceOf(ui, card);
  const now = ui.rules?.object(card.iid);
  const rules = now?.zone === 'battlefield' ? now.rules : null;
  if (!face && !rules) return [];
  const given: Given | undefined = rules ? { ids: rules.keywords, texts: rules.abilities.map((a) => a.text), typeLine: [...rules.types, ...rules.subtypes].join(' ') } : undefined;
  return explained({ name: face?.name ?? card.ref.name, text: face?.text ?? '', typeLine: face?.typeLine ?? '' }, ui.index.byName, given);
}

const entryEl = (help: Help): HTMLElement => h('div.kw-help-entry', null, h('strong', null, help.title), h('p', null, help.text));

/**
 * Where the panel goes beside the enlarged card: on its side away from the card it enlarges, else on
 * the other side, past that card. null where the window has no room at all.
 */
export function placeKeywords(preview: Box, anchor: Box, viewport: { width: number; height: number }): { left: number; width: number } | null {
  const wanted = Math.round(Math.min(280, Math.max(200, preview.width * 0.66)));
  const end = preview.left + preview.width;
  // A card in the hand has its copy above it: then the small card is on neither side.
  const above = anchor.left < end && anchor.left + anchor.width > preview.left;
  const anchorLeft = !above && anchor.left < preview.left;
  const anchorRight = !above && !anchorLeft;
  const place = (side: 'left' | 'right', near: number, room: number, width: number): { left: number; width: number } | null =>
    room < width ? null : { left: side === 'right' ? near : near - width, width };
  const rightFrom = (anchorRight ? anchor.left + anchor.width : end) + GAP;
  const leftFrom = (anchorLeft ? anchor.left : preview.left) - GAP;
  const right = viewport.width - EDGE - rightFrom;
  const left = leftFrom - EDGE;
  const beside = (width: number): ReturnType<typeof place> => {
    const onRight = place('right', rightFrom, right, width);
    const onLeft = place('left', leftFrom, left, width);
    return anchorRight ? (onLeft ?? onRight) : (onRight ?? onLeft);
  };
  // In a narrow window a narrower panel, and last over the small card, which the enlarged one shows anyway.
  return (
    beside(wanted) ??
    beside(Math.min(wanted, Math.max(NARROW, left, right))) ??
    (anchorLeft ? place('left', preview.left - GAP, preview.left - GAP - EDGE, NARROW) : place('right', end + GAP, viewport.width - EDGE - end - GAP, NARROW))
  );
}

export class KeywordPanel {
  private element: HTMLElement | null = null;
  /** Counts what was asked for, so that an answer that comes late is not drawn. */
  private asked = 0;

  constructor(
    private readonly className = '',
    private readonly heightOf: (el: HTMLElement) => number = (el) => el.offsetHeight || 0,
  ) {}

  hide(): void {
    this.asked += 1;
    this.element?.remove();
    this.element = null;
  }

  /** Shows the panel for a card enlarged at `preview`; `anchor` is the small card it enlarges. */
  show(ui: Parameters<typeof keywordsOn>[0], card: CardView, preview: Box, anchor: Box, viewport: { width: number; height: number }): void {
    this.hide();
    if (!keywordPanelOn() || card.ref === null) return;
    const mine = this.asked;
    const draw = (explained: Explain | null): void => {
      if (explained && mine === this.asked) this.draw(keywordsOn(ui, card, explained), preview, anchor, viewport);
    };
    if (explain) draw(explain);
    else void loadKeywordHelp().then(draw);
  }

  private draw(helps: readonly Help[], preview: Box, anchor: Box, viewport: { width: number; height: number }): void {
    const place = helps.length > 0 ? placeKeywords(preview, anchor, viewport) : null;
    if (!place) return;
    const el = h(`div.kw-help${this.className ? '.' + this.className : ''}`, { 'aria-hidden': 'true', style: { left: `${place.left}px`, width: `${place.width}px`, top: `${EDGE}px` } });
    const entries = helps.map(entryEl);
    const more = h('p.kw-help-more');
    setChildren(el, entries);
    document.body.append(el);
    this.element = el;
    const room = viewport.height - EDGE * 2;
    let height = this.heightOf(el);
    for (let shown = entries.length - 1; height > room && shown > 0; shown--) {
      more.textContent = `+${entries.length - shown} more`;
      setChildren(el, [...entries.slice(0, shown), more]);
      height = this.heightOf(el);
    }
    // One explanation taller than the window is cut off at its end.
    if (height > room) {
      el.classList.add('cut');
      el.style.maxHeight = `${room}px`;
      height = room;
    }
    // Level with the enlarged card's top, moved up only as far as a long list needs.
    el.style.top = `${Math.max(EDGE, Math.min(preview.top, viewport.height - EDGE - height))}px`;
  }
}

/** The same list for a place of its own on a screen (the deck editor's card panel). Empty while the setting is off. */
export function fillKeywordList(el: HTMLElement, index: Ui['index'], card: { name: string; text: string; typeLine: string } | null): void {
  const key = card && keywordPanelOn() ? card.name : '';
  el.dataset.card = key;
  if (!card || key === '') return setChildren(el, []);
  const draw = (explained: Explain | null): void => {
    if (explained && el.dataset.card === key) setChildren(el, explained(card, index.byName).map(entryEl));
  };
  if (explain) return draw(explain);
  setChildren(el, []);
  void loadKeywordHelp().then(draw);
}
