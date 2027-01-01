// Card art. Custom cards use the player's own `pics\CUSTOM` files (shown through object URLs, or in the
// desktop app through addresses of copies the shell made; never uploaded). Real cards use Scryfall by set and collector number (through a browser-side cache).
// A custom card with no art is `null`, never a Scryfall lookup: Scryfall has no such card.
import { customImageCandidates, imageFileName, type CardRef } from '@proxytable/shared';
import {
  findDirectory,
  findEntry,
  listDirectory,
  type DirHandleLike,
  type DirListing,
  type FileHandleLike,
} from '../fs/cockatriceFolder.js';
import type { CardIndex, IndexCard } from './cardIndex.js';
import { normalizeCollectorNumber } from './collectorNumber.js';
import type { RemoteImageCache } from './scryfallCache.js';
import { createShrink, type PictureSize, type Shrink } from './shrinkImage.js';

/** Where an index finds card art. Created by `loadIndex`; one per index. */
export interface ImageStore {
  /**
   * An object URL (in the desktop app, an address of the shell's) for a custom card's art in `pics\CUSTOM`, or null when there is none. `names` are
   * tried in order, each as written and trimmed; the folders named by `sets` are searched before all
   * the other folders. A lookup that finishes (hit or miss) is remembered. It never rejects: a read
   * error (file locked, permission lost) gives null and is not remembered, so the next call retries.
   * `size`: which copy of it; default the one to read it by.
   */
  customArt(names: readonly string[], sets: readonly string[], size?: PictureSize): Promise<string | null>;
  /** What to display for a Scryfall image URL; see `RemoteImageCache.resolve`. */
  remote(url: string, size?: PictureSize): Promise<string | null>;
  /** Forgets remembered lookups so art added or changed on disk is noticed. Existing URLs stay valid. */
  refresh(): void;
  /** Revokes every object URL this store made, and releases the remote cache. */
  dispose(): void;
}

export interface ImageStoreOptions {
  /** The Cockatrice data folder; its `pics\CUSTOM` is searched. Null: no local art. */
  root: DirHandleLike | null;
  /** Default: none (Scryfall URLs are returned as they are). */
  remote?: RemoteImageCache | null;
  /** Gives the pictures to show for a file: copies no larger than they are shown. Default: the browser's own, where it has one. Null: files are shown as they are. */
  shrink?: Shrink | null;
  createObjectUrl?: (blob: Blob) => string;
  revokeObjectUrl?: (url: string) => void;
}

const byName = (a: string, b: string): number => a.localeCompare(b, 'en', { sensitivity: 'base', numeric: true });

/** Where a picture is, in each size. */
type Urls = Readonly<Record<PictureSize, string>>;

