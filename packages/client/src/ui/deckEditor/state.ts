// The editor's state, apart from any screen: the deck being edited, its undo history, saving it to
// "My decks" a moment after each change, the card being looked at, and the settings that are kept.
import type { CardRef, DeckEntry, DeckList } from '@proxytable/shared';
import type { CardIndex, IndexCard } from '../../data/cardIndex.js';
import type { KeyValueStore } from '../../data/kvStore.js';
import { onDeckReplaced, onDeckFlush, createMyDecks, deckListToStored, emptyDeck, freeName, newDeckId, type MyDecks, type StoredDeck } from '../../data/myDecks.js';
import { RANDOM_ART, setTokenArt, type TokenArt } from '../../data/tokenArt.js';
import { CardDb, preferredRef } from './cardDb.js';
import type { GroupBy, SortKey } from './deckGroups.js';
import { DeckHistory, addCard, addCommander, decrementCard, type CardToAdd, type Change, type ZoneRef, setAllPrintings } from './model.js';

export type SavedState = 'saved' | 'unsaved' | 'saving' | 'failed' | 'empty';

/** What is remembered between visits. */
export interface EditorPrefs {
  dbView: 'Visual' | 'Table';
  dbCardSize: number;
  deckCardSize: number;
  groupBy: GroupBy;
  sortBy: SortKey;
  deckLayout: 'Overlap' | 'Flat';
  infoView: 'Cosmetics' | 'Image' | 'Description' | 'Both';
  /** Widths of the middle and right columns, in pixels. */
  infoWidth: number;
  deckWidth: number;
  panels: { type: string; option: string; hideMain?: boolean; hideRows?: boolean }[];
  includeSideboard: boolean;
  /** The analytics sections folded away. */
  foldedSections: string[];
  /** The zones and groups folded away in the picture view. */
  foldedStacks: string[];
  /** Whether the database tab shows its quick filters. */
  dbRefine: boolean;
  /** The printing chosen for a card name, used whenever that card is added. */
  chosenPrintings: Record<string, { set: string; num: string }>;
  /** The same for tokens alone: games use it when the token is made. */
  tokenArt: Record<string, TokenArt>;
  /** The card combos named for each deck, by the deck's id. */
  combos: Record<string, string[][]>;
  lastDeck: string | null;
  hidden: string[];
  /** Tabs of the left column taken off the strip from the View menu. */
  hiddenTabs: string[];
  /** Whether the deck's comments, format, banner card and tags are unfolded; null until the player chooses (then it goes by the window's height). */
  detailsOpen: boolean | null;
}

export const DEFAULT_PREFS: EditorPrefs = {
  dbView: 'Visual',
  dbCardSize: 100,
  deckCardSize: 100,
  groupBy: 'Main Type',
  sortBy: 'Name',
  deckLayout: 'Overlap',
  infoView: 'Both',
  infoWidth: 300,
  deckWidth: 340,
  panels: [
    { type: 'Mana Curve', option: 'type' },
    { type: 'Mana Base', option: 'combinedBar' },
    { type: 'Mana Devotion', option: 'combinedBar' },
  ],
  includeSideboard: false,
  foldedSections: [],
  foldedStacks: [],
  dbRefine: true,
  chosenPrintings: {},
  tokenArt: {},
  combos: {},
  lastDeck: null,
  hidden: [],
  hiddenTabs: ['Cut Helper', 'Flashcards', 'Combos'],
  detailsOpen: null,
};

const PREFS_KEY = 'deckeditor:prefs';
export const AUTOSAVE_MS = 400;

export interface Timers {
  set: (fn: () => void, ms: number) => unknown;
  clear: (handle: unknown) => void;
  now: () => number;
}
const realTimers: Timers = { set: (fn, ms) => setTimeout(fn, ms), clear: (handle) => clearTimeout(handle as number), now: () => Date.now() };

type Listener = () => void;

