// The Deep: very slow, E phrygian, 8 long bars.
import { MUSIC_RATE, type Loop, type Samples, hz, voice, pluck, soften, drum, snare, crash, reed, choir, once, take, saw, written, brighten, compose, struck, hiss, type OwnSong } from './synth.js';

const FATHOM = 60 / 54 / 2; // an eighth

const DEEP_TUNE = written([
  'E3:6 F3:2', 'E3:8', 'G3:4 A3:2 B3:2', 'C4:4 B3:4', 'E3:6 F3:2', 'D3:8', 'C3:2 D3:2 F3:4', 'E3:8',
], 8);

type Trench = readonly [number, readonly [number, number, number]];
const Em_: Trench = [28, [52, 55, 59]];
const Fm_: Trench = [29, [53, 57, 60]];
const C_: Trench = [36, [52, 55, 60]];
const Dm2: Trench = [26, [53, 57, 62]];
const DEEP_CHORDS: Trench[] = [Em_, Fm_, Em_, C_, Em_, Dm2, Fm_, Em_];

/** A long call that slides between pitches, hollow as it is far off. */
function whale(from: number, to: number, length: number): Samples {
  return once(`whale ${from} ${to} ${length}`, () => {
    let phase = 0;
    return voice(length, (t) => {
      const x = t / length;
      const env = Math.sin(Math.PI * x) ** 1.4;
      const midi = from + (to - from) * (0.5 - 0.5 * Math.cos(Math.PI * Math.min(1, x * 1.6))) - 3 * Math.max(0, x - 0.7);
      phase += (2 * Math.PI * hz(midi) * (1 + 0.012 * Math.sin(2 * Math.PI * 4 * t) * x)) / MUSIC_RATE;
      return env * (Math.sin(phase) + 0.3 * Math.sin(2 * phase) * x + 0.12 * Math.sin(3 * phase) * x);
    });
  });
}

/** A drop of water, or a bubble: a short note that slides up. */
function drip(midi: number): Samples {
  return once(`drip ${midi}`, () => {
    let phase = 0;
    return voice(0.18, (t) => {
      phase += (2 * Math.PI * hz(midi) * (1 + 5 * t)) / MUSIC_RATE;
      return Math.min(1, t / 0.004) * Math.exp(-t * 26) * Math.sin(phase);
    });
  });
}

/** A horn as big as a ship, opening as it sounds. */
function horn(midi: number, length: number): Samples {
  return once(`horn ${midi} ${length.toFixed(2)}`, () => {
    const f = hz(midi);
    let low = 0;
    return voice(length + 0.5, (t) => {
      const env = Math.min(1, t / 0.25) * (t < length ? 1 : Math.max(0, 1 - (t - length) / 0.5));
      low += (0.03 + 0.22 * Math.min(1, t / 0.9)) * ((saw(2 * Math.PI * f * t, f, 24) + saw(2 * Math.PI * f * 1.006 * t, f, 24)) / 2 - low);
      return env * low;
    });
  });
}

const abyss = (midi: number, length: number): Samples => once(`abyss ${midi} ${length.toFixed(2)}`, () => {
  const f = hz(midi);
  return voice(length + 1.2, (t) => {
    const env = Math.min(1, t / 1.1) * (t < length ? 1 : Math.max(0, 1 - (t - length) / 1.2));
    return env * (Math.sin(2 * Math.PI * f * t) + Math.sin(2 * Math.PI * f * 1.007 * t) + 0.5 * Math.sin(4 * Math.PI * f * t) + 0.2 * Math.sin(6 * Math.PI * f * 0.997 * t));
  });
});
const ping = (): Samples => once('ping', () => struck(1318, 2.4, [[1, 1, 2.2], [2.01, 0.12, 5]]));
const thud = (): Samples => once('thud', () => voice(0.5, (t) => Math.min(1, t / 0.02) * Math.exp(-t * 9) * (Math.sin(2 * Math.PI * 55 * t) + 0.5 * Math.sin(2 * Math.PI * 110 * t))));
const boom = (rand: () => number): Samples => take('boom', () => {
  let phase = 0;
  let low = 0;
  return voice(2.2, (t) => {
    low += 0.02 * (rand() - low);
    phase += (2 * Math.PI * (30 + 55 * Math.exp(-t * 5))) / MUSIC_RATE;
    return Math.min(1, t / 0.006) * (Math.tanh(2 * Math.sin(phase)) * Math.exp(-t * 2.2) + 2 * low * Math.exp(-t * 3));
  });
});
const wave = (rand: () => number, length: number): Samples => take(`wave ${length.toFixed(2)}`, () => hiss(rand, length, 200, 2400, (t) => Math.sin((Math.PI * t) / length) ** 3));

