// The editor's dialogs: opening a deck (one of My decks, a copy of a folder deck, a file), bringing
// in a pasted list, the deck as text to copy, and the questions asked before something is deleted.
import { type DeckList } from '@proxytable/shared';
import type { CardIndex, DeckFileInfo } from '../../data/cardIndex.js';
import { myDeckId, type MyDeckInfo } from '../../data/myDecks.js';
import { h, setChildren } from '../dom.js';
import { TEXT_FORMATS, bookOf, deckAsCod, deckAsText, matchCards, nameFromFile, readDeckText, type TextFormat, type Unmatched } from './importDeck.js';
import { closePopover, plural, select, type EditorCtx } from './kit.js';
import { entryKey, replaceCard, replaceEntries, removeEntry } from './model.js';
import { codFileName } from '@proxytable/shared';

export const WHERE_DECKS_LIVE = 'Your decks are saved in this browser, on this computer. Use Export to put one in your Cockatrice decks folder.';

export interface DialogDeps extends EditorCtx {
  /** The decks of the Cockatrice folder (never My decks). */
  folderDecks: Pick<CardIndex, 'listDecks' | 'loadDeck'>;
  /** Saves a text as a file through the browser's downloads. */
  download: (fileName: string, text: string) => void;
}

interface Dialog {
  element: HTMLElement;
  close: () => void;
}

