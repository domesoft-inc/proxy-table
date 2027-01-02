// A small stand-in for the DOM, enough to run the lobby and table widgets in Node (no DOM library
// is installed). No layout and no CSS: it keeps the tree, properties and listeners, and counts how
// often each node is taken out of its parent, which is what loses a click in a real browser.

export class FakeNode {
  parentNode: FakeElement | null = null;
  /** Times this node left a parent, also to be put straight back. */
  removals = 0;

  remove(): void {
    this.parentNode?.detach(this);
  }

  /** Removals of this node or anything it sits in: unchanged means it never left the page. */
  get disturbances(): number {
    let total = 0;
    for (let at: FakeNode | null = this; at !== null; at = at.parentNode) total += at.removals;
    return total;
  }
}

export class FakeText extends FakeNode {
  constructor(public data: string) {
    super();
  }
}

type Listener = (event: Record<string, unknown>) => void;

export class FakeElement extends FakeNode {
  childNodes: FakeNode[] = [];
  className = '';
  dataset: Record<string, string> = {};
  style: Record<string, string> = {};
  readonly attributes = new Map<string, string>();
  // The properties the widgets set (h() assigns only what exists, else it uses setAttribute).
  id = '';
  type = '';
  title = '';
  value = '';
  placeholder = '';
  label = '';
  autocomplete = '';
  min = '';
  max = '';
  src = '';
  alt = '';
  decoding = '';
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  maxLength = -1;
  disabled = false;
  hidden = false;
  checked = false;
  open = false;
  spellcheck = true;
  draggable = false;
  tabIndex = 0;
  /** Selecting a box's text has nothing to show here. */
  select(): void {}
  scrollTop = 0;
  readonly scrollHeight = 0;
  readonly clientHeight = 0;
  private readonly listeners = new Map<string, Set<Listener>>();

  constructor(readonly tagName: string) {
    super();
  }

  readonly classList = {
    contains: (name: string): boolean => this.className.split(' ').includes(name),
    add: (name: string): void => void this.classList.toggle(name, true),
    remove: (name: string): void => void this.classList.toggle(name, false),
    toggle: (name: string, force = !this.classList.contains(name)): boolean => {
      const names = this.className.split(' ').filter((n) => n !== '' && n !== name);
      this.className = (force ? [...names, name] : names).join(' ');
      return force;
    },
  };

  // ---- tree --------------------------------------------------------------------------------------

  detach(node: FakeNode): void {
    const at = this.childNodes.indexOf(node);
    if (at < 0) return;
    this.childNodes.splice(at, 1);
    node.parentNode = null;
    node.removals += 1;
  }

  insertBefore(node: FakeNode, before: FakeNode | null): void {
    node.remove();
    const at = before === null ? this.childNodes.length : this.childNodes.indexOf(before);
    this.childNodes.splice(at < 0 ? this.childNodes.length : at, 0, node);
    node.parentNode = this;
  }

  append(...items: (FakeNode | string)[]): void {
    for (const item of items) this.insertBefore(typeof item === 'string' ? new FakeText(item) : item, null);
  }

  prepend(...items: FakeNode[]): void {
    const first = this.childNodes[0] ?? null;
    for (const item of items) this.insertBefore(item, first);
  }

  replaceChildren(...items: (FakeNode | string)[]): void {
    for (const node of [...this.childNodes]) this.detach(node);
    this.append(...items);
  }

  after(...items: FakeNode[]): void {
    const at = this.parentNode;
    if (!at) return;
    const next = at.childNodes[at.childNodes.indexOf(this) + 1] ?? null;
    for (const item of items) at.insertBefore(item, next);
  }

  before(...items: FakeNode[]): void {
    for (const item of items) this.parentNode?.insertBefore(item, this);
  }

  replaceWith(node: FakeNode): void {
    this.parentNode?.insertBefore(node, this);
    this.remove();
  }

  contains(node: FakeNode | null): boolean {
    for (let at: FakeNode | null = node; at !== null; at = at.parentNode) if (at === this) return true;
    return false;
  }

  get isConnected(): boolean {
    return this.parentNode !== null;
  }

