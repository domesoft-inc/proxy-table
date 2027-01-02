// The in-browser card index: every card from the player's Cockatrice folder, looked up by name or by
// set and collector number, plus their decks and card art.
//
// Parsing `cards.xml` (60 MB) takes several seconds, so each source file is parsed once (in a Web
// Worker) and the cards are saved in IndexedDB, keyed by the file's modified time and size; a file is
// parsed again only when one of those changes. In the desktop app the shell does this work instead
// (`LoadIndexDeps.readPacked`).
import {
  buildNameIndex,
  parseCod,
  type Card,
  type CardRef,
  type DeckEntry,
  type DeckList,
} from '@proxytable/shared';
import {
  findDirectory,
  findEntry,
  listDirectory,
  resolveCockatriceRoot,
  type DirHandleLike,
  type FileHandleLike,
} from '../fs/cockatriceFolder.js';
import { unpackCards } from './cardPack.js';
import { cardWords, type CardWords } from './cardWords.js';
import { normalizeCollectorNumber } from './collectorNumber.js';
import { createImageStore, type ImageStore } from './imageResolver.js';
import { defaultStore, type KeyValueStore } from './kvStore.js';
import { createMyDecks, myDeckFile, myDeckId, storedToDeckList } from './myDecks.js';
import { createScryfallCache, type RemoteImageCache } from './scryfallCache.js';
import { createDefaultParser, type FileParser } from './workerParser.js';

/**
 * Bump when `parseCardDatabase` or the `Card` shape changes in a way that makes saved parses wrong;
 * every saved file is then parsed again once. The desktop app's shell reads the same files: change
 * packages/desktop/src-tauri/src/cards/parse.rs alike and raise its `PARSER_VERSION`.
 */
export const CACHE_VERSION = 2;

/** What identifies a version of a file without reading it. A `File` satisfies this. */
export interface FileSignature {
  lastModified: number;
  size: number;
}

/** The cache key for a file at a given version. Changes whenever the modified time or size does. */
export function cacheKey(path: string, signature: FileSignature): string {
  return `v${CACHE_VERSION}|${path}|${signature.lastModified}|${signature.size}`;
}

/** A card plus where it came from: `isCustom` is true for cards read from `customsets\*.xml`. */
export interface IndexCard extends Card {
  isCustom: boolean;
}

/** The `bySetNum` key for a printing: set and collector number, ignoring case and leading zeros. */
export function setNumKey(set: string, num: string): string {
  return `${set.trim().toLowerCase()}|${normalizeCollectorNumber(num)}`;
}

/** The `CardRef` (what the server is told) for a deck line. Name, set and number stay as written. */
export function cardRefForEntry(entry: DeckEntry): CardRef {
  return { name: entry.name, set: entry.set, num: entry.num };
}

export interface DeckFileInfo {
  /** The file name inside `decks\`, to pass to `loadDeck`. */
  file: string;
  /** The file name without `.cod`. */
  name: string;
  /** 'mine' for a deck built in the deck editor and kept in this browser; absent for a file of the decks folder. */
  source?: 'mine';
}

/** A deck that could not be read, or has no cards (an empty or cut-off file). */
export class DeckLoadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DeckLoadError';
  }
}

export interface CardIndex {
  /** Every card by its exact name. Custom sets come first, so a custom card wins a shared name. */
  byName: Map<string, IndexCard>;
  /** Every printing by `setNumKey(set, num)`. First card wins if two faces share a printing. */
  bySetNum: Map<string, IndexCard>;
  /** Lower-case names of the sets that appear in the custom set files. */
  customSets: ReadonlySet<string>;
  /** Problems that did not stop the load (a missing file, an unreadable set, a cache failure). */
  warnings: readonly string[];
  /**
   * The card a `CardRef` means: by set and number first (so a deck line for the real Sol Ring finds
   * the real one even though a custom Sol Ring exists), then by name, exactly or trimmed.
   */
  findCard(ref: CardRef): IndexCard | undefined;
  listDecks(): Promise<DeckFileInfo[]>;
  /** Reads and parses a deck. Rejects with `DeckLoadError` for a missing file or a deck with no cards. */
  loadDeck(file: string): Promise<DeckList>;
  /** The pictures in the folder's `playmats` folder, by file name without its ending. */
  listPlaymats?(): Promise<{ name: string; read(): Promise<Blob> }[]>;
  /** Card art; see `imageUrl`. */
  images: ImageStore;
  /** Frees object URLs and cached lookups. Call before dropping the index (for example before reloading). */
  dispose(): void;
}

const PICTURES: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif' };

