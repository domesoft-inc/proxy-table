// The player's side of being watched: whether watchers may see the hand and the open windows (on
// until unticked in Settings), and where the player's mouse is on the table, sent only while somebody is watching.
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

const sharing = (): boolean => getPref<unknown>(SHARE_PREF, true) !== false;

export function createWatchShare(now: () => number = Date.now) {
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

  const off = onPref(SHARE_PREF, () => void send?.({ t: 'share', on: sharing() }));

  return {
    onServerMessage(message: ServerMsg | { t: 'spectator' }, sender: (m: ClientMsg) => boolean): void {
      if (message.t === 'seat') {
        send = sender;
        watchers = 0;
        told = 'null';
        mirrored = '[]';
        send({ t: 'share', on: sharing() });
      } else if (message.t === 'spectator') send = null;
      else if (message.t === 'room') {
        // A new watcher has not been told where the pointer is.
        if (message.spectators > watchers) {
          told = 'null';
          mirrored = '[]';
        }
        watchers = message.spectators;
        flush();
      }
    },
    point(aim: Aim | null): void {
      wanted = JSON.stringify(aim);
      flush();
    },
    /** Whether anybody is there to show the open windows to. */
    mirroring: (): boolean => send !== null && watchers > 0 && sharing(),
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

const share = createWatchShare();
onServerMessage(share.onServerMessage);

if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
  /** The card picked up, by id, from the press or the start of a drag until it is let go. */
  let held: string | null = null;
  const idOf = (target: EventTarget | null): string | null => (target as Element | null)?.closest?.<HTMLElement>('[data-iid]')?.dataset.iid ?? null;
  const at = (e: MouseEvent, drag: string | null): void => {
    const target = e.target as Element | null;
    const aim = (sharing() ? aimInWindow(document, target, e.clientX, e.clientY) : null) ?? aimAt(target, e.clientX, e.clientY);
    share.point(aim && drag !== null ? { ...aim, drag } : aim);
  };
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
  document.addEventListener('mouseout', (e) => void (e.relatedTarget === null && share.point(null)));
  watchWindows();
}

/** Tells watchers what is open, a moment after anything on the page changes. */
function watchWindows(): void {
  if (typeof MutationObserver !== 'function' || !document.body) return;
  let due: ReturnType<typeof setTimeout> | undefined;
  const look = (): void => {
    due ??= setTimeout(() => {
      due = undefined;
      if (share.mirroring()) share.mirror(capture(document, { width: window.innerWidth, height: window.innerHeight }));
    }, MIRROR_MS);
  };
  new MutationObserver(look).observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
  document.addEventListener('input', look, true);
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
    const box = h('input', { type: 'checkbox', checked: sharing() });
    box.addEventListener('change', () => setPref(SHARE_PREF, box.checked));
    body.append(
      h('label.check', null, box, 'Let watchers see my hand, side panel and open windows'),
      h('p.muted', null, 'Anyone can watch a room, an opponent with a second window included. Watchers can always see where your mouse is on the table and which table card it is on; with this ticked (it is, unless you turn it off), your hand and the windows you open too, a library search included.'),
    );
  },
});
