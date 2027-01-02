// Small pieces the editor's panels share: what a panel is handed, card pictures that load when they
// come into view, colour pips, menus and popovers, and what a drag carries.
import type { Card, CardRef, ManaLetter } from '@proxytable/shared';
import { cardArt, type ImageCache } from '../cardFace.js';
import { h } from '../dom.js';
import type { RulesReader } from './rulesRead.js';
import type { EditorState } from './state.js';

export interface EditorCtx {
  state: EditorState;
  images: ImageCache;
  reader: RulesReader;
  /** Where menus, popovers and dialogs are put: the editor's root. */
  layer: HTMLElement;
  /** A short message at the bottom of the editor. */
  toast: (text: string) => void;
  /** Goes to the analytics, also when their tab is hidden. */
  showAnalytics?: () => void;
}

// ---- pictures -----------------------------------------------------------------------------------

let watcher: IntersectionObserver | null = null;
const waiting = new WeakMap<Element, () => void>();

function whenSeen(el: HTMLElement, fill: () => void): void {
  if (typeof IntersectionObserver !== 'function') return fill();
  watcher ??= new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        watcher?.unobserve(entry.target);
        const run = waiting.get(entry.target);
        waiting.delete(entry.target);
        run?.();
      }
    },
    { rootMargin: '200px' },
  );
  waiting.set(el, fill);
  watcher.observe(el);
}

/** A card-shaped box with the card's picture, or its drawn face when there is none. The picture is asked for when the box comes near the view. */
export function cardBox(ctx: Pick<EditorCtx, 'images'>, ref: CardRef, card: Card | undefined, className = ''): HTMLElement {
  const box = h('div.de-card', { title: ref.name });
  if (className !== '') box.className += ' ' + className;
  whenSeen(box, () => box.append(cardArt(ref, card, ctx.images, ref.name)));
  return box;
}

/** The names of the six kinds of mana, for every view. */
export const MANA_NAME: Record<ManaLetter, string> = { W: 'White', U: 'Blue', B: 'Black', R: 'Red', G: 'Green', C: 'Colorless' };
const nameOf = (letter: string): string | undefined => (MANA_NAME as Record<string, string>)[letter];

/** Colour pips for "WU"; an empty string is colourless. */
export function colorPips(colors: string): HTMLElement {
  const letters = colors === '' ? ['C'] : [...colors];
  const label = letters.map((c) => nameOf(c)?.toLowerCase() ?? c).join(', ');
  return h('span.mana-cost.de-colors', { title: label, 'aria-label': label, role: 'img' }, ...letters.map((c) => h('span.pip', { dataset: { c } }, c)));
}

// ---- menus and popovers -----------------------------------------------------------------------

export interface MenuItem {
  label: string;
  run?: () => void;
  disabled?: boolean;
  /** A line above this item. */
  separator?: boolean;
  /** Shown dim at the right: the keyboard shortcut. */
  hint?: string;
  checked?: boolean;
}

interface Open {
  element: HTMLElement;
  close: () => void;
}
let open: Open | null = null;

export function closePopover(): void {
  open?.close();
}

/** Shows content in a floating box below an anchor (or at a point). One at a time; closes on Escape or a press outside. */
export function popover(ctx: Pick<EditorCtx, 'layer'>, anchor: HTMLElement | { x: number; y: number }, content: HTMLElement, options: { className?: string; onClose?: () => void } = {}): () => void {
  closePopover();
  const box = h('div.de-popover', { role: 'dialog' }, content);
  if (options.className) box.className += ' ' + options.className;
  const place = (): void => {
    const layer = ctx.layer.getBoundingClientRect() as Partial<DOMRect>;
    const rect = anchor instanceof Node ? (anchor.getBoundingClientRect() as Partial<DOMRect>) : { left: anchor.x, bottom: anchor.y, top: anchor.y };
    const x = (rect.left ?? 0) - (layer.left ?? 0);
    const y = (rect.bottom ?? 0) - (layer.top ?? 0) + 4;
    box.style.left = Math.max(4, x) + 'px';
    box.style.top = y + 'px';
    // Keep it inside the editor.
    const own = box.getBoundingClientRect() as Partial<DOMRect>;
    const width = layer.width ?? 0;
    const height = layer.height ?? 0;
    if (width > 0 && x + (own.width ?? 0) > width - 4) box.style.left = Math.max(4, width - (own.width ?? 0) - 4) + 'px';
    if (height > 0 && y + (own.height ?? 0) > height - 4) box.style.top = Math.max(4, Math.min(y, height - (own.height ?? 0) - 4)) + 'px';
  };
  const onDown = (event: Event): void => {
    const target = event.target as Node | null;
    if (target && (box.contains(target) || (anchor instanceof Node && anchor.contains(target)))) return;
    close();
  };
  const onKey = (event: Event): void => {
    if ((event as KeyboardEvent).key === 'Escape') {
      event.stopPropagation();
      close();
      if (anchor instanceof Node) (anchor as HTMLElement).focus();
    }
  };
  const close = (): void => {
    if (open?.element !== box) return;
    open = null;
    box.remove();
    document.removeEventListener('pointerdown', onDown, true);
    options.onClose?.();
  };
  box.addEventListener('keydown', onKey);
  document.addEventListener('pointerdown', onDown, true);
  ctx.layer.append(box);
  open = { element: box, close };
  place();
  return close;
}

