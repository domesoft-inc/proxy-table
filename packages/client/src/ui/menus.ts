// Pop-up menus (right-click on cards, the library pile, counters). One menu at a time; it lives
// outside the table DOM, so a re-render never closes it. Keyboard: the first item has focus, the
// arrow keys (and Tab) move between items and fields, Home and End jump, Enter picks, Escape closes
// and puts focus back where it was.
import { h, setText } from './dom.js';

export type MenuEntry =
  | { label: string; action: () => void; disabled?: boolean; hint?: string; keepOpen?: boolean }
  | { header: string }
  | { separator: true }
  | { element: HTMLElement };

let current: HTMLElement | null = null;
let cleanup: (() => void) | null = null;
/** What had focus before the menu opened. */
let opener: HTMLElement | null = null;

export function closeMenu(): void {
  cleanup?.();
  cleanup = null;
  const hadFocus = current !== null && typeof current.contains === 'function' && current.contains(document.activeElement ?? null);
  current?.remove();
  current = null;
  // Focus goes back only when it was in the menu: a click elsewhere keeps its own target.
  if (hadFocus && opener?.isConnected && typeof opener.focus === 'function') opener.focus();
  opener = null;
}

/** The menu's items and fields, in order, that can take focus. */
export function menuStops(menu: HTMLElement): HTMLElement[] {
  const out: HTMLElement[] = [];
  const walk = (el: Element): void => {
    for (const child of Array.from(el.children ?? [])) {
      const node = child as HTMLElement & { disabled?: boolean };
      const tag = node.tagName.toLowerCase();
      if ((tag === 'button' || tag === 'input') && !node.disabled) out.push(node);
      else walk(node);
    }
  };
  walk(menu);
  return out;
}

/** Where focus goes for a key press in a menu, or null when the key is not the menu's. */
export function menuStep(stops: number, at: number, key: string, shift = false): number | null {
  if (stops === 0) return null;
  if (key === 'ArrowDown' || (key === 'Tab' && !shift)) return (at + 1 + stops) % stops;
  if (key === 'ArrowUp' || (key === 'Tab' && shift)) return (at - 1 + stops) % stops;
  if (key === 'Home') return 0;
  if (key === 'End') return stops - 1;
  return null;
}

export function isMenuOpen(): boolean {
  return current !== null;
}

/** Opens a menu at a viewport point, kept inside the window. */
/** `center`: a large menu in the middle of the window (how to play a card), not at the point. */
export function openMenu(x: number, y: number, entries: MenuEntry[], center = false): void {
  closeMenu();
  opener = typeof document.activeElement === 'object' ? (document.activeElement as HTMLElement | null) : null;
  const menu = h('div.menu', { role: 'menu', class: center ? 'center' : '' });
  const first = entries.find((e): e is { header: string } => 'header' in e);
  if (first) menu.setAttribute('aria-label', first.header);
  for (const entry of entries) {
    if ('header' in entry) menu.append(h('div.menu-header', null, entry.header));
    else if ('separator' in entry) menu.append(h('div.menu-sep'));
    else if ('element' in entry) menu.append(h('div.menu-row', null, entry.element));
    else {
      const item = h(
        'button.menu-item',
        {
          type: 'button',
          disabled: entry.disabled ?? false,
          title: entry.hint ?? '',
          onclick: () => {
            if (!entry.keepOpen) closeMenu();
            entry.action();
          },
        },
        entry.label,
      );
      item.setAttribute('role', 'menuitem');
      menu.append(item);
    }
  }
  document.body.append(menu);
  if (!center) {
    const rect = menu.getBoundingClientRect();
    menu.style.left = `${Math.max(4, Math.min(x, window.innerWidth - rect.width - 4))}px`;
    menu.style.top = `${Math.max(4, Math.min(y, window.innerHeight - rect.height - 4))}px`;
  }
  current = menu;

  const onDown = (e: Event): void => {
    if (!menu.contains(e.target as Node)) closeMenu();
  };
  const onKey = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') closeMenu();
  };
  menu.addEventListener('keydown', (e: KeyboardEvent) => {
    const target = e.target as HTMLElement | null;
    // A number field keeps its own arrow keys (up and down change the number).
    const field = target?.tagName?.toLowerCase() === 'input' && (e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === 'Home' || e.key === 'End');
    if (field) return;
    const stops = menuStops(menu);
    const at = stops.indexOf(target as HTMLElement);
    const next = menuStep(stops.length, at, e.key, e.shiftKey);
    if (next === null) return;
    e.preventDefault();
    stops[next]?.focus();
  });
  // Defer so the click that opened the menu does not close it.
  const timer = setTimeout(() => {
    document.addEventListener('mousedown', onDown, true);
    document.addEventListener('contextmenu', onDown, true);
  }, 0);
  document.addEventListener('keydown', onKey);
  // The keyboard starts on the first thing to pick.
  menuStops(menu)[0]?.focus();
  cleanup = () => {
    clearTimeout(timer);
    document.removeEventListener('mousedown', onDown, true);
    document.removeEventListener('contextmenu', onDown, true);
    document.removeEventListener('keydown', onKey);
  };
}

/** A number field for menus: "N [3]". Returns the element and a getter. */
export function numberField(label: string, initial: number, min: number, max: number): { element: HTMLElement; value: () => number } {
  const input = h('input.menu-number', { type: 'number', min: String(min), max: String(max), value: String(initial) });
  const element = h('label.menu-field', null, label, input);
  return {
    element,
    value: () => {
      const n = Math.floor(Number(input.value));
      return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : initial;
    },
  };
}

/** A counter row, "kind  [−] n [+]", whose number is set from outside. */
export function counterControl(kind: string, change: (delta: number) => void, by = 1): { element: HTMLElement; set(value: number): void } {
  const val = h('span.counter-val');
  const element = h(
    'div.counter-row',
    null,
    h('span.counter-kind', null, kind),
    h('button.mini', { type: 'button', title: `Remove a ${kind} counter`, ariaLabel: `Remove a ${kind} counter`, onclick: () => change(-by) }, '−'),
    val,
    h('button.mini', { type: 'button', title: `Add a ${kind} counter`, ariaLabel: `Add a ${kind} counter`, onclick: () => change(by) }, '+'),
  );
  return { element, set: (value) => setText(val, String(value)) };
}

/** A counter row for menus. */
export function counterRow(kind: string, value: number, change: (delta: number) => void, by = 1): HTMLElement {
  // The menu is not re-rendered by state updates, so it shows the expected value itself.
  let shown = value;
  const row = counterControl(
    kind,
    (delta) => {
      change(delta);
      shown += delta;
      row.set(shown);
    },
    by,
  );
  row.set(value);
  return row.element;
}
