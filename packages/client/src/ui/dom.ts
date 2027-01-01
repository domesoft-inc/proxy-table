// A tiny element helper: h('div.card.tapped', { title: 'x', onclick }, child, 'text').

type Child = Node | string | number | null | undefined | false;
type Props = Record<string, unknown> & { dataset?: Record<string, string>; style?: Partial<CSSStyleDeclaration> };

/**
 * Every element below `el`, in document order, until `visit` returns true. For what runs on every
 * change of the table: going through the tree this way makes no lists and no iterators.
 */
export function eachBelow(el: Element, visit: (el: HTMLElement) => unknown): boolean {
  const nodes = el.childNodes;
  for (let i = 0; i < nodes.length; i++) {
    const child = nodes[i] as HTMLElement;
    if (child.classList && (visit(child) || eachBelow(child, visit))) return true;
  }
  return false;
}

/**
 * Whether `target[key] = value` works. False for read-only DOM properties (an input's `list` or
 * `form`), which must be set as attributes instead: assigning to them throws.
 */
export function isAssignable(target: object, key: string): boolean {
  for (let o: object | null = target; o !== null; o = Object.getPrototypeOf(o) as object | null) {
    const d = Object.getOwnPropertyDescriptor(o, key);
    if (d) return d.set !== undefined || d.writable === true;
  }
  return false;
}

/** What isAssignable said, by kind of element. */
const assignable = new WeakMap<object, Map<string, boolean>>();

function canAssign(el: HTMLElement, key: string): boolean {
  const kind = Object.getPrototypeOf(el) as object;
  let known = assignable.get(kind);
  if (!known) assignable.set(kind, (known = new Map()));
  let can = known.get(key);
  if (can === undefined) known.set(key, (can = isAssignable(el, key)));
  return can;
}

export function h<K extends keyof HTMLElementTagNameMap>(tagAndClasses: K | `${K}.${string}`, props?: Props | null, ...children: Child[]): HTMLElementTagNameMap[K];
export function h(tagAndClasses: string, props?: Props | null, ...children: Child[]): HTMLElement {
  const dot = tagAndClasses.indexOf('.');
  const el = document.createElement(dot < 0 ? tagAndClasses : tagAndClasses.slice(0, dot));
  if (dot >= 0) el.className = tagAndClasses.slice(dot + 1).replaceAll('.', ' ');
  if (props) {
    for (const [key, value] of Object.entries(props)) {
      if (value === undefined || value === null) continue;
      if (key === 'dataset') Object.assign(el.dataset, value);
      else if (key === 'style') Object.assign(el.style, value);
      else if (key === 'class') el.className = `${el.className} ${String(value)}`.trim();
      else if (key.startsWith('on') && typeof value === 'function') el.addEventListener(key.slice(2), value as EventListener);
      else if (canAssign(el, key)) (el as unknown as Record<string, unknown>)[key] = value;
      else el.setAttribute(key, String(value));
    }
  }
  append(el, children);
  return el;
}

export function append(el: Element, children: Child[]): void {
  const textOnly = TEXT_ONLY.has(el.tagName?.toLowerCase());
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    if (child instanceof Node) el.append(child);
    else el.append(textOnly ? String(child) : withSymbols(String(child)));
  }
}

/** Elements that can hold nothing but text. */
const TEXT_ONLY = new Set(['option', 'optgroup', 'textarea', 'style', 'title']);

/** A mana or tap code as cards write it: {W}, {2}, {X}, {W/U}, {B/P}, {T}. Other braces are left alone. */
const CODE = /(\{(?:[WUBRGCSXYZTQE]|\d+|[WUBRGC2]\/[WUBRGP](?:\/P)?)\})/i;

/** One symbol, coloured by class as well as data, so that a watcher's copy keeps the colour. */
export function symbolEl(code: string): HTMLElement {
  const sym = code.replace(/[{}]/g, '').toUpperCase();
  const color = /^[WUBRGC]$/.test(sym) ? sym : sym.includes('/') ? 'H' : /^\d+$|^X$/.test(sym) ? 'N' : 'O';
  const el = document.createElement('span');
  el.className = 'pip pip-' + color;
  el.dataset.c = color;
  el.append(sym === 'T' ? '↷' : sym === 'Q' ? '↶' : sym);
  return el;
}

/** Text with its codes drawn as symbols, in one element so that the words stay together; plain text stays a string. */
function withSymbols(text: string): Node | string {
  if (!text.includes('{')) return text;
  const parts = text.split(CODE);
  if (parts.length === 1) return text;
  const wrap = document.createElement('span');
  wrap.className = 'sym-text';
  parts.forEach((part, i) => {
    if (part !== '') wrap.append(i % 2 ? symbolEl(part) : part);
  });
  return wrap;
}

/**
 * Makes `children` the element's children, moving only what has to move (keeps nodes, focus and
 * scroll). A node that stays is never taken out: that would lose a click already started on it.
 */
export function setChildren(el: Element, children: readonly Node[]): void {
  const wanted = new Set<Node>(children);
  for (const node of Array.from(el.childNodes)) if (!wanted.has(node)) node.remove();
  children.forEach((child, i) => {
    const there = el.childNodes[i] ?? null;
    if (there !== child) el.insertBefore(child, there);
  });
}

/** What setText last drew with symbols: the element's text no longer reads as it was given. */
const drawn = new WeakMap<Element, string>();

/** Sets text only when it changed. */
export function setText(el: Element, text: string): void {
  if (!CODE.test(text) || TEXT_ONLY.has(el.tagName?.toLowerCase())) {
    // What was drawn may read the same as the new text does, so it is written over regardless.
    if (drawn.delete(el) || el.textContent !== text) el.textContent = text;
  } else if (drawn.get(el) !== text) {
    el.textContent = '';
    append(el, [text]);
    drawn.set(el, text);
  }
}

/** Renders a mana cost string as compact symbols: "{1}{W}" -> pills. Unknown text is kept as is. */
export function manaCostEl(raw: string): HTMLElement {
  const wrap = h('span.mana-cost');
  for (const half of raw.split(' // ')) {
    if (wrap.childNodes.length > 0) wrap.append(h('span.mana-sep', null, '//'));
    const tokens = half.match(/\{[^}]*\}|\d+|[A-Za-z]/g) ?? [];
    for (const token of tokens) {
      wrap.append(symbolEl(token));
    }
  }
  return wrap;
}
