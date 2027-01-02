// Card elements on the table: built once per card and place, updated in place on each render (so
// images never reload), with click-to-tap, drag and drop, and the right-click menu.
import type { CardView, Zone } from '@proxytable/shared';
import { bigNumber } from './bigNumber.js';
import { cardArt, cardBack } from './cardFace.js';
import { dress, playEntrance } from '../cosmetics/worn.js';
import { cardSize } from './cardSize.js';
import { TABLE_WIDTH, type PictureSize } from '../data/shrinkImage.js';
import { motionLevel } from './motion.js';
import { showKeywords } from './fx/card.js';
import { setBadges, type Badge } from './badges.js';
import { h } from './dom.js';
import { escapeLayer } from './escape.js';
import { clearSelection, isSelected, pruneSelection, selection, selectionMenu, selectionSize, toggleSelection } from './selection.js';
import { counterRow, openMenu, type MenuEntry } from './menus.js';
import { faceOf } from './rules/adapter.js';
import { rulesLabels, rulesCardMenu, rulesClasses, rulesClick, rulesTitle } from './rules/cardRules.js';
import type { Slot, Ui } from './uiTypes.js';
import { reportEntry } from './rules/reportDialog.js';
import { doubleClickTarget, flipRef, flipTarget, lookup, refKey, relatedTokenNames, tokenRefFor, transformChoice } from './viewModel.js';

const DRAG_TYPE = 'application/x-proxytable-card';

interface CardMeta {
  card: CardView;
  zone: Zone;
  mine: boolean;
  slot: Slot;
}

interface Entry {
  el: HTMLElement;
  artKey: string;
  art: HTMLElement;
  badges: HTMLElement;
  /** Turns a two-sided card in hand over; on the card only while it has another side. */
  flip?: HTMLElement;
}

const ZONE_LABEL: Readonly<Record<Zone, string>> = {
  hand: 'Hand',
  battlefield: 'Battlefield',
  graveyard: 'Graveyard',
  exile: 'Exile',
  command: 'Command zone',
  library: 'Library',
};

/** How long the pointer must rest on a card before the side panel shows it. */
const HOVER_MS = 120;
/** How long a new card carries the class its arrival is animated with. */
const ENTER_MS = 320;
/** How long the fading copy of a card that left the battlefield or the hand stays. */
const LEAVE_MS = 300;

/** Where a card was drawn before a render, for its leaving copy. */
interface Place {
  left: number;
  top: number;
  width: number;
  height: number;
  /** Drawn on its side (a tapped whole card). */
  turned: boolean;
}

/** The card of yours waiting for a click on what to put it on (free table), and the line saying so. */
let attaching: { iid: string; note: HTMLElement } | null = null;
const attachLayer = escapeLayer(cancelAttach);

/** Forgets an "Attach to…" that was never finished. */
export function cancelAttach(): void {
  attaching?.note.remove();
  attaching = null;
  attachLayer.set(false);
}

function startAttach(iid: string, name: string): void {
  cancelAttach();
  const note = h('div.attach-note', { role: 'status' }, `Click the card to put ${name} on. Esc cancels.`);
  document.body?.append(note);
  attaching = { iid, note };
  attachLayer.set(true);
}

/** A counter badge short enough for a small card: "+2/+2" for two +1/+1 counters, "3 charge" otherwise. */
export function counterLabel(kind: string, n: number): string {
  const pt = /^([+-])1\/([+-])1$/.exec(kind);
  const many = bigNumber(n);
  return pt && n > 0 ? `${pt[1]}${many}/${pt[2]}${many}` : `${many} ${kind}`;
}

/**
 * Power and toughness of a card on the free table: what is printed, with its +N/+N counters added.
 * Null when the card prints none, or prints something that is not a number.
 */
export function countedPt(pt: string | undefined, counters: Readonly<Record<string, number>>): string | null {
  const printed = /^(-?\d+)\/(-?\d+)$/.exec(pt ?? '');
  if (!printed) return null;
  let power = Number(printed[1]);
  let toughness = Number(printed[2]);
  for (const [kind, n] of Object.entries(counters)) {
    const change = /^([+-]\d+)\/([+-]\d+)$/.exec(kind);
    if (!change) continue;
    power += Number(change[1]) * n;
    toughness += Number(change[2]) * n;
  }
  return `${power}/${toughness}`;
}

