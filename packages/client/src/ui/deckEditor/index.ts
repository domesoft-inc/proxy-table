// The deck editor: build and change decks with the player's own card database, the way Cockatrice's
// visual deck editor does, and keep them in this browser as "My decks".
//
// The screen's parts and their arrangement (the tabs at the left, the card in the middle, the deck
// at the right), the menu's entries and their shortcuts follow Cockatrice
// (https://github.com/Cockatrice/Cockatrice, licensed GPL-2.0):
//   cockatrice/src/interface/widgets/tabs/visual_deck_editor/tab_deck_editor_visual.cpp
//   cockatrice/src/interface/widgets/tabs/visual_deck_editor/tab_deck_editor_visual_tab_widget.cpp
//   cockatrice/src/interface/widgets/tabs/abstract_tab_deck_editor.cpp
//   cockatrice/src/interface/widgets/menus/deck_editor/deck_editor_menu.cpp
import './deckEditor.css';
import './analytics.css';
import evilCards from '../../data/evilCards.txt?raw';
import { learnEvil } from '../../data/evilList.js';
import './deckView.css';
import './dbView.css';
import './printings.css';
import './sampleHand.css';
import './tokensView.css';
import './compareView.css';
import './recordView.css';
import './extraTabs.css';
import type { CardIndex } from '../../data/cardIndex.js';
import { imageUrl } from '../../data/imageResolver.js';
import { defaultStore, type KeyValueStore } from '../../data/kvStore.js';
import { saveFile } from '../../data/saveFile.js';
import { ImageCache, type ImageProvider } from '../cardFace.js';
import { h, setChildren, setText } from '../dom.js';
import { AnalyticsView } from './analyticsView.js';
import { CardInfo } from './cardInfo.js';
import { DbView } from './dbView.js';
import { DeckDock } from './deckDock.js';
import { DeckView } from './deckView.js';
import { DELETED_FROM, WHERE_DECKS_LIVE, confirmDialog, copyTextDialog, editAsTextDialog, exportAll, exportFile, importDialog, openDeckDialog, type DialogDeps } from './dialogs.js';
import { deckAsCod } from './importDeck.js';
import { closePopover, menu, type MenuItem } from './kit.js';
import { RulesReader } from './rulesRead.js';
import { sendDialog } from './sendDialog.js';
import { SampleHand } from './sampleHand.js';
import { CompareView } from './compareView.js';
import { RecordView } from './recordView.js';
import { CombosView } from './combosView.js';
import { CutView } from './cutView.js';
import { FlashView } from './flashView.js';
import { TokensView } from './tokensView.js';
import { DEFAULT_PREFS, EditorState, type SavedState, type Timers } from './state.js';
import { codFileName } from '@proxytable/shared';

/** What the editor needs from the app. */
export interface DeckEditorDeps {
  /** The card database loaded from the player's Cockatrice folder (what main.ts hands the lobby). */
  index: CardIndex;
  /** Called when the player closes the editor. */
  onClose: () => void;
  /** Where My decks and the editor's settings are kept. Default: the app's IndexedDB store. */
  store?: KeyValueStore;
  /** Card pictures. Default: the app's resolver (custom art from the folder, Scryfall for real cards). */
  images?: ImageProvider;
  /** The decks of the Cockatrice folder, to open copies of. Default: the index's own (never written to). */
  folderDecks?: Pick<CardIndex, 'listDecks' | 'loadDeck'>;
  /** Saves a text as a file where the player chooses; false when they cancelled. Default: saveFile. */
  download?: (fileName: string, text: string) => Promise<boolean>;
  /** For the tests: timers moved by hand. */
  timers?: Timers;
}

const TABS = ['Visual Deck View', 'Visual Database Display', 'Deck Analytics', 'Sample Hand', 'Tokens', 'Compare', 'Record', 'Cut Helper', 'Flashcards', 'Combos'] as const;
type Tab = (typeof TABS)[number];
const PANES = ['Cards', 'Card', 'Deck'] as const;