export class EditorState {
  readonly db: CardDb;
  readonly decks: MyDecks;
  readonly history = new DeckHistory();
  deck: StoredDeck;
  prefs: EditorPrefs = { ...DEFAULT_PREFS, panels: DEFAULT_PREFS.panels.map((p) => ({ ...p })) };
  saved: SavedState = 'empty';
  /** The card the info panel shows. */
  shown: CardRef | null = null;
  /** The deck row that is current, by its key. */
  currentRow: string | null = null;
  private readonly deckListeners = new Set<Listener>();
  private readonly shownListeners = new Set<Listener>();
  private readonly savedListeners = new Set<Listener>();
  private readonly currentListeners = new Set<Listener>();
  private timer: unknown = null;
  private saving: Promise<void> = Promise.resolve();
  /** True once the deck is among My decks (a new, untouched deck is not). */
  private stored = false;
  private deletingId: string | null = null;
  private offReplaced: () => void = () => {};
  private offFlush: () => void = () => {};

  constructor(
    readonly index: CardIndex,
    readonly store: KeyValueStore,
    private readonly timers: Timers = realTimers,
  ) {
    this.db = new CardDb(index);
    this.decks = createMyDecks(store, timers.now);
    this.deck = emptyDeck('', timers.now());
    // The open deck's file was edited: take it in (Undo goes back), or the next save would undo the edit.
    this.offFlush = onDeckFlush(async () => {
      await this.saveNow();
      // Not stored: the file must wait, or it would replace edits that exist only here.
      if (this.saved === 'failed' || this.saved === 'unsaved') throw new Error('The open deck is not saved yet');
    });
    this.offReplaced = onDeckReplaced((deck) => {
      if (deck.id !== this.deck.id) return;
      // Edited since the folder was looked at: that edit is kept as a deck of its own.
      if (this.saved === 'unsaved' || this.saved === 'saving' || this.saved === 'failed') {
        const mine = this.deck;
        void this.decks.list().then((all) => this.decks.save({ ...mine, id: newDeckId(), name: freeName(mine.name, all.map((d) => d.name)) })).catch((error: unknown) => console.warn('Edited deck not kept', error));
      }
      this.apply({ deck, reason: 'Read the changed deck file' });
    });
  }

  // ---- listening ----

  onDeck(listener: Listener): () => void {
    this.deckListeners.add(listener);
    return () => this.deckListeners.delete(listener);
  }
  onShown(listener: Listener): () => void {
    this.shownListeners.add(listener);
    return () => this.shownListeners.delete(listener);
  }
  onSaved(listener: Listener): () => void {
    this.savedListeners.add(listener);
    return () => this.savedListeners.delete(listener);
  }
  onCurrent(listener: Listener): () => void {
    this.currentListeners.add(listener);
    return () => this.currentListeners.delete(listener);
  }
  private emit(listeners: Set<Listener>): void {
    for (const listener of [...listeners]) listener();
  }

  // ---- settings ----

  async loadPrefs(): Promise<void> {
    const saved = await this.store.get<Partial<EditorPrefs>>(PREFS_KEY).catch(() => undefined);
    if (saved && typeof saved === 'object') this.prefs = { ...this.prefs, ...saved };
    setTokenArt(this.prefs.tokenArt);
  }
  setPref<K extends keyof EditorPrefs>(key: K, value: EditorPrefs[K]): void {
    this.prefs = { ...this.prefs, [key]: value };
    void this.store.set(PREFS_KEY, this.prefs).catch(() => undefined);
  }

  // ---- cards ----

  findCard(ref: Pick<CardRef, 'name' | 'set' | 'num'>): IndexCard | undefined {
    return this.index.findCard({ name: ref.name, set: ref.set, num: ref.num }) ?? this.index.byName.get(ref.name);
  }
  readonly cardOf = (entry: DeckEntry): IndexCard | undefined => this.findCard(entry);

  /** Selects a deck row, or none; the views that mark it are told. */
  setCurrentRow(key: string | null): void {
    if (this.currentRow === key) return;
    this.currentRow = key;
    this.emit(this.currentListeners);
  }