/** What each card element shows, for add-ons that work from the element under the pointer. */
const meta = new WeakMap<HTMLElement, CardMeta>();

/** The card an element drawn by the table stands for, and the zone it is shown in. */
export function cardInfo(el: HTMLElement): { card: CardView; zone: Zone; mine: boolean } | undefined {
  return meta.get(el);
}

/** A battlefield pile, as its top card knows it. */
export interface PileInfo {
  /** Every member, the drawn one first. */
  cards: readonly CardView[];
  fanOut(): void;
}

const piles = new WeakMap<HTMLElement, PileInfo>();

/** Says which card an element drawn outside the table stands for (a name in the log), so that it can be enlarged. */
export function setCardInfo(el: HTMLElement, info: { card: CardView; zone: Zone; mine: boolean }): void {
  meta.set(el, info as CardMeta);
}

/** Marks a card element as the face of a pile of identical cards (null: it stands alone). */
export function setPile(el: HTMLElement, pile: PileInfo | null): void {
  if (pile && pile.cards.length > 1) piles.set(el, pile);
  else piles.delete(el);
}

/** The offer to stack a battlefield card with its identical copies (null: there are none to add). */
export interface StackInfo {
  count: number;
  stack(): void;
}

const stacks = new WeakMap<HTMLElement, StackInfo>();

export function setStack(el: HTMLElement, info: StackInfo | null): void {
  if (info) stacks.set(el, info);
  else stacks.delete(el);
}

/** A menu with "stack the copies" right under the card's name. */
const withStack = (menu: MenuEntry[], info: StackInfo | undefined): MenuEntry[] =>
  info ? [menu[0]!, { label: `Stack all ${info.count} identical copies`, action: () => info.stack() }, ...menu.slice(1)] : menu;

/** The pile a card element is the face of, if it is one (a rules game acts on all of it with Shift, and points arrows at it). */
export function pileOf(el: HTMLElement): PileInfo | undefined {
  return piles.get(el);
}

/** Menu entries for the pile a card is the face of: all of it at once, or fanned out. */
export function pileMenu(ui: Ui, pile: PileInfo): MenuEntry[] {
  const first = pile.cards[0];
  if (!first) return [];
  const n = pile.cards.length;
  return [
    { header: `Pile of ${n}` },
    {
      label: first.tapped ? `Untap all ${n}` : `Tap all ${n}`,
      hint: 'The same as clicking each card',
      action: () => {
        for (const card of pile.cards) ui.send({ t: 'tap', iid: card.iid, tapped: !first.tapped });
      },
    },
    { label: 'Split into single cards', action: () => pile.fanOut() },
    { separator: true },
  ];
}

/** The menu of a card in a rules game, with splitting the pile it is the face of right under the card's name. */
const withSplit = (menu: MenuEntry[], pile: PileInfo | undefined): MenuEntry[] =>
  pile ? [menu[0]!, { label: `Split this pile of ${pile.cards.length} into single cards`, action: () => pile.fanOut() }, ...menu.slice(1)] : menu;

/** Where cards can be picked with Ctrl+Click. */
const PICKABLE: ReadonlySet<Zone> = new Set<Zone>(['battlefield', 'hand', 'graveyard', 'exile', 'command']);

/** Cards in the hand are drawn this much wider than the card size (styles.css, .hand-cards). */
const WIDEST = 1.12;

/** Large cards on a screen of many pixels need the full picture to stay sharp. */
export const pictureFor = (cardWidth: number, pixelRatio: number): PictureSize => (cardWidth * WIDEST * pixelRatio > TABLE_WIDTH ? 'full' : 'table');

export class CardElements {
  // Without the delay, moving the pointer to the panel (to press Flip) would switch cards on the way.
  private hover: ReturnType<typeof setTimeout> | undefined;
  private entries = new Map<string, Entry>();
  private used = new Set<string>();
  private readonly meta = meta;
  /** False until the first render is done: the cards a table opens with do not animate in. */
  private drawn = false;
  /** Cards in hand the player has turned over to read the other side. Only this screen knows. */
  private turnedOver = new Set<string>();
  /** Where the battlefield and hand cards were before this render (Animations: Full only). */
  private places = new Map<string, Place>();

  /** The copy of a picture that is enough for a card at the size cards are drawn now. */
  private picture: PictureSize = 'table';

  constructor(private readonly ui: () => Ui) {}