export interface LoadIndexDeps {
  /** Where parsed files are saved. Default: IndexedDB. */
  store?: KeyValueStore;
  /** Default: a Web Worker. A parser passed in is not closed by `loadIndex`. */
  parser?: FileParser;
  /**
   * Has one file of the folder read and parsed elsewhere, by its path (`cards.xml`,
   * `customsets/Thicket.xml`), and hands over the packed cards (cardPack.ts). The desktop app's shell
   * does this (desktop/cardLists.ts). Where it fails, the file is read here as if there were none.
   */
  readPacked?: (path: string) => Promise<ArrayBuffer>;
  /** Real-card art source. Default: Scryfall through Cache Storage. Pass null for plain Scryfall URLs. */
  remote?: RemoteImageCache | null;
  createObjectUrl?: (blob: Blob) => string;
  revokeObjectUrl?: (url: string) => void;
}

/** What is saved for one source file. */
interface SavedParse {
  key: string;
  cards: Card[];
}

const savedParseKey = (path: string): string => `parsed:${path}`;

interface Source {
  path: string;
  handle: FileHandleLike;
  custom: boolean;
}

const compareNames = (a: string, b: string): number => a.localeCompare(b, 'en', { sensitivity: 'base', numeric: true });

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Orders the files to read: custom sets (by name), then `cards.xml`, then `tokens.xml`. */
async function findSources(dataRoot: DirHandleLike, warnings: string[]): Promise<Source[]> {
  const listing = await listDirectory(dataRoot);
  const sources: Source[] = [];

  const customDir = findEntry(listing, 'customsets');
  if (customDir?.kind === 'directory') {
    const files = [...(await listDirectory(customDir)).values()]
      .filter((entry): entry is FileHandleLike => entry.kind === 'file' && /\.xml$/i.test(entry.name))
      .sort((a, b) => compareNames(a.name, b.name));
    for (const handle of files) sources.push({ path: `customsets/${handle.name}`, handle, custom: true });
  }

  for (const name of ['cards.xml', 'tokens.xml']) {
    const entry = findEntry(listing, name);
    if (entry?.kind === 'file') sources.push({ path: name, handle: entry, custom: false });
    else warnings.push(`${name} was not found in the Cockatrice folder, so its cards will be missing.`);
  }
  return sources;
}

/**
 * Makes the index's cards out of parsed ones, for as long as one load lasts, with what they have in
 * common held once (cardWords.ts).
 */
export function cardSharer({ one, colors }: CardWords = cardWords()): (card: Card, isCustom: boolean) => IndexCard {
  return (card, isCustom) => {
    const made: IndexCard = {
      ...card,
      typeLine: one(card.typeLine),
      mainType: one(card.mainType),
      manaCost: one(card.manaCost),
      layout: one(card.layout),
      side: one(card.side) as Card['side'],
      colors: colors(card.colors),
      colorIdentity: colors(card.colorIdentity),
      printings: card.printings.map((p) => {
        const printing = { ...p, set: one(p.set), num: one(p.num) };
        if (p.rarity !== undefined) printing.rarity = one(p.rarity);
        return printing;
      }),
      isCustom,
    };
    if (card.pt !== undefined) made.pt = one(card.pt);
    return made;
  };
}

/**
 * Reads the Cockatrice folder into a `CardIndex`. `root` is the folder the player picked (the data
 * folder itself, or the `Cockatrice` folder above it). `onProgress` gets short status lines, for
 * example `Parsing cards.xml 40%` or `Using saved customsets/Thicket.xml (120 cards)`.
 * Rejects with `NotCockatriceFolderError` for the wrong folder, or an Error when no cards were found.
 */
