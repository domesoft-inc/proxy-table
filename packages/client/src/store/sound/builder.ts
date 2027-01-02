// Has sounds made without holding up the page: in a Web Worker, started when the first sound is
// needed. Where there is no worker, or it fails to start, the page makes them itself, never at the
// moment one is asked for and one at a time, so that it can draw and answer clicks in between.
import type { SoundRequest, Take } from './render.js';

/** What the page sends to the worker. */
export interface BuildRequest {
  id: number;
  request: SoundRequest;
}

/** What the worker sends back; `made` is null when the sound cannot be made. */
export interface BuildReply {
  id: number;
  made: Take | null;
}

export type BuildSound = (request: SoundRequest) => Promise<Take | null>;

export interface Builder extends BuildSound {
  /**
   * Gives up everything asked for and not yet made: the worker is stopped in the middle of its
   * work, each of those requests is answered with null, and the next request starts a new worker.
   * What the page itself is making (no worker) cannot be stopped and is left to finish.
   */
  drop(): void;
}

/**
 * How long a worker with nothing to do is kept. Making music leaves some 190 MB of used-up memory
 * behind in it, which the browser gives back only when the worker ends; starting another is quick.
 */
export const IDLE_MS = 10_000;

/**
 * `onPage: false`: where there is no worker, make nothing instead of holding up the page.
 * `idleMs`: how long a worker with nothing to do is kept, if not `IDLE_MS`.
 */
export function createBuilder(options: { onPage?: boolean; idleMs?: number } = {}): Builder {
  /** Null once workers have turned out not to work here. */
  let worker: Worker | null | undefined = typeof Worker === 'undefined' ? null : undefined;
  let nextId = 1;
  const waiting = new Map<number, { request: SoundRequest; done(made: Take | null): void }>();
  let last: Promise<unknown> = Promise.resolve();
  let idle: ReturnType<typeof setTimeout> | undefined;
  /** Whether a worker has ever answered, and how many have failed since one did. */
  let works = false;
  let failures = 0;

  const onPage: BuildSound = (request) => {
    if (options.onPage === false) return Promise.resolve(null);
    const made = last.then(async () => {
      try {
        // Every way of making a sound: fetched only here, where there is no worker that has it already.
        const { render } = await import('./render.js');
        await new Promise((next) => setTimeout(next, 0));
        return render(request);
      } catch {
        return null;
      }
    });
    last = made;
    return made;
  };

  const giveUp = (): void => {
    clearTimeout(idle);
    worker?.terminate();
    // Workers come and go all the time (`rest`): where they have worked before, one that fails is
    // tried once more, or a single bad start would leave the game without music until it is closed.
    worker = works && ++failures < 2 ? undefined : null;
    const left = [...waiting.values()];
    waiting.clear();
    for (const { request, done } of left) void build(request).then(done);
  };

  /** Ends the worker unless something is asked of it soon. */
  const rest = (): void => {
    clearTimeout(idle);
    if (waiting.size > 0) return;
    idle = setTimeout(() => {
      if (waiting.size > 0 || !worker) return;
      worker.terminate();
      worker = undefined;
    }, options.idleMs ?? IDLE_MS);
  };

  const start = (): Worker => {
    // The literal `new Worker(new URL(..., import.meta.url), ...)` form is what Vite bundles.
    const created = new Worker(new URL('./soundWorker.ts', import.meta.url), { type: 'module' });
    created.onmessage = (event: MessageEvent<BuildReply>) => {
      const { id, made } = event.data;
      works = true;
      failures = 0;
      waiting.get(id)?.done(made);
      waiting.delete(id);
      rest();
    };
    created.onerror = giveUp;
    return created;
  };

  const build: BuildSound = (request) => {
    if (worker === null) return onPage(request);
    return new Promise((done) => {
      clearTimeout(idle);
      const id = nextId++;
      waiting.set(id, { request, done });
      try {
        worker ??= start();
        const message: BuildRequest = { id, request };
        worker.postMessage(message);
      } catch {
        giveUp();
      }
    });
  };
  const drop = (): void => {
    if (!worker) return;
    clearTimeout(idle);
    worker.terminate();
    worker = undefined;
    const left = [...waiting.values()];
    waiting.clear();
    for (const { done } of left) done(null);
  };
  return Object.assign(build, { drop });
}

let shared: BuildSound | undefined;

/** The page's one builder. Nothing is kept here: whoever asks keeps what they want to play again. */
export const buildSound: BuildSound = (request) => (shared ??= createBuilder())(request);
