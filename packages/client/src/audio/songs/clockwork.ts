// Clockwork: 7/8 (2+2+3) in D minor, 24 bars.
import { MUSIC_RATE, type Loop, type Samples, hz, voice, pluck, soften, bass, drum, snare, crash, reed, choir, chime, once, take, resonate, written, brighten, compose, struck, held, hiss, type OwnSong } from './synth.js';

const COG = 60 / 250;

const CLOCK_TUNE = written([
  'D5 A5 F5 A5 D6 A5 F5', 'E5 A5 F5 A5 D5:3', 'F5 Bb5 D6 Bb5 F5:3', 'E5 A5 C#6 A5 E5:3',
  'D5 A5 F5 A5 D6 E6 F6', 'D6:2 Bb5:2 G5:3', 'A5 C#6 E6 C#6 A5 G5 F5', 'E5:2 C#5:2 A4:3',
  'F5:2 A5:2 D6:3', 'C6:2 A5:2 F5:3', 'Bb5 A5 G5 F5 G5 A5 Bb5', 'A5:4 E5:3',
  'F5:2 A5:2 D6:3', 'E6:2 C6:2 G5:3', 'Bb5 D6 G6 D6 Bb5 A5 G5', 'A5:2 C#6:2 E6:3',
  'D5 A5 F5 A5 D6 A5 F5', 'E5 A5 F5 A5 D5:3', 'F5 Bb5 D6 Bb5 F5:3', 'E5 A5 C#6 A5 E5:3',
  'D5 F5 A5 D6 F6 D6 A5', 'G5 Bb5 D6 G6 D6 Bb5 G5', 'A5 E5 C#5 E5 A5 C#6 E6', 'D6:4 r:3',
], 7);

/** Bass and three notes over it. */
type Gear = readonly [number, readonly [number, number, number]];
const DM: Gear = [38, [62, 65, 69]];
const BB: Gear = [34, [62, 65, 70]];
const AM: Gear = [33, [61, 64, 69]];
const GM: Gear = [31, [62, 67, 70]];
const FM: Gear = [41, [60, 65, 69]];
const CM: Gear = [36, [60, 64, 67]];
const CLOCK_CHORDS: Gear[] = [DM, DM, BB, AM, DM, GM, AM, AM, DM, FM, GM, AM, DM, CM, GM, AM, DM, DM, BB, AM, DM, GM, AM, DM];

/** The tines of a music box. */
const box = (midi: number): Samples => once(`box ${midi}`, () => struck(hz(midi), 1.3, [[1, 1, 3.5], [3.93, 0.22, 9], [9.2, 0.07, 18]]));
/** Glass, rubbed and struck, for heaven. */
const glass = (midi: number): Samples => once(`glass ${midi}`, () => struck(hz(midi), 2.2, [[1, 1, 1.8], [1.002, 0.7, 1.8], [2.76, 0.18, 4]]));
const tick = (rand: () => number, f: number): Samples => take(`tick ${f}`, () => resonate(voice(0.05, (t) => rand() * Math.exp(-t * 600)), f, 200));
const anvil = (): Samples => take('anvil', () => struck(587, 1.1, [[1, 1, 7], [1.47, 0.8, 9], [2.09, 0.9, 6], [2.56, 0.6, 12], [4.13, 0.4, 16]]));
const ratchet = (rand: () => number): Samples => take('ratchet', () => resonate(voice(0.2, (t) => rand() * Math.exp(-((t % 0.025) * 260))), 2600, 900));
const steam = (rand: () => number): Samples => take('steam', () => hiss(rand, 0.35, 2500, 9000, (t) => Math.min(1, t / 0.02) * Math.exp(-t * 9)));
/** A hammer driven by a piston. */
const piston = (): Samples => once('piston', () => {
  let phase = 0;
  return voice(0.45, (t) => {
    phase += (2 * Math.PI * (48 + 110 * Math.exp(-t * 35))) / MUSIC_RATE;
    return Math.min(1, t / 0.002) * Math.tanh(2.5 * Math.sin(phase)) * Math.exp(-t * 11);
  });
});
/** Short, square and woody, like a clockwork clarinet. */
const clarinet = (midi: number, length: number): Samples => once(`clar ${midi} ${length.toFixed(3)}`, () => held(midi, length, [1, 0, 0.55, 0, 0.3, 0, 0.16, 0, 0.08], 0.008, 0.05));

const GROUPS = [0, 2, 4] as const;

