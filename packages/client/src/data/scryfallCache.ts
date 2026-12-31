// Real-card art: fetched from Scryfall's public API in the player's own browser, then kept in
// Cache Storage so a card is downloaded once, not every session. Nothing here talks to our server.
//
// Scryfall asks for at most about 10 requests per second to api.scryfall.com, so requests start at
// least `minGapMs` apart. Failures never throw: a network error or rate limit hands back the plain
// URL (an <img> may still load it), and an image Scryfall does not have is null.

import { createShrink, type PictureSize, type Shrink } from './shrinkImage.js';

export interface RemoteImageCache {
  /**
   * What to put in an <img> for a Scryfall image URL: an object URL for the cached image, the URL
   * itself when it could not be fetched and caching was skipped, or null when Scryfall has no such image.
   * `size`: 'table' is a smaller copy, for a card on the table. Default 'full'.
   */
  resolve(url: string, size?: PictureSize): Promise<string | null>;
  /** Revokes the object URLs this cache created. */
  dispose(): void;
}

export interface ScryfallCacheDeps {
  /** Default: `caches` when the browser has it. Pass null to skip persistent caching. */
  cacheStorage?: CacheStorage | null;
  /** Default: `fetch`. */
  fetchImage?: (url: string, init: RequestInit) => Promise<Response>;
  createObjectUrl?: (blob: Blob) => string;
  revokeObjectUrl?: (url: string) => void;
  /** Makes the smaller copy for the table. Default: the browser's own, where it has one. Null: there is only the picture itself. */
  shrink?: Shrink | null;
  /** Minimum time between request starts. Default 110 ms. */
  minGapMs?: number;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  /** Cache Storage bucket name. */
  cacheName?: string;
}

const DEFAULT_CACHE_NAME = 'proxytable-scryfall-v1';

/** What an image URL came to; `blob` when there is a picture in hand. */
interface Found {
  value: string | null;
  blob?: Blob;
}

export function createScryfallCache(deps: ScryfallCacheDeps = {}): RemoteImageCache {
  const storage = deps.cacheStorage === undefined ? (typeof caches === 'undefined' ? null : caches) : deps.cacheStorage;
  const fetchImage = deps.fetchImage ?? ((url: string, init: RequestInit) => fetch(url, init));
  const createUrl = deps.createObjectUrl ?? ((blob: Blob) => URL.createObjectURL(blob));
  const revokeUrl = deps.revokeObjectUrl ?? ((url: string) => URL.revokeObjectURL(url));
  const minGapMs = deps.minGapMs ?? 110;
  const now = deps.now ?? (() => Date.now());
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));

  const shrink = deps.shrink === undefined ? createShrink() : deps.shrink;

  const settled = new Map<string, Promise<Found>>();
  const forTable = new Map<string, Promise<string | null>>();
  const created: string[] = [];
  let nextSlot = 0;
  let disposed = false;

  const openCache = async (): Promise<Cache | null> => {
    if (!storage) return null;
    try {
      return await storage.open(deps.cacheName ?? DEFAULT_CACHE_NAME);
    } catch {
      return null;
    }
  };

  const objectUrl = (blob: Blob): string => {
    const url = createUrl(blob);
    // What was still being fetched or shrunk at `dispose` has nobody left to revoke it.
    if (disposed) revokeUrl(url);
    else created.push(url);
    return url;
  };

  /** Reserves the next request slot synchronously, so concurrent callers queue up in order. */
  const waitForSlot = async (): Promise<void> => {
    const current = now();
    const start = Math.max(current, nextSlot);
    nextSlot = start + minGapMs;
    if (start > current) await sleep(start - current);
  };

  /** `definitive` results are remembered; anything else is retried on the next call. */
  const load = async (url: string): Promise<Found & { definitive: boolean }> => {
    const cache = await openCache();
    try {
      const hit = await cache?.match(url);
      if (hit) return found(await hit.blob());
    } catch {
      // An unreadable cache entry is a miss.
    }

    await waitForSlot();
    let response: Response;
    try {
      response = await fetchImage(url, { mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer' });
    } catch {
      return { value: url, definitive: false };
    }
    if (response.status === 404 || response.status === 422) return { value: null, definitive: true };
    if (!response.ok) return { value: url, definitive: false };

    try {
      await cache?.put(url, response.clone());
    } catch {
      // Out of quota or private mode: show the image, just do not keep it.
    }
    return found(await response.blob());
  };
  const found = (blob: Blob): Found & { definitive: boolean } => ({ value: objectUrl(blob), blob, definitive: true });

  const resolve = (url: string): Promise<Found> => {
    const known = settled.get(url);
    if (known) return known;
    const pending: Promise<Found> = load(url).then(
      (result) => {
        if (!result.definitive) settled.delete(url);
        return result;
      },
      () => {
        settled.delete(url);
        return { value: url };
      },
    );
    settled.set(url, pending);
    return pending;
  };

  return {
    async resolve(url, size = 'full') {
      const made = size === 'table' ? forTable.get(url) : undefined;
      if (made) return made;
      const { value, blob } = await resolve(url);
      if (size === 'full' || !blob || !shrink) return value;
      let copy = forTable.get(url);
      if (!copy) {
        copy = shrink(blob).then(({ table }) => (table === blob ? value : objectUrl(table)));
        forTable.set(url, copy);
      }
      return copy;
    },
    dispose() {
      disposed = true;
      for (const url of created.splice(0)) revokeUrl(url);
      settled.clear();
      forTable.clear();
    },
  };
}
