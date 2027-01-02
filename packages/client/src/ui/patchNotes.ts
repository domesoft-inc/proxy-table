// "What's new": the patch notes in a window over the home screen. By itself after an update
// (screens.ts), and from the home screen's button. The notes come with the app, so they are there
// without a network.
import { APP_VERSION } from '@proxytable/shared';
import notesFile from '../../../../docs/PATCH-NOTES.md?raw';
import { h } from './dom.js';
import { escapeLayer } from './escape.js';
import { getPref, setPref } from '../prefs.js';
import { blocksOf, markOf, newsSince, piecesOf, readNotes, type Block, type Item, type VersionNotes } from './patchNotesText.js';
import './patchNotes.css';

let open: (() => void) | null = null;
const layer = escapeLayer(closePatchNotes);

export function closePatchNotes(): void {
  open?.();
}

// The words are set as text, never as HTML.
const words = (text: string): (HTMLElement | string)[] => piecesOf(text).map((p) => (p.k === 'bold' ? h('b', null, p.text) : p.k === 'code' ? h('code', null, p.text) : p.text));
const list = (items: readonly Item[]): HTMLElement => h('ul', null, ...items.map((i) => h('li', null, ...words(i.text), i.items.length > 0 ? list(i.items) : null)));
const draw = (block: Block): HTMLElement => (block.k === 'list' ? list(block.items) : h(block.k === 'heading' ? 'h4' : 'p', null, ...words(block.text)));

/** The newest notes shown after an update, by their words (markOf). */
const SHOWN = 'seen-notes';

/** After an update from `from`: opens on what is new, unless there is nothing the player has not been shown. */
export function showNews(from: string | null, file: string = notesFile, current: string = APP_VERSION): boolean {
  const all = readNotes(file, current);
  // A release without notes may have skipped one that has some.
  const newest = all.find((n) => n.version === current) ?? newsSince(all, from, current)[0];
  const mark = newest ? markOf(newest) : '';
  // A release nobody wrote notes for: under "Next version" is still what the last one said.
  if (mark === '' || mark === getPref(SHOWN, '')) return false;
  if (!openPatchNotes(from, file, current)) return false;
  setPref(SHOWN, mark);
  return true;
}

/** `since`: only what is new after that version (null: only this version's). Left out: all there is. False, and nothing opens, when that is nothing. */
export function openPatchNotes(since?: string | null, file: string = notesFile, current: string = APP_VERSION): boolean {
  const all = readNotes(file, current);
  const shown: VersionNotes[] = since === undefined ? all : newsSince(all, since, current);
  if (shown.length === 0 && since !== undefined) return false;
  closePatchNotes();
  const done = h('button.btn.accent', { type: 'button', onclick: () => closePatchNotes() }, 'Got it');
  const body = h(
    'div.pn-body',
    // So that the arrow keys can scroll it.
    { tabIndex: 0, role: 'region', ariaLabel: 'Patch notes' },
    // The title says which version it is when there is only the new one.
    ...shown.flatMap((n) => [shown.length === 1 && since !== undefined && n.version === current ? null : h('h3', null, `Version ${n.version}`), ...blocksOf(n.lines).map(draw)]),
    shown.length === 0 ? h('p', null, 'There are no notes for this version.') : null,
  );
  const title = since === undefined ? "What's new" : `Proxy Table was updated to ${current}`;
  const panel = h(
    'div.pn-panel',
    // It takes the focus when it is clicked beside its button, or the next Tab would go to what it covers.
    { role: 'dialog', ariaModal: 'true', ariaLabel: title, tabIndex: -1 },
    h('div.pn-head', null, h('h2', null, title)),
    body,
    h('div.pn-foot', null, since === undefined ? null : h('span.muted', null, 'You can read this again with “What\'s new” on the home screen.'), done),
  );
  const backdrop = h('div.pn-backdrop', null, panel);
  backdrop.addEventListener('mousedown', (e) => {
    if (e.target === backdrop) closePatchNotes();
  });
  backdrop.addEventListener('keydown', (e: KeyboardEvent) => {
    if (e.key !== 'Tab') return;
    // The notes and the button are all there is to go to, and the focus stays on them.
    e.preventDefault();
    (document.activeElement === done ? body : done).focus();
  });
  const opener = document.activeElement as HTMLElement | null;
  document.body.append(backdrop);
  layer.set(true);
  done.focus();
  open = () => {
    open = null;
    layer.set(false);
    backdrop.remove();
    if (opener?.isConnected && typeof opener.focus === 'function') opener.focus();
  };
  return true;
}