export async function loadIndex(
  root: DirHandleLike,
  onProgress: (status: string) => void,
  deps: LoadIndexDeps = {},
): Promise<CardIndex> {
  const store = deps.store ?? defaultStore();
  const ownParser = deps.parser === undefined;
  const parser = deps.parser ?? createDefaultParser();
  const warnings: string[] = [];

  onProgress('Looking through the Cockatrice folder...');
  const dataRoot = await resolveCockatriceRoot(root);
  const sources = await findSources(dataRoot, warnings);

  let cacheWarned = false;
  const warnAboutCache = (action: string, error: unknown): void => {
    if (cacheWarned) return;
    cacheWarned = true;
    warnings.push(`Could not ${action} the saved card cache (${describeError(error)}); every start will be slower.`);
  };

  // Asked for all at once: they are read beside one another, and the packed cards of all are small.
  // Paths are those of the picked folder, so not when the data folder is one further down.
  const { readPacked } = deps;
  const packed = new Map(
    readPacked && dataRoot === root
      ? sources.map((source) => [source.path, Promise.resolve().then(() => readPacked(source.path)).catch(() => null)] as const)
      : [],
  );
  const words = cardWords();

  /** The cards as the shell read them; null when it did not, or handed over something else. */
  async function loadPacked(source: Source): Promise<IndexCard[] | null> {
    const waiting = packed.get(source.path);
    if (!waiting) return null;
    onProgress(`Reading ${source.path}...`);
    const bytes = await waiting;
    packed.delete(source.path);
    if (!bytes) return null;
    let cards: IndexCard[];
    try {
      cards = unpackCards(bytes, source.custom, words);
    } catch {
      return null;
    }
    // What an earlier version, or a start without the shell, saved of this file is of no more use.
    void Promise.resolve().then(() => store.del(savedParseKey(source.path))).catch(() => undefined);
    if (cards.length === 0) warnings.push(`${source.path} contains no cards.`);
    return cards;
  }

  async function loadSource(source: Source): Promise<Card[]> {
    let file: File;
    try {
      file = await source.handle.getFile();
    } catch (error) {
      warnings.push(`Could not read ${source.path}: ${describeError(error)}`);
      return [];
    }

    const key = cacheKey(source.path, file);
    let saved: SavedParse | undefined;
    try {
      saved = await store.get<SavedParse>(savedParseKey(source.path));
    } catch (error) {
      warnAboutCache('read', error);
    }
    if (saved && saved.key === key && Array.isArray(saved.cards)) {
      onProgress(`Using saved ${source.path} (${saved.cards.length.toLocaleString('en-US')} cards)`);
      return saved.cards;
    }

    onProgress(`Parsing ${source.path}...`);
    let lastPercent = -1;
    let cards: Card[];
    try {
      cards = await parser.parse(file, source.path, (fraction) => {
        const percent = Math.min(100, Math.floor(fraction * 100));
        if (percent !== lastPercent) {
          lastPercent = percent;
          onProgress(`Parsing ${source.path} ${percent}%`);
        }
      });
    } catch (error) {
      warnings.push(`Could not parse ${source.path}: ${describeError(error)}`);
      return [];
    }
    if (cards.length === 0) {
      warnings.push(`${source.path} contains no cards.`);
      return cards;
    }
    try {
      await store.set(savedParseKey(source.path), { key, cards } satisfies SavedParse);
    } catch (error) {
      warnAboutCache('write', error);
    }
    return cards;
  }

  const custom: IndexCard[] = [];
  const real: IndexCard[] = [];
  const share = cardSharer(words);
  try {
    for (const source of sources) {
      const target = source.custom ? custom : real;
      const read = await loadPacked(source);
      if (read) {
        for (const card of read) target.push(card);
        continue;
      }
      const cards = await loadSource(source);
      for (const card of cards) target.push(share(card, source.custom));
    }
  } finally {
    if (ownParser) parser.close();
  }

  if (custom.length + real.length === 0) {
    throw new Error(
      `No cards found in the Cockatrice folder "${dataRoot.name}". ${warnings.join(' ')}`.trim(),
    );
  }
  onProgress('Building the card index...');

  // Custom sets first: with `buildNameIndex` the first card of a name wins, so custom shadows real.
  const everyCard = custom.concat(real);
  const byName = buildNameIndex(everyCard) as Map<string, IndexCard>;
  const bySetNum = new Map<string, IndexCard>();
  for (const card of everyCard) {
    for (const printing of card.printings) {
      if (printing.set.trim() === '' || printing.num.trim() === '') continue;
      const key = setNumKey(printing.set, printing.num);
      if (!bySetNum.has(key)) bySetNum.set(key, card);
    }
  }
  const customSets = new Set<string>();
  for (const card of custom) {
    for (const printing of card.printings) {
      if (printing.set.trim() !== '') customSets.add(printing.set.trim().toLowerCase());
    }
  }

  let trimmedNames: Map<string, IndexCard> | undefined;
  const byTrimmedName = (name: string): IndexCard | undefined => {
    if (!trimmedNames) {
      trimmedNames = new Map();
      for (const [key, card] of byName) {
        const loose = key.trim();
        if (!trimmedNames.has(loose)) trimmedNames.set(loose, card);
      }
    }
    return trimmedNames.get(name);
  };

  const sameName = (a: string, b: string): boolean => a === b || a.trim() === b.trim();

  const images = createImageStore({
    root: dataRoot,
    remote: deps.remote === undefined ? defaultRemoteCache(deps) : deps.remote,
    ...(deps.createObjectUrl && { createObjectUrl: deps.createObjectUrl }),
    ...(deps.revokeObjectUrl && { revokeObjectUrl: deps.revokeObjectUrl }),
  });

  const stem = (fileName: string): string => fileName.replace(/\.cod$/i, '');

  const index: CardIndex = {
    byName,
    bySetNum,
    customSets,
    warnings,

    findCard(ref) {
      if (ref.set.trim() !== '' && ref.num.trim() !== '') {
        const printed = bySetNum.get(setNumKey(ref.set, ref.num));
        if (printed && sameName(printed.name, ref.name)) return printed;
      }
      return byName.get(ref.name) ?? byName.get(ref.name.trim()) ?? byTrimmedName(ref.name.trim());
    },

    async listDecks() {
      const folder = await findDirectory(dataRoot, 'decks');
      if (!folder) return [];
      return [...(await listDirectory(folder)).values()]
        .filter((entry) => entry.kind === 'file' && /\.cod$/i.test(entry.name))
        .map((entry) => ({ file: entry.name, name: stem(entry.name) }))
        .sort((a, b) => compareNames(a.name, b.name));
    },

    async listPlaymats() {
      const folder = await findDirectory(dataRoot, 'playmats');
      if (!folder) return [];
      return [...(await listDirectory(folder)).values()].flatMap((entry) => {
        const type = PICTURES[/\.(\w+)$/.exec(entry.name)?.[1]?.toLowerCase() ?? ''];
        return entry.kind !== 'file' || !type ? [] : [{ name: entry.name.replace(/\.\w+$/, ''), read: async () => new Blob([await (await entry.getFile()).arrayBuffer()], { type }) }];
      });
    },

    async loadDeck(file) {
      const folder = await findDirectory(dataRoot, 'decks');
      const entry = folder ? findEntry(await listDirectory(folder), file) : undefined;
      if (!entry || entry.kind !== 'file') {
        throw new DeckLoadError(`The deck file "${file}" was not found in the decks folder.`);
      }
      const deck = parseCod(await (await entry.getFile()).text());
      if (deck.entries.length === 0) {
        throw new DeckLoadError(
          `The deck "${file}" has no cards. The file may be empty or cut off, or it is not a Cockatrice deck.`,
        );
      }
      if (deck.name === '') deck.name = stem(entry.name);
      return deck;
    },

    images,
    dispose() {
      images.dispose();
    },
  };

  const customCount = custom.length;
  const withMine = withMyDecks(index, store);
  onProgress(`Indexed ${byName.size.toLocaleString('en-US')} cards (${customCount.toLocaleString('en-US')} custom).`);
  return withMine;
}

