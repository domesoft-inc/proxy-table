// Neon Chase: synthesizers and a drum machine, A minor at 128, 16 bars.
import { MUSIC_RATE, type Loop, type Samples, hz, voice, pad, drum, crash, once, take, written, brighten, compose, hiss, type OwnSong } from './synth.js';

const PIXEL = 60 / 128 / 2; // an eighth

const NEON_TUNE = written([
  'A5:3 E5 A5 C6 B5 A5', 'C6:3 A5:3 F5:2', 'G5:3 E5 G5 C6 D6:2', 'B5:6 G5 B5',
  'E6:3 C6 A5:2 E6:2', 'F6:2 E6:2 C6:4', 'D6 E6 D6 C6 G5:2 C6:2', 'B5:4 G#5:4',
  'A5:3 E5 A5 C6 B5 A5', 'C6:3 A5:3 F5:2', 'G5:3 E5 G5 C6 D6:2', 'B5:6 D6:2',
  'E6:6 A6:2', 'G6:2 F6:2 C6:4', 'D6:2 E6:2 D6:2 C6:2', 'B5:2 G#5:2 E5:2 G#5:2',
], 8);

type Block = readonly [number, readonly [number, number, number]];
const nAm: Block = [33, [57, 60, 64]];
const nF: Block = [29, [57, 60, 65]];
const nC: Block = [36, [55, 60, 64]];
const nG: Block = [31, [55, 59, 62]];
const nE: Block = [28, [56, 59, 64]];
const NEON_CHORDS: Block[] = [nAm, nF, nC, nG, nAm, nF, nC, nE, nAm, nF, nC, nG, nAm, nF, nC, nE];

/** A synth voice: two saws apart, through a filter that snaps shut. */
function synth(midi: number, length: number, open: number, close: number, fall: number, apart = 0.008): Samples {
  return once(`synth ${midi} ${length.toFixed(3)} ${open} ${close} ${fall} ${apart}`, () => {
    const f = hz(midi);
    let one = 0;
    let two = 0;
    return voice(length + 0.06, (t) => {
      const env = Math.min(1, t / 0.004) * (t < length ? 1 : Math.max(0, 1 - (t - length) / 0.06));
      const raw = ((2 * ((t * f) % 1)) - 1 + (2 * ((t * f * (1 + apart)) % 1)) - 1) / 2;
      const a = Math.min(1, close + (open - close) * Math.exp(-t * fall));
      one += a * (raw - one);
      two += a * (one - two);
      return env * two;
    });
  });
}

/** Seven saws spread wide. */
function wall(midi: number, length: number, attack: number): Samples {
  return once(`wall ${midi} ${length.toFixed(2)} ${attack}`, () => {
    const f = hz(midi);
    let low = 0;
    return voice(length + 0.2, (t) => {
      const env = Math.min(1, t / attack) * (t < length ? 1 : Math.max(0, 1 - (t - length) / 0.2));
      let sum = 0;
      for (let k = -3; k <= 3; k++) sum += 2 * ((t * f * (1 + 0.0045 * k) + k * 0.13 + 1) % 1) - 1;
      low += 0.35 * (sum / 7 - low);
      return env * low;
    });
  });
}

/** The lead: it slides up into each note and sings with a wide vibrato. */
function scream(midi: number, length: number): Samples {
  return once(`scream ${midi} ${length.toFixed(3)}`, () => {
    const f = hz(midi);
    let phase = 0;
    let low = 0;
    return voice(length + 0.1, (t) => {
      const env = Math.min(1, t / 0.008) * (t < length ? 1 : Math.max(0, 1 - (t - length) / 0.1));
      phase += (f * (1 - 0.09 * Math.exp(-t * 28)) * (1 + 0.011 * Math.min(1, t / 0.3) * Math.sin(2 * Math.PI * 6 * t))) / MUSIC_RATE;
      low += 0.4 * (Math.tanh(3 * (2 * (phase % 1) - 1 + (phase % 1 < 0.5 ? 0.6 : -0.6))) - low);
      return env * low;
    });
  });
}

const kick = (): Samples => once('kick', () => {
  let phase = 0;
  return voice(0.35, (t) => {
    phase += (2 * Math.PI * (46 + 130 * Math.exp(-t * 45))) / MUSIC_RATE;
    return Math.min(1, t / 0.001) * Math.sin(phase) * Math.exp(-t * 10);
  });
});
/** A big snare cut off short, as in the old records. */
const gated = (rand: () => number): Samples => take('gated', () => hiss(rand, 0.26, 300, 7000, (t) => (t < 0.19 ? 1 - t * 2 : Math.max(0, 0.62 - (t - 0.19) * 9))));
const hat = (rand: () => number, long: number): Samples => take(`hat ${long}`, () => hiss(rand, long, 7000, 16000, (t) => Math.min(1, t / 0.001) * Math.exp((-t * 5) / long)));
const riser = (rand: () => number): Samples => take('riser', () => hiss(rand, PIXEL * 8, 800, 8000, (t) => (t / (PIXEL * 8)) ** 2.5));

