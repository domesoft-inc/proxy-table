// The card detail panel: a large image (or text face) with the full rules text, shown for the
// card under the mouse. Transform and meld cards can be flipped to their other face here: for your
// own battlefield card that turns it over on the table, elsewhere it only changes this panel.
import type { Card, CardRef, CardView, Zone } from '@proxytable/shared';
import { cardArt, cardBack } from './cardFace.js';
import { setCardInfo } from './cards.js';
import { h, manaCostEl, setChildren, setText } from './dom.js';
import { keywordsIn } from './keywords.js';
import { faceOf } from './rules/adapter.js';
import { getPref, setPref } from '../prefs.js';
import { loadPrefs, savePrefs } from './layout/sizes.js';
import type { Ui } from './uiTypes.js';
import { flipRef, flipTarget, transformChoice, viewerOf } from './viewModel.js';

/** How wide the card art is drawn, in pixels: the default, and how far the bar under it goes. */
const ART = { pref: 'zoomArt', usual: 232, min: 140, max: 536, margin: 24 } as const;

export class ZoomPanel {
  readonly element: HTMLElement;
  private shown: { iid: string; flipped: boolean } | null = null;
  private last: { card: CardView; zone: Zone } | null = null;
  private lastReason = '';
  /** The buttons live as long as the panel: a redraw that rebuilt them could swallow a click on them. */
  private readonly turnOverButton = h('button.btn.small.transform', { type: 'button', title: 'Turn this card over on the table, for everyone' });
  private readonly flipButton = h('button.btn.small', { type: 'button' });
  private change: ReturnType<typeof transformChoice>;
  private readonly art = h('div.zoom-art');
  private readonly info = h('div.zoom-info');
  /** The shown card was gone at the last refresh; draw it again if it comes back. */
  private stale = false;
  /** The bar between the art and the text: dragged down, the art grows. */
  private readonly split = h('div.zoom-split', { title: 'Drag to make the card bigger or smaller; double-click to reset' });
  private artWidth = 0;
  /** The keyword whose explanation is showing under the card's text. */
  private word: string | null = null;

  constructor(private readonly ui: () => Ui) {
    this.element = h('section.zoom', null, h('div.zoom-empty', null, 'Point at a card to see it here.'));
    this.turnOverButton.addEventListener('click', () => {
      const card = this.last?.card;
      if (card && this.change) this.ui().send({ t: 'transform', iid: card.iid, ref: this.change.ref });
    });
    this.flipButton.addEventListener('click', () => {
      if (this.shown) this.shown.flipped = !this.shown.flipped;
      this.draw();
    });
    this.resizeArt(getPref<number>(ART.pref, ART.usual));
    this.wireSplit();
  }

  private resizeArt(width: number): void {
    this.artWidth = Math.round(Math.min(ART.max, Math.max(ART.min, width)));
    this.element.dataset.art = String(this.artWidth);
    this.element.style.setProperty?.('--zoom-art-w', `${this.artWidth}px`);
  }

