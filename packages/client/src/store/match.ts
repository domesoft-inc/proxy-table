// Emotes and sounds during a match. They travel as ordinary chat lines (":emote-gob-rage:"), so the
// server needs no change and an older client just shows the code.
import './content/emotes.css';
import './match.css';
import { h } from '../ui/dom.js';
import { coverOpen, escapeLayer } from '../ui/escape.js';
import { isShortcutSheetOpen } from '../ui/rules/keys.js';
import { getPref, setPref } from '../prefs.js';
import { playSound } from './audio.js';
import { SLOTS, type WheelKind } from '@proxytable/shared';
import { profile } from '../progress/profile.js';
import { EMOTES } from './content/emotes.js';
import { SOUNDS } from './content/sounds.js';
import { WHEEL_LABEL, ring, slotFace, wheelAction } from './wheel.js';

export type MatchCode = { kind: 'emote' | 'sound'; id: string };

const LINE = /^(.+?): :((?:emote|sound)-[a-z0-9-]+):$/;
const MUTE = 'store.muteEmotes';
/** The shortest wait between two of your own, so nobody can lean on the button. */
export const COOLDOWN_MS = 2500;

/** A chat line that is nothing but an emote or a sound, or null. */
export function matchLine(line: string): (MatchCode & { who: string }) | null {
  const found = LINE.exec(line);
  if (!found) return null;
  const [, who, id] = found as unknown as [string, string, string];
  if (EMOTES.some((e) => e.id === id)) return { who, kind: 'emote', id };
  if (SOUNDS.some((s) => s.id === id)) return { who, kind: 'sound', id };
  return null;
}

/** The lines in `next` that were not in `before`; the log only grows at the end and drops from the start. */
export function added(before: readonly string[], next: readonly string[]): string[] {
  for (let keep = Math.min(before.length, next.length); keep > 0; keep--) {
    const tail = before.length - keep;
    let same = true;
    for (let i = 0; i < keep; i++) {
      if (before[tail + i] !== next[i]) {
        same = false;
        break;
      }
    }
    if (same) return next.slice(keep);
  }
  return [...next];
}

/** What the log shows for an emote or sound line. */
export function logContent(code: MatchCode & { who: string }): HTMLElement {
  const row = h('span.log-emote', null, h('span', null, `${code.who}: `));
  if (code.kind === 'emote') {
    const face = h('span.log-face');
    face.innerHTML = EMOTES.find((e) => e.id === code.id)!.svg;
    row.append(face);
  } else {
    const sound = SOUNDS.find((s) => s.id === code.id)!;
    row.append(h('span.log-sound', null, `${sound.icon} ${sound.name}`));
  }
  return row;
}

/** Pops an emote or sound up over the table and plays it, unless muted. */
export function announce(code: MatchCode & { who: string }): void {
  if (getPref(MUTE, false) || typeof document === 'undefined' || !document.body) return;
  let stack = document.querySelector<HTMLElement>('.emote-stack');
  if (!stack) {
    stack = h('div.emote-stack');
    document.body.append(stack);
  }
  const bubble = h('div.emote-bubble');
  const picture = h('div.emote-picture');
  if (code.kind === 'emote') {
    const emote = EMOTES.find((e) => e.id === code.id)!;
    picture.innerHTML = emote.svg;
    playSound(emote.sound);
  } else {
    picture.textContent = SOUNDS.find((s) => s.id === code.id)!.icon;
    playSound(code.id);
  }
  bubble.append(picture, h('b', null, code.who));
  stack.append(bubble);
  setTimeout(() => bubble.remove(), 2800);
}

/**
 * The buttons beside the chat box, one for each wheel. A wheel also opens while its key is held
 * (letting go picks what the pointer is on), and a position with a key of its own fires at once.
 */
export function emotePicker(send: (text: string) => void, now: () => number = Date.now, hotkey = true): HTMLElement & { dispose(): void } {
  let last = -COOLDOWN_MS;
  let overlay: HTMLElement | null = null;
  let hovered: string | null = null;
  /** The key being held that opened the wheel. */
  let held: string | null = null;
  const close = (): void => {
    overlay?.remove();
    overlay = null;
    hovered = null;
    held = null;
    layer.set(false);
  };
  // Escape closes the wheel through the table's one order of open things (ui/escape.ts), so a press
  // that closes the wheel leaves a panel under it open.
  const layer = escapeLayer(close);
  const choose = (id: string): void => {
    close();
    if (now() - last < COOLDOWN_MS) return;
    last = now();
    send(`:${id}:`);
  };
  /** False when it did not open: a menu, Settings, a question or the list of keys is open, and Escape is theirs. */
  const open = (kind: WheelKind): boolean => {
    close();
    if (coverOpen() || isShortcutSheetOpen()) return false;
    const slots = profile().equipped[kind] ?? [];
    const keys = profile().keys[kind].slots;
    const wheel = ring(SLOTS[kind], (at) => {
      const id = slots[at];
      const button = h('button', { type: 'button', disabled: !id });
      if (!id) return button;
      button.append(slotFace(id));
      if (keys[at]) button.append(h('span.wh-key', null, keys[at]));
      button.addEventListener('click', () => choose(id));
      button.addEventListener('pointerenter', () => (hovered = id));
      button.addEventListener('pointerleave', () => (hovered = null));
      return button;
    });
    const mute = h('input', { type: 'checkbox' });
    mute.checked = getPref(MUTE, false);
    mute.addEventListener('change', () => setPref(MUTE, mute.checked));
    overlay = h('div.wh-overlay', null, h('div.wh-box', null, h('b', null, WHEEL_LABEL[kind]), wheel, h('label.emote-mute', null, mute, ' Mute emotes and sounds')));
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) close();
    });
    document.body.append(overlay);
    layer.set(true);
    return true;
  };
  const button = (kind: WheelKind, icon: string): HTMLElement =>
    h('button.btn.small.emote-toggle', { type: 'button', title: `${WHEEL_LABEL[kind]} wheel (hold ${profile().keys[kind].open.toUpperCase()})`, onclick: () => void (overlay ? close() : open(kind)) }, icon);
  const root = h('span.emote-picker', null, button('emote', '😀'), button('sound', '🔊'));

  const down = (e: KeyboardEvent): void => {
    if (!root.isConnected) return;
    const press = wheelAction(profile(), e);
    if (!press) return;
    e.preventDefault();
    if ('use' in press) return choose(press.use);
    if (open(press.open)) held = e.key.toLowerCase();
  };
  const up = (e: KeyboardEvent): void => {
    if (held !== e.key.toLowerCase()) return;
    if (hovered) choose(hovered);
    else close();
  };
  const keys = hotkey && typeof document !== 'undefined' && typeof document.addEventListener === 'function' ? document : null;
  keys?.addEventListener('keydown', down);
  keys?.addEventListener('keyup', up);
  /** Lets the keys go and takes an open wheel down, when the table is taken down. */
  const dispose = (): void => {
    close();
    keys?.removeEventListener('keydown', down);
    keys?.removeEventListener('keyup', up);
  };
  return Object.assign(root, { dispose });
}
