// Keyboard play in a rules game: which key does what, when a key press is the player typing, and
// the sheet that lists the keys. A key only ever presses a control that is on the screen.
import { h } from '../dom.js';

export type Shortcut =
  | { do: 'primary' }
  | { do: 'back' }
  | { do: 'endTurn' }
  | { do: 'untilChange' }
  | { do: 'attackAll' }
  | { do: 'flip' }
  | { do: 'undo' }
  | { do: 'help' }
  | { do: 'option'; n: number };

export interface KeyLike {
  key: string;
  ctrlKey?: boolean;
  altKey?: boolean;
  metaKey?: boolean;
  shiftKey?: boolean;
  defaultPrevented?: boolean;
  repeat?: boolean;
  target?: unknown;
}

/** A box to tick: it has the focus once clicked, and takes no key but Space. */
const isTick = (target: unknown): boolean => (target as { type?: string } | null | undefined)?.type === 'checkbox';

/** Whether the key press belongs to something the player is typing in or operating with keys. */
export function isTyping(target: unknown): boolean {
  const t = target as { tagName?: string; type?: string; isContentEditable?: boolean } | null | undefined;
  const tag = (t?.tagName ?? '').toLowerCase();
  return (tag === 'input' && !isTick(target)) || tag === 'textarea' || tag === 'select' || t?.isContentEditable === true;
}

/** The shortcut a key press stands for; null when it is none, or the player is typing. */
export function shortcutFor(e: KeyLike): Shortcut | null {
  if (e.ctrlKey || e.altKey || e.metaKey || e.defaultPrevented) return null;
  if (isTyping(e.target)) return null;
  const tag = ((e.target as { tagName?: string } | null)?.tagName ?? '').toLowerCase();
  const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  if (key === '?') return { do: 'help' };
  if (e.shiftKey) return null;
  switch (key) {
    case ' ':
    case 'Enter':
      if (key === ' ' && isTick(e.target)) return null;
      // A focused button or link takes Space and Enter itself.
      return tag === 'button' || tag === 'a' || e.repeat ? null : { do: 'primary' };
    case 'Escape':
      return { do: 'back' };
    case 'e':
      return e.repeat ? null : { do: 'endTurn' };
    case 'n':
      return e.repeat ? null : { do: 'untilChange' };
    case 'b':
      return { do: 'attackAll' };
    case 'f':
      return { do: 'flip' };
    case 'z':
    case 'u':
      return e.repeat ? null : { do: 'undo' };
    default:
      return /^[1-9]$/.test(key) ? { do: 'option', n: Number(key) } : null;
  }
}

/** What the sheet says: the keys and what each does. */
export const SHORTCUTS: readonly (readonly [keys: string, what: string])[] = [
  ['Space / Enter', 'Press the big button: pass, or the answer it shows'],
  ['Esc', 'Back out: close what is open, unpick a blocker, cancel the spell you are casting'],
  ['E', 'Pass to the end of this turn, without attacking'],
  ['N', 'Pass until something happens; while the game passes for you: stop passing'],
  ['B', 'While choosing attackers: attack with everything'],
  ['1 – 9', 'Pick the option with that number in the question being asked'],
  ['Z / U', 'Undo, when Undo is offered'],
  ['F', 'Show the other face of the card under the pointer (only on your screen)'],
  ['Shift-click', 'On a pile of lands: tap them all for mana'],
  ['?', 'This list'],
];

let open: { close(): void } | null = null;

export function isShortcutSheetOpen(): boolean {
  return open !== null;
}

export function closeShortcutSheet(): void {
  open?.close();
}

export function openShortcutSheet(): HTMLElement {
  closeShortcutSheet();
  const shut = h('button.btn.small', { type: 'button', onclick: () => closeShortcutSheet() }, 'Close');
  const panel = h(
    'div.r-keys.float-panel',
    { role: 'dialog', ariaLabel: 'Keyboard shortcuts' },
    h('div.float-head', null, h('span', null, 'Keyboard shortcuts'), h('span.spacer'), shut),
    h('dl.r-keys-list', null, ...SHORTCUTS.flatMap(([keys, what]) => [h('dt', null, ...keys.split(' / ').flatMap((k, i) => [i > 0 ? ' ' : null, h('kbd.r-kbd', null, k)])), h('dd', null, what)])),
    h('p.muted.r-keys-note', null, 'Keys do nothing while you type in a box.'),
  );
  const backdrop = h('div.r-keys-backdrop', null, panel);
  backdrop.addEventListener('mousedown', (e: MouseEvent) => {
    if (e.target === backdrop) closeShortcutSheet();
  });
  document.body.append(backdrop);
  open = {
    close: () => {
      open = null;
      backdrop.remove();
    },
  };
  return panel;
}

/** A small key cap shown on a button. */
export function keyHint(key: string): HTMLElement {
  return h('kbd.r-kbd', { ariaHidden: 'true' }, key);
}