  show(ref: CardRef | null): void {
    if (ref?.name === this.shown?.name && ref?.set === this.shown?.set && ref?.num === this.shown?.num) return;
    this.shown = ref;
    this.emit(this.shownListeners);
  }

  /** The printing a card is added and shown with: the deck's own, else the one last chosen for it, else its first. */
  printingOf(card: IndexCard): CardRef {
    const known = [...this.deck.entries.filter((e) => e.name === card.name), this.prefs.chosenPrintings[card.name]];
    const found = known.find((k) => k && card.printings.some((p) => p.set === k.set && p.num === k.num));
    return found ? { name: card.name, set: found.set, num: found.num } : preferredRef(card);
  }

  /** Uses a printing for a card from now on: the copies in the deck, and any added later. */
  choosePrinting(card: IndexCard, ref: CardRef): void {
    this.setPref('chosenPrintings', { ...this.prefs.chosenPrintings, [card.name]: { set: ref.set, num: ref.num } });
    if (card.isToken) {
      this.setPref('tokenArt', { ...this.prefs.tokenArt, [card.name]: { set: ref.set, num: ref.num } });
      setTokenArt(this.prefs.tokenArt);
    }
    // With no copy to change there is no deck change, but the choice is new all the same.
    if (!this.apply(setAllPrintings(this.deck, card.name, ref.set, ref.num))) this.emit(this.deckListeners);
    this.show({ name: card.name, set: ref.set, num: ref.num });
  }

  /** Every token of this kind made from now on gets one of its printings at random. */
  chooseRandomArt(card: IndexCard): void {
    this.setPref('tokenArt', { ...this.prefs.tokenArt, [card.name]: { ...RANDOM_ART, any: card.printings.map(({ set, num }) => ({ set, num })) } });
    setTokenArt(this.prefs.tokenArt);
    this.emit(this.deckListeners);
  }

  toAdd(card: IndexCard, ref: CardRef = this.printingOf(card)): CardToAdd {
    return { name: card.name, set: ref.set, num: ref.num, isToken: card.isToken };
  }

  // ---- changing the deck ----

  /** Applies the outcome of an operation: records it for undo, redraws, saves a moment later. False when there was nothing to do. */
  apply(change: Change | null): boolean {
    if (!change) return false;
    this.history.record(this.deck, change.reason);
    this.deck = { ...change.deck, updatedAt: this.timers.now() };
    if (change.focus !== undefined) this.currentRow = change.focus;
    this.changed();
    return true;
  }

  add(card: IndexCard, zone: ZoneRef, ref?: CardRef): boolean {
    return this.apply(addCard(this.deck, this.toAdd(card, ref), zone));
  }
  decrement(card: IndexCard, zone: ZoneRef, ref?: CardRef): boolean {
    const wanted = this.toAdd(card, ref);
    // Asked for no printing: the usual one, else whichever the zone holds.
    return this.apply(decrementCard(this.deck, wanted, zone) ?? (ref ? null : decrementCard(this.deck, { ...wanted, set: '', num: '' }, zone)));
  }
  addAsCommander(card: IndexCard, slot?: number): boolean {
    return this.apply(addCommander(this.deck, this.toAdd(card), slot));
  }

  undo(): boolean {
    const deck = this.history.undo(this.deck);
    if (!deck) return false;
    this.deck = { ...deck, updatedAt: this.timers.now() };
    this.changed();
    return true;
  }
  redo(): boolean {
    const deck = this.history.redo(this.deck);
    if (!deck) return false;
    this.deck = { ...deck, updatedAt: this.timers.now() };
    this.changed();
    return true;
  }
  /** Undoes or redoes several steps at once (a click in the history list). */
  travel(kind: 'undo' | 'redo', steps: number): void {
    for (let i = 0; i < steps; i++) if (!(kind === 'undo' ? this.undo() : this.redo())) break;
  }

  private changed(): void {
    this.setSaved('unsaved');
    this.emit(this.deckListeners);
    if (this.timer !== null) this.timers.clear(this.timer);
    this.timer = this.timers.set(() => {
      this.timer = null;
      void this.saveNow();
    }, AUTOSAVE_MS);
  }

