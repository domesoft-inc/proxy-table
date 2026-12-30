// Spectator parity: the player's page describes the windows it has open (capture), and a watcher's
// page draws them again in the same places (MirrorLayer). The copy takes no clicks. The player's
// mouse over a window is said as "this window, this choice" (aimInWindow), so that it lands on the
// same button however the two screens differ, and the copy lights up as the original does.
import './mirror.css';
import { LIMITS, MIRROR_LIMITS, MIRROR_TAGS, type CardRef, type Aim, type CardView, type MirrorNode, type MirrorPanel } from '@proxytable/shared';
import { cardInfo, setCardInfo } from './cards.js';
import { h, setChildren } from './dom.js';
import type { Place } from './aim.js';

/** Everything that opens over or beside the table for a player. */
// The bottom-right buttons (.turn-dock) are no window, but a watcher has none of them to see the
// player's mouse on.
export const MIRRORED = '.rail-tabs, .rail-body, .turn-dock, .hover-preview, .menu, .pt-confirm, .look-panel, .pile-viewer, .token-picker, .fix-panel, .r-prompt, .attach-note, .r-refusal';

/** What in a window can be pointed at one by one. */
const CHOICES = 'button, label, li, input, select, p, .card, .log-line, .log-card';

/**
 * The parts of the side panel. A watcher's own lie lower (the spectator controls are above them),
 * so their copies are put over the watcher's, not where the player has them.
 */
const SIDE = ['rail-tabs', 'rail-body', 'turn-dock'] as const;
type Side = (typeof SIDE)[number];
const sideOf = (node: MirrorNode): Side | undefined => SIDE.find((c) => node.c?.split(' ').includes(c));

const scrolls = (el: Element): boolean => el.scrollHeight > el.clientHeight + 1 && globalThis.getComputedStyle?.(el).overflowY !== 'visible';

/**
 * Boxes for what a player says or notes in their own words: chat (where a whisper is typed too, as
 * "/whisper ..."), the whisper window and the note of a card report. What is typed in them is
 * never part of the copy, sent or not. Searches and the answers to the game's questions are.
 */
const OWN_WORDS = ['chat-input', 'wsp-text', 'r-bug-note'] as const;

/** Scrolled out of sight inside its window: the player cannot see it, so it is not described. */
function clipped(el: Element, window: Element | null): boolean {
  for (let at = el.parentElement; at && at !== window?.parentElement; at = at.parentElement) {
    if (!scrolls(at)) continue;
    const own = el.getBoundingClientRect();
    const box = at.getBoundingClientRect();
    if (own.bottom <= box.top || own.top >= box.bottom) return true;
  }
  return false;
}

/**
 * Whether the copy is without this element: it, or something it sits in, is scrolled out of its own
 * list. The same rule as describeElement, which keeps the whole of a tile that shows at all, so
 * that the copy is laid out like the original: its hidden buttons are numbered too.
 */
function leftOut(el: Element, panel: Element, seen: Measured = measured()): boolean {
  if (el === panel) return false;
  const known = seen.out.get(el);
  if (known !== undefined) return known;
  const parent = el.parentElement;
  let out = false;
  if (parent) {
    let box = seen.box.get(parent);
    if (box === undefined) {
      box = scrolls(parent) ? parent.getBoundingClientRect() : null;
      seen.box.set(parent, box);
    }
    if (box) {
      const own = el.getBoundingClientRect();
      out = own.bottom <= box.top || own.top >= box.bottom;
    }
    out ||= leftOut(parent, panel, seen);
  }
  seen.out.set(el, out);
  return out;
}

/**
 * What one pass over a window has measured: the box of each list that scrolls (null: it does not),
 * and what is known to be out of sight. A window's choices sit inside one another and in the same
 * few lists, so without this every line was measured again for each level and each thing in it.
 */
interface Measured {
  box: Map<Element, DOMRect | null>;
  out: Map<Element, boolean>;
}
const measured = (): Measured => ({ box: new Map(), out: new Map() });

/**
 * A window's choices, in order: the same list on the player's window and on its copy. `own`: on the
 * player's, where what is scrolled out of sight does not count, as the copy does not have it.
 */
export const choicesIn = (panel: Element, own = true): Element[] => {
  const seen = measured();
  return Array.from(panel.querySelectorAll(CHOICES)).filter((el) => !el.closest('[hidden]') && el.closest(MIRRORED) === panel && !el.parentElement?.closest('.card') && !(own && leftOut(el, panel, seen)));
};

