// The slot machine's noises, made on the spot so there are no files to ship. They follow the card
// sounds volume; without Web Audio they do nothing.
import { audioContext } from '../audio/context.js';
import { gainFor } from '../audio/volumes.js';

interface Note {
  /** Seconds from now. */
  at: number;
  hz: number;
  seconds: number;
  wave?: OscillatorType;
  loud?: number;
  /** Where the pitch slides to by the end. */
  to?: number;
}

function play(notes: readonly Note[]): void {
  try {
    const volume = gainFor('cards');
    const audio = volume > 0 ? audioContext() : null;
    if (!audio) return;
    // Spin was just pressed, so the browser lets a sleeping context wake.
    if (audio.state !== 'running') void audio.resume().catch(() => undefined);
    for (const { at, hz, seconds, wave = 'square', loud = 0.12, to } of notes) {
      const from = audio.currentTime + at;
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      osc.type = wave;
      osc.frequency.setValueAtTime(hz, from);
      if (to) osc.frequency.exponentialRampToValueAtTime(to, from + seconds);
      gain.gain.setValueAtTime(loud * volume, from);
      gain.gain.exponentialRampToValueAtTime(0.001, from + seconds);
      osc.connect(gain).connect(audio.destination);
      osc.start(from);
      osc.stop(from + seconds);
    }
  } catch {
    // Sound is a nicety: never let it disturb the casino.
  }
}

/** The lever going down: a ratchet and a clunk. */
export const lever = (): void => play([
  ...[0, 0.04, 0.08].map((at) => ({ at, hz: 900, seconds: 0.02, loud: 0.08 })),
  { at: 0.11, hz: 150, to: 60, seconds: 0.14, wave: 'triangle' as const, loud: 0.45 },
]);

/** One click of the turning reels. */
export const tick = (): void => play([{ at: 0, hz: 1400, seconds: 0.025, loud: 0.06 }]);

/** A reel coming to rest; each next one a little higher. */
export const thunk = (reel: number): void => play([
  { at: 0, hz: 220 + 50 * reel, to: 80, seconds: 0.12, wave: 'triangle', loud: 0.4 },
  { at: 0, hz: 2200, seconds: 0.015, loud: 0.07 },
]);

/** Two alike: the bet coming back. */
export const blip = (): void => play([{ at: 0, hz: 660, seconds: 0.1 }, { at: 0.1, hz: 880, seconds: 0.16 }]);

/** C, E, G and the C above: the notes the jingle is made of. */
const C = 523.25;
const E = 659.25;
const G = 783.99;
const HIGH = 1046.5;

/** Three alike: a little tune over a shower of coin plinks. The jackpot plays it again, higher. */
export function jingle(jackpot: boolean): void {
  const tune: [number, number, number][] = [[0, C, 0.12], [0.12, E, 0.12], [0.24, G, 0.12], [0.36, HIGH, 0.22], [0.6, G, 0.1], [0.72, HIGH, 0.5]];
  const notes: Note[] = [];
  for (const [round, raise] of (jackpot ? [1, 1.25, 1.5] : [1]).entries()) {
    for (const [at, hz, seconds] of tune) {
      notes.push({ at: at + round * 1.1, hz: hz * raise, seconds, loud: 0.13 });
      notes.push({ at: at + round * 1.1, hz: (hz * raise) / 2, seconds, wave: 'triangle', loud: 0.2 });
    }
  }
  const coins = jackpot ? 40 : 14;
  for (let i = 0; i < coins; i++) notes.push({ at: 0.25 + i * 0.07, hz: 2400 + (i % 5) * 260, seconds: 0.07, wave: 'sine', loud: 0.07 });
  play(notes);
}