const SAVED_WORDS: Record<SavedState, string> = {
  saved: 'Saved in this browser',
  unsaved: 'Saving…',
  saving: 'Saving…',
  failed: 'Could not save in this browser. Export the deck to keep it.',
  empty: 'A new deck: it is saved once you change it',
};

/** Mounts the deck editor into host. Returns a function that takes it out again (saving first). */
export function openDeckEditor(host: HTMLElement, deps: DeckEditorDeps): () => void {
  const started = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const store = deps.store ?? defaultStore();
  const state = new EditorState(deps.index, store, deps.timers);
  // Focusable, so that a click on empty space keeps the keys (Escape) inside the editor.
  const root = h('div.de', { role: 'application', 'aria-label': 'Deck editor', tabIndex: -1 });
  const toastEl = h('div.de-toast', { role: 'status', 'aria-live': 'polite', hidden: true });
  let toastTimer: ReturnType<typeof setTimeout> | null = null;
  const ctx: DialogDeps = {
    state,
    images: new ImageCache(deps.images ?? ((ref) => imageUrl(deps.index, ref))),
    reader: new RulesReader(deps.index),
    layer: root,
    toast: (text) => {
      setText(toastEl, text);
      toastEl.hidden = false;
      if (toastTimer !== null) clearTimeout(toastTimer);
      toastTimer = setTimeout(() => (toastEl.hidden = true), 6000);
    },
    folderDecks: deps.folderDecks ?? deps.index,
    download: deps.download ?? ((name, text) => saveFile(text, name, { title: 'Save this deck', kind: name.endsWith('.txt') ? 'Text file' : 'Cockatrice deck' })),
  };
  const disposers: (() => void)[] = [];
  let closed = false;

  const close = (): void => {
    if (closed) return;
    closed = true;
    closePopover();
    void state.saveNow();
    for (const dispose of disposers) dispose();
    state.dispose();
    root.remove();
  };

  root.append(h('p.de-loading', null, 'Opening the deck editor…'));
  host.append(root);

  void (async () => {
    await state.loadPrefs();
    if (state.prefs.lastDeck !== null) await state.open(state.prefs.lastDeck).catch(() => false);
    if (closed) return;
    build(root, ctx, deps, toastEl, disposers, close);
    root.dataset.readyMs = ((typeof performance !== 'undefined' ? performance.now() : Date.now()) - started).toFixed(0);
  })();

  return close;
}

// The editor is fetched when it is opened, and brings the list with it.
learnEvil(evilCards);

