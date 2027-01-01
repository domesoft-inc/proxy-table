// Module worker: one voice of the booth. It fetches the voices if they are not here yet, and then turns
// words into sound, away from the page. On the processor only: the graphics card is for the game.
import type { BoothVoice } from '@proxytable/shared';
import * as ort from 'onnxruntime-web/wasm';
import wasm from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url';
import { defaultStore } from '../data/kvStore.js';
import { installVoices, VOICE_FILES, voiceFile } from './files.js';
import { numbersOf, SPEAKERS, styleFor, trimmed } from './model.js';
import { Speller, type Dictionary } from './phonemes.js';

export type VoiceRequest =
  /** Only fetch the files. */
  | { do: 'install' }
  | { do: 'say'; id: number; who: BoothVoice; text: string };
export type VoiceReply = { did: 'install'; ok: boolean } | { did: 'say'; id: number; pcm: Float32Array | null };

const scope = self as unknown as {
  onmessage: ((event: MessageEvent<VoiceRequest>) => void) | null;
  postMessage(message: VoiceReply, transfer?: ArrayBufferLike[]): void;
};

interface Ready {
  session: ort.InferenceSession;
  speller: Speller;
}
let ready: Promise<Ready> | null = null;
const speakers = new Map<BoothVoice, Promise<(readonly [Float32Array, number])[]>>();

async function load(): Promise<Ready> {
  const store = defaultStore();
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.wasmPaths = { wasm };
  const json = async (id: 'words' | 'moreWords'): Promise<Dictionary> => JSON.parse(new TextDecoder().decode(await voiceFile(VOICE_FILES[id], store))) as Dictionary;
  const speller = new Speller([await json('words'), await json('moreWords')]);
  return { session: await ort.InferenceSession.create(await voiceFile(VOICE_FILES.model, store), { executionProviders: ['wasm'] }), speller };
}

const voicesOf = (who: BoothVoice): Promise<(readonly [Float32Array, number])[]> => {
  let made = speakers.get(who);
  if (!made) {
    made = Promise.all(SPEAKERS[who].of.map(async ([id, share]) => [new Float32Array(await voiceFile(VOICE_FILES[id], defaultStore())), share] as const));
    speakers.set(who, made);
    // It is tried again with the next line: the network may be back by then.
    made.catch(() => speakers.delete(who));
  }
  return made;
};

async function say(who: BoothVoice, text: string): Promise<Float32Array> {
  const { session, speller } = await (ready ??= load().catch((error: unknown) => {
    ready = null;
    throw error;
  }));
  const ids = numbersOf(speller.say(text));
  if (ids.length === 0) return new Float32Array();
  const out = await session.run({
    input_ids: new ort.Tensor('int64', BigInt64Array.from([0, ...ids, 0], BigInt), [1, ids.length + 2]),
    style: new ort.Tensor('float32', styleFor(await voicesOf(who), ids.length), [1, 256]),
    speed: new ort.Tensor('float32', [SPEAKERS[who].speed], [1]),
  });
  return trimmed((await out[session.outputNames[0]!]!.getData()) as Float32Array);
}

/** One thing at a time, in the order asked. */
let last: Promise<void> = Promise.resolve();
scope.onmessage = ({ data }) => {
  last = last.then(async () => {
    if (data.do === 'install') {
      const ok = await installVoices(defaultStore()).then(() => true, () => false);
      return scope.postMessage({ did: 'install', ok });
    }
    try {
      const pcm = await say(data.who, data.text);
      scope.postMessage({ did: 'say', id: data.id, pcm }, [pcm.buffer]);
    } catch {
      scope.postMessage({ did: 'say', id: data.id, pcm: null });
    }
  });
};