function clockworkLayer(level: number, sky: boolean): Loop {
  const chime = sky ? glass : box;
  const wet = [sky ? 0.6 : 0.28, sky ? 0.45 : 0.2, sky ? 0.45 : 0.22, sky ? 0.4 : 0.2, sky ? 0.5 : 0.3][level]!;
  return compose(24, 7, COG, wet, CLOCK_TUNE, ({ tape, at, on, tune }) => {
    let [root, notes] = CLOCK_CHORDS[at]!;
    const sing = (midi: number): number => (sky ? brighten(midi, 62) : midi);
    if (sky) {
      root = sing(root);
      notes = [sing(notes[0]), sing(notes[1]), sing(notes[2])];
      if (CLOCK_CHORDS[at] === CM) [root, notes] = AM;
    }
    if (level === 0) {
      tune((unit, midi, seconds) => tape.add(on(unit), chime(sing(midi)), 0.1, -0.15 + 0.3 * (unit % 2), 0.5));
      for (let i = 0; i < 7; i++) tape.add(on(i), tick(tape.rand, i % 2 ? 1700 : 2500), GROUPS.includes(i as 0) ? 0.5 : 0.22, i % 2 ? 0.45 : -0.45, 0.2);
      for (const unit of GROUPS) tape.add(on(unit), chime(notes[unit / 2]! - 12), 0.05, 0.3, 0.4);
    }
    if (level === 1) {
      const figure = [root + 12, notes[0], root + 12, notes[1], root + 24, notes[2], notes[1]];
      figure.forEach((midi, i) => tape.add(on(i), sky ? glass(midi + 12) : once(`pizz ${midi}`, () => soften(pluck(tape.rand, midi, 0.4))), GROUPS.includes(i as 0) ? 0.13 : 0.07, i % 2 ? 0.3 : -0.3, 0.2));
      for (const unit of GROUPS) tape.add(on(unit), once(`block ${unit}`, () => struck(unit ? 720 : 900, 0.12, [[1, 1, 50], [2.7, 0.4, 80]])), 0.12, -0.25, 0.25);
    }
    if (level === 2) {
      for (const unit of GROUPS) tape.add(on(unit), sky ? drum(tape.rand, 55, 9) : piston(), 0.3, 0, 0.12);
      for (const unit of [3, 6]) tape.add(on(unit), sky ? glass(notes[2] + 24) : steam(tape.rand), sky ? 0.05 : 0.22, 0.4, 0.3);
      for (const [unit, long] of [[0, 2], [2, 2], [4, 3]] as const) tape.add(on(unit), bass(root, long * COG * 0.8), 0.16, 0, 0.05);
      tune((unit, midi, seconds) => tape.add(on(unit), sky ? held(sing(midi) - 12, seconds * 0.9, [1, 0.3, 0.1], 0.03, 0.1) : clarinet(midi - 12, seconds * 0.7), 0.09, -0.2, 0.35));
    }
    if (level === 3) {
      for (let i = 0; i < 14; i++) {
        const midi = notes[[0, 1, 2, 1][i % 4]!]! + (i % 8 < 4 ? 12 : 24);
        tape.add(on(i / 2), chime(midi), i % 4 === 0 ? 0.07 : 0.04, i % 4 < 2 ? -0.55 : 0.55, 0.3);
      }
      tape.add(on(0), sky ? glass(notes[0] + 36) : anvil(), sky ? 0.06 : 0.1, 0.35, 0.3);
      if (!sky) tape.add(on(at % 2 ? 6 : 3), ratchet(tape.rand), 0.22, at % 4 < 2 ? -0.5 : 0.5, 0.2);
      for (const unit of [1, 3, 5, 6]) tape.add(on(unit), snare(tape.rand), 0.07, -0.1, 0.2);
    }
    if (level === 4) {
      // The factory's whistle: the chord, held.
      notes.forEach((n, i) => tape.add(on(0), sky ? choir(n + 12, COG * 6.5) : held(n + 12, COG * 6.2, [1, 0.5, 0.3, 0.12, 0.06], 0.06, 0.12, 0.004), sky ? 0.06 : 0.035, -0.5 + 0.5 * i, 0.45));
      tune((unit, midi, seconds) => tape.add(on(unit), sky ? glass(sing(midi) + 12) : reed(midi - 12, seconds * 0.85, 0.008, 0.35), sky ? 0.09 : 0.1, 0.1, 0.35));
      for (const unit of GROUPS) tape.add(on(unit), drum(tape.rand, 38, 6), 0.22, 0, 0.3);
      for (const unit of [2, 4]) tape.add(on(unit), sky ? glass(notes[1] + 24) : anvil(), sky ? 0.05 : 0.11, unit === 2 ? -0.45 : 0.45, 0.35);
      if (at % 4 === 0) tape.add(on(0), crash(tape.rand), 0.09, 0.2, 0.4);
      if (at % 8 === 7) for (let i = 0; i < 14; i++) tape.add(on(i / 2), sky ? glass(74 + i) : tick(tape.rand, 900 + i * 180), sky ? 0.04 : 0.2 + i * 0.03, -0.6 + i * 0.09, 0.3);
    }
  });
}

export const clockwork: OwnSong = {
  home: [38, [62, 66, 69]],
  // What brings each layer to the loudness of the march's at the same heat.
  trims: { calm: 1.147, tense: 1.8, battle: 1.134, onslaught: 1.266, cataclysm: 0.51, heavenCalm: 0.837, heavenTense: 0.662, heavenBattle: 0.846, heavenOnslaught: 0.596, heavenCataclysm: 1.311 },
  layer: (level, sky) => clockworkLayer(level, sky),
};