  /** Whether cards are now drawn at a size that needs the other copy of their pictures. */
  pictureOutdated(): boolean {
    return this.picture !== pictureFor(cardSize(), globalThis.devicePixelRatio || 1);
  }

  beginRender(): void {
    pruneSelection(this.ui());
    this.used = new Set();
    this.picture = pictureFor(cardSize(), globalThis.devicePixelRatio || 1);
    this.places = this.drawn && motionLevel() === 'full' ? this.measure() : new Map();
  }

  /** Drops elements for cards that were not shown this render; those that left play fade out where they were. */
  endRender(): void {
    for (const [key, entry] of this.entries) {
      if (this.used.has(key)) continue;
      const place = this.places.get(key);
      if (place) leaveCopy(entry.el, place);
      this.entries.delete(key);
    }
    this.places = new Map();
    this.drawn = true;
  }

  /** The places of the cards on the battlefields and in the hand. */
  private measure(): Map<string, Place> {
    const out = new Map<string, Place>();
    for (const [key, { el }] of this.entries) {
      const m = this.meta.get(el);
      if (!m || (m.zone !== 'battlefield' && m.zone !== 'hand') || !el.isConnected || typeof el.getBoundingClientRect !== 'function') continue;
      const r = el.getBoundingClientRect();
      if (!(r.width > 0 && r.height > 0)) continue;
      const turned = el.classList.contains('tapped') && el.closest?.('.bf')?.getAttribute('data-face') !== 'compact';
      out.set(key, { left: r.left, top: r.top, width: r.width, height: r.height, turned });
    }
    return out;
  }