export function createImageStore(options: ImageStoreOptions): ImageStore {
  const createUrl = options.createObjectUrl ?? ((blob: Blob) => URL.createObjectURL(blob));
  const revokeUrl = options.revokeObjectUrl ?? ((url: string) => URL.revokeObjectURL(url));
  const remote = options.remote ?? null;
  const shrink = options.shrink === undefined ? createShrink() : options.shrink;

  let customRoot: Promise<DirHandleLike | null> | undefined;
  let listings = new Map<string, Promise<DirListing>>();
  let lookups = new Map<string, Promise<Urls | null>>();
  /** Object URLs by file identity: path, modified time and size, so an edited file gets a new one. */
  const urls = new Map<string, Urls | Promise<Urls>>();

  const reset = (): void => {
    customRoot = undefined;
    listings = new Map();
    lookups = new Map();
  };

  // A failed read must not stay in these memos, or one transient error would stick until `refresh()`.
  const picsCustom = (): Promise<DirHandleLike | null> => {
    if (!customRoot) {
      const attempt = options.root ? findDirectory(options.root, 'pics', 'CUSTOM') : Promise.resolve(null);
      customRoot = attempt;
      attempt.catch(() => {
        if (customRoot === attempt) customRoot = undefined;
      });
    }
    return customRoot;
  };

  const listAt = (path: string, dir: DirHandleLike): Promise<DirListing> => {
    let listing = listings.get(path);
    if (!listing) {
      const attempt = listDirectory(dir);
      listing = attempt;
      listings.set(path, attempt);
      attempt.catch(() => {
        if (listings.get(path) === attempt) listings.delete(path);
      });
    }
    return listing;
  };

  /** Follows `a/b/c.jpg` through cached listings, ignoring letter case; null if any step is missing. */
  async function resolveFile(relativePath: string): Promise<{ path: string; handle: FileHandleLike } | null> {
    let dir = await picsCustom();
    if (!dir) return null;
    const segments = relativePath.split('/');
    let path = '';
    for (const [position, segment] of segments.entries()) {
      const entry = findEntry(await listAt(path, dir), segment);
      if (!entry) return null;
      path = path === '' ? entry.name : `${path}/${entry.name}`;
      if (position === segments.length - 1) return entry.kind === 'file' ? { path, handle: entry } : null;
      if (entry.kind !== 'directory') return null;
      dir = entry;
    }
    return null;
  }

  /** The `pics\CUSTOM` sub-folders to search: the card's own sets first, then the rest A to Z. */
  async function foldersFor(sets: readonly string[]): Promise<string[]> {
    const dir = await picsCustom();
    if (!dir) return [];
    const listing = await listAt('', dir);
    const ordered: string[] = [];
    const seen = new Set<string>();
    const add = (name: string): void => {
      const key = name.toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      ordered.push(name);
    };
    for (const set of sets) {
      const entry = findEntry(listing, imageFileName(set));
      if (entry?.kind === 'directory') add(entry.name);
    }
    const all = [...listing.values()].filter((entry) => entry.kind === 'directory').map((entry) => entry.name);
    for (const name of all.sort(byName)) add(name);
    return ordered;
  }

  async function urlFor(hit: { path: string; handle: FileHandleLike }): Promise<Urls> {
    if (hit.handle.copies) {
      try {
        // Not kept in `urls`: they are addresses, with nothing to revoke, and a changed file gets others.
        return await hit.handle.copies();
      } catch {
        // The file is read and its copies are made here, as in a browser.
      }
    }
    const file = await hit.handle.getFile();
    const identity = `${hit.path}|${file.lastModified}|${file.size}`;
    let url = urls.get(identity);
    if (url === undefined) {
      // Remembered while it is being made, so two askers of one picture share the work.
      const one = (blob: Blob): Urls => {
        const only = createUrl(blob);
        return { full: only, table: only };
      };
      url = shrink ? shrink(file).then(({ full, table }) => (table === full ? one(full) : { full: createUrl(full), table: createUrl(table) })) : one(file);
      urls.set(identity, url);
      if (url instanceof Promise) void url.then((made) => urls.get(identity) === url && urls.set(identity, made));
    }
    return url;
  }

  async function findCustomArt(names: readonly string[], sets: readonly string[]): Promise<Urls | null> {
    const variants: string[] = [];
    for (const name of names) {
      for (const variant of [name, name.trim()]) {
        if (variant !== '' && !variants.includes(variant)) variants.push(variant);
      }
    }
    // One unreadable folder must not hide art that sits in another: each folder is tried on its own.
    // If nothing is found and some folder failed, the miss may be a read error, so it is thrown (and
    // therefore not remembered) instead of being answered as "no art".
    let failure: unknown;
    let failed = false;
    for (const folder of await foldersFor(sets)) {
      try {
        for (const name of variants) {
          for (const candidate of customImageCandidates(name, folder)) {
            const hit = await resolveFile(candidate);
            if (hit) return await urlFor(hit);
          }
        }
      } catch (error) {
        if (!failed) failure = error;
        failed = true;
      }
    }
    if (failed) throw failure;
    return null;
  }

  return {
    async customArt(names, sets, size = 'full') {
      const key = `${names.join('\u0000')}\u0001${sets.join('\u0000')}`;
      const known = lookups.get(key);
      if (known) return (await known)?.[size] ?? null;
      // Hits and true misses stay remembered; a lookup that hit an I/O error is forgotten, so the
      // next call tries again, and answers null (text face) for now.
      const attempt: Promise<Urls | null> = findCustomArt(names, sets).catch(() => {
        if (lookups.get(key) === attempt) lookups.delete(key);
        return null;
      });
      lookups.set(key, attempt);
      return (await attempt)?.[size] ?? null;
    },
    remote(url, size) {
      return remote ? remote.resolve(url, size) : Promise.resolve(url);
    },
    refresh: reset,
    dispose() {
      const revoke = (made: Urls): void => new Set(Object.values(made)).forEach((url) => revokeUrl(url));
      for (const made of urls.values()) {
        if (made instanceof Promise) void made.then(revoke, () => undefined);
        else revoke(made);
      }
      urls.clear();
      reset();
      remote?.dispose();
    },
  };
}

// ---- Choosing the image for a card ----

/** Layouts whose back face Scryfall serves with `face=back`. */
const TWO_FACED = new Set(['transform', 'modal_dfc', 'double_faced_token']);