/** A menu of actions below an anchor or at the pointer. Arrow keys move, Enter runs. */
export function menu(ctx: Pick<EditorCtx, 'layer'>, anchor: HTMLElement | { x: number; y: number }, items: readonly MenuItem[]): void {
  const buttons: HTMLButtonElement[] = [];
  const list = h('div.de-menu', { role: 'menu' });
  let close: () => void = () => {};
  for (const item of items) {
    if (item.separator) list.append(h('div.de-menu-sep', { role: 'separator' }));
    const button = h(
      'button.de-menu-item',
      {
        type: 'button',
        role: item.checked === undefined ? 'menuitem' : 'menuitemcheckbox',
        disabled: item.disabled === true,
        onclick: () => {
          close();
          item.run?.();
        },
      },
      h('span.de-menu-check', { 'aria-hidden': 'true' }, item.checked ? '✓' : ''),
      h('span.de-menu-label', null, item.label),
      item.hint ? h('span.de-menu-hint', null, item.hint) : null,
    );
    if (item.checked !== undefined) button.setAttribute('aria-checked', String(item.checked));
    buttons.push(button);
    list.append(button);
  }
  list.addEventListener('keydown', (event: Event) => {
    const key = (event as KeyboardEvent).key;
    const usable = buttons.filter((b) => !b.disabled);
    const at = usable.indexOf(event.target as HTMLButtonElement);
    if (key === 'ArrowDown' || key === 'ArrowUp') {
      event.preventDefault();
      usable[(at + (key === 'ArrowDown' ? 1 : usable.length - 1)) % usable.length]?.focus();
    }
  });
  close = popover(ctx, anchor, list, { className: 'de-menu-pop' });
  buttons.find((b) => !b.disabled)?.focus();
}

// ---- dragging ---------------------------------------------------------------------------------

export type DragPayload = { kind: 'card'; ref: CardRef } | { kind: 'row'; key: string };
let dragged: DragPayload | null = null;

/** Marks an element as something to drag: a card of the database, or a row of the deck. */
export function draggable(el: HTMLElement, payload: () => DragPayload): void {
  el.draggable = true;
  el.addEventListener('dragstart', (event: Event) => {
    dragged = payload();
    const transfer = (event as DragEvent).dataTransfer;
    if (transfer) {
      transfer.effectAllowed = 'copyMove';
      transfer.setData('text/plain', dragged.kind === 'card' ? dragged.ref.name : '');
    }
  });
  el.addEventListener('dragend', () => {
    dragged = null;
  });
}

/** Makes an element take drops of cards and deck rows. */
export function dropTarget(el: HTMLElement, onDrop: (payload: DragPayload) => void, accepts: (payload: DragPayload) => boolean = () => true): void {
  el.addEventListener('dragover', (event: Event) => {
    if (!dragged || !accepts(dragged)) return;
    event.preventDefault();
    el.classList.add('de-drop');
  });
  el.addEventListener('dragleave', () => el.classList.remove('de-drop'));
  el.addEventListener('drop', (event: Event) => {
    el.classList.remove('de-drop');
    const payload = dragged;
    dragged = null;
    if (!payload || !accepts(payload)) return;
    event.preventDefault();
    onDrop(payload);
  });
}

/** For the tests: what a drag is carrying. */
export const setDragged = (payload: DragPayload | null): void => {
  dragged = payload;
};

// ---- small controls ---------------------------------------------------------------------------

export function select<T extends string>(label: string, options: readonly T[], value: T, onChange: (value: T) => void, words: (value: T) => string = (v) => v): HTMLSelectElement {
  const el = h('select.de-select', { 'aria-label': label, title: label }, ...options.map((o) => h('option', { value: o, selected: o === value }, words(o))));
  el.value = value;
  el.addEventListener('change', () => onChange(el.value as T));
  return el;
}

export function slider(label: string, min: number, max: number, value: number, onInput: (value: number) => void): HTMLElement {
  const input = h('input.de-slider', { type: 'range', min: String(min), max: String(max), value: String(value), 'aria-label': label, title: label });
  input.addEventListener('input', () => onInput(Number(input.value)));
  return h('label.de-slider-wrap', null, h('span', null, label), input);
}

/** What a view says of the cards it counted without knowing them (an import's unmatched names, a set not synced yet). */
export const unknownNote = (n: number): string => plural(n, 'card is', 'cards are') + ' not in your card database: counted as cards, with nothing else known about them.';

export const plural = (n: number, one: string, many = one + 's'): string => n + ' ' + (n === 1 ? one : many);