/** The windows that are open, in the order they are described. */
function openPanels(doc: Pick<Document, 'querySelectorAll'>): { el: HTMLElement; box: DOMRect }[] {
  return Array.from(doc.querySelectorAll<HTMLElement>(MIRRORED))
    .filter((el) => !el.closest('[hidden]') && !el.closest('.mirror-layer'))
    .map((el) => ({ el, box: el.getBoundingClientRect() }))
    .filter(({ box }) => box.width > 0 && box.height > 0)
    .slice(0, MIRROR_LIMITS.panels);
}

/** The mouse over one of the open windows; null when it is over none. */
export function aimInWindow(doc: Pick<Document, 'querySelectorAll'>, target: Element | null, x: number, y: number): Aim | null {
  if (!target?.closest?.(MIRRORED)) return null;
  const panels = openPanels(doc);
  // The last that holds it: a pop-up comes after the block it sits in.
  const panel = panels.reduce((found, p, i) => (p.el.contains(target) ? i : found), -1);
  if (panel < 0) return null;
  const choices = choicesIn(panels[panel]!.el);
  // The innermost choice under the pointer.
  let index = -1;
  for (let at: Element | null = target; at && index < 0; at = at.parentElement) index = choices.indexOf(at);
  if (index >= LIMITS.maxDeckSize) index = -1;
  const box = (index < 0 ? panels[panel]!.el : choices[index]!).getBoundingClientRect();
  const within = (n: number): number => Math.round(Math.min(1, Math.max(0, n)) * 1000) / 1000;
  return { seat: 0, zone: 'panel', panel, ...(index < 0 ? {} : { index }), x: within((x - box.left) / box.width), y: within((y - box.top) / box.height) };
}

let hoverCopied = false;

/** Every :hover style of the page, repeated for `.mirror-hover`, which a copy wears where the player points. */
function copyHoverStyles(): void {
  if (hoverCopied || !document.styleSheets || !document.head) return;
  hoverCopied = true;
  const out: string[] = [];
  const walk = (rules: CSSRuleList): void => {
    for (const rule of Array.from(rules)) {
      const { selectorText, style, cssRules, media } = rule as CSSStyleRule & { cssRules?: CSSRuleList; media?: MediaList };
      if (selectorText?.includes(':hover')) {
        const selectors = selectorText.split(/,(?![^(]*\))/).filter((s) => s.includes(':hover') && !s.includes(':not(:hover'));
        if (selectors.length > 0) out.push(`${selectors.join(',').replace(/:hover/g, '.mirror-hover')} { ${style.cssText} }`);
      }
      if (cssRules?.length && (!media || window.matchMedia?.(media.mediaText).matches)) walk(cssRules);
    }
  };
  for (const sheet of Array.from(document.styleSheets)) {
    try {
      walk(sheet.cssRules);
    } catch {
      // A sheet from elsewhere may not be read.
    }
  }
  const sheet = document.createElement('style');
  sheet.textContent = out.join('\n');
  document.head.append(sheet);
}