  get(slot: Slot, card: CardView, zone: Zone, opts: { small?: boolean } = {}): HTMLElement {
    const ui = this.ui();
    const key = `${slot}:${card.iid}`;
    this.used.add(key);
    const mine = card.owner === ui.view.seat;
    const hidden = card.ref === null || card.faceDown;
    // A two-sided card in your own hand can be turned over; everything else shows the side it is on.
    const data = card.ref === null ? undefined : lookup(ui.index, card);
    const other = zone === 'hand' && mine && !card.faceDown && data ? flipTarget(data, ui.index.byName as Parameters<typeof flipTarget>[1]) : null;
    const turned = other !== null && this.turnedOver.has(card.iid);
    const shown: CardView = turned ? { ...card, ref: flipRef(card.ref!, ui.index.byName.get(other!), other!) } : card;
    const drawn = hidden ? undefined : faceOf(ui, shown);
    // Two tokens of one name may be of different colors.
    const artKey = hidden ? `back:${card.ref ? refKey(card.ref) : ''}` : `face:${refKey(shown.ref!)}${card.token ? ':' + (drawn?.colors.join('') ?? '') : ''}:${this.picture}`;

    let entry = this.entries.get(key);
    let arrived = false;
    if (!entry || entry.artKey !== artKey) {
      const art = hidden ? cardBack() : cardArt(shown.ref!, drawn, ui.images, undefined, this.picture);
      if (entry) {
        entry.art.replaceWith(art);
        entry.art = art;
        entry.artKey = artKey;
      } else {
        const badges = h('div.badges');
        const el = h('div.card', null, art, badges);
        arrived = this.drawn && zone === 'battlefield';
        if (this.drawn && (zone === 'battlefield' || zone === 'hand')) {
          el.classList.add('pt-enter');
          setTimeout(() => el.classList.remove('pt-enter'), ENTER_MS);
        }
        this.wire(el);
        entry = { el, artKey, art, badges };
        this.entries.set(key, entry);
      }
    }

    const { el } = entry;
    this.meta.set(el, { card: shown, zone, mine, slot });
    el.dataset.iid = card.iid;
    el.dataset.owner = String(card.owner);
    el.draggable = mine && !ui.spectating;
    el.classList.toggle('small', opts.small === true);
    el.classList.toggle('tapped', card.tapped);
    el.classList.toggle('facedown', card.faceDown);
    el.classList.toggle('token', card.token);
    el.classList.toggle('mine', mine);
    el.classList.toggle('multi', isSelected(card.iid));
    const info = mine ? ui.casts.get(card.iid) : undefined;
    el.classList.toggle('v-castable', info?.verdict.status === 'castable');
    el.classList.toggle('v-check', info?.verdict.status === 'check');
    el.classList.toggle('v-short', info?.verdict.status === 'short-colors' || info?.verdict.status === 'short-mana');
    const name = shown.ref?.name ?? 'Face-down card';
    el.title = info ? `${name}: ${info.reason}` : card.faceDown && card.ref ? `${name} (face-down)` : name;

    const badges: Badge[] = [];
    if (info && info.verdict.status !== 'castable' && zone !== 'battlefield') {
      // The face already carries the "missing in your database" tag.
      badges.push({ cls: 'why', text: info.reason.replace(/: missing in your database$/, '') });
    } else if (info?.verdict.status === 'castable' && (info.verdict.lifeCost > 0 || info.verdict.maxX !== undefined)) {
      badges.push({ cls: 'why ok', text: info.reason.replace(/^castable,? ?/, '') });
    }
    for (const [kind, n] of Object.entries(card.counters)) {
      if (n === 0) continue;
      badges.push(kind === 'tax' ? { cls: 'tax', title: 'Commander tax', text: `tax ${n}` } : { cls: 'counter', title: `${kind} counters: ${n}`, text: counterLabel(kind, n), exact: true });
    }
    if (card.token) badges.push({ cls: 'tok', text: 'token' });
    if (!ui.rules && zone === 'battlefield' && card.attacking !== undefined) {
      const whom = ui.view.players.find((p) => p.seat === card.attacking)?.name ?? 'a player';
      badges.push({ cls: 'r-attack', title: `Attacking ${whom}`, text: `⚔ ${whom}` });
    }
    // The server names a face-down card only to who may look at it: its player, or one whom a card lets look (CR 708.5).
    if (card.faceDown && (mine || card.ref)) badges.push({ cls: 'fd', text: card.ref?.name ?? 'face-down' });
    if (ui.rules) {
      badges.push(...rulesLabels(ui.rules, card, zone));
      for (const [cls, on] of Object.entries(rulesClasses(ui.rules, card))) el.classList.toggle(cls, on);
      el.title = rulesTitle(ui.rules, card) ?? el.title;
    }
    if (!ui.rules && zone === 'battlefield' && !card.faceDown) {
      const pt = countedPt(data?.pt, card.counters);
      if (pt !== null) badges.push({ cls: pt === data?.pt ? 'r-pt' : 'r-pt changed', title: 'Power/toughness', text: pt });
    }
    setBadges(entry.badges, badges);
    this.flipControl(entry, slot, card, zone, opts, other === null ? null : turned ? data!.name : other);
    // What it is on, for the chain (chains.ts).
    const on = zone !== 'battlefield' ? undefined : ui.rules ? ui.rules.object(card.iid)?.rules?.attachedTo : card.attachedTo !== undefined ? { obj: card.attachedTo } : undefined;
    if (on && 'obj' in on) el.dataset.on = on.obj;
    else delete el.dataset.on;
    if (on && 'player' in on) el.dataset.onSeat = String(on.player);
    else delete el.dataset.onSeat;
    dress(el, card.look);
    if (arrived) playEntrance(el, card.look?.play);
    showKeywords(ui, el, card, zone, arrived);
    return el;
  }

  /** The button that turns a two-sided card in hand over; `to` names the side it would show. */
  private flipControl(entry: Entry, slot: Slot, card: CardView, zone: Zone, opts: { small?: boolean }, to: string | null): void {
    if (to === null) {
      entry.flip?.remove();
      delete entry.flip;
      return;
    }
    if (!entry.flip) {
      entry.flip = h('button.card-flip', {
        type: 'button',
        ariaLabel: 'Flip the card over',
        onclick: (e: MouseEvent) => {
          e.stopPropagation();
          if (!this.turnedOver.delete(card.iid)) this.turnedOver.add(card.iid);
          this.get(slot, card, zone, opts);
          const m = this.meta.get(entry.el);
          if (m) this.ui().showDetails(m.card, m.zone);
        },
        // Two quick presses are two flips, never the card's own double-click.
        ondblclick: (e: MouseEvent) => e.stopPropagation(),
      }, '⟲');
      entry.el.append(entry.flip);
    }
    entry.flip.title = `Flip to ${to}`;
  }