/** A dialog over the editor. Escape or the cross closes it. */
export function dialog(ctx: Pick<EditorCtx, 'layer'>, title: string, body: HTMLElement, options: { wide?: boolean; onClose?: () => void } = {}): Dialog {
  closePopover();
  const close = (): void => {
    if (!overlay.parentNode) return;
    overlay.remove();
    options.onClose?.();
  };
  const box = h(
    'div.de-dialog',
    { role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
    h('header', null, h('h2', null, title), h('button.btn.mini', { type: 'button', title: 'Close', 'aria-label': 'Close', onclick: close }, '×')),
    body,
  );
  if (options.wide) box.className += ' wide';
  const overlay = h('div.de-overlay', null, box);
  overlay.addEventListener('pointerdown', (event: Event) => {
    if (event.target === overlay) close();
  });
  overlay.addEventListener('keydown', (event: Event) => {
    if ((event as KeyboardEvent).key === 'Escape') {
      event.stopPropagation();
      close();
    }
  });
  ctx.layer.append(overlay);
  return { element: box, close };
}

/** Asks before something that cannot be undone. Resolves true when the player agrees. */
export function confirmDialog(ctx: Pick<EditorCtx, 'layer'>, title: string, text: string, yes: string): Promise<boolean> {
  return new Promise((resolve) => {
    let answer = false;
    const ok = h('button.btn.danger', { type: 'button', onclick: () => ((answer = true), d.close()) }, yes);
    const cancel = h('button.btn', { type: 'button', onclick: () => d.close() }, 'Cancel');
    const d = dialog(ctx, title, h('div.de-dialog-body', null, h('p', null, text), h('div.de-dialog-actions', null, cancel, ok)), { onClose: () => resolve(answer) });
    cancel.focus();
  });
}

const when = (time: number): string => {
  try {
    return new Date(time).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  } catch {
    return '';
  }
};

/** Brings a deck list in as a new one of My decks, and reports the names it could not match. */
export async function adoptDeck(ctx: DialogDeps, list: DeckList, copiedFrom?: string): Promise<void> {
  const { state } = ctx;
  const matched = matchCards(list, state.index, bookOf(state.index));
  const deck = await state.adopt(matched.deck, copiedFrom);
  const cards = deck.entries.reduce((sum, e) => sum + e.count, 0);
  if (matched.unmatched.length > 0) unmatchedDialog(ctx, matched.unmatched);
  else ctx.toast('Opened “' + deck.name + '” as a new deck of yours: ' + plural(cards, 'card') + '.');
}

/** Brings several deck files in, each a new one of My decks, then says in one place what came in and what did not. */
export async function importDeckFiles(ctx: DialogDeps, files: readonly Pick<File, 'name' | 'text'>[]): Promise<void> {
  const { state } = ctx;
  let added = 0;
  const unread: string[] = [];
  const missing: string[] = [];
  const unsaved: string[] = [];
  let last = '';
  for (const file of files) {
    let list: DeckList | null = null;
    try {
      list = readDeckText(await file.text(), nameFromFile(file.name));
    } catch {
      // Listed below with the other unreadable files.
    }
    if (!list) {
      unread.push(file.name);
      continue;
    }
    try {
      const matched = matchCards(list, state.index, bookOf(state.index));
      const deck = await state.keep(matched.deck, file.name);
      added += 1;
      last = deck.id;
      if (matched.unmatched.length > 0) missing.push(deck.name + ': ' + matched.unmatched.map((u) => u.entry.name).join(', '));
    } catch (error) {
      unsaved.push(file.name + ': ' + (error instanceof Error ? error.message : String(error)));
    }
  }
  // Only now does the editor move, and only once: to the last deck that came in.
  if (last !== '') await state.open(last);
  const part = (title: string, lines: readonly string[]): HTMLElement[] => (lines.length === 0 ? [] : [h('h3', null, title), h('ul.de-unmatched', null, ...lines.map((line) => h('li', null, line)))]);
  const d = dialog(
    ctx,
    'Decks imported',
    h(
      'div.de-dialog-body',
      null,
      h('p', null, plural(added, 'deck') + ' added to My decks.'),
      ...part('Files with no deck that could be read', unread),
      ...part('Decks that could not be saved', unsaved),
      ...part('Cards not in your card database (the decks keep them)', missing),
      h('div.de-dialog-actions', null, h('button.btn', { type: 'button', onclick: () => d.close() }, 'Done')),
    ),
    { wide: true },
  );
}

/** The names of an import that are not in the card database, each with the closest names to pick from. */
export function unmatchedDialog(ctx: EditorCtx, unmatched: readonly Unmatched[]): void {
  const { state } = ctx;
  const list = h('ul.de-unmatched');
  let left = [...unmatched];
  const draw = (): void => {
    setChildren(
      list,
      left.map((item) => {
        const key = entryKey(item.entry);
        const done = (): void => {
          left = left.filter((x) => x !== item);
          draw();
        };
        return h(
          'li',
          null,
          h('div.de-unmatched-name', null, h('strong', null, item.entry.count + ' × ' + item.entry.name)),
          h(
            'div.de-unmatched-picks',
            null,
            item.suggestions.length === 0 ? h('span.de-dim', null, 'No card with a name like it. ') : h('span.de-dim', null, 'Did you mean: '),
            ...item.suggestions.map((name) =>
              h('button.btn.mini', { type: 'button', onclick: () => {
                const card = state.index.byName.get(name);
                if (card && state.apply(replaceCard(state.deck, key, state.toAdd(card)))) done();
              } }, name),
            ),
            h('button.btn.mini', { type: 'button', title: 'Take this line out of the deck', onclick: () => (state.apply(removeEntry(state.deck, key)), done()) }, 'Remove'),
            h('button.btn.mini', { type: 'button', title: 'Leave it in the deck under this name', onclick: done }, 'Keep as it is'),
          ),
        );
      }),
    );
    if (left.length === 0) d.close();
  };
  const body = h(
    'div.de-dialog-body',
    null,
    h('p', null, plural(unmatched.length, 'name is', 'names are') + ' not in your card database. The deck was opened with them in it; pick the card that was meant, or leave them.'),
    list,
    h('div.de-dialog-actions', null, h('button.btn', { type: 'button', onclick: () => d.close() }, 'Done')),
  );
  const d = dialog(ctx, 'Cards that were not found', body, { wide: true });
  draw();
}

/** "Load deck": My decks, the Cockatrice folder's decks (opened as a copy), or a file. */
export function openDeckDialog(ctx: DialogDeps): void {
  const { state } = ctx;
  const mine = h('ul.de-deck-list', { 'aria-label': 'My decks' });
  const folder = h('ul.de-deck-list', { 'aria-label': 'Decks in the Cockatrice folder' });
  const fileInput = h('input', { type: 'file', accept: '.cod,.txt,.dec,.mwDeck,text/plain,text/xml', multiple: true, hidden: true });
  const drawMine = async (): Promise<void> => {
    const decks = await state.decks.list().catch(() => [] as MyDeckInfo[]);
    setChildren(
      mine,
      decks.length === 0
        ? [h('li.de-dim', null, 'No decks yet. Every deck you build here is kept in this list.')]
        : decks.map((deck) => {
            const open = deck.id === state.deck.id;
            const title = deck.name === '' ? 'Untitled deck' : deck.name;
            return h(
              'li',
              null,
              h(
                'button.de-deck-open',
                { type: 'button', title: 'Open ' + title, onclick: async () => {
                  await state.open(deck.id);
                  d.close();
                } },
                h('span.de-deck-title', null, title, open ? h('span.de-tag', null, 'open now') : null),
                h('span.de-dim', null, plural(deck.cards, 'card') + (deck.commanders.length > 0 ? ' · ' + deck.commanders.join(' & ') : '') + ' · changed ' + when(deck.updatedAt)),
              ),
              h('button.btn.mini', { type: 'button', onclick: async () => {
                const copy = await state.duplicate(deck.id);
                if (copy) ctx.toast('Made “' + copy.name + '”.');
                await drawMine();
              } }, 'Duplicate'),
              h('button.btn.mini', { type: 'button', onclick: async () => {
                const full = await state.decks.load(deck.id);
                if (full) ctx.download(codFileName(full.name), deckAsCod(open ? state.deck : full));
              } }, 'Export'),
              h('button.btn.mini.danger', { type: 'button', onclick: async () => {
                if (!(await confirmDialog(ctx, 'Delete this deck?', '“' + title + '” will be deleted from this browser. This cannot be undone.', 'Delete'))) return;
                await state.remove(deck.id);
                await drawMine();
              } }, 'Delete'),
            );
          }),
    );
  };
  const drawFolder = async (): Promise<void> => {
    let decks: DeckFileInfo[] = [];
    try {
      decks = (await ctx.folderDecks.listDecks()).filter((deck) => myDeckId(deck.file) === null);
    } catch (error) {
      return setChildren(folder, [h('li.de-warn', null, 'Could not list the folder’s decks: ' + (error instanceof Error ? error.message : String(error)))]);
    }
    setChildren(
      folder,
      decks.length === 0
        ? [h('li.de-dim', null, 'There are no decks in the Cockatrice folder’s decks folder.')]
        : decks.map((deck) =>
            h(
              'li',
              null,
              h(
                'button.de-deck-open',
                { type: 'button', title: 'Open a copy of ' + deck.name, onclick: async () => {
                  try {
                    await adoptDeck(ctx, await ctx.folderDecks.loadDeck(deck.file), deck.file);
                    d.close();
                  } catch (error) {
                    ctx.toast('That deck could not be read: ' + (error instanceof Error ? error.message : String(error)));
                  }
                } },
                h('span.de-deck-title', null, deck.name),
                h('span.de-dim', null, deck.file),
              ),
              h('span.de-dim', null, 'opens as a copy'),
            ),
          ),
    );
  };
  fileInput.addEventListener('change', async () => {
    const files = [...(fileInput.files ?? [])];
    const file = files[0];
    if (!file) return;
    if (files.length > 1) {
      fileInput.value = '';
      d.close();
      return importDeckFiles(ctx, files);
    }
    const list = readDeckText(await file.text(), nameFromFile(file.name));
    fileInput.value = '';
    if (!list) return void ctx.toast('“' + file.name + '” has no deck in it that could be read.');
    await adoptDeck(ctx, list, file.name);
    d.close();
  });
  const body = h(
    'div.de-dialog-body',
    null,
    h('p.de-where', null, WHERE_DECKS_LIVE),
    h('div.de-dialog-head', null, h('h3', null, 'My decks'), h('button.btn.mini', { type: 'button', title: 'Download every one of My decks as its own .cod file', onclick: () => void exportAll(ctx) }, 'Export all')),
    mine,
    h('h3', null, 'Decks in your Cockatrice folder'),
    h('p.de-dim', null, 'Opening one makes a copy among My decks. The file in the folder is never changed.'),
    folder,
    h('div.de-dialog-actions', null, fileInput, h('button.btn', { type: 'button', onclick: () => fileInput.click() }, 'Import .cod or .txt files…'), h('button.btn', { type: 'button', onclick: () => (d.close(), importDialog(ctx)) }, 'Paste a list…')),
  );
  const d = dialog(ctx, 'Load deck', body, { wide: true });
  void drawMine();
  void drawFolder();
}

/** Every one of My decks as its own download, one after another. */
export async function exportAll(ctx: DialogDeps): Promise<void> {
  const { state } = ctx;
  await state.saveNow();
  const decks = await state.decks.list();
  const used = new Set<string>();
  let n = 0;
  for (const info of decks) {
    const deck = await state.decks.load(info.id);
    if (!deck) continue;
    let name = codFileName(deck.name);
    for (let i = 2; used.has(name.toLowerCase()); i++) name = codFileName(deck.name + ' (' + i + ')');
    used.add(name.toLowerCase());
    ctx.download(name, deckAsCod(deck));
    n += 1;
    // Browsers drop downloads started in the same instant.
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  ctx.toast(n === 0 ? 'There are no decks to export yet.' : 'Exported ' + plural(n, 'deck') + ' to your downloads. Move them to your Cockatrice decks folder to use them there.');
}

const PASTE_HELP = 'One card per line: “1 Card Name”, “3x Card Name”, or “1 Card Name (SET) 123”. Headings on their own line (Commander, Deck, Sideboard, Maybeboard) start a section; without headings, a blank line starts the sideboard, as in Cockatrice.';

/** "Load deck from clipboard": a pasted list becomes a new deck. */
export function importDialog(ctx: DialogDeps): void {
  const area = h('textarea.de-paste', { rows: 14, spellcheck: false, placeholder: 'Paste a deck list here', 'aria-label': 'Deck list' });
  const problem = h('p.de-warn', { hidden: true, role: 'alert' });
  const load = h('button.btn.accent', { type: 'button', onclick: async () => {
    const list = readDeckText(area.value);
    if (!list) {
      problem.hidden = false;
      problem.textContent = area.value.trim() === '' ? 'Paste a list first.' : 'No card lines were found in that text.';
      return;
    }
    d.close();
    await adoptDeck(ctx, list);
  } }, 'Load as a new deck');
  const d = dialog(ctx, 'Load deck from clipboard', h('div.de-dialog-body', null, h('p.de-dim', null, PASTE_HELP), area, problem, h('div.de-dialog-actions', null, h('button.btn', { type: 'button', onclick: () => d.close() }, 'Cancel'), load)), { wide: true });
  area.focus();
}

/** "Edit deck in clipboard": the open deck as text, to change by hand; the card list is replaced by what the text says. */
export function editAsTextDialog(ctx: DialogDeps): void {
  const { state } = ctx;
  const area = h('textarea.de-paste', { rows: 18, spellcheck: false, 'aria-label': 'The deck as text' });
  area.value = deckAsText(state.deck, 'With sections (Commander, Deck, Sideboard)', () => undefined);
  const problem = h('p.de-warn', { hidden: true, role: 'alert' });
  const save = h('button.btn.accent', { type: 'button', onclick: () => {
    const list = area.value.trim() === '' ? { entries: [] } : readDeckText(area.value, state.deck.name);
    if (!list) {
      problem.hidden = false;
      problem.textContent = 'No card lines were found in that text.';
      return;
    }
    const matched = matchCards({ name: state.deck.name, format: state.deck.format, entries: list.entries }, state.index, bookOf(state.index));
    state.apply(replaceEntries(state.deck, matched.deck.entries));
    d.close();
    if (matched.unmatched.length > 0) unmatchedDialog(ctx, matched.unmatched);
  } }, 'Use this list');
  const d = dialog(ctx, 'Edit deck as text', h('div.de-dialog-body', null, h('p.de-dim', null, 'Change the list and press “Use this list”. It can be undone. ' + PASTE_HELP), area, problem, h('div.de-dialog-actions', null, h('button.btn', { type: 'button', onclick: () => d.close() }, 'Cancel'), save)), { wide: true });
  area.focus();
}

/** "Save deck to clipboard": the deck as text in a chosen format, with a Copy button that works over plain http. */
export function copyTextDialog(ctx: DialogDeps, first: TextFormat = 'Annotated'): void {
  const { state } = ctx;
  let format = first;
  const area = h('textarea.de-paste', { rows: 18, readOnly: true, spellcheck: false, 'aria-label': 'The deck as text' });
  const said = h('span.de-dim', { role: 'status' });
  const fill = (): void => {
    area.value = deckAsText(state.deck, format, (name) => state.index.byName.get(name)?.mainType);
    said.textContent = '';
  };
  const copy = h('button.btn.accent', { type: 'button', onclick: () => {
    area.focus();
    area.select();
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch {
      ok = false;
    }
    said.textContent = ok ? 'Copied.' : 'Selected: press Ctrl+C to copy.';
  } }, 'Copy');
  const txt = h('button.btn', { type: 'button', onclick: () => ctx.download(codFileName(state.deck.name, 'txt'), area.value) }, 'Download as .txt');
  fill();
  dialog(
    ctx,
    'Save deck to clipboard',
    h('div.de-dialog-body', null, h('label.de-inline', null, 'Format:', select('Text format', TEXT_FORMATS, format, (value) => ((format = value), fill()))), area, h('div.de-dialog-actions', null, said, txt, copy)),
    { wide: true },
  );
  copy.focus();
}