/** The element's description, or null for something not worth sending. `left` counts down the nodes. */
function describeElement(el: HTMLElement, depth: number, left: { nodes: number }): MirrorNode | null {
  if (el.hidden || depth > MIRROR_LIMITS.depth || left.nodes <= 0) return null;
  // Said to one person: it is never part of the copy a watcher is shown.
  if (el.classList?.contains('ct-whisper')) return null;
  const tag = el.tagName.toLowerCase();
  const g = MIRROR_TAGS.includes(tag) ? tag : tag === 'img' || tag === 'svg' || tag === 'canvas' || tag === 'option' ? null : 'div';
  if (g === null) return null;
  left.nodes -= 1;
  const out: MirrorNode = { g };
  const classes = (typeof el.className === 'string' ? el.className : '').replace(/[^\w -]/g, '').slice(0, 200);
  if (classes) out.c = classes;
  // A card's name in the log stands for its card, but is words on the screen.
  const info = el.classList?.contains('log-card') ? undefined : cardInfo(el);
  if (info) {
    const ref = info.card.faceDown ? null : info.card.ref;
    out.card = ref ? { name: ref.name, set: ref.set, num: ref.num } : null;
    return out;
  }
  if (tag === 'input') {
    const input = el as HTMLInputElement;
    if (input.type === 'checkbox' || input.type === 'radio') {
      if (input.checked) out.on = true;
    } else {
      // Empty and not left out: a field without a value is drawn as a checkbox.
      out.v = OWN_WORDS.some((c) => input.classList?.contains(c)) ? '' : String(input.value ?? '').slice(0, MIRROR_LIMITS.text);
      if (input.placeholder) out.x = input.placeholder.slice(0, MIRROR_LIMITS.text);
    }
    return out;
  }
  if (tag === 'select') {
    // The words the player reads in it, not the value behind them.
    const box = el as HTMLSelectElement;
    out.v = String(box.selectedOptions?.[0]?.textContent ?? box.value ?? '').slice(0, MIRROR_LIMITS.text);
    return out;
  }
  if (el.getAttribute?.('aria-pressed') === 'true') out.on = true;
  if ((el as HTMLButtonElement).disabled === true) out.off = true;
  if (el.getAttribute?.('aria-expanded') === 'true') out.open = true;
  if (el.dataset?.key) out.key = el.dataset.key.slice(0, 8);
  if (el.dataset?.n) out.n = el.dataset.n.slice(0, 8);
  const children: MirrorNode[] = [];
  for (const child of Array.from(el.childNodes) as ChildNode[]) {
    if ('tagName' in child && child.tagName) {
      // A pop-up inside the buttons' block is described on its own.
      if ((child as HTMLElement).matches?.(MIRRORED)) continue;
      if (clipped(child as HTMLElement, el)) continue;
      const described = describeElement(child as HTMLElement, depth + 1, left);
      if (described) children.push(described);
    } else {
      const words = child.textContent ?? '';
      if (words && left.nodes > 0) {
        left.nodes -= 1;
        children.push({ g: 'span', x: words.slice(0, MIRROR_LIMITS.text) });
      }
    }
  }
  if (el.scrollTop > 0 && scrolls(el)) {
    const first = (Array.from(el.children) as HTMLElement[]).find((child) => !child.hidden && !clipped(child, el));
    if (el.scrollHeight - el.scrollTop - el.clientHeight < 4) out.end = true;
    else if (first) {
      // The list's own padding is part of how far it has scrolled.
      const padding = parseFloat(globalThis.getComputedStyle?.(el).paddingTop ?? '') || 0;
      out.s = Math.min(5000, Math.max(0, Math.round(padding + el.getBoundingClientRect().top - first.getBoundingClientRect().top)));
    }
  }
  if (children.length > 0) out.k = children;
  else if (el.childNodes.length === 0 && el.textContent) out.x = el.textContent.slice(0, MIRROR_LIMITS.text);
  return out;
}

/** The layout width of the window's cards, fraction and all (a turned card's box would be its height). */
function cardWidth(panel: Element): number | undefined {
  const card = panel.querySelector?.<HTMLElement>('.card:not(.hover-card)');
  if (!card) return undefined;
  return parseFloat(globalThis.getComputedStyle?.(card).width ?? '') || card.offsetWidth;
}

/** What is open in `doc` now. */
export function capture(doc: Pick<Document, 'querySelectorAll'>, view: { width: number; height: number }): MirrorPanel[] {
  const panels: MirrorPanel[] = [];
  const left = { nodes: MIRROR_LIMITS.nodes };
  const share = (n: number, of: number): number => (of > 0 ? Math.min(1, Math.max(0, n / of)) : 0);
  for (const { el, box } of openPanels(doc)) {
    const node = describeElement(el, 0, left);
    if (!node) continue;
    const card = cardWidth(el);
    panels.push({ x: share(box.left, view.width), y: share(box.top, view.height), w: share(box.width, view.width), h: share(box.height, view.height), ...(view.width > 0 && view.height > 0 ? { vw: view.width, vh: view.height } : {}), ...(card ? { card } : {}), node });
  }
  // Inside the server's message limit: a very long list is cut rather than the lot lost.
  while (panels.length > 0 && JSON.stringify(panels).length > MIRROR_LIMITS.chars) {
    if (!cutLongest(panels)) panels.pop();
  }
  return panels;
}

/** Halves the longest run of children; false when nothing is long enough to cut. */
function cutLongest(panels: readonly MirrorPanel[]): boolean {
  let longest: MirrorNode | null = null;
  const walk = (n: MirrorNode): void => {
    if (n.k && n.k.length > (longest?.k?.length ?? 3)) longest = n;
    n.k?.forEach(walk);
  };
  panels.forEach((p) => walk(p.node));
  const found = longest as MirrorNode | null;
  if (!found?.k) return false;
  found.k = found.k.slice(0, Math.floor(found.k.length / 2));
  return true;
}

/** Draws one card of a mirrored window. */
export type MirrorArt = (ref: CardRef | null) => HTMLElement;