  private wire(el: HTMLElement): void {
    el.addEventListener('mouseenter', () => {
      clearTimeout(this.hover);
      this.hover = setTimeout(() => {
        const m = this.meta.get(el);
        if (m) this.ui().showDetails(m.card, m.zone);
      }, HOVER_MS);
    });
    el.addEventListener('mouseleave', () => clearTimeout(this.hover));
    el.addEventListener('click', (e) => {
      const m = this.meta.get(el);
      const ui = this.ui();
      if (attaching && !ui.rules && m?.zone === 'battlefield') {
        e.stopPropagation();
        if (m.card.iid !== attaching.iid) ui.send({ t: 'attach', iid: attaching.iid, to: m.card.iid });
        cancelAttach();
        return;
      }
      if (m && (e.ctrlKey || e.metaKey) && !ui.spectating && (ui.rules || m.mine) && PICKABLE.has(m.zone)) {
        // Picked for the menu of several cards; a pile is picked whole.
        e.stopPropagation();
        toggleSelection(ui, (m.zone === 'battlefield' ? piles.get(el)?.cards : undefined) ?? [m.card]);
        return;
      }
      // The Card tab shows the card last pointed at or clicked.
      if (m) ui.showDetails(m.card, m.zone);
      if (ui.spectating) return;
      if (m && ui.rules) {
        // A rules game: the card's action, or a pick for the question being answered.
        if (rulesClick(ui, m.card, e, el)) e.stopPropagation();
        return;
      }
      if (!m?.mine || m.zone !== 'battlefield') return;
      e.stopPropagation();
      this.ui().send({ t: 'tap', iid: m.card.iid, tapped: !m.card.tapped });
    });
    el.addEventListener('dblclick', (e) => {
      if (this.ui().spectating || e.ctrlKey || e.metaKey) return;
      if (this.ui().rules) {
        // A rules game: double-click plays a card from hand or the command zone, as a drag would.
        const m = this.meta.get(el);
        // Two clicks on a picture in a question are two picks.
        if (!m || !m.mine || m.slot === 'pick' || (m.zone !== 'hand' && m.zone !== 'command')) return;
        e.stopPropagation();
        this.ui().send({ t: 'move', iid: m.card.iid, to: 'battlefield' });
        return;
      }
      const m = this.meta.get(el);
      const to = m ? doubleClickTarget(m.slot, m.zone, m.mine) : null;
      if (!m || to === null) return;
      e.stopPropagation();
      this.ui().send({ t: 'move', iid: m.card.iid, to });
    });
    el.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      const m = this.meta.get(el);
      if (!m) return;
      const ui = this.ui();
      clearTimeout(this.hover);
      ui.showDetails(m.card, m.zone);
      // A watcher of a rules game has one thing to do with a card: report it.
      if (ui.spectating) return watcherMenu(ui, m.card, e);
      if (isSelected(m.card.iid) && selectionSize() > 1 && selection(ui).length > 1) return openMenu(e.clientX, e.clientY, selectionMenu(ui));
      clearSelection();
      const inPile = m.zone === 'battlefield' ? piles.get(el) : undefined;
      const toStack = m.zone === 'battlefield' ? stacks.get(el) : undefined;
      // In a rules game every card has a menu: its actions and the fixes, whoever owns it.
      if (ui.rules) openMenu(e.clientX, e.clientY, withStack(withSplit(rulesCardMenu(ui, m.card, m.zone), inPile), toStack));
      else if (!m.mine) {
        if (m.zone === 'battlefield') openMenu(e.clientX, e.clientY, [{ header: m.card.ref?.name ?? 'Face-down card' }, pingEntry(ui, m.card.iid)]);
      } else {
        const pile = inPile;
        // Every card menu starts with the card's name; a pile's own section follows it.
        const own = cardMenu(ui, m.card, m.zone);
        openMenu(e.clientX, e.clientY, withStack(pile ? [own[0]!, ...pileMenu(ui, pile), { header: 'This card' }, ...own.slice(1)] : own, toStack));
      }
    });
    this.longPress(el);
    el.addEventListener('dragstart', (e) => {
      const m = this.meta.get(el);
      if (!m?.mine || !e.dataTransfer) return;
      e.dataTransfer.setData(DRAG_TYPE, JSON.stringify({ iid: m.card.iid, from: m.zone }));
      e.dataTransfer.effectAllowed = 'move';
      el.classList.add('dragging');
    });
    el.addEventListener('dragend', () => el.classList.remove('dragging'));
    el.addEventListener('mousedown', (e) => this.shiftDrag(el, e));
  }

  /**
   * Chromium never starts a native drag when Shift is already down at the mouse press (it extends
   * the text selection instead), and Shift is how a card is put on the bottom of the library. So a
   * press with Shift held is followed by hand: a copy of the card trails the pointer and the card
   * is dropped on whatever drop target the pointer is released over, as a native drag would be.
   */
  private shiftDrag(el: HTMLElement, down: MouseEvent): void {
    const m = this.meta.get(el);
    // Not one that may not be dragged at all: a picture in a question (rules/pickCards.ts).
    if (!down.shiftKey || down.button !== 0 || !m?.mine || m.slot === 'pick' || this.ui().spectating) return;
    down.preventDefault();
    let ghost: HTMLElement | null = null;
    let over: HTMLElement | null = null;
    const move = (e: MouseEvent): void => {
      if (!ghost) {
        if (Math.hypot(e.clientX - down.clientX, e.clientY - down.clientY) < DRAG_THRESHOLD) return;
        const rect = el.getBoundingClientRect();
        const ui = this.ui();
        ghost = h('div.card.drag-ghost', { style: { width: `${rect.width || 96}px`, height: `${rect.height || 134}px` } }, this.face(ui, m.card));
        document.body.append(ghost);
        el.classList.add('dragging');
      }
      ghost.style.left = `${e.clientX - 20}px`;
      ghost.style.top = `${e.clientY - 20}px`;
      const target = dropTargetOf(e.target);
      if (target !== over) {
        over?.classList.remove('drop-over');
        target?.classList.add('drop-over');
        over = target;
      }
    };
    const up = (e: MouseEvent): void => {
      document.removeEventListener('mousemove', move);
      document.removeEventListener('mouseup', up, true);
      if (!ghost) return;
      ghost.remove();
      over?.classList.remove('drop-over');
      el.classList.remove('dragging');
      const target = dropTargetOf(e.target);
      if (target?.dataset.drop) dropCard(this.ui(), target.dataset.drop as Zone, m.card.iid, m.zone, e.shiftKey);
      // The release is not also a click on the card (that would tap it).
      const swallow = (c: Event): void => c.stopPropagation();
      document.addEventListener('click', swallow, true);
      setTimeout(() => document.removeEventListener('click', swallow, true), 0);
    };
    document.addEventListener('mousemove', move);
    document.addEventListener('mouseup', up, true);
  }

  /** A long touch on a card in a rules game opens its menu, as a right-click does. */
  private longPress(el: HTMLElement): void {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const cancel = (): void => clearTimeout(timer);
    el.addEventListener('pointerdown', (e) => {
      const ui = this.ui();
      if (!ui.rules || e.pointerType !== 'touch') return;
      cancel();
      timer = setTimeout(() => {
        const m = this.meta.get(el);
        if (!m) return;
        if (this.ui().spectating) watcherMenu(this.ui(), m.card, e);
        else {
          const here = m.zone === 'battlefield';
          openMenu(e.clientX, e.clientY, withStack(withSplit(rulesCardMenu(this.ui(), m.card, m.zone), here ? piles.get(el) : undefined), here ? stacks.get(el) : undefined));
        }
      }, LONG_PRESS_MS);
    });
    el.addEventListener('pointerup', cancel);
    el.addEventListener('pointercancel', cancel);
    el.addEventListener('pointermove', cancel);
  }

  private face(ui: Ui, card: CardView): HTMLElement {
    return card.ref === null || card.faceDown ? cardBack() : cardArt(card.ref, faceOf(ui, card), ui.images, undefined, this.picture);
  }
}

