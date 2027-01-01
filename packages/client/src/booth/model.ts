// What the voice model is given: numbers for the sounds of a line, and how the speaker sounds. Pure.
import type { BoothVoice } from '@proxytable/shared';
import type { VoiceFileId } from './files.js';

/** Every sound and stop the model knows, and beneath it the number it goes by. */
const SOUNDS = ';:,.!?—…"()“” ̃ʣʥʦʨᵝꭧAIOQSTWYᵊabcdefhijklmnopqrstuvwxyzɑɐɒæβɔɕçɖðʤəɚɛɜɟɡɥɨɪʝɯɰŋɳɲɴøɸθœɹɾɻʁɽʂʃʈʧʊʋʌɣɤχʎʒʔˈˌːʰʲ↓→↗↘ᵻ';
const NUMBERS = [1, 2, 3, 4, 5, 6, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 31, 33, 35, 36, 39, 41, 42, 43, 44, 45, 46, 47, 48, 50, 51, 52, 53, 54, 55, 56, 57, 58, 59, 60, 61, 62, 63, 64, 65, 66, 67, 68, 69, 70, 71, 72, 75, 76, 77, 78, 80, 81, 82, 83, 85, 86, 87, 90, 92, 99, 101, 102, 103, 110, 111, 112, 113, 114, 115, 116, 118, 119, 120, 123, 125, 126, 128, 129, 130, 131, 132, 133, 135, 136, 138, 139, 140, 142, 143, 147, 148, 156, 157, 158, 162, 164, 169, 171, 172, 173, 177];
const NUMBER_OF: ReadonlyMap<string, number> = new Map([...SOUNDS].map((sound, i) => [sound, NUMBERS[i]!]));

export const SAMPLE_RATE = 24_000;
/** The model reads no more at a time. */
const LONGEST = 508;
/** How many numbers describe a speaker, for each length of line. */
const STYLE = 256;

/** The model's numbers for these sounds; what it does not know is left out. */
export const numbersOf = (sounds: string): number[] => [...sounds].flatMap((s) => NUMBER_OF.get(s) ?? []).slice(0, LONGEST);

/** Who is made of which voices, and how fast they talk. */
export const SPEAKERS: Readonly<Record<BoothVoice, { of: readonly (readonly [VoiceFileId, number])[]; speed: number }>> = {
  jarvis: { of: [['george', 1]], speed: 1.04 },
  veronica: { of: [['emma', 0.65], ['isabella', 0.35]], speed: 1.06 },
};

/** The speaker for a line of `length` sounds: a little of each voice. */
export function styleFor(voices: readonly (readonly [Float32Array, number])[], length: number): Float32Array {
  const out = new Float32Array(STYLE);
  for (const [voice, share] of voices) {
    const row = Math.min(length, voice.length / STYLE) - 1;
    for (let i = 0; i < STYLE; i++) out[i]! += voice[row * STYLE + i]! * share;
  }
  return out;
}

/** The silence before and after it taken off. */
export function trimmed(pcm: Float32Array): Float32Array {
  const loud = (x: number): boolean => Math.abs(x) > 0.01;
  const first = pcm.findIndex(loud);
  if (first < 0) return pcm.slice(0, 0);
  let last = pcm.length - 1;
  while (!loud(pcm[last]!)) last--;
  return pcm.slice(Math.max(0, first - 500), Math.min(pcm.length, last + 1_800));
}

/** J.A.R.V.I.S. is made a sentence at a time, so that he can begin while the rest is still being made; her timing is in the whole line. */
export const pieces = (who: BoothVoice, text: string): string[] => (who === 'veronica' ? [text] : (text.match(/[^.!?]+[.!?]+/g) ?? [text]).map((s) => s.trim()).filter((s) => s !== ''));