  private setSaved(state: SavedState): void {
    if (this.saved === state) return;
    this.saved = state;
    this.emit(this.savedListeners);
  }

  /** Saves the deck now (also called before another deck is opened, and when the editor closes). */
  saveNow(): Promise<void> {
    if (this.timer !== null) {
      this.timers.clear(this.timer);
      this.timer = null;
    }
    if (this.deck.id === this.deletingId || (this.saved !== 'unsaved' && this.saved !== 'failed')) return this.saving;
    const deck = this.deck;
    this.setSaved('saving');
    this.saving = this.saving
      .then(() => this.decks.save(deck))
      .then(
        () => {
          this.stored = true;
          if (this.prefs.lastDeck !== deck.id) this.setPref('lastDeck', deck.id);
          if (this.deck === deck) this.setSaved('saved');
        },
        () => {
          if (this.deck === deck) this.setSaved('failed');
        },
      );
    return this.saving;
  }

  // ---- which deck ----

  private async replace(deck: StoredDeck, stored: boolean): Promise<void> {
    await this.saveNow();
    this.deck = deck;
    this.stored = stored;
    this.history.clear();
    this.currentRow = null;
    this.saved = stored ? 'saved' : 'empty';
    this.emit(this.savedListeners);
    this.emit(this.deckListeners);
    if (stored) this.setPref('lastDeck', deck.id);
  }

  async newDeck(): Promise<void> {
    await this.replace(emptyDeck('', this.timers.now()), false);
  }

  /** Opens one of My decks. False when it is gone. */
  async open(id: string): Promise<boolean> {
    await this.saveNow();
    const deck = await this.decks.load(id);
    if (!deck) return false;
    await this.replace(deck, true);
    return true;
  }

  /** A deck that came from outside (a folder deck, a file, pasted text) becomes a new one of My decks, saved at once. */
  async adopt(list: DeckList, copiedFrom?: string): Promise<StoredDeck> {
    const deck = await this.keep(list, copiedFrom);
    await this.replace(deck, true);
    return deck;
  }

  /** Saves a deck from outside as a new one of My decks, leaving the open deck where it is. */
  async keep(list: DeckList, copiedFrom?: string): Promise<StoredDeck> {
    await this.saveNow();
    const names = (await this.decks.list()).map((d) => d.name);
    const deck = deckListToStored(list, { now: this.timers.now(), name: freeName(list.name, names), ...(copiedFrom !== undefined ? { copiedFrom } : {}) });
    await this.decks.save(deck);
    return deck;
  }

  /** Deletes one of My decks; when it is the open one, a new empty deck takes its place. */
  async remove(id: string): Promise<void> {
    if (id === this.deck.id) {
      if (this.timer !== null) this.timers.clear(this.timer);
      this.timer = null;
      this.deletingId = id;
      try {
        await this.saving;
        if (this.deck.id === id) this.saved = 'empty';
        await this.decks.remove(id);
        // Another deck opened meanwhile stays, with its history.
        if (this.deck.id === id) {
          await this.replace(emptyDeck('', this.timers.now()), false);
          this.setPref('lastDeck', null);
        }
      } catch (error) {
        this.deletingId = null;
        // Still here, with an edit whose autosave was held back.
        if (this.deck.id === id && (this.saved === 'unsaved' || this.saved === 'failed')) void this.saveNow();
        throw error;
      } finally {
        this.deletingId = null;
      }
    } else await this.decks.remove(id);
  }

  async duplicate(id: string): Promise<StoredDeck | undefined> {
    if (id === this.deck.id) await this.saveNow();
    return this.decks.duplicate(id);
  }

  get isStored(): boolean {
    return this.stored;
  }

  dispose(): void {
    this.offReplaced();
    this.offFlush();
    void this.saveNow();
    this.deckListeners.clear();
    this.shownListeners.clear();
    this.savedListeners.clear();
  }
}