function build(node: MirrorNode, art: MirrorArt): HTMLElement {
  const el = document.createElement(MIRROR_TAGS.includes(node.g) ? node.g : 'div');
  if (node.c) el.className = node.c;
  if (node.card !== undefined) {
    setChildren(el, [art(node.card)]);
    if (node.card) setCardInfo(el, { card: { iid: `mirror:${node.card.name}`, ref: node.card, faceDown: false } as CardView, zone: 'battlefield', mine: false });
    return el;
  }
  if (node.g === 'input') {
    const input = el as HTMLInputElement;
    if (node.v === undefined) {
      input.type = 'checkbox';
      input.checked = node.on === true;
    } else {
      // A filter box looks like one.
      input.type = node.c?.split(' ').includes('search') ? 'search' : 'text';
      input.value = node.v;
      if (node.x !== undefined) input.placeholder = node.x;
    }
    input.disabled = true;
    return el;
  }
  if (node.g === 'select') {
    // A select shows nothing but its options: the picked one is the only one it needs.
    const picked = document.createElement('option');
    picked.textContent = node.v ?? '';
    el.append(picked);
    (el as HTMLSelectElement).disabled = true;
    return el;
  }
  if (node.g === 'button') {
    (el as HTMLButtonElement).type = 'button';
    el.setAttribute('tabindex', '-1');
    if (node.off) (el as HTMLButtonElement).disabled = true;
  }
  if (node.key) el.dataset.key = node.key;
  if (node.n) el.dataset.n = node.n;
  if (node.on) el.setAttribute('aria-pressed', 'true');
  if (node.open) el.setAttribute('aria-expanded', 'true');
  if (node.end) el.dataset.scroll = 'end';
  else if (node.s !== undefined) el.dataset.scroll = String(node.s);
  if (node.k) setChildren(el, node.k.map((child) => build(child, art)));
  else if (node.x !== undefined) el.textContent = node.x;
  return el;
}

/**
 * A window where the player has it. It is laid out at their size, with their card width, and the
 * whole of it scaled to the watcher's screen: so its rows wrap as theirs do, and their pointer
 * lands on the same thing.
 */
function fit(item: HTMLElement, p: MirrorPanel): void {
  const place = { left: `${p.x * 100}%`, top: `${p.y * 100}%` };
  const width = globalThis.innerWidth || 0;
  const height = globalThis.innerHeight || 0;
  if (!p.vw || !p.vh || !width || !height || p.w <= 0 || p.h <= 0) {
    Object.assign(item.style, { ...place, width: `${p.w * 100}%`, maxHeight: `${p.h * 100}%`, transform: '' });
    return;
  }
  const own = { width: p.w * p.vw, height: p.h * p.vh };
  // A window over their table goes over this table: the side panel beside it is as wide on either
  // screen, and the copy must not cover the watcher's.
  const side = globalThis.document?.querySelector?.('aside.side')?.getBoundingClientRect().width ?? 0;
  const tables = { theirs: p.vw - side, mine: width - side };
  const over = side > 0 && tables.mine > 0 && (p.x + p.w) * p.vw <= tables.theirs + 1;
  const across = over ? tables.mine / tables.theirs : width / p.vw;
  const scale = Math.min(across, (p.h * height) / own.height);
  if (over) place.left = `${p.x * p.vw * across}px`;
  Object.assign(item.style, { ...place, width: `${own.width}px`, maxHeight: `${own.height}px`, transform: `scale(${scale})`, transformOrigin: '0 0' });
  if (!p.card) return;
  for (const name of ['--pt-card-w', '--card-w']) {
    if (item.style.setProperty) item.style.setProperty(name, `${p.card}px`);
    else (item.style as unknown as Record<string, string>)[name] = `${p.card}px`;
  }
}

/** A menu shown whole may be taller than the player's own: it moves up, and shrinks if it must, until all of it is on this screen. */
function keepOnScreen(item: HTMLElement): void {
  item.style.maxHeight = 'none';
  const height = globalThis.innerHeight || 0;
  const box = item.getBoundingClientRect?.();
  if (!height || !box || box.height <= 0) return;
  if (box.height > height - 8) {
    const was = Number(/scale\(([\d.]+)\)/.exec(item.style.transform)?.[1] ?? 1);
    Object.assign(item.style, { transform: `scale(${(was * (height - 8)) / box.height})`, transformOrigin: '0 0', top: '4px' });
  } else if (box.bottom > height - 4) item.style.top = `${Math.max(4, height - 4 - box.height)}px`;
}

export class MirrorLayer {
  readonly element = h('div.mirror-layer', { ariaHidden: 'true' });
  private shown = '';
  /** This screen as it was when the copies were last placed. */
  private placed = '';

  private lit: Element[] = [];

  /** Nothing is pointed at. */
  unpoint(): void {
    for (const el of this.lit) el.classList.remove('mirror-hover');
    this.lit = [];
  }