const MERGED = Symbol('with my decks');

/**
 * The index with the decks built in the deck editor ("My decks", kept in this browser) listed before
 * the folder's and read by the same two calls, so the lobby plays one exactly as it plays a deck
 * file. A deck of the player's own is listed with source 'mine' and a file name starting "my-deck:".
 * Wrapping an index twice changes nothing.
 */
export function withMyDecks(index: CardIndex, store: KeyValueStore = defaultStore()): CardIndex {
  if ((index as { [MERGED]?: true })[MERGED]) return index;
  const mine = createMyDecks(store);
  const merged: CardIndex & { [MERGED]: true } = {
    ...index,
    [MERGED]: true,
    async listDecks() {
      const own = await mine.list().catch(() => []);
      const folder = await index.listDecks();
      return [...own.map((d): DeckFileInfo => ({ file: myDeckFile(d.id), name: d.name === '' ? 'Untitled deck' : d.name, source: 'mine' })), ...folder];
    },
    async loadDeck(file) {
      const id = myDeckId(file);
      if (id === null) return index.loadDeck(file);
      const deck = await mine.load(id);
      if (!deck) throw new DeckLoadError('That deck is no longer among My decks in this browser.');
      const list = storedToDeckList(deck);
      if (list.name === '') list.name = 'Untitled deck';
      return list;
    },
  };
  return merged;
}

/**
 * The browser's real-card art cache. Cache Storage exists only on https and localhost; on a plain
 * http address the cache keeps images for the session only, still fetching one at a time. Outside a
 * browser there is none (plain URLs are used).
 */
function defaultRemoteCache(deps: LoadIndexDeps): RemoteImageCache | null {
  if (typeof caches === 'undefined' && typeof document === 'undefined') return null;
  return createScryfallCache({
    ...(deps.createObjectUrl && { createObjectUrl: deps.createObjectUrl }),
    ...(deps.revokeObjectUrl && { revokeObjectUrl: deps.revokeObjectUrl }),
  });
}
