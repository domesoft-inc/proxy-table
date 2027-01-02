// The voices of the booth (docs/BOOTH.md): recordings of what they say, a file for each of them, only
// fetched once a booth is open and somebody wants to hear it. Nothing is made on the player's computer.
import type { BoothLine, BoothVoice } from '@proxytable/shared';
import { heard } from '@proxytable/rules/booth';
import { audioContext } from '../audio/context.js';
import { gainFor, VOLUMES_KEY } from '../audio/volumes.js';
import { getPref, onPref } from '../prefs.js';
import jarvis from './jarvis.bin?url';
import veronica from './veronica.bin?url';

export const VOICES_PREF = 'booth.voices';
export const voicesWanted = (): boolean => getPref<boolean>(VOICES_PREF, true);

/** The recording of these words, when there is one. */
export type Pack = (who: BoothVoice, text: string) => ArrayBuffer | null;

/** A file: the length of the list, the list (what is said, and where its clip is), and the clips, each an Ogg file. */
export function openFile(data: ArrayBuffer): (text: string) => ArrayBuffer | null {
  const length = new DataView(data).getUint32(0, true), from = 4 + length;
  const list = new Map(Object.entries(JSON.parse(new TextDecoder().decode(new Uint8Array(data, 4, length))) as Record<string, [at: number, bytes: number]>));
  return (text) => {
    const where = list.get(text);
    return where ? data.slice(from + where[0], from + where[0] + where[1]) : null;
  };
}

async function fetchFile(url: string): Promise<ReturnType<typeof openFile>> {
  const reply = await fetch(url);
  if (!reply.ok) throw new Error(`the booth's voices: ${reply.status}`);
  return openFile(await reply.arrayBuffer());
}

let pack: Promise<Pack | null> | null = null;
/** null: they could not be had. Asked again, it tries again. */
export const loadVoices = (): Promise<Pack | null> =>
  (pack ??= Promise.all([fetchFile(jarvis), fetchFile(veronica)]).then(
    ([his, hers]): Pack => (who, text) => (who === 'jarvis' ? his : hers)(text),
    () => (pack = null),
  ));

/** Between two sentences; where one with a name in it was left out, long enough to read the name. */
const PAUSE_MS = { next: 260, name: 650 } as const;
/** No two evenings quite alike: up to a third more. */
const some = (ms: number): number => ms * (1 + Math.random() / 3);

/** The parts of a line there is a recording of, with the pause before each. */
export function script(line: BoothLine, from: Pack): { clip: ArrayBuffer; before: number }[] {
  const out: { clip: ArrayBuffer; before: number }[] = [];
  let before = 0;
  for (const part of heard(line.who, line.text)) {
    const clip = from(line.who, part);
    if (!clip) {
      before = PAUSE_MS.name;
      continue;
    }
    out.push({ clip, before: out.length > 0 || before > 0 ? some(before || PAUSE_MS.next) : 0 });
    before = 0;
  }
  return out;
}

/** They sit at one desk, he a little to the left. */
const SEAT = { jarvis: -0.18, veronica: 0.18 } as const;
const loudness = (): number => gainFor('booth') * 1.5;

export interface Speaker {
  /** True once the line has been heard, false when there is nothing to hear: no clip, no sound, or not wanted. */
  say(line: BoothLine): Promise<boolean>;
  stop(): void;
  destroy(): void;
}

export function createSpeaker(load: () => Promise<Pack | null> = loadVoices): Speaker {
  let stopped = 0;
  let out: GainNode | null = null;
  /** Ends the wait for the line that is being said. */
  let hushed: () => void = () => {};
  const playing = new Set<AudioBufferSourceNode>();
  const off = onPref(VOLUMES_KEY, () => {
    if (out) out.gain.value = loudness();
  });
  const stop = (): void => {
    stopped++;
    for (const source of playing) source.stop();
    playing.clear();
    hushed();
  };
  return {
    async say(line) {
      const mine = stopped, context = audioContext();
      if (!voicesWanted() || context?.state !== 'running') return false;
      const voices = await load();
      if (!voices) return false;
      const parts = await Promise.all(script(line, voices).map(async ({ clip, before }) => ({ before, sound: await context.decodeAudioData(clip) })));
      if (parts.length === 0 || mine !== stopped) return false;
      if (!out) {
        out = context.createGain();
        out.connect(context.destination);
      }
      out.gain.value = loudness();
      const seat = context.createStereoPanner();
      seat.pan.value = SEAT[line.who];
      seat.connect(out);
      // A hair slower or faster than last time, as people are.
      const rate = 0.985 + Math.random() * 0.03;
      let at = context.currentTime + 0.03;
      for (const { sound, before } of parts) {
        const source = context.createBufferSource();
        source.buffer = sound;
        source.playbackRate.value = rate;
        source.connect(seat);
        at += before / 1000;
        source.start(at);
        at += sound.duration / rate;
        playing.add(source);
        source.onended = () => playing.delete(source);
      }
      await new Promise<void>((done) => {
        const timer = setTimeout(done, (at - context.currentTime) * 1000);
        hushed = () => {
          clearTimeout(timer);
          done();
        };
      });
      seat.disconnect();
      return true;
    },
    stop,
    destroy() {
      stop();
      off();
      out?.disconnect();
      out = null;
    },
  };
}
