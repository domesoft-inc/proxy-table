// The player's side of being watched: whether watchers may see the hand and the open windows (on
// until unticked in Settings), a line on the hand while they can, and where the player's mouse is,
// sent only while somebody is watching.
//
// The server is always told what this window believes: the line on the hand follows what the server
// was last told, so it is never gone while watchers may still see the hand.
import './watchShare.css';
import type { Aim, ClientMsg, MirrorPanel, ServerMsg } from '@proxytable/shared';
import { onServerMessage } from '../net/serverBus.js';
import { getPref, onPref, setPref } from '../prefs.js';
import { h } from './dom.js';
import { aimAt } from './aim.js';
import { aimInWindow, capture } from './mirror.js';
import { registerSettingsSection } from './settingsDialog.js';

/** A new name from the old 'watch.share', so that everyone starts sharing, whatever was saved before. */
export const SHARE_PREF = 'watch.hand';
/** At most one pointing message in this long: well inside the server's limit. */
const GAP_MS = 100;
/** The open windows are described at most this often. */
const MIRROR_MS = 200;

export const isSharing = (): boolean => getPref<unknown>(SHARE_PREF, true) !== false;
/** Ticks or unticks it. It stays as chosen, in this room and the next. */
export function setSharing(on: boolean): void {
  setPref(SHARE_PREF, on);
}

/** show: called with whether watchers can see the hand right now (it is shared, and somebody watches). */
export function createWatchShare(now: () => number = Date.now, show: (seen: boolean) => void = () => {}) {
  /** Set while this page holds a seat. */
  let send: ((m: ClientMsg) => boolean) | null = null;
  let watchers = 0;
  // As the text sent, so that a mouse that has not left its spot sends nothing.
  let wanted = 'null';
  let told = 'null';
  let toldAt = -Infinity;
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** The open windows last sent, as text. */
  let mirrored = '[]';

  function flush(): void {
    clearTimeout(timer);
    timer = undefined;
    if (!send || watchers === 0 || wanted === told) return;
    const wait = toldAt + GAP_MS - now();
    if (wait > 0) {
      timer = setTimeout(flush, wait);
      return;
    }
    if (!send({ t: 'point', aim: JSON.parse(wanted) as Aim | null })) return;
    told = wanted;
    toldAt = now();
  }

  /** What the server was last told for this seat; null: nothing yet. */
  let sentOn: boolean | null = null;

  /**
   * Tells the server whenever the setting is not what it was last told, and only then moves the
   * line on the hand. The setting is one saved value that any window may change, so it is read
   * again each time rather than trusted to have stayed.
   */
  function check(): void {
    const on = isSharing();
    if (send && on !== sentOn && send({ t: 'share', on })) sentOn = on;
    show(send !== null && watchers > 0 && sentOn === true);
  }

  const off = onPref(SHARE_PREF, check);

  return {
    onServerMessage(message: ServerMsg | { t: 'spectator' }, sender: (m: ClientMsg) => boolean): void {
      if (message.t === 'seat') {
        send = sender;
        watchers = 0;
        told = 'null';
        mirrored = '[]';
        // The server starts every sitting-down with the hand private, so it is told afresh.
        sentOn = null;
        check();
      } else if (message.t === 'spectator') {
        send = null;
        sentOn = null;
        check();
      } else if (message.t === 'room') {
        // A new watcher has not been told where the pointer is.
        if (message.spectators > watchers) {
          told = 'null';
          mirrored = '[]';
        }
        watchers = message.spectators;
        flush();
        check();
      }
    },
    check,
    point(aim: Aim | null): void {
      wanted = JSON.stringify(aim);
      flush();
    },
    /** Whether anybody is there to be told where the mouse is. */
    watched: (): boolean => send !== null && watchers > 0,
    /** Whether anybody is there to show the open windows to. */
    mirroring: (): boolean => send !== null && watchers > 0 && isSharing(),
    mirror(panels: MirrorPanel[]): void {
      const text = JSON.stringify(panels);
      if (text === mirrored || !send?.({ t: 'mirror', panels })) return;
      mirrored = text;
    },
    destroy(): void {
      clearTimeout(timer);
      off();
    },
  };
}

/**
 * The line on the player's own hand while watchers can see it. The hand's bar is rebuilt at every
 * render (hand.ts), so the line is put back whenever it has gone; with no hand on the page, at the
 * main menu or in the waiting room, there is nowhere to put it and nothing to say.
 */
function handLine(): (seen: boolean) => void {
  const line = h('span.hand-shared', { title: 'You ticked "Let watchers see my hand" for this room, in Settings' }, 'Watchers can see your hand');
  let shown = false;
  const place = (): void => {
    if (!shown) return;
    const bar = document.querySelector('.hand-bar');
    if (bar && line.parentNode !== bar) bar.append(line);
  };
  if (typeof MutationObserver === 'function') new MutationObserver(place).observe(document.body, { childList: true, subtree: true });
  return (seen) => {
    shown = seen;
    if (seen) place();
    else line.remove();
  };
}

/**
 * Does `work` with the newest value pushed, once a frame at most and only while `watched`. Saying
 * where the mouse is measures every open window, which is far too much for each mouse move and
 * scroll event of every player, watched or not.
 */
export function oncePerFrame<T>(watched: () => boolean, work: (latest: T) => void, frame: (run: () => void) => void = (run) => void requestAnimationFrame(run)) {
  let latest: { value: T } | null = null;
  let due = false;
  return {
    push(value: T): void {
      if (!watched()) return;
      latest = { value };
      if (due) return;
      due = true;
      frame(() => {
        due = false;
        const now = latest;
        latest = null;
        if (now && watched()) work(now.value);
      });
    },
    /** Drops what was pushed and not yet worked on. */
    cancel(): void {
      latest = null;
    },
  };
}

