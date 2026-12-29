// Midnight Ball: a gothic waltz in A minor, 32 bars.
import { type Loop, type Samples, hz, voice, drum, crash, choir, once, take, saw, written, brighten, compose, struck, held, type OwnSong } from './synth.js';

const WALTZ = 60 / 150 / 2; // an eighth
/** A Viennese lilt: the second beat comes early. */
const swayed = (u: number): number => (u < 2 ? u * 0.9 : u < 4 ? 1.8 + (u - 2) * 1.1 : u);

const BALL_TUNE = written([
  'E5:4 A5:2', 'C6:4 B5:2', 'A5:4 F5:2', 'E5:6', 'D5:2 F5:2 A5:2', 'C6:2 B5:2 A5:2', 'G#5:4 B5:2', 'E5:6',
  'E5:4 A5:2', 'C6:4 E6:2', 'D6:4 A5:2', 'F5:6', 'E5:2 A5:2 C6:2', 'B5:2 D6:2 G#5:2', 'A5:6', 'r:2 C5:2 E5:2',
  'G5:4 E5:2', 'C6:6', 'B5:2 A5:2 G5:2', 'D5:6', 'F5:4 D5:2', 'A5:4 D6:2', 'C6:2 A5:2 E5:2', 'G#5:6',
  'A5:2 E5:2 A5:2', 'C6:4 E6:2', 'F6:4 D6:2', 'A5:6', 'E6:2 C6:2 A5:2', 'D6:2 B5:2 G#5:2', 'A5:6', 'A5:2 r:4',
], 6);

type Dance = readonly [number, readonly [number, number, number]];
const Am: Dance = [45, [57, 60, 64]];
const Dm_: Dance = [38, [57, 62, 65]];
const E7: Dance = [40, [56, 59, 62]];
const Fmaj: Dance = [41, [57, 60, 65]];
const Cmaj: Dance = [36, [55, 60, 64]];
const Gmaj: Dance = [43, [55, 59, 62]];
const BALL_CHORDS: Dance[] = [
  Am, Am, Fmaj, Am, Dm_, Am, E7, E7, Am, Am, Dm_, Dm_, Am, E7, Am, Am,
  Cmaj, Cmaj, Gmaj, Gmaj, Dm_, Dm_, Am, E7, Am, Am, Dm_, Dm_, Am, E7, Am, Am,
];

function piano(midi: number, length: number): Samples {
  return once(`piano ${midi} ${length.toFixed(2)}`, () => {
    const f = hz(midi);
    return voice(length + 0.35, (t) => {
      const env = Math.min(1, t / 0.004) * (t < length ? 1 : Math.max(0, 1 - (t - length) / 0.35));
      let out = 0;
      for (let k = 1; k <= 6; k++) out += (Math.sin(2 * Math.PI * f * k * (1 + 0.0004 * k * k) * t) * Math.exp(-t * (1.1 + k * 0.9))) / (k * k * 0.6 + 0.4);
      return env * out;
    });
  });
}

/** A section of bowed strings: three saws a little apart, swelling in. */
function strings(midi: number, length: number, attack: number, shiver = 0): Samples {
  return once(`strings ${midi} ${length.toFixed(2)} ${attack} ${shiver}`, () => {
    const f = hz(midi);
    let low = 0;
    return voice(length + 0.25, (t) => {
      const env = Math.min(1, t / attack) * (t < length ? 1 : Math.max(0, 1 - (t - length) / 0.25));
      const vibrato = 0.6 * Math.sin(2 * Math.PI * 5.4 * t);
      let sum = 0;
      for (const detune of [0.996, 1, 1.0045]) sum += saw(2 * Math.PI * f * detune * t + vibrato * detune, f, 9);
      low += 0.2 * (sum / 3 - low);
      return env * low * (shiver ? 1 - 0.55 * Math.abs(Math.sin(Math.PI * shiver * t)) : 1);
    });
  });
}

/** Pipe organ: every pipe of the stop speaking at once. */
const organ = (midi: number, length: number): Samples => once(`organ ${midi} ${length.toFixed(2)}`, () => held(midi, length, [1, 0.8, 0.45, 0.55, 0, 0.3, 0, 0.3, 0, 0.12, 0, 0.14, 0, 0, 0, 0.1], 0.05, 0.15));
const harpsichord = (midi: number): Samples => once(`harpsi ${midi}`, () => struck(hz(midi), 0.6, [[1, 1, 6], [2, 0.8, 7], [3, 0.6, 9], [4, 0.55, 11], [5, 0.35, 13], [7, 0.3, 17]]));
const celesta = (midi: number): Samples => once(`celesta ${midi}`, () => struck(hz(midi), 1.6, [[1, 1, 2.6], [4, 0.18, 8]]));
const toll = (midi: number): Samples => once(`toll ${midi}`, () => struck(hz(midi), 3.5, [[0.5, 0.5, 0.8], [1, 1, 1.1], [1.19, 0.7, 1.5], [1.5, 0.4, 2], [2, 0.5, 2.2], [2.74, 0.3, 3.5]]));
const timpani = (rand: () => number, midi: number): Samples => take(`timp ${midi}`, () => drum(rand, hz(midi), 4));