function neonLayer(level: number, sky: boolean): Loop {
  const wet = [sky ? 0.6 : 0.35, sky ? 0.25 : 0.1, sky ? 0.3 : 0.2, sky ? 0.35 : 0.25, sky ? 0.45 : 0.3][level]!;
  return compose(16, 8, PIXEL, wet, NEON_TUNE, ({ tape, at, on, tune }) => {
    let [root, notes] = NEON_CHORDS[at]!;
    const sing = (midi: number): number => (sky ? brighten(midi, 69) : midi);
    if (sky) {
      root = sing(root);
      notes = [sing(notes[0]), sing(notes[1]), sing(notes[2])];
      if (NEON_CHORDS[at] === nG) [root, notes] = nE;
    }
    const chordSeconds = PIXEL * 7.8;
    if (level === 0) {
      const climb = [notes[0], notes[1], notes[2], notes[0] + 12, notes[1] + 12, notes[0] + 12, notes[2], notes[1]];
      for (let i = 0; i < 16; i++) {
        const note = synth(climb[i % 8]! + (sky ? 12 : 0), PIXEL * 0.4, 0.4, 0.04, 22);
        tape.add(on(i / 2), note, 0.09, i % 2 ? 0.25 : -0.25, 0.3);
        tape.add(on(i / 2 + 1.5), note, 0.03, i % 2 ? -0.7 : 0.7, 0.4);
      }
      notes.forEach((n, i) => tape.add(on(0), sky ? wall(n, chordSeconds, 0.25) : pad(n - 12, chordSeconds, 1), sky ? 0.05 : 0.028, -0.5 + 0.5 * i, 0.5));
    }
    if (level === 1) {
      for (let i = 0; i < 8; i++) {
        tape.add(on(i), synth(root + 12 + (i % 2) * 12, PIXEL * 0.75, 0.3, 0.03, 16), 0.17, 0, 0.05);
        tape.add(on(i + 0.5), hat(tape.rand, 0.04), 0.09, 0.3, 0.1);
      }
    }
    if (level === 2) {
      for (const unit of [0, 2, 4, 6]) tape.add(on(unit), kick(), 0.34, 0, 0.03);
      for (const unit of [2, 6]) tape.add(on(unit), gated(tape.rand), 0.3, 0.05, 0.25);
      for (const unit of [1, 3, 5, 7]) tape.add(on(unit), hat(tape.rand, 0.14), 0.1, -0.3, 0.1);
    }
    if (level === 3) {
      for (const unit of [1, 3, 5, 7]) notes.forEach((n, i) => tape.add(on(unit), synth(n + 12, PIXEL * 0.55, 0.55, 0.1, 14, 0.012), 0.05, -0.6 + 0.6 * i, 0.3));
      for (let i = 0; i < 16; i++) tape.add(on(i / 2), synth(notes[[2, 1, 0, 1][i % 4]!]! + 24, PIXEL * 0.3, 0.6, 0.08, 30), i % 4 ? 0.04 : 0.06, i % 8 < 4 ? 0.6 : -0.6, 0.3);
      if (at % 4 === 3) for (let i = 0; i < 8; i++) tape.add(on(6 + i / 4), take('tom', () => drum(tape.rand, 90, 14)), 0.14, 0.6 - i * 0.17, 0.25);
    }
    if (level === 4) {
      tune((unit, midi, seconds) => {
        const note = sky ? wall(sing(midi), seconds * 0.95, 0.03) : scream(midi, seconds * 0.9);
        tape.add(on(unit), note, sky ? 0.17 : 0.09, 0, 0.3);
        tape.add(on(unit + 1.5), note, sky ? 0.05 : 0.025, 0.65, 0.45);
      });
      notes.forEach((n, i) => tape.add(on(0), wall(n, chordSeconds, 0.02), 0.055, -0.6 + 0.6 * i, 0.3));
      if (at % 8 === 0) tape.add(on(0), crash(tape.rand), 0.1, 0.2, 0.3);
      if (at % 8 === 7) tape.add(on(0), riser(tape.rand), 0.22, 0, 0.3);
    }
  });
}

export const neon: OwnSong = {
  home: [45, [69, 73, 76]],
  // What brings each layer to the loudness of the march's at the same heat.
  trims: { calm: 0.866, tense: 0.356, battle: 1.8, onslaught: 1.712, cataclysm: 1.053, heavenCalm: 1.027, heavenTense: 0.371, heavenBattle: 1.522, heavenOnslaught: 1.619, heavenCataclysm: 1.292 },
  layer: (level, sky) => neonLayer(level, sky),
};
