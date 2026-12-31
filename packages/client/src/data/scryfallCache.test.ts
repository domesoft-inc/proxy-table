import { describe, expect, it, vi } from 'vitest';
import { createScryfallCache } from './scryfallCache.js';

const URL_A = 'https://api.scryfall.com/cards/trc/232?format=image&version=normal';
const URL_B = 'https://api.scryfall.com/cards/10e/365?format=image&version=normal';

/** A Map-backed stand-in for Cache Storage. */
function fakeCacheStorage() {
  const entries = new Map<string, Response>();
  const storage = {
    async open() {
      return {
        async match(request: RequestInfo | URL) {
          return entries.get(String(request))?.clone();
        },
        async put(request: RequestInfo | URL, response: Response) {
          entries.set(String(request), response);
        },
      };
    },
  };
  return { storage: storage as unknown as CacheStorage, entries };
}

function imageResponse(body = 'png bytes', status = 200): Response {
  return new Response(status === 200 ? new Blob([body], { type: 'image/jpeg' }) : 'nope', { status });
}

function setup(over: Parameters<typeof createScryfallCache>[0] = {}) {
  const urls: Blob[] = [];
  const revoked: string[] = [];
  const cache = createScryfallCache({
    createObjectUrl: (blob) => {
      urls.push(blob);
      return `blob:scry/${urls.length - 1}`;
    },
    revokeObjectUrl: (url) => {
      revoked.push(url);
    },
    sleep: async () => {},
    ...over,
  });
  return { cache, urls, revoked };
}