/** A copy of a card that left, fading out where the card was. It takes no clicks. */
function leaveCopy(el: HTMLElement, place: Place): void {
  if (typeof el.cloneNode !== 'function' || typeof document === 'undefined') return;
  const copy = el.cloneNode(true) as HTMLElement;
  // A copied canvas is blank.
  for (const c of copy.querySelectorAll?.('.worn-canvas') ?? []) c.remove();
  // The card's own size, lying on its side again if it was.
  const width = place.turned ? place.height : place.width;
  const height = place.turned ? place.width : place.height;
  copy.classList.remove('tapped', 'pt-enter', 'dragging', 'v-castable', 'v-check');
  copy.classList.add('pt-leave');
  copy.removeAttribute('title');
  copy.setAttribute('aria-hidden', 'true');
  Object.assign(copy.style, {
    left: `${place.left + place.width / 2 - width / 2}px`,
    top: `${place.top + place.height / 2 - height / 2}px`,
    width: `${width}px`,
    height: `${height}px`,
    transform: place.turned ? 'rotate(90deg)' : 'none',
  });
  copy.style.setProperty('--card-w', `${width}px`);
  document.body.append(copy);
  setTimeout(() => copy.remove(), LEAVE_MS);
}

const DRAG_THRESHOLD = 5;
const LONG_PRESS_MS = 550;