/**
 * Where the mouse was last, to say again what is under it: scrolling and redrawing move things under
 * a mouse that has not moved, and watchers place the pointer by the thing it is on.
 */
export function stillMouse(doc: Pick<Document, 'elementFromPoint'>, say: (target: Element | null, x: number, y: number) => void) {
  let last: { x: number; y: number } | null = null;
  return {
    at: (x: number, y: number): void => void (last = { x, y }),
    left: (): void => void (last = null),
    again: (): void => {
      if (last) say(doc.elementFromPoint(last.x, last.y), last.x, last.y);
    },
  };
}

const inPage = typeof document !== 'undefined' && typeof document.addEventListener === 'function';
const share = createWatchShare(Date.now, inPage ? handLine() : undefined);
onServerMessage(share.onServerMessage);

if (inPage) {
  // Another window changed the saved setting: this one is told by the browser, and tells the server.
  if (typeof globalThis.addEventListener === 'function') globalThis.addEventListener('storage', () => share.check());
  /** The card picked up, by id, from the press or the start of a drag until it is let go. */
  let held: string | null = null;
  const idOf = (target: EventTarget | null): string | null => (target as Element | null)?.closest?.<HTMLElement>('[data-iid]')?.dataset.iid ?? null;
  let dragged: string | null = null;
  const say = (target: Element | null, x: number, y: number): void => {
    const aim = (isSharing() ? aimInWindow(document, target, x, y) : null) ?? aimAt(target, x, y);
    share.point(aim && dragged !== null ? { ...aim, drag: dragged } : aim);
  };
  const mouse = stillMouse(document, say);
  // Where the mouse is costs nothing to keep; what it is on is worked out once a frame, while somebody watches.
  const moved = oncePerFrame<{ target: Element | null; x: number; y: number; drag: string | null }>(share.watched, (m) => {
    dragged = m.drag;
    say(m.target, m.x, m.y);
  });
  const scrolled = oncePerFrame<null>(share.watched, () => mouse.again());
  const at = (e: MouseEvent, drag: string | null): void => {
    mouse.at(e.clientX, e.clientY);
    moved.push({ target: e.target as Element | null, x: e.clientX, y: e.clientY, drag });
  };
  document.addEventListener('scroll', () => scrolled.push(null), true);
  // The first watcher to arrive has been told nothing: nothing was worked out while nobody watched.
  let watchedBefore = false;
  onServerMessage(() => {
    const now = share.watched();
    if (now && !watchedBefore) scrolled.push(null);
    watchedBefore = now;
  });
  document.addEventListener('mousedown', (e) => void (held = idOf(e.target)), true);
  // A drag followed by hand (Shift held, cards.ts) has its own copy of the card on the page.
  document.addEventListener('mousemove', (e) => at(e, held !== null && document.querySelector('.drag-ghost') ? held : null));
  // Let go: said at once, not at the next move.
  document.addEventListener('mouseup', (e) => {
    if (held !== null && document.querySelector('.drag-ghost')) at(e, null);
    held = null;
  }, true);
  // The browser's own drag sends no mouse moves: its place comes with these instead.
  let carrying = false;
  document.addEventListener('dragstart', (e) => {
    held = idOf(e.target);
    carrying = held !== null;
  }, true);
  document.addEventListener('dragover', (e) => void (carrying && at(e, held)), true);
  for (const type of ['dragend', 'drop'] as const) document.addEventListener(type, (e) => {
    if (!carrying) return;
    carrying = false;
    at(e, null);
  }, true);
  // Gone from the window altogether.
  document.addEventListener('mouseout', (e) => {
    if (e.relatedTarget !== null) return;
    mouse.left();
    moved.cancel();
    scrolled.cancel();
    share.point(null);
  });
  watchWindows(mouse.again);
}

/** Tells watchers what is open, a moment after anything on the page changes. */
function watchWindows(redrawn: () => void): void {
  if (typeof MutationObserver !== 'function' || !document.body) return;
  let due: ReturnType<typeof setTimeout> | undefined;
  const look = (): void => {
    due ??= setTimeout(() => {
      due = undefined;
      if (!share.mirroring()) return;
      share.mirror(capture(document, { width: window.innerWidth, height: window.innerHeight }));
      // What they are now shown is numbered afresh.
      redrawn();
    }, MIRROR_MS);
  };
  new MutationObserver(look).observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
  // What is typed or picked in a field changes no element of the page.
  document.addEventListener('input', look, true);
  document.addEventListener('change', look, true);
  document.addEventListener('scroll', look, true);
  // A watcher who arrives while a window is already open: nothing on the page need change.
  setInterval(look, 2000);
}

registerSettingsSection({
  id: 'watchers',
  title: 'Watchers',
  group: 'board',
  order: 40,
  render(body) {
    // The box shows what is saved now, so the server is brought to the same.
    share.check();
    const box = h('input', { type: 'checkbox', checked: isSharing() });
    box.addEventListener('change', () => setSharing(box.checked));
    body.append(
      h('label.check', null, box, 'Let watchers see my hand, side panel and open windows'),
      h('p.muted', null, 'Anyone can watch a room, an opponent with a second window included. Watchers can always see where your mouse is on the table and which table card it is on; with this ticked (it is, unless you turn it off), your hand and the windows you open too, a library search included. The log tells the table, and your hand says so while somebody is watching.'),
    );
  },
});