function ballLayer(level: number, sky: boolean): Loop {
  const wet = [sky ? 0.8 : 0.45, sky ? 0.7 : 0.4, sky ? 0.6 : 0.4, sky ? 0.55 : 0.35, sky ? 0.7 : 0.5][level]!;
  return compose(32, 6, WALTZ, wet, BALL_TUNE, ({ tape, at, on, tune }) => {
    let [root, notes] = BALL_CHORDS[at]!;
    const sing = (midi: number): number => (sky ? brighten(midi, 69) : midi);
    if (sky) {
      root = sing(root);
      notes = [sing(notes[0]), sing(notes[1]), sing(notes[2])];
      if (BALL_CHORDS[at] === Gmaj) [root, notes] = E7;
    }
    if (level === 0) {
      tune((unit, midi, seconds) => tape.add(on(unit), sky ? celesta(sing(midi)) : piano(sing(midi), seconds), 0.13, 0.12, 0.55));
      tape.add(on(0), piano(root, WALTZ * 5), 0.1, -0.2, 0.3);
      for (const unit of [2, 4]) tape.add(on(unit), piano(notes[unit / 2]!, WALTZ * 1.5), 0.045, -0.1, 0.4);
      if (sky) notes.forEach((n, i) => tape.add(on(0), choir(n, WALTZ * 5.5), 0.02, -0.5 + 0.5 * i, 0.8));
    }
    if (level === 1) {
      tape.add(on(0), strings(root, WALTZ * 1.6, 0.04), 0.17, 0.1, 0.25);
      for (const unit of [2, 4]) notes.forEach((n, i) => tape.add(on(unit), strings(n, WALTZ * 1, 0.03), 0.055, -0.4 + 0.4 * i, 0.35));
      if (sky && at % 2 === 0) tape.add(on(0), celesta(notes[2] + 24), 0.05, 0.5, 0.8);
    }
    if (level === 2) {
      tune((unit, midi, seconds) => {
        tape.add(on(unit), strings(sing(midi), seconds * 0.95, 0.07), 0.11, -0.3, 0.45);
        tape.add(on(unit), strings(sing(midi) - 12, seconds * 0.95, 0.09), 0.08, 0.3, 0.45);
        if (sky) tape.add(on(unit), choir(sing(midi) - 12, seconds * 0.9), 0.06, 0, 0.7);
      });
      tape.add(on(0), timpani(tape.rand, root), 0.24, 0.15, 0.4);
      tape.add(on(4), timpani(tape.rand, root), 0.09, 0.15, 0.4);
      if (at % 8 === 7) for (let i = 0; i < 12; i++) tape.add(on(i / 2), timpani(tape.rand, 40), 0.05 + 0.014 * i, 0.15, 0.4);
    }
    if (level === 3) {
      const climb = [notes[0], notes[1], notes[2], notes[0] + 12, notes[2], notes[1]];
      climb.forEach((n, i) => tape.add(on(i), sky ? celesta(n + 24) : harpsichord(n + 12), i ? 0.07 : 0.1, at % 2 ? 0.45 : -0.45, 0.3));
      for (const n of [notes[1] + 12, notes[2] + 12]) tape.add(on(0), strings(n, WALTZ * 5.8, 0.1, 11), 0.05, n % 2 ? -0.5 : 0.5, 0.45);
      for (const unit of [0, 2, 4]) tape.add(on(unit), drum(tape.rand, 50, 9), unit ? 0.08 : 0.17, 0, 0.3);
    }
    if (level === 4) {
      for (const n of [root, root + 12, ...notes, notes[0] + 12]) tape.add(on(0), organ(n, WALTZ * 5.8), 0.032, ((n % 5) - 2) * 0.2, 0.5);
      tune((unit, midi, seconds) => {
        tape.add(on(unit), organ(sing(midi), seconds * 0.93), 0.07, 0, 0.5);
        if (sky) tape.add(on(unit), choir(sing(midi), seconds * 0.9), 0.09, 0, 0.7);
      });
      if (at % 4 === 0) tape.add(on(0), toll(sky ? 69 : 57), 0.13, at % 8 ? 0.4 : -0.4, 0.7);
      if (at % 8 === 0) tape.add(on(0), crash(tape.rand), 0.1, 0.2, 0.5);
      tape.add(on(0), drum(tape.rand, 40, 5), 0.2, 0, 0.4);
    }
  }, swayed);
}

export const ball: OwnSong = {
  home: [45, [69, 73, 76]],
  // What brings each layer to the loudness of the march's at the same heat.
  trims: { calm: 1.045, tense: 0.35, battle: 1.687, onslaught: 1.28, cataclysm: 0.513, heavenCalm: 0.85, heavenTense: 0.398, heavenBattle: 1.163, heavenOnslaught: 0.956, heavenCataclysm: 0.767 },
  layer: (level, sky) => ballLayer(level, sky),
};
