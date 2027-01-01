// The voices of the booth, which are not part of the app (docs/BOOTH.md): fetched once, by themselves,
// checked against the sums below and kept in this browser's database. Both come from public
// collections under the Apache 2.0 licence, each pinned to one version.
import type { KeyValueStore } from '../data/kvStore.js';

const KOKORO = 'https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/1939ad2a8e416c0acfeecc08a694d14ef25f2231/';
const MISAKI = 'https://raw.githubusercontent.com/hexgrad/misaki/fba1236595f2d2bf21d414ba6e57d25256afada3/misaki/data/';

export interface VoiceFile {
  url: string;
  bytes: number;
  sha256: string;
}
export const VOICE_FILES = {
  model: { url: KOKORO + 'onnx/model_quantized.onnx', bytes: 92_361_116, sha256: 'fbae9257e1e05ffc727e951ef9b9c98418e6d79f1c9b6b13bd59f5c9028a1478' },
  george: { url: KOKORO + 'voices/bm_george.bin', bytes: 522_240, sha256: 'c4b235a4c1f2cd3b939fed08b899ce9385638b763f7b73a59616c4fc9bd6c9bc' },
  emma: { url: KOKORO + 'voices/bf_emma.bin', bytes: 522_240, sha256: '669fe0647f9dd04fcab92f1439a40eeb4c8b4ab1f82e4996fe3d918ce4a63b73' },
  isabella: { url: KOKORO + 'voices/bf_isabella.bin', bytes: 522_240, sha256: '3754352c4aaa46d17f27654ab7518d65b62ad6163a0f55a5f4330c2da2c4e94f' },
  words: { url: MISAKI + 'gb_gold.json', bytes: 2_838_552, sha256: '29e62f4b60261c88f7f3c2c7811ca3825978948090b72d2b27d565b729282f71' },
  moreWords: { url: MISAKI + 'gb_silver.json', bytes: 3_663_898, sha256: '48131e2d92ccc41655f4543e87e0f938e71463eb5a54be7f0693bb712ebb6bce' },
} as const satisfies Record<string, VoiceFile>;
export type VoiceFileId = keyof typeof VOICE_FILES;
export const VOICE_BYTES = Object.values(VOICE_FILES).reduce((sum, f) => sum + f.bytes, 0);

const keyOf = (file: VoiceFile): string => 'booth-voice:' + file.sha256;
const hex = (bytes: ArrayBuffer): string => [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');

/** The length always, and the sum where the page may work one out (a browser on plain http may not). */
async function intact(file: VoiceFile, data: ArrayBuffer): Promise<boolean> {
  if (data.byteLength !== file.bytes) return false;
  const { subtle } = globalThis.crypto ?? {};
  return subtle === undefined || hex(await subtle.digest('SHA-256', data)) === file.sha256;
}

/** A file, from this computer when it is here already, else fetched, checked and kept. Throws when it cannot be had. */
export async function voiceFile(file: VoiceFile, store: KeyValueStore, get: (url: string) => Promise<Response> = (url) => fetch(url)): Promise<ArrayBuffer> {
  const kept = await store.get<ArrayBuffer>(keyOf(file)).catch(() => undefined);
  if (kept?.byteLength === file.bytes) return kept;
  const reply = await get(file.url);
  if (!reply.ok) throw new Error(`voice file: ${reply.status}`);
  const data = await reply.arrayBuffer();
  if (!(await intact(file, data))) throw new Error('voice file: not the one that was expected');
  // A full disk costs the next start another download, not this game its voices.
  await store.set(keyOf(file), data).catch(() => {});
  return data;
}

/** Fetches what is missing, the smallest first. */
export async function installVoices(store: KeyValueStore, get?: (url: string) => Promise<Response>): Promise<void> {
  for (const file of Object.values(VOICE_FILES).sort((a, b) => a.bytes - b.bytes)) await voiceFile(file, store, get);
}

export async function removeVoices(store: KeyValueStore): Promise<void> {
  for (const file of Object.values(VOICE_FILES)) await store.del(keyOf(file)).catch(() => {});
}