  private wireSplit(): void {
    const split = this.split;
    split.tabIndex = 0;
    split.setAttribute('role', 'separator');
    split.setAttribute('aria-label', 'Card art size');
    const keep = (): void => setPref(ART.pref, this.artWidth);
    let drag: { id: number; at: number; from: number } | null = null;
    split.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      split.setPointerCapture?.(e.pointerId);
      drag = { id: e.pointerId, at: e.clientY, from: this.artWidth };
    });
    split.addEventListener('pointermove', (e) => {
      // A card is 5 wide for 7 tall: the bar follows the pointer.
      if (drag?.id !== e.pointerId) return;
      this.resizeArt(drag.from + ((e.clientY - drag.at) * 5) / 7);
      this.makeRoom();
    });
    const end = (e: PointerEvent): void => {
      if (drag?.id !== e.pointerId) return;
      drag = null;
      keep();
    };
    split.addEventListener('pointerup', end);
    split.addEventListener('pointercancel', end);
    split.addEventListener('dblclick', () => {
      this.resizeArt(ART.usual);
      keep();
    });
    split.addEventListener('keydown', (e) => {
      const step = e.key === 'ArrowDown' ? 20 : e.key === 'ArrowUp' ? -20 : 0;
      if (step === 0) return;
      e.preventDefault();
      this.resizeArt(this.artWidth + step);
      this.makeRoom();
      keep();
    });
  }

  /** Art dragged wider than the side panel takes the panel with it (layout/sizes.ts keeps it in bounds). */
  private makeRoom(): void {
    const need = this.artWidth + ART.margin;
    if (this.element.clientWidth > 0 && need > this.element.clientWidth) savePrefs({ ...loadPrefs(), side: need });
  }

  /** The card's keywords, each a button that opens what it means. */
  private keywordList(text: string): HTMLElement[] {
    const found = keywordsIn(text);
    if (found.length === 0) return [];
    const open = found.find((k) => k.name === this.word);
    const chips = found.map((k) => {
      const chip = h('button.kw-chip', { type: 'button', title: 'What it means', onclick: () => {
        this.word = this.word === k.name ? null : k.name;
        this.draw();
      } }, k.name);
      chip.setAttribute('aria-expanded', String(k === open));
      return chip;
    });
    return [h('div.kw-chips', null, ...chips), ...(open ? [h('p.kw-said', null, open.text)] : [])];
  }

  show(card: CardView, zone: Zone): void {
    const same = this.shown?.iid === card.iid && this.last?.card.ref?.name === card.ref?.name;
    const flipped = same ? (this.shown?.flipped ?? false) : false;
    if (!this.stale && same && this.last && this.last.zone === zone && sameState(this.last.card, card)) return;
    this.stale = false;
    this.last = { card, zone };
    this.shown = { iid: card.iid, flipped };
    if (!same) this.word = null;
    this.draw();
  }

  /** Called after each render so the panel follows changes to the shown card (counters, tapped). */
  refresh(find: (iid: string) => { card: CardView; zone: Zone } | undefined): void {
    if (!this.last) return;
    const now = find(this.last.card.iid);
    if (!now) {
      // The card is gone (or has a new id): it can no longer be turned over from here.
      this.element.querySelector('button.transform')?.remove();
      this.stale = true;
      return;
    }
    const reason = this.reasonFor(now.card, now.zone);
    if (!this.stale && now.zone === this.last.zone && sameState(now.card, this.last.card) && reason === this.lastReason) return;
    this.stale = false;
    if (this.shown && now.card.ref?.name !== this.last.card.ref?.name) this.shown.flipped = false;
    this.last = now;
    this.draw();
  }

  /** In a rules game: why the viewer's own card in hand or command zone cannot be played. */
  private blocked(card: CardView, zone: Zone): string[] {
    const ui = this.ui();
    if (!ui.rules || (zone !== 'hand' && zone !== 'command')) return [];
    // Only a card that really is there: the stack and the pickers show cards under these zones too.
    const me = viewerOf(ui.view);
    const held = ui.view.hand.some((c) => c.iid === card.iid) || me?.zones.command.some((c) => c.iid === card.iid);
    return held ? ui.rules.why(card.iid) : [];
  }

  /** In a rules game: the cards under a merged permanent (CR 731), whose abilities it has too. */
  private under(card: CardView, zone: Zone): (string | null)[] {
    return zone === 'battlefield' ? this.ui().rules?.under(card.iid) ?? [] : [];
  }

  /** Everything about the card's verdict, to tell when the panel has to be drawn again. */
  private reasonFor(card: CardView, zone: Zone): string {
    return [this.ui().casts.get(card.iid)?.reason ?? '', ...this.blocked(card, zone), ...this.under(card, zone).map((n) => n ?? '?')].join('\n');
  }

  private draw(): void {
    const ui = this.ui();
    const last = this.last;
    if (!last) return;
    const { card, zone } = last;
    const base = faceOf(ui, card);
    if (card.ref === null) {
      this.change = undefined;
      setChildren(this.art, [cardBack()]);
      setCardInfo(this.art, { card, zone, mine: false });
      setChildren(this.info, [h('h3', null, 'Face-down card'), h('p.muted', null, 'Its owner knows what it is.')]);
      setChildren(this.element, [this.art, this.info]);
      return;
    }
    const change = card.owner === ui.view.seat && zone === 'battlefield' ? transformChoice(card, ui.index) : undefined;
    const other = !change && base ? flipTarget(base, ui.index.byName) : null;
    const flipped = this.shown?.flipped === true && other !== null;
    const data: Card | undefined = flipped && other ? ui.index.byName.get(other) : base;
    const ref: CardRef = flipped && other ? flipRef(card.ref, data, other) : card.ref;

    const info = card.owner === ui.view.seat && !flipped ? ui.casts.get(card.iid) : undefined;
    const blocked = this.blocked(card, zone);
    this.lastReason = this.reasonFor(card, zone);
    const counters = Object.entries(card.counters).filter(([, n]) => n !== 0);
    const stats = data?.pt ?? (data?.loyalty ? `Loyalty ${data.loyalty}` : '');

    this.change = change;
    if (change) setText(this.turnOverButton, change.ref ? `Transform: ${change.ref.name}` : 'Transform back');
    if (other) {
      this.flipButton.title = base?.layout === 'meld' ? 'Show the melded card' : 'Show the other face';
      setText(this.flipButton, flipped ? `Front: ${base?.name ?? card.ref.name}` : base?.layout === 'meld' ? `Meld: ${other}` : `Flip: ${other}`);
    }
    const action = change ? this.turnOverButton : other ? this.flipButton : null;

    setChildren(this.art, [cardArt(ref, data, ui.images)]);
    // Says which card is drawn, for a watcher's copy of this panel (mirror.ts).
    setCardInfo(this.art, { card: { ...card, ref }, zone, mine: false });
    setChildren(this.info, [
      h('div.zoom-title', null, h('h3', null, data?.name ?? ref.name), data?.manaCost ? manaCostEl(data.manaCost) : null),
      h('div.zoom-type', null, data?.typeLine ?? 'Not in your card database'),
      ...(data?.text ? [h('div.zoom-text', null, data.text)] : []),
      ...(stats ? [h('div.zoom-stats', null, stats)] : []),
      ...this.keywordList(`${data?.typeLine ?? ''}\n${data?.text ?? ''}`),
      ...this.under(card, zone).flatMap((name) => {
        const part = name === null ? undefined : ui.index.byName.get(name);
        return [h('div.zoom-note', null, 'Merged with ' + (name ?? 'a face-down card') + (name === null ? '' : ', and has its abilities:')), ...(part?.text ? [h('div.zoom-text.zoom-under', null, part.text)] : [])];
      }),
      ...(card.faceDown ? [h('div.zoom-note', null, 'Face-down: others see only the back.')] : []),
      ...(card.tapped ? [h('div.zoom-note', null, 'Tapped')] : []),
      ...(counters.length > 0 ? [h('div.zoom-note', null, counters.map(([k, n]) => `${k}: ${n}`).join(' · '))] : []),
      ...(info ? [h(`div.zoom-verdict.${info.verdict.status}`, null, info.reason)] : []),
      ...(blocked.length > 0 ? [h('div.zoom-verdict.uncastable', null, 'You can\'t play this now:', h('ul.zoom-why', null, ...blocked.map((r) => h('li', null, r))))] : []),
      ...(zone === 'hand' && info ? [h('div.zoom-hint', null, 'Summoning sickness is ignored for mana. Cost changes from rules text are not counted.')] : []),
      ...(action ? [action] : []),
    ]);
    setChildren(this.element, [this.art, this.split, this.info]);
  }
}

function sameState(a: CardView, b: CardView): boolean {
  return a.tapped === b.tapped && a.faceDown === b.faceDown && JSON.stringify(a.counters) === JSON.stringify(b.counters) && a.ref?.name === b.ref?.name;
}