  get children(): FakeElement[] {
    return this.childNodes.filter((n) => n instanceof FakeElement);
  }

  get lastElementChild(): FakeElement | null {
    return this.children.at(-1) ?? null;
  }

  get firstElementChild(): FakeElement | null {
    return this.children[0] ?? null;
  }

  get childElementCount(): number {
    return this.children.length;
  }

  get textContent(): string {
    return this.childNodes.map((n) => (n instanceof FakeText ? n.data : (n as FakeElement).textContent)).join('');
  }

  set textContent(text: string) {
    this.replaceChildren(...(text === '' ? [] : [text]));
  }

  /** Every element below this one, in document order. */
  elements(): FakeElement[] {
    return this.childNodes.flatMap((n) => (n instanceof FakeElement ? [n, ...n.elements()] : []));
  }

  /** Class selectors only (`.name`). */
  querySelector(selector: string): FakeElement | null {
    return this.elements().find((el) => el.classList.contains(selector.slice(1))) ?? null;
  }

  /** Classes (`.name`) and whether a data attribute is there (`[data-name]`), several with commas between; fails loudly on anything else. */
  querySelectorAll(selectors: string): FakeElement[] {
    const tests = selectors.split(',').map((text) => {
      const [, name, data] = /^(?:\.([\w-]+)|\[data-(\w+)\])$/.exec(text.trim()) ?? [];
      if (name === undefined && data === undefined) throw new Error(`the fake DOM cannot look for "${text.trim()}"`);
      return (el: FakeElement): boolean => (name === undefined ? el.dataset[data!] !== undefined : el.classList.contains(name));
    });
    return this.elements().filter((el) => tests.some((matches) => matches(el)));
  }

  /** The first element below this one that matches; fails loudly when there is none. */
  find(what: string, matches: (el: FakeElement) => boolean): FakeElement {
    const found = this.elements().find(matches);
    if (!found) throw new Error(`no ${what} below <${this.tagName}>: ${this.textContent}`);
    return found;
  }

  byTitle(title: string): FakeElement {
    return this.find(`element titled "${title}"`, (el) => el.title === title);
  }

  button(text: string): FakeElement {
    return this.find(`button "${text}"`, (el) => el.tagName === 'button' && el.textContent === text);
  }

  // ---- attributes and events ---------------------------------------------------------------------

  setAttribute(name: string, value: string): void {
    this.attributes.set(name, value);
  }

  getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null;
  }

  removeAttribute(name: string): void {
    this.attributes.delete(name);
  }

  addEventListener(type: string, listener: Listener): void {
    const set = this.listeners.get(type) ?? new Set<Listener>();
    set.add(listener);
    this.listeners.set(type, set);
  }

  removeEventListener(type: string, listener: Listener): void {
    this.listeners.get(type)?.delete(listener);
  }

  dispatch(type: string, init: Record<string, unknown> = {}): void {
    const event = { type, target: this, preventDefault: () => {}, stopPropagation: () => {}, ...init };
    for (const listener of [...(this.listeners.get(type) ?? [])]) listener(event);
  }

  /** As a user click: nothing happens on a disabled control. */
  click(init: Record<string, unknown> = {}): void {
    if (!this.disabled) this.dispatch('click', init);
  }

  getBoundingClientRect(): { width: number; height: number } {
    return { width: 0, height: 0 };
  }

  focus(): void {}
}

/** The globals the widgets use. Install with `vi.stubGlobal` for each entry. */
export function fakeGlobals() {
  const body = new FakeElement('body');
  return {
    Node: FakeNode,
    document: {
      body,
      createElement: (tag: string) => new FakeElement(tag),
      addEventListener: () => {},
      removeEventListener: () => {},
    },
    window: { innerWidth: 1280, innerHeight: 800, addEventListener: () => {}, removeEventListener: () => {} },
  };
}

/** A fake element as the widget code sees it, and back. */
export const asElement = (el: FakeElement): HTMLElement => el as unknown as HTMLElement;
export const asFake = (el: Element): FakeElement => el as unknown as FakeElement;
