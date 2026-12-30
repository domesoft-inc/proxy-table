// The casino's music, an original: a swinging lounge number in F with a walking bass, brushed drums,
// piano, vibraphone and brass, and on top of it the room: chips knocking together and a slot machine
// paying out now and then. Sixteen bars at 126 bpm.

import { Tape, bass, chime, hiss, hz, keys, reed, struck, vibes, written, type Loop, type Samples } from './synth.js';

/** A beat is three steps, so that the off beat falls late and the whole thing swings. */
const BEAT = 60 / 126;
const STEP = BEAT / 3;
const BAR = BEAT * 4;

/** Per bar: the bass walking in four, and the piano's chord. */
const BARS: readonly (readonly [readonly number[], readonly number[]])[] = [
  [[41, 45, 48, 49], [57, 60, 64, 67]],
  [[38, 42, 45, 44], [54, 60, 64, 66]],
  [[43, 46, 50, 47], [58, 62, 65, 69]],
  [[48, 46, 43, 46], [58, 64, 69, 70]],
  [[45, 48, 52, 51], [55, 60, 64, 67]],
  [[50, 48, 45, 44], [54, 60, 64, 66]],
  [[43, 45, 46, 47], [58, 62, 65, 69]],
  [[48, 43, 40, 45], [58, 62, 64, 69]],
  [[46, 50, 53, 50], [57, 62, 65, 69]],
  [[46, 49, 53, 48], [56, 61, 65, 67]],
  [[45, 48, 52, 49], [55, 60, 64, 67]],
  [[50, 45, 42, 44], [54, 60, 63, 66]],
  [[43, 46, 50, 49], [58, 62, 65, 69]],
  [[48, 52, 46, 40], [58, 64, 69, 70]],
  [[41, 45, 48, 50], [57, 62, 65, 69]],
  [[48, 46, 43, 40], [58, 62, 64, 69]],
];

/** The vibraphone's tune, in steps of a third of a beat. */
const TUNE = written(
  [
    'r:2 C5 A4:2 C5 D5:3 C5:3', 'r:3 F#5:2 E5 C5:3 A4:3', 'r:2 D5 Bb4:2 D5 F5:3 D5:3', 'E5:5 r G5 r:2 C5:3',
    'r:2 E5 C5:2 E5 G5:3 E5:3', 'r:3 A5:2 F#5 E5:3 C5:3', 'D5:2 F5 A5:3 G5:2 F5 D5:3', 'C5:6 r:6',
    'F5:3 D5:2 A4 D5:3 F5:3', 'F5:5 Db5 r:3 Bb4:3', 'E5:3 C5:2 G4 C5:3 E5:3', 'Eb5:5 D5 C5:3 A4:3',
    'r:2 Bb4 D5:2 F5 A5:3 F5:3', 'G5:2 E5 C5:3 Bb4:2 A4 G4:3', 'A4:2 C5 F5:6 r:3', 'r:6 G4:2 A4 Bb4:2 B4',
  ],
  12,
);

/** A clay chip on a clay chip: short, high and not quite a note. */
function chip(f: number): Samples {
  return struck(f, 0.09, [[1, 1, 70], [1.47, 0.7, 90], [2.09, 0.5, 120]]);
}

export function casino(): Loop {
  const tape = new Tape(16 * BAR);
  const rand = tape.rand;
  const brush = hiss(rand, 0.22, 900, 6000, (t) => Math.min(1, t / 0.02) * Math.exp(-t * 16));
  const sweep = hiss(rand, BEAT, 600, 3500, (t) => Math.sin((Math.PI * t) / BEAT));
  const ride = struck(hz(96), 0.5, [[1, 0.5, 9], [1.34, 0.6, 8], [1.79, 0.45, 11], [2.41, 0.3, 14]]);
  BARS.forEach(([walk, chord], at) => {
    const start = at * BAR;
    const on = (step: number): number => start + step * STEP;
    walk.forEach((n, i) => tape.add(on(i * 3), bass(n, BEAT * 0.8), i === 0 ? 0.17 : 0.14, 0, 0.03));
    // Ride: one, two-and, three, four-and. Brushes: a stir on one and three, a tap on two and four.
    for (const step of [0, 3, 5, 6, 9, 11]) tape.add(on(step), ride, step % 3 ? 0.012 : 0.02, 0.4, 0.2);
    for (const step of [0, 6]) tape.add(on(step), sweep, 0.05, -0.2, 0.15);
    for (const step of [3, 9]) tape.add(on(step), brush, 0.16, -0.15, 0.2);
    // The piano answers off the beat.
    for (const step of at % 2 ? [2, 9] : [5, 8]) chord.forEach((n, i) => tape.add(on(step) + i * 0.005, keys(n, BEAT * 0.4), 0.035, -0.5 + 0.1 * i, 0.3));
    // Brass: two quick stabs that end each four bars.
    if (at % 4 === 3) for (const [step, long] of [[8, 0.12], [11, 0.35]] as const) chord.forEach((n, i) => tape.add(on(step), reed(n + 12, long, 0.015, 0.22), 0.028, -0.4 + 0.27 * i, 0.45));
    // Somebody stacking chips at another table.
    for (const [step, pan] of at % 2 ? ([[4, 0.7], [4.4, 0.75], [4.9, 0.7]] as const) : ([[10, -0.75], [10.5, -0.7]] as const)) tape.add(on(step), chip(2600 + 500 * Math.abs(rand())), 0.02, pan, 0.35);
    // A slot machine pays out, far off: a run of little bells and the coins after it.
    if (at % 8 === 7) {
      [84, 88, 91, 96, 91, 96].forEach((n, i) => tape.add(on(4 + i * 0.7), chime(n + 1), 0.018, 0.55, 0.7));
      for (let i = 0; i < 14; i++) tape.add(on(8 + i * 0.3 + 0.1 * rand()), chip(3600 + 900 * rand()), 0.012, 0.55 + 0.2 * rand(), 0.5);
    }
  });
  for (const n of TUNE) tape.add(n.bar * BAR + n.unit * STEP, vibes(n.midi, n.long * STEP), 0.075, 0.12, 0.35);
  return tape.finish(0.4);
}