/**
 * The Scryfall image URL for a printing: `https://api.scryfall.com/cards/<set>/<number>`, the
 * `normal` size. Scryfall answers with a redirect to the image file, so it works as an <img> source.
 */
export function scryfallImageUrl(set: string, num: string, options: { back?: boolean } = {}): string {
  const code = encodeURIComponent(set.trim().toLowerCase());
  const number = encodeURIComponent(normalizeCollectorNumber(num));
  const url = `https://api.scryfall.com/cards/${code}/${number}?format=image&version=normal`;
  return options.back ? `${url}&face=back` : url;
}

/** The set and number to ask Scryfall for: what the deck line says, else the card's first printing. */
function scryfallTarget(card: IndexCard, ref: CardRef, customSets: { has(set: string): boolean }): { set: string; num: string } | null {
  const set = ref.set.trim();
  const num = ref.num.trim();
  if (set !== '' && num !== '') return { set, num };
  const printing = card.printings.find((p) => p.set.trim() !== '' && p.num.trim() !== '' && !customSets.has(p.set.trim().toLowerCase()));
  return printing ? { set: printing.set.trim(), num: printing.num.trim() } : null;
}

/**
 * A deck line with the printing this player sees for it: what the line says, else the first printing
 * their own database has. Said to the server, so that everyone at the table sees the same one.
 */
export function withPrinting(index: Pick<CardIndex, 'findCard'>, ref: CardRef): CardRef {
  if (ref.set.trim() !== '' && ref.num.trim() !== '') return ref;
  const set = ref.set.trim().toLowerCase();
  const known = (index.findCard(ref)?.printings ?? []).filter((p) => p.set.trim() !== '' && p.num.trim() !== '');
  const printing = known.find((p) => p.set.trim().toLowerCase() === set) ?? (set === '' ? known[0] : undefined);
  return printing ? { ...ref, set: printing.set.trim(), num: printing.num.trim() } : ref;
}

/**
 * Whether this player's own database has that printing of a card, as another player's deck names it.
 * One it does not have may be the other's homemade version, whose set and number nobody else is told:
 * the card is then shown as this player has it. The set decides: a real set's picture is fetched by set
 * and number whether or not this database, perhaps an older one, lists that very number.
 */
export function knowsPrinting(index: Pick<CardIndex, 'findCard' | 'customSets'>, name: string, print: { set: string; num: string }): boolean {
  const set = print.set.trim().toLowerCase();
  if (set === '' || index.customSets.has(set)) return true;
  return [index.findCard({ name, ...print }), index.findCard({ name, set: '', num: '' })].some((card) => card?.printings.some((p) => p.set.trim().toLowerCase() === set));
}

/** Appends `value` unless it is blank or already there. */
function pushUnique(list: string[], value: string | undefined): void {
  if (value !== undefined && value.trim() !== '' && !list.includes(value)) list.push(value);
}

/**
 * What to show for a card: a custom card's local art (an object URL), a real card's Scryfall image
 * (an object URL from the cache, or the Scryfall URL itself), or null for no image (the caller draws
 * a text face). It never rejects: a read error on a custom card's art is null (and retried on the next
 * call), and a failing real-card cache falls back to the plain Scryfall URL. A card counts as custom when the index flags it, or when its set is one of the custom
 * sets, in which case it never goes to Scryfall.
 * `size`: which copy, where the picture has more than one.
 */
export async function imageUrl(index: CardIndex, ref: CardRef, size: PictureSize = 'full'): Promise<string | null> {
  const card = index.findCard(ref);
  const refSet = ref.set.trim().toLowerCase();
  const isCustom = card?.isCustom === true || (refSet !== '' && index.customSets.has(refSet));

  if (isCustom) {
    const names: string[] = [];
    pushUnique(names, card?.name);
    pushUnique(names, ref.name);
    const sets: string[] = [];
    pushUnique(sets, ref.set.trim());
    for (const printing of card?.printings ?? []) pushUnique(sets, printing.set.trim());
    try {
      return await index.images.customArt(names, sets, size);
    } catch {
      return null;
    }
  }

  // A card this database does not know is not looked up: Scryfall would answer 404 for a custom or
  // misspelled name, and the text face already says "missing in your database".
  if (card === undefined) return null;
  const target = scryfallTarget(card, ref, index.customSets);
  if (!target) return null;
  const back = card.side === 'back' && TWO_FACED.has(card.layout);
  // Scryfall keeps tokens in their own sets: "t" plus the parent set code.
  const set = card.isToken ? `t${target.set}` : target.set;
  const url = scryfallImageUrl(set, target.num, { back });
  try {
    return await index.images.remote(url, size);
  } catch {
    return url;
  }
}
