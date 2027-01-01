// The booth's voices, for the page: a worker for each, so that her answer is being made while he talks.
import type { BoothVoice } from '@proxytable/shared';
import { isDesktopApp } from '../net/serverAddress.js';
import { getPref, setPref } from '../prefs.js';
import type { VoiceReply, VoiceRequest } from './voiceWorker.js';

/** The sound of some words, or null when there is none to be had: the caption stands by itself then. */
export type Say = (who: BoothVoice, text: string) => Promise<Float32Array | null>;
export interface Voices {
  say: Say;
  close(): void;
}

// The literal `new Worker(new URL(..., import.meta.url), ...)` form is what Vite bundles.
const start = (): Worker => new Worker(new URL('./voiceWorker.ts', import.meta.url), { type: 'module' });

export function createVoices(make: () => Worker = start): Voices {
  const workers = new Map<BoothVoice, Worker | null>();
  const waiting = new Map<number, { who: BoothVoice; done: (pcm: Float32Array | null) => void }>();
  let nextId = 1;
  const giveUp = (who: BoothVoice): void => {
    workers.get(who)?.terminate();
    workers.set(who, null);
    for (const [id, w] of [...waiting]) {
      if (w.who !== who) continue;
      waiting.delete(id);
      w.done(null);
    }
  };
  const workerOf = (who: BoothVoice): Worker | null => {
    const known = workers.get(who);
    if (known !== undefined) return known;
    try {
      const worker = make();
      worker.onmessage = ({ data }: MessageEvent<VoiceReply>) => {
        if (data.did !== 'say') return;
        waiting.get(data.id)?.done(data.pcm);
        waiting.delete(data.id);
      };
      worker.onerror = () => giveUp(who);
      workers.set(who, worker);
      return worker;
    } catch {
      workers.set(who, null);
      return null;
    }
  };
  return {
    say(who, text) {
      const worker = workerOf(who);
      if (!worker) return Promise.resolve(null);
      return new Promise((done) => {
        const id = nextId++;
        waiting.set(id, { who, done });
        worker.postMessage({ do: 'say', id, who, text } satisfies VoiceRequest);
      });
    },
    close() {
      for (const who of [...workers.keys()]) giveUp(who);
      workers.clear();
    },
  };
}

export const VOICES_PREF = 'booth.voices';
/** Off: captions only, and nothing is fetched. */
export const voicesWanted = (): boolean => getPref<boolean>(VOICES_PREF, true);
export const wantVoices = (on: boolean): void => setPref(VOICES_PREF, on);

const INSTALL_AFTER_MS = 20_000;
/**
 * The app fetches the voices by itself, once, a little after it has started (about 100 MB); after that
 * this finds them here and does nothing. If it cannot, the next start tries again.
 */
export function installVoicesLater(make: () => Worker = start, later: (fn: () => void, ms: number) => unknown = setTimeout): void {
  if (!isDesktopApp() || !voicesWanted()) return;
  later(() => {
    if (!voicesWanted()) return;
    try {
      const worker = make();
      worker.onmessage = worker.onerror = () => worker.terminate();
      worker.postMessage({ do: 'install' } satisfies VoiceRequest);
    } catch {
      // No workers here, so no voices either.
    }
  }, INSTALL_AFTER_MS);
}