function deepLayer(level: number, sky: boolean): Loop {
  const wet = [sky ? 0.9 : 0.85, sky ? 0.6 : 0.5, sky ? 0.55 : 0.45, sky ? 0.5 : 0.35, sky ? 0.65 : 0.55][level]!;
  const bar = FATHOM * 8;
  return compose(8, 8, FATHOM, wet, DEEP_TUNE, ({ tape, at, on, tune }) => {
    let [root, notes] = DEEP_CHORDS[at]!;
    const sing = (midi: number): number => (sky ? brighten(midi, 64, [1]) : midi);
    if (sky) {
      root = sing(root);
      notes = [sing(notes[0]), sing(notes[1]), sing(notes[2])];
      if (DEEP_CHORDS[at] === Dm2) [root, notes] = [35, [54, 59, 63]];
    }
    const scale = (sky ? [76, 80, 83, 85, 88] : [76, 77, 79, 83, 84]);
    if (level === 0) {
      tape.add(on(0), abyss(root + 12, bar), 0.07, 0, 0.3);
      notes.forEach((n, i) => tape.add(on(0), sky ? choir(n + 12, bar * 0.95) : abyss(n, bar * 0.9), sky ? 0.035 : 0.014, -0.6 + 0.6 * i, 0.8));
      // Drops fall where they like, the same way every time.
      for (const unit of [1.3, 3.7, 4.2, 6.5]) tape.add(on(unit), drip(scale[(at * 3 + Math.floor(unit)) % 5]!), 0.09, tape.rand() * 0.8, 0.9);
      if (at % 2 === 0) tape.add(on(1), whale(sing(64), sing(at % 4 ? 72 : 71), 4.2), 0.09, at % 4 ? 0.5 : -0.5, 0.9);
      if (at % 4 === 3) tape.add(on(2), whale(sing(79), sing(67), 3), 0.055, 0.2, 0.9);
    }
    if (level === 1) {
      for (let i = 0; i < 8; i++) tape.add(on(i), thud(), i % 4 === 0 ? 0.24 : i % 2 ? 0.07 : 0.12, 0, 0.15);
      for (let i = 0; i < 8; i++) tape.add(on(i), once(`murk ${root} ${i % 2}`, () => soften(reed(root + 24 + (i % 2) * 7, FATHOM * 0.5, 0.01, 0.1))), 0.07, i % 2 ? 0.3 : -0.3, 0.2);
      if (at % 2 === 0) tape.add(on(6), ping(), sky ? 0.08 : 0.11, at % 4 ? -0.5 : 0.5, 0.85);
    }
    if (level === 2) {
      tune((unit, midi, seconds) => tape.add(on(unit), horn(sing(midi), seconds * 0.92), 0.13, -0.15, 0.45));
      for (const unit of [0, 3, 4]) tape.add(on(unit), drum(tape.rand, unit === 3 ? 62 : 46, 4.5), unit === 3 ? 0.12 : 0.24, 0, 0.4);
      tape.add(on(6), drum(tape.rand, 80, 7), 0.11, 0.3, 0.4);
      if (sky) notes.forEach((n, i) => tape.add(on(0), choir(n, bar * 0.9), 0.04, -0.5 + 0.5 * i, 0.6));
    }
    if (level === 3) {
      // Something circling: two notes a step apart, closer and closer.
      for (let i = 0; i < 16; i++) {
        const midi = (i % 2 ? sing(root + 1) : root) + 24;
        tape.add(on(i / 2), sky ? once(`ripple ${notes[i % 3]} ${i % 4}`, () => soften(pluck(tape.rand, notes[i % 3]! + 12 * (1 + Math.floor(i % 4 / 2)), 0.8))) : once(`fin ${midi}`, () => reed(midi, FATHOM * 0.3, 0.02, 0.2)), 0.07 + (i % 4 === 0 ? 0.05 : 0), 0.2, 0.25);
      }
      for (let i = 0; i < 6; i++) tape.add(on(i * 1.33), drip(52 + ((at + i * 5) % 12) * 2), 0.07, tape.rand() * 0.9, 0.5);
      for (const unit of [2, 6]) tape.add(on(unit), snare(tape.rand), 0.06, -0.2, 0.55);
    }
    if (level === 4) {
      for (const n of [root + 12, root + 24, ...notes]) tape.add(on(0), horn(n, bar * 0.85), 0.045, ((n % 5) - 2) * 0.22, 0.5);
      tune((unit, midi, seconds) => {
        tape.add(on(unit), horn(sing(midi) + 12, seconds * 0.9), 0.09, 0.1, 0.5);
        if (sky) tape.add(on(unit), choir(sing(midi) + 24, seconds * 0.9), 0.09, 0, 0.7);
      });
      tape.add(on(0), boom(tape.rand), 0.24, 0, 0.35);
      tape.add(on(5), boom(tape.rand), 0.12, 0, 0.35);
      tape.add(on(4), wave(tape.rand, bar * 0.75), 0.22, at % 2 ? 0.6 : -0.6, 0.5);
      if (at % 2 === 0) tape.add(on(0), crash(tape.rand), 0.07, 0.2, 0.6);
    }
  });
}

export const deep: OwnSong = {
  home: [40, [64, 68, 71]],
  // What brings each layer to the loudness of the march's at the same heat.
  trims: { calm: 1.009, tense: 1.14, battle: 1.383, onslaught: 0.594, cataclysm: 0.363, heavenCalm: 0.839, heavenTense: 1.045, heavenBattle: 1.132, heavenOnslaught: 1.8, heavenCataclysm: 0.689 },
  layer: (level, sky) => deepLayer(level, sky),
};