/** The drop target (see `dropZone`) at or above this element. */
function dropTargetOf(target: EventTarget | null): HTMLElement | null {
  for (let node = target as Node | null; node; node = node.parentNode) if ((node as HTMLElement).dataset?.drop) return node as HTMLElement;
  return null;
}

/**
 * Makes a persistent element a drop target for the viewer's own cards. Dropping on the library
 * puts the card on top; with Shift held, or while mulligan cards are owed, on the bottom.
 */
export function dropZone(el: HTMLElement, zone: Zone, ui: () => Ui): void {
  el.dataset.drop = zone;
  el.addEventListener('dragover', (e) => {
    if (!e.dataTransfer?.types.includes(DRAG_TYPE)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    el.classList.add('drop-over');
  });
  el.addEventListener('dragleave', (e) => {
    if (!el.contains(e.relatedTarget as Node | null)) el.classList.remove('drop-over');
  });
  el.addEventListener('drop', (e) => {
    el.classList.remove('drop-over');
    const raw = e.dataTransfer?.getData(DRAG_TYPE);
    if (!raw) return;
    e.preventDefault();
    let data: { iid?: unknown; from?: unknown };
    try {
      data = JSON.parse(raw) as typeof data;
    } catch {
      return;
    }
    if (typeof data.iid !== 'string') return;
    dropCard(ui(), zone, data.iid, data.from, e.shiftKey);
  });
}

/** What dropping the viewer's card `iid` (from `from`) on `zone` does. */
function dropCard(current: Ui, zone: Zone, iid: string, from: unknown, shift: boolean): void {
  if (from === zone && zone !== 'library') return;
  if (zone === 'library') {
    const owed = current.view.players.find((p) => p.seat === current.view.seat)?.owedBottom ?? 0;
    const bottom = shift || (owed > 0 && from === 'hand');
    current.send({ t: 'move', iid, to: 'library', index: bottom ? -1 : 0 });
  } else current.send({ t: 'move', iid, to: zone });
}

/** The right-click menu for one of the viewer's own cards. */
/** Points the card out to the whole table. */
export function pingEntry(ui: Ui, iid: string): MenuEntry {
  return { label: 'Ping this card', action: () => void ui.send({ t: 'pingCard', iid }) };
}

export function cardMenu(ui: Ui, card: CardView, zone: Zone): MenuEntry[] {
  const data = lookup(ui.index, card);
  const iid = card.iid;
  const move = (to: Zone, extra: { index?: number; faceDown?: boolean } = {}): void => ui.send({ t: 'move', iid, to, ...extra });
  const entries: MenuEntry[] = [{ header: `${card.ref?.name ?? 'Face-down card'} · ${ZONE_LABEL[zone]}` }];

  if (zone === 'battlefield') {
    entries.push(pingEntry(ui, iid));
    entries.push({ label: card.tapped ? 'Untap' : 'Tap', action: () => ui.send({ t: 'tap', iid, tapped: !card.tapped }) });
    entries.push({ label: 'Attach to…', action: () => startAttach(iid, card.ref?.name ?? 'the face-down card') });
    if (card.attachedTo !== undefined) entries.push({ label: 'Take it off', action: () => ui.send({ t: 'attach', iid, to: null }) });
    // Each creature says whom it attacks, so two can go at two different players.
    if (ui.view.turn?.activeSeat === ui.view.seat) {
      for (const p of ui.view.players) {
        if (p.seat !== ui.view.seat && p.seat !== card.attacking) entries.push({ label: `Attack ${p.name} with this`, action: () => ui.send({ t: 'attack', seat: p.seat, iid }) });
      }
    }
    if (card.attacking !== undefined) entries.push({ label: 'Stop attacking', action: () => ui.send({ t: 'attack', seat: null, iid }) });
  }
  if (zone === 'battlefield' || zone === 'exile') {
    entries.push({ label: card.faceDown ? 'Turn face up' : 'Turn face down', action: () => ui.send({ t: 'faceDown', iid, down: !card.faceDown }) });
  }
  if (zone === 'battlefield') {
    const flip = transformChoice(card, ui.index);
    if (flip) {
      const label = flip.ref === null ? 'Transform back' : 'Transform';
      entries.push({ label, hint: flip.ref?.name ?? '', action: () => ui.send({ t: 'transform', iid, ref: flip.ref }) });
    }
    if (card.ref !== null) {
      const name = data?.name ?? card.ref.name; // overrides are kept per card name
      entries.push({ label: 'Set what this taps for…', action: () => ui.editSource(name) });
      if (ui.overrides.get(name)) entries.push({ label: 'Clear what this taps for', action: () => ui.clearSource(name) });
    }
  }
  if (zone === 'hand' || zone === 'library') {
    entries.push({ label: 'Reveal to everyone', action: () => ui.send({ t: 'reveal', iids: [iid] }) });
  }

  entries.push({ separator: true }, { header: 'Move to' });
  const targets: [Zone, string][] = [
    ['hand', 'Hand'],
    ['battlefield', 'Battlefield'],
    ['graveyard', 'Graveyard'],
    ['exile', 'Exile'],
    ['command', 'Command zone'],
  ];
  for (const [to, label] of targets) if (to !== zone) entries.push({ label, action: () => move(to) });
  if (zone !== 'battlefield') entries.push({ label: 'Battlefield, face down', action: () => move('battlefield', { faceDown: true }) });
  if (zone !== 'exile') entries.push({ label: 'Exile, face down', action: () => move('exile', { faceDown: true }) });
  entries.push({ label: 'Top of library', action: () => move('library', { index: 0 }) });
  entries.push({ label: 'Bottom of library', action: () => move('library', { index: -1 }) });

  if (zone === 'battlefield' || zone === 'command') {
    entries.push({ separator: true }, { header: zone === 'command' ? 'Commander tax' : 'Counters' });
    const change = (kind: string) => (delta: number) => ui.send({ t: 'counter', iid, kind, delta });
    if (zone === 'command') entries.push({ element: counterRow('tax', card.counters.tax ?? 0, change('tax'), 2) });
    else {
      const kinds = new Set(['+1/+1', ...Object.keys(card.counters).filter((k) => k !== 'tax')]);
      for (const kind of kinds) entries.push({ element: counterRow(kind, card.counters[kind] ?? 0, change(kind)) });
      entries.push({ element: customCounter((kind) => change(kind)(1)) });
    }
  }

  if (card.token && zone === 'battlefield' && card.ref) entries.push({ separator: true }, { label: 'Duplicate token', action: () => ui.send({ t: 'token', ref: card.ref! }) });
  const tokens = data ? relatedTokenNames(data) : [];
  if (tokens.length > 0) {
    entries.push({ separator: true }, { header: 'Create token' });
    for (const name of tokens) {
      const tokenCard = ui.index.byName.get(name);
      entries.push({ label: name, action: () => ui.send({ t: 'token', ref: tokenCard ? tokenRefFor(tokenCard) : { name, set: '', num: '' } }) });
    }
  }
  return entries;
}

/** "Add counter: [name] [Add]" for any counter kind (charge, loyalty, -1/-1 ...). */
function customCounter(add: (kind: string) => void): HTMLElement {
  const input = h('input.menu-text', { type: 'text', placeholder: 'other counter', maxLength: 32, list: 'counter-kinds' });
  const go = (): void => {
    const kind = input.value.trim();
    if (/^[A-Za-z0-9+-][A-Za-z0-9:+/_ .-]{0,31}$/.test(kind)) {
      add(kind);
      input.value = '';
    }
  };
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') go();
  });
  return h('div.menu-field', null, input, h('button.mini', { type: 'button', onclick: go }, 'Add'));
}

/** What someone watching gets on a card: "Report this card", in a rules game, if they can tell what it is. */
function watcherMenu(ui: Ui, card: CardView, at: { clientX: number; clientY: number }): void {
  const report = reportEntry(ui, card.iid, card);
  const name = ui.rules?.object(card.iid)?.def?.name;
  if (report.length > 0) openMenu(at.clientX, at.clientY, [{ header: name ?? 'Card' }, ...report]);
}