describe('createScryfallCache', () => {
  it('fetches an image once, stores it, and serves later requests from the cache', async () => {
    const { storage, entries } = fakeCacheStorage();
    const fetchImage = vi.fn(async () => imageResponse());
    const { cache, urls } = setup({ cacheStorage: storage, fetchImage });

    expect(await cache.resolve(URL_A)).toBe('blob:scry/0');
    expect(await cache.resolve(URL_A)).toBe('blob:scry/0');
    expect(fetchImage).toHaveBeenCalledTimes(1);
    expect(entries.has(URL_A)).toBe(true);
    expect(urls).toHaveLength(1);

    // A fresh session (new in-memory state) reads the stored image without the network.
    const later = setup({ cacheStorage: storage, fetchImage });
    expect(await later.cache.resolve(URL_A)).toBe('blob:scry/0');
    expect(fetchImage).toHaveBeenCalledTimes(1);
  });

  it('shares one request between concurrent calls for the same image', async () => {
    const { storage } = fakeCacheStorage();
    const fetchImage = vi.fn(async () => imageResponse());
    const { cache } = setup({ cacheStorage: storage, fetchImage });
    const [a, b] = await Promise.all([cache.resolve(URL_A), cache.resolve(URL_A)]);
    expect(a).toBe(b);
    expect(fetchImage).toHaveBeenCalledTimes(1);
  });

  it('answers null for an image Scryfall does not have, and remembers that', async () => {
    const { storage } = fakeCacheStorage();
    const fetchImage = vi.fn(async () => imageResponse('', 404));
    const { cache } = setup({ cacheStorage: storage, fetchImage });
    expect(await cache.resolve(URL_A)).toBeNull();
    expect(await cache.resolve(URL_A)).toBeNull();
    expect(fetchImage).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['the request fails', () => vi.fn<() => Promise<Response>>().mockRejectedValueOnce(new TypeError('Failed to fetch'))],
    ['the server errors or rate limits', () => vi.fn<() => Promise<Response>>().mockResolvedValueOnce(imageResponse('', 429))],
  ])('hands back the plain URL when %s, so an <img> can still try, and retries later', async (_name, failing) => {
    const fetchImage = failing().mockResolvedValueOnce(imageResponse());
    const { cache } = setup({ cacheStorage: fakeCacheStorage().storage, fetchImage });
    expect(await cache.resolve(URL_A)).toBe(URL_A);
    expect(await cache.resolve(URL_A)).toBe('blob:scry/0');
  });

  it('queues a burst of requests at least minGapMs apart, and does not wait when idle', async () => {
    let clock = 1_000;
    const sleeps: number[] = [];
    const { cache } = setup({
      cacheStorage: null,
      fetchImage: async () => imageResponse(),
      minGapMs: 100,
      now: () => clock,
      sleep: async (ms) => {
        sleeps.push(ms);
      },
    });
    // Without Cache Storage it still works.
    const urls = await Promise.all([cache.resolve(URL_A), cache.resolve(URL_B), cache.resolve(`${URL_A}&face=back`)]);
    expect(urls).toEqual(['blob:scry/0', 'blob:scry/1', 'blob:scry/2']);
    // Same instant: the second request waits one gap, the third two.
    expect(sleeps).toEqual([100, 200]);

    clock = 10_000;
    await cache.resolve(`${URL_B}&face=back`);
    expect(sleeps).toEqual([100, 200]);
  });

  it('revokes its object URLs on dispose', async () => {
    const { cache, revoked } = setup({ cacheStorage: null, fetchImage: async () => imageResponse() });
    await cache.resolve(URL_A);
    await cache.resolve(URL_B);
    cache.dispose();
    expect(revoked.sort()).toEqual(['blob:scry/0', 'blob:scry/1']);
  });
  it('makes the smaller copy for the table once, and only when asked, and revokes it too', async () => {
    let made = 0;
    const small = new Blob(['small']);
    const { cache, urls, revoked } = setup({ cacheStorage: null, fetchImage: async () => imageResponse(), shrink: async (full) => (made++, { full, table: small }) });
    expect(await cache.resolve(URL_A)).toBe('blob:scry/0');
    expect(made).toBe(0);
    expect(await Promise.all([cache.resolve(URL_A, 'table'), cache.resolve(URL_A, 'table')])).toEqual(['blob:scry/1', 'blob:scry/1']);
    expect(await cache.resolve(URL_A, 'table')).toBe('blob:scry/1');
    expect(made).toBe(1);
    expect(urls[1]).toBe(small);
    cache.dispose();
    expect(revoked.sort()).toEqual(['blob:scry/0', 'blob:scry/1']);
  });

  it('revokes the URL of a picture fetched, or a copy made, only after dispose', async () => {
    let shrunk!: () => void;
    const table = new Blob(['small']);
    const late = setup({ cacheStorage: null, fetchImage: async () => imageResponse(), shrink: (full) => new Promise((done) => (shrunk = () => done({ full, table }))) });
    await late.cache.resolve(URL_A);
    const copy = late.cache.resolve(URL_A, 'table');
    await vi.waitFor(() => expect(shrunk).toBeDefined());
    late.cache.dispose();
    shrunk();
    await copy;
    expect(late.revoked.sort()).toEqual(['blob:scry/0', 'blob:scry/1']);

    let answer!: () => void;
    const slow = setup({ cacheStorage: null, fetchImage: () => new Promise((done) => (answer = () => done(imageResponse()))) });
    const picture = slow.cache.resolve(URL_A);
    await vi.waitFor(() => expect(answer).toBeDefined());
    slow.cache.dispose();
    answer();
    await picture;
    expect(slow.revoked).toEqual(['blob:scry/0']);
  });

  it('gives the table what there is when the picture could not be fetched, or does not exist', async () => {
    const shrink = async (full: Blob) => ({ full, table: full });
    const away = setup({ cacheStorage: null, shrink, fetchImage: async () => Promise.reject(new Error('offline')) });
    expect(await away.cache.resolve(URL_A, 'table')).toBe(URL_A);
    const none = setup({ cacheStorage: null, shrink, fetchImage: async () => imageResponse('', 404) });
    expect(await none.cache.resolve(URL_A, 'table')).toBeNull();
  });
});