  /** Where on the copies the player's pointer is, lighting up what it is over. */
  point(aim: Aim): Place | null {
    const item = this.element.children?.[aim.panel ?? -1];
    // The first child says whose window it is.
    const panel = item?.children[1];
    if (!item || !panel) return null;
    const over = (aim.index === undefined ? panel : choicesIn(panel, false)[aim.index]) as HTMLElement | undefined;
    if (!over) return null;
    copyHoverStyles();
    // A window's copy is scrolled as the player's is, and stays so: moving it to show a button they
    // only half see would put it out of step with theirs. The side panel's copy is another height.
    // Unless the button cannot be seen at all, which is worse.
    if ((item as HTMLElement).dataset?.side || (item as HTMLElement).dataset?.whole || clipped(over, panel)) over.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    for (let at: Element | null = over; at && at !== item; at = at.parentElement) {
      at.classList.add('mirror-hover');
      this.lit.push(at);
    }
    const box = over.getBoundingClientRect();
    return { x: box.left + aim.x * box.width, y: box.top + aim.y * box.height, el: over };
  }

  show(panels: readonly MirrorPanel[], whose: string, art: MirrorArt): void {
    const key = panels.length === 0 ? '' : JSON.stringify([whose, panels]);
    // The watcher's own window may have changed even when the player's has not.
    if (key === this.shown) {
      if (this.screen() !== this.placed) this.place(panels);
      return;
    }
    this.shown = key;
    setChildren(
      this.element,
      panels.map((p) => {
        const item = h('div.mirror-item', null, h('span.mirror-whose', null, `${whose}'s screen`), build(p.node, art));
        const side = sideOf(p.node);
        if (side) item.dataset.side = side;
        // A menu's copy is as tall as its entries: only those the player sees are sent, so nothing in it needs to scroll.
        if (p.node.c?.split(' ').includes('menu')) item.dataset.whole = 'true';
        return item;
      }),
    );
    this.place(panels);
    for (const el of Array.from(this.element.querySelectorAll?.<HTMLElement>('[data-scroll]') ?? [])) {
      el.scrollTop = el.dataset.scroll === 'end' ? el.scrollHeight : Number(el.dataset.scroll);
    }
  }

  /**
   * What decides, on this side, where the copies go: the window, the side panel and its parts, and
   * how tall the copies shown whole have turned out. Read alone it costs the browser nothing while
   * nothing moved; a pointer message arrives ten times a second for each player.
   */
  private screen(): string {
    const box = (selector: string): number[] | null => {
      const b = globalThis.document?.querySelector?.(selector)?.getBoundingClientRect();
      return b ? [b.left, b.top, b.width, b.height] : null;
    };
    const whole = (Array.from(this.element.childNodes) as HTMLElement[]).map((item) => (item.dataset.whole ? item.getBoundingClientRect?.().height : null));
    return JSON.stringify([globalThis.innerWidth, globalThis.innerHeight, box('aside.side'), ...SIDE.map((side) => box(`aside.side .${side}`)), whole]);
  }

  /** Puts the copies of the side panel over the watcher's own; the buttons keep the player's height. */
  private place(panels: readonly MirrorPanel[]): void {
    this.move(panels);
    this.placed = this.screen();
  }

  private move(panels: readonly MirrorPanel[]): void {
    const own = (side: Side): DOMRect | undefined => globalThis.document?.querySelector?.(`aside.side .${side}`)?.getBoundingClientRect();
    const height = globalThis.innerHeight || 0;
    const dock = panels.find((p) => sideOf(p.node) === 'turn-dock');
    const under = own('turn-dock');
    const dockTop = dock && under ? under.bottom - dock.h * height : undefined;
    panels.forEach((p, i) => {
      const side = sideOf(p.node);
      const item = this.element.childNodes[i] as HTMLElement | undefined;
      if (!item) return;
      if (!side) {
        fit(item, p);
        if (item.dataset.whole) keepOnScreen(item);
        return;
      }
      const box = own(side);
      // Folded away on this screen: nowhere to put it.
      item.style.display = box && box.width > 0 ? '' : 'none';
      if (!box) return;
      const top = side === 'turn-dock' && dockTop !== undefined ? dockTop : box.top;
      const bottom = side === 'rail-body' && dockTop !== undefined ? dockTop : side === 'turn-dock' ? box.bottom : box.top + box.height;
      Object.assign(item.style, { left: `${box.left}px`, top: `${top}px`, width: `${box.width}px`, height: `${Math.max(0, bottom - top)}px`, maxHeight: 'none' });
    });
  }
}