function build(root: HTMLElement, ctx: DialogDeps, deps: DeckEditorDeps, toastEl: HTMLElement, disposers: (() => void)[], close: () => void): void {
  const { state } = ctx;
  const db = new DbView(ctx);
  const deckView = new DeckView(ctx);
  const analytics = new AnalyticsView(ctx);
  const sample = new SampleHand(ctx);
  const tokens = new TokensView(ctx);
  const compare = new CompareView(ctx);
  const record = new RecordView(ctx);
  const cut = new CutView(ctx);
  const flash = new FlashView(ctx);
  const combos = new CombosView(ctx);
  const grip = h('div.de-info-grip', { role: 'separator', tabIndex: 0, 'aria-orientation': 'horizontal', 'aria-label': 'Resize the card picture', title: 'Drag down to make the card bigger, up to make it smaller' });
  const info = new CardInfo(ctx, grip);
  const dock = new DeckDock(ctx);
  disposers.push(() => db.dispose(), () => deckView.dispose(), () => analytics.dispose(), () => sample.dispose(), () => tokens.dispose(), () => compare.dispose(), () => record.dispose(), () => cut.dispose(), () => flash.dispose(), () => combos.dispose(), () => info.dispose(), () => dock.dispose());

  // ---- the tabs at the left ----
  const tabBodies: Record<Tab, HTMLElement> = { 'Visual Deck View': deckView.element, 'Visual Database Display': db.element, 'Deck Analytics': analytics.element, 'Sample Hand': sample.element, Tokens: tokens.element, Compare: compare.element, Record: record.element, 'Cut Helper': cut.element, Flashcards: flash.element, Combos: combos.element };
  const tabStrip = h('div.de-tabs', { role: 'tablist', 'aria-label': 'Views' });
  const tabBody = h('div.de-tab-body', { role: 'tabpanel' });
  // As in Cockatrice: an empty deck starts at the database, any other at the deck's pictures.
  let tab: Tab = state.deck.entries.length === 0 ? 'Visual Database Display' : 'Visual Deck View';
  const shownTabs = (): Tab[] => TABS.filter((name) => !state.prefs.hiddenTabs.includes(name));
  if (!shownTabs().includes(tab)) tab = shownTabs()[0] ?? tab;
  ctx.showAnalytics = () => {
    showTab('Deck Analytics');
    // In a narrow window the tabs are on another pane than the button that was pressed.
    showPane('Cards');
  };
  const showTab = (next: Tab, focus = false): void => {
    tab = next;
    // Going to a hidden tab (a shortcut, a new deck) brings it back.
    if (state.prefs.hiddenTabs.includes(next)) state.setPref('hiddenTabs', state.prefs.hiddenTabs.filter((x) => x !== next));
    const shown = shownTabs();
    setChildren(
      tabStrip,
      shown.map((name) => {
        const button = h('button.de-tab', { type: 'button', role: 'tab', tabIndex: name === tab ? 0 : -1, onclick: () => showTab(name, true) }, name);
        button.setAttribute('aria-selected', String(name === tab));
        return button;
      }),
    );
    setChildren(tabBody, [tabBodies[tab]]);
    tabBody.setAttribute('aria-label', tab);
    deckView.setVisible(tab === 'Visual Deck View');
    analytics.setVisible(tab === 'Deck Analytics');
    sample.setVisible(tab === 'Sample Hand');
    tokens.setVisible(tab === 'Tokens');
    compare.setVisible(tab === 'Compare');
    record.setVisible(tab === 'Record');
    cut.setVisible(tab === 'Cut Helper');
    flash.setVisible(tab === 'Flashcards');
    combos.setVisible(tab === 'Combos');
    if (tab === 'Visual Database Display') db.deckChanged();
    if (focus) (Array.from(tabStrip.childNodes) as HTMLElement[])[shown.indexOf(tab)]?.focus();
  };
  tabStrip.addEventListener('keydown', (event: Event) => {
    const key = (event as KeyboardEvent).key;
    if (key !== 'ArrowRight' && key !== 'ArrowLeft') return;
    event.preventDefault();
    const shown = shownTabs();
    showTab(shown[(shown.indexOf(tab) + (key === 'ArrowRight' ? 1 : shown.length - 1)) % shown.length] as Tab, true);
  });
  disposers.push(state.onDeck(() => tab === 'Visual Database Display' && db.deckChanged()));

  // ---- the bar ----
  const savedEl = h('span.de-saved', { role: 'status', title: WHERE_DECKS_LIVE });
  const drawSaved = (): void => {
    setText(savedEl, SAVED_WORDS[state.saved]);
    savedEl.dataset.state = state.saved;
  };
  disposers.push(state.onSaved(drawSaved));
  drawSaved();

  const exportCod = async (): Promise<void> => {
    await state.saveNow();
    await exportFile(ctx, codFileName(state.deck.name), deckAsCod(state.deck));
  };
  const deleteDeck = async (): Promise<void> => {
    const name = state.deck.name === '' ? 'this deck' : '“' + state.deck.name + '”';
    if (!(await confirmDialog(ctx, 'Delete this deck?', 'Delete ' + name + ' ' + DELETED_FROM + '? This cannot be undone.', 'Delete'))) return;
    await state.remove(state.deck.id);
    showTab('Visual Database Display');
  };
  const duplicate = async (): Promise<void> => {
    if (!state.isStored && state.saved === 'empty') return void ctx.toast('This deck is still empty: there is nothing to duplicate.');
    const copy = await state.duplicate(state.deck.id);
    if (!copy) return;
    await state.open(copy.id);
    ctx.toast('You are now editing the copy, “' + copy.name + '”.');
  };
  const newDeck = async (): Promise<void> => {
    await state.newDeck();
    showTab('Visual Database Display');
    db.focusSearch();
  };
  const saveNow = async (): Promise<void> => {
    await state.saveNow();
    ctx.toast(state.saved === 'empty' ? 'Nothing to save yet: the deck is empty.' : WHERE_DECKS_LIVE);
  };

  const sendToPlayer = (): void => void sendDialog(ctx, state.deck, state.decks);

  const deckMenu = (anchor: HTMLElement): void => {
    const items: MenuItem[] = [
      { label: 'New deck', run: () => void newDeck() },
      { label: 'Load deck…', hint: 'Ctrl+O', run: () => openDeckDialog(ctx) },
      { label: 'Save deck', hint: 'Ctrl+S', run: () => void saveNow() },
      { label: 'Save deck as… (duplicate)', run: () => void duplicate() },
      { label: 'Rename deck', run: () => dock.focusName() },
      { label: 'Load deck from clipboard…', hint: 'Ctrl+Shift+V', separator: true, run: () => importDialog(ctx) },
      { label: 'Edit deck as text…', run: () => editAsTextDialog(ctx) },
      { label: 'Save deck to clipboard: Annotated', hint: 'Ctrl+Shift+C', run: () => copyTextDialog(ctx, 'Annotated') },
      { label: 'Save deck to clipboard: Annotated (No set info)', run: () => copyTextDialog(ctx, 'Annotated (No set info)') },
      { label: 'Save deck to clipboard: Not Annotated', run: () => copyTextDialog(ctx, 'Not Annotated') },
      { label: 'Save deck to clipboard: Not Annotated (No set info)', run: () => copyTextDialog(ctx, 'Not Annotated (No set info)') },
      { label: 'Export as a .cod file', hint: 'Ctrl+E', separator: true, run: () => void exportCod() },
      { label: 'Export all my decks', run: () => void exportAll(ctx) },
      { label: 'Send to a player…', separator: true, run: sendToPlayer },
      { label: 'Delete deck…', separator: true, run: () => void deleteDeck() },
      { label: 'Clear all filters', run: () => db.clearAll() },
      { label: 'Close', separator: true, run: () => (close(), deps.onClose()) },
    ];
    menu(ctx, anchor, items);
  };

  // ---- the layout: tabs | card | deck, with bars to drag between them ----
  const main = h('div.de-main', { dataset: { pane: 'Cards' } });
  const applyLayout = (): void => {
    main.style.setProperty?.('--de-info-w', state.prefs.infoWidth + 'px');
    main.style.setProperty?.('--de-deck-w', state.prefs.deckWidth + 'px');
    main.dataset.hidden = state.prefs.hidden.join(' ');
  };
  const setWidth = (key: 'infoWidth' | 'deckWidth', width: number): void => {
    state.setPref(key, Math.max(220, Math.min(640, Math.round(width))));
    applyLayout();
  };
  /** Widens or narrows a column while the pointer is held; `change` says by how much for a move of (dx, dy). */
  const dragWidth = (handle: HTMLElement, key: 'infoWidth' | 'deckWidth', change: (dx: number, dy: number) => number): void => {
    handle.addEventListener('pointerdown', (event: Event) => {
      const e = event as PointerEvent;
      e.preventDefault();
      const from = { x: e.clientX, y: e.clientY };
      const width = state.prefs[key];
      const move = (m: Event): void => setWidth(key, width + change((m as PointerEvent).clientX - from.x, (m as PointerEvent).clientY - from.y));
      const up = (): void => {
        document.removeEventListener('pointermove', move);
        document.removeEventListener('pointerup', up);
        root.classList.remove('de-resizing');
      };
      root.classList.add('de-resizing');
      document.addEventListener('pointermove', move);
      document.addEventListener('pointerup', up);
    });
  };
  const splitter = (key: 'infoWidth' | 'deckWidth', label: string): HTMLElement => {
    const bar = h('div.de-splitter', { role: 'separator', tabIndex: 0, 'aria-orientation': 'vertical', 'aria-label': label, title: 'Drag to resize (or use the arrow keys)' });
    dragWidth(bar, key, (dx) => -dx);
    bar.addEventListener('keydown', (event: Event) => {
      const k = (event as KeyboardEvent).key;
      if (k === 'ArrowLeft') setWidth(key, state.prefs[key] + 20);
      else if (k === 'ArrowRight') setWidth(key, state.prefs[key] - 20);
    });
    return bar;
  };
  // The picture keeps a card's shape, so dragging its height is dragging the column's width.
  dragWidth(grip, 'infoWidth', (_dx, dy) => dy / 1.396);
  grip.addEventListener('keydown', (event: Event) => {
    const k = (event as KeyboardEvent).key;
    if (k !== 'ArrowDown' && k !== 'ArrowUp') return;
    event.preventDefault();
    setWidth('infoWidth', state.prefs.infoWidth + (k === 'ArrowDown' ? 20 : -20));
  });
  const viewMenu = (anchor: HTMLElement): void => {
    const flip = (name: string): void => {
      const hidden = state.prefs.hidden.includes(name) ? state.prefs.hidden.filter((x) => x !== name) : [...state.prefs.hidden, name];
      state.setPref('hidden', hidden);
      applyLayout();
    };
    const flipTab = (name: Tab): void => {
      const hidden = state.prefs.hiddenTabs;
      state.setPref('hiddenTabs', hidden.includes(name) ? hidden.filter((x) => x !== name) : [...hidden, name]);
      showTab(shownTabs().includes(tab) ? tab : (shownTabs()[0] as Tab));
    };
    menu(ctx, anchor, [
      { label: 'Card Info', checked: !state.prefs.hidden.includes('info'), run: () => flip('info') },
      { label: 'Deck', checked: !state.prefs.hidden.includes('deck'), run: () => flip('deck') },
      { label: 'Printing', checked: !state.prefs.hidden.includes('printings'), run: () => flip('printings') },
      ...TABS.map((name, i): MenuItem => {
        const on = !state.prefs.hiddenTabs.includes(name);
        // The last tab left cannot be hidden.
        return { label: name, checked: on, separator: i === 0, disabled: on && shownTabs().length === 1, run: () => flipTab(name) };
      }),
      { label: 'Reset layout', separator: true, run: () => {
        state.setPref('hiddenTabs', DEFAULT_PREFS.hiddenTabs);
        if (!shownTabs().includes(tab)) tab = shownTabs()[0] ?? tab;
        showTab(tab);
        state.setPref('hidden', []);
        state.setPref('infoWidth', DEFAULT_PREFS.infoWidth);
        state.setPref('deckWidth', DEFAULT_PREFS.deckWidth);
        applyLayout();
      } },
    ]);
  };

  // In a narrow window the three parts become tabs.
  const paneStrip = h('div.de-panes', { role: 'tablist', 'aria-label': 'Parts of the editor' });
  const showPane = (pane: (typeof PANES)[number]): void => {
    main.dataset.pane = pane;
    setChildren(
      paneStrip,
      PANES.map((name) => {
        const button = h('button.de-tab', { type: 'button', role: 'tab', onclick: () => showPane(name) }, name);
        button.setAttribute('aria-selected', String(name === pane));
        return button;
      }),
    );
  };

  const deckButton = h('button.btn', { type: 'button', onclick: () => deckMenu(deckButton) }, 'Deck ▾');
  deckButton.setAttribute('aria-haspopup', 'menu');
  const viewButton = h('button.btn', { type: 'button', onclick: () => viewMenu(viewButton) }, 'View ▾');
  viewButton.setAttribute('aria-haspopup', 'menu');
  const bar = h(
    'header.de-bar',
    null,
    h('button.btn.de-close', { type: 'button', title: 'Close the deck editor', onclick: () => (close(), deps.onClose()) }, '← Back'),
    h('h1', null, 'Deck editor'),
    deckButton,
    viewButton,
    h('span.de-bar-sep', { 'aria-hidden': 'true' }),
    h('button.btn', { type: 'button', onclick: () => void newDeck() }, 'New'),
    h('button.btn', { type: 'button', title: 'Open one of your decks, or a copy of a deck from the Cockatrice folder (Ctrl+O)', onclick: () => openDeckDialog(ctx) }, 'Open…'),
    h('button.btn', { type: 'button', title: 'Paste a deck list (Ctrl+Shift+V)', onclick: () => importDialog(ctx) }, 'Import…'),
    h('button.btn', { type: 'button', title: 'Download this deck as a .cod file that Cockatrice opens (Ctrl+E)', onclick: () => void exportCod() }, 'Export .cod'),
    h('button.btn', { type: 'button', title: 'The deck as text, to copy (Ctrl+Shift+C)', onclick: () => copyTextDialog(ctx) }, 'Copy as text'),
    h('button.btn', { type: 'button', title: 'Send one or more of your decks to the other players in your room', onclick: () => sendToPlayer() }, 'Send deck to player'),
    h('span.de-bar-grow'),
    savedEl,
  );

  const left = h('div.de-left', { dataset: { part: 'Cards' } }, tabStrip, tabBody);
  const mid = h('div.de-mid', { dataset: { part: 'Card' } }, info.element);
  const right = h('div.de-right', { dataset: { part: 'Deck' } }, dock.element);
  main.append(left, splitter('infoWidth', 'Resize the card panel'), mid, splitter('deckWidth', 'Resize the deck panel'), right);
  applyLayout();
  showPane('Cards');
  showTab(tab);

  // ---- shortcuts for the whole editor ----
  const onKey = (event: Event): void => {
    const e = event as KeyboardEvent;
    const mod = e.ctrlKey || e.metaKey;
    const target = e.target as HTMLElement | null;
    const tag = target?.tagName?.toLowerCase() ?? '';
    const typing = tag === 'textarea' || (tag === 'input' && target !== db.search && (target as HTMLInputElement).type !== 'checkbox' && (target as HTMLInputElement).type !== 'range');
    const key = e.key.toLowerCase();
    const run = (action: () => void): void => {
      e.preventDefault();
      action();
    };
    if (!mod) {
      // Menus and dialogs keep their own Escape to themselves.
      if (key === 'escape' && !typing && target !== db.search && state.currentRow !== null) run(() => state.setCurrentRow(null));
      if (key === '/' && !typing && target !== db.search) run(() => (showTab('Visual Database Display'), db.focusSearch()));
      return;
    }
    if (e.altKey) return;
    if (key === 'z' && !e.shiftKey && !typing) return run(() => state.undo());
    if ((key === 'y' || (key === 'z' && e.shiftKey)) && !typing) return run(() => state.redo());
    if (key === 's' && !e.shiftKey) return run(() => void saveNow());
    if (key === 'o' && !e.shiftKey) return run(() => openDeckDialog(ctx));
    if (key === 'e' && !e.shiftKey) return run(() => void exportCod());
    if (key === 'f' && !e.shiftKey) return run(() => (showTab('Visual Database Display'), db.focusSearch()));
    if (key === 'v' && e.shiftKey) return run(() => importDialog(ctx));
    if (key === 'c' && e.shiftKey) return run(() => copyTextDialog(ctx, 'Annotated'));
  };
  root.addEventListener('keydown', onKey);

  setChildren(root, [bar, paneStrip, main, h('p.de-foot', null, WHERE_DECKS_LIVE), toastEl]);
  if (tab === 'Visual Database Display') db.focusSearch(false);
}
