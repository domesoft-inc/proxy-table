// Tavern Brawl: a 6/8 jig in G mixolydian, 32 bars.
import { MUSIC_RATE, type Loop, type Samples, hz, voice, Tape, pluck, soften, bass, drum, snare, crash, reed, choir, chime, once, take, resonate, saw, type OwnSong } from './synth.js';
/** Eighths to the second: 116 dotted-quarter beats a minute. */
const JIG_EIGHTH = 60 / 116 / 3;
const JIG_BAR = JIG_EIGHTH * 6;
/** Where the six eighths of a bar fall: a little long on the first of each three, for the lilt. */
const LILT = [0, 1.1, 2.03, 3, 4.1, 5.03] as const;

const A_PART = [
  'G4 B4 D5 G5 D5 B4', 'A4 C5 F5 C5 A4 F4', 'B4 D5 G5 B5 A5 G5', 'A5 F5 D5 C5 B4 A4',
  'G4 B4 D5 G5 D5 B4', 'C5 E5 G5 E5 C5 E5', 'F5 E5 D5 C5 B4 A4',
];
const B_PART = [
  'G5:2 D5 G5:2 B5', 'A5:2 F5 C5:2 F5', 'E5 F5 G5 A5 G5 E5', 'F5 E5 D5 A4:3',
  'B4 C5 D5 G5:2 D5', 'E5:2 G5 C6:2 G5', 'A5 G5 F5 D5 C5 A4',
];
const TUNE = [...A_PART, 'B4 G4 G4 G4:2 D4', ...A_PART, 'B4 G4 G4 G4 E5 F5', ...B_PART, 'G4 B4 D5 G5:3', ...B_PART, 'G5 D5 B4 G4:3'];

type Chord = 'G' | 'F' | 'C' | 'D';
const A_CHORDS: Chord[] = ['G', 'F', 'G', 'D', 'G', 'C', 'F', 'G'];
const B_CHORDS: Chord[] = ['G', 'F', 'C', 'D', 'G', 'C', 'F', 'G'];
const HARMONY: Chord[] = [...A_CHORDS, ...A_CHORDS, ...B_CHORDS, ...B_CHORDS];
/** Bass root, its fifth, three notes over them. */
const CHORDS: Record<Chord, readonly [number, number, readonly number[]]> = {
  G: [43, 50, [55, 59, 62]],
  F: [41, 48, [53, 57, 60]],
  C: [36, 43, [55, 60, 64]],
  D: [38, 45, [53, 57, 62]],
};

const STEP: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const SCALE = [0, 2, 4, 5, 7, 9, 11];

interface Note { bar: number; eighth: number; midi: number; long: number }

const NOTES: Note[] = TUNE.flatMap((text, bar) => {
  let eighth = 0;
  return text.split(' ').map((word) => {
    const [name, long = '1'] = word.split(':');
    const note = { bar, eighth, midi: 12 * (Number(name![1]) + 1) + STEP[name![0]!]!, long: Number(long) };
    eighth += note.long;
    return note;
  });
});

/** A third below, staying in the key. */
function third(midi: number): number {
  const at = SCALE.indexOf(midi % 12);
  const down = SCALE[(at + 5) % 7]!;
  return midi - ((midi % 12) - down + 12) % 12;
}

/** A folk fiddle: scooped into the note, bow scratch at its start, the wood ringing under it. */
function fiddle(rand: () => number, midi: number, length: number): Samples {
  const f = hz(midi);
  let phase = 0;
  const raw = voice(length + 0.09, (t) => {
    const env = Math.min(1, t / 0.022) * (t < length ? 1 : Math.max(0, 1 - (t - length) / 0.09));
    const scoop = 1 - 0.022 * Math.exp(-t * 45);
    const vibrato = 1 + 0.007 * Math.min(1, t / 0.2) * Math.sin(2 * Math.PI * 6 * t);
    phase += (2 * Math.PI * f * scoop * vibrato) / MUSIC_RATE;
    return env * (saw(phase, f) + rand() * (0.05 + 0.3 * Math.exp(-t * 60)));
  });
  const low = resonate(raw, 440, 160);
  const mid = resonate(raw, 1150, 420);
  const top = resonate(raw, 2900, 900);
  return raw.map((v, i) => 0.3 * v + 1.3 * low[i]! + 1.1 * mid[i]! + 0.7 * top[i]!);
}

/** The buzzing open fifth of a hurdy-gurdy, one bar long, overlapping the next. */
function gurdy(midi: number, length: number): Samples {
  const f = hz(midi);
  let low = 0;
  return voice(length + 0.12, (t) => {
    const env = Math.min(1, t / 0.12) * (t < length ? 1 : Math.max(0, 1 - (t - length) / 0.12));
    const buzz = 1 + 0.12 * Math.sin((2 * Math.PI * 2 * t) / JIG_BAR * 3);
    low += 0.22 * (saw(2 * Math.PI * f * t, f, 10) - low);
    return env * buzz * low;
  });
}

function whistle(rand: () => number, midi: number, length: number): Samples {
  const f = hz(midi);
  let phase = 0;
  let breath = 0;
  return voice(length + 0.06, (t) => {
    const env = Math.min(1, t / 0.018) * (t < length ? 1 : Math.max(0, 1 - (t - length) / 0.06));
    phase += (2 * Math.PI * f * (1 - 0.03 * Math.exp(-t * 55))) / MUSIC_RATE;
    breath += 0.3 * (rand() - breath);
    return env * (Math.sin(phase) + 0.12 * Math.sin(3 * phase) + 0.22 * breath * (1 + 2 * Math.exp(-t * 40)));
  });
}

/** A squeezebox: two reeds a little out of tune with each other. */
function squeeze(midi: number, length: number): Samples {
  const f = hz(midi);
  let low = 0;
  return voice(length + 0.08, (t) => {
    const env = Math.min(1, t / 0.025) * (t < length ? 1 : Math.max(0, 1 - (t - length) / 0.08));
    low += 0.35 * (saw(2 * Math.PI * f * t, f, 9) + saw(2 * Math.PI * f * 1.009 * t, f, 9) - low);
    return env * low;
  });
}

/** Several pairs of hands, none quite together. */
function clap(rand: () => number): Samples {
  const starts = [0, 0.008 + 0.003 * Math.abs(rand()), 0.019 + 0.004 * Math.abs(rand())];
  const raw = voice(0.16, (t) => rand() * starts.reduce((sum, s) => sum + (t >= s ? Math.exp(-(t - s) * (s === starts[2] ? 38 : 220)) : 0), 0));
  return resonate(raw, 1250, 800).map((v) => v * 4);
}

/** A boot on floorboards. */
function stomp(rand: () => number): Samples {
  let phase = 0;
  const knock = resonate(voice(0.3, (t) => rand() * Math.exp(-t * 60)), 210, 90);
  return voice(0.3, (t) => {
    phase += (2 * Math.PI * (52 + 60 * Math.exp(-t * 40))) / MUSIC_RATE;
    return Math.min(1, t / 0.002) * Math.sin(phase) * Math.exp(-t * 14);
  }).map((v, i) => v + 2.5 * knock[i]!);
}

/** A hand drum on a frame: a soft, short note that bends down. */
function bodhran(rand: () => number, low: number, decay: number): Samples {
  let phase = 0;
  let noise = 0;
  return voice(0.3, (t) => {
    noise += 0.2 * (rand() - noise);
    phase += (2 * Math.PI * (low + low * 0.45 * Math.exp(-t * 45))) / MUSIC_RATE;
    return Math.min(1, t / 0.002) * (Math.sin(phase) * Math.exp(-t * decay) + 0.7 * noise * Math.exp(-t * 55));
  });
}

/** Two spoons struck together. */
function spoon(rand: () => number): Samples {
  return voice(0.05, (t) => Math.min(1, t / 0.0005) * Math.exp(-t * 140) * (Math.sin(2 * Math.PI * 2350 * t) + 0.7 * Math.sin(2 * Math.PI * 3720 * t) + 0.4 * rand()));
}

/** Two tankards meeting. */
function clink(midi: number): Samples {
  const f = hz(midi);
  return voice(0.5, (t) => Math.min(1, t / 0.001) * [1, 2.32, 3.85, 5.2].reduce((sum, ratio, i) => sum + Math.sin(2 * Math.PI * f * ratio * t) * Math.exp(-t * (11 + i * 7)) / (i + 1), 0));
}

/** A mug that did not survive. */
function smash(rand: () => number): Samples {
  let last = 0;
  const shards = [3100, 4400, 5900, 7300];
  return voice(0.6, (t) => {
    const noise = rand();
    const bright = noise - last;
    last = noise;
    return bright * Math.exp(-t * 16) + shards.reduce((sum, f, i) => sum + (t > 0.02 * i ? 0.25 * Math.sin(2 * Math.PI * f * t) * Math.exp(-(t - 0.02 * i) * 18) : 0), 0);
  });
}

/** A room full of people on one vowel. `open`: "ey" shouted, otherwise "oh" sung. */
function crowd(rand: () => number, midi: number, length: number, open: boolean): Samples {
  const raw = new Float64Array(Math.round((length + 0.12) * MUSIC_RATE));
  for (let person = 0; person < 7; person++) {
    const f = hz(midi - (person % 2 ? 12 : 0)) * (1 + 0.014 * rand());
    const late = Math.abs(rand()) * 0.025;
    let phase = person;
    for (let i = 0; i < raw.length; i++) {
      const t = i / MUSIC_RATE - late;
      if (t < 0) continue;
      const env = Math.min(1, t / 0.03) * (t < length ? 1 : Math.max(0, 1 - (t - length) / 0.09));
      const slide = open ? 1 + 0.07 * Math.min(1, t / 0.12) - 0.07 : 1 + 0.008 * Math.sin(2 * Math.PI * 5 * t + person);
      phase += (2 * Math.PI * f * slide) / MUSIC_RATE;
      raw[i]! += (env * (saw(phase, f, 12) + 0.25 * rand())) / 7;
    }
  }
  const one = resonate(raw, open ? 640 : 460, 150);
  const two = resonate(raw, open ? 1800 : 850, 220);
  return raw.map((_, i) => 2.2 * one[i]! + 1.4 * two[i]!);
}

/** Pipes: a narrow, nasal reed that does not breathe. */
function pipes(midi: number, length: number): Samples {
  const f = hz(midi);
  const raw = voice(length + 0.05, (t) => {
    const env = Math.min(1, t / 0.012) * (t < length ? 1 : Math.max(0, 1 - (t - length) / 0.05));
    return env * saw(2 * Math.PI * f * t, f, 16);
  });
  const nose = resonate(raw, 1500, 500);
  return raw.map((v, i) => 0.25 * v + 1.6 * nose[i]!);
}

interface JigBar {
  tape: Tape;
  at: number;
  /** The time of an eighth of this bar. */
  on(eighth: number): number;
  root: number;
  fifth: number;
  notes: readonly number[];
  tune(play: (eighth: number, midi: number, seconds: number, accent: number) => void): void;
}

function jig(wetness: number, peakDb: number, play: (bar: JigBar) => void): Loop {
  const tape = new Tape(32 * JIG_BAR);
  for (let at = 0; at < 32; at++) {
    const [root, fifth, notes] = CHORDS[HARMONY[at]!];
    const on = (eighth: number): number => {
      const whole = Math.floor(eighth);
      const here = LILT[whole] ?? whole;
      const next = LILT[whole + 1] ?? whole + 1;
      return at * JIG_BAR + (here + (next - here) * (eighth - whole)) * JIG_EIGHTH;
    };
    play({
      tape, at, on, root, fifth, notes,
      tune: (sound) => {
        for (const n of NOTES) if (n.bar === at) sound(n.eighth, n.midi, on(n.eighth + n.long) - on(n.eighth), n.eighth % 3 === 0 ? 1 : 0.72);
      },
    });
  }
  return tape.finish(wetness, peakDb);
}

/** One fiddle over a drone, a foot keeping quiet time. */
function jigCalm(sky: boolean): Loop {
  return jig(sky ? 0.75 : 0.3, -7.4, ({ tape, on, tune }) => {
    if (sky) {
      for (const n of [55, 62, 67]) tape.add(on(0), once(`hum ${n}`, () => choir(n, JIG_BAR * 0.9)), 0.022, (n - 62) / 14, 0.6);
    } else {
      tape.add(on(0), once(`gurdy 43`, () => gurdy(43, JIG_BAR)), 0.05, -0.2, 0.15);
      tape.add(on(0), once(`gurdy 50`, () => gurdy(50, JIG_BAR)), 0.032, 0.2, 0.15);
    }
    tune((eighth, midi, seconds, accent) => tape.add(on(eighth), once(`fiddle ${midi} ${(seconds * 0.88).toFixed(3)}`, () => fiddle(tape.rand, midi, seconds * 0.88)), 0.075 * accent, 0.05, sky ? 0.6 : 0.3));
    if (sky) tape.add(on(0), chime(79), 0.03, 0.4, 0.8);
    tape.add(on(0), bodhran(tape.rand, 70, 18), 0.07, -0.15, 0.2);
  });
}

/** The regulars start clapping, and a lute joins. */
function jigTense(sky: boolean): Loop {
  return jig(sky ? 0.55 : 0.22, -8, ({ tape, on, root, fifth, notes }) => {
    for (const eighth of [3, 0]) tape.add(on(eighth), take('clap', () => clap(tape.rand)), eighth ? 0.2 : 0.09, eighth ? 0.3 : -0.35, 0.25);
    tape.add(on(5), take('clap', () => clap(tape.rand)), 0.06, -0.15, 0.25);
    [0, 2, 3, 5].forEach((eighth, i) =>
      notes.forEach((n, k) => tape.add(on(eighth) + 0.012 * k, once(`lute ${n} ${sky}`, () => soften(pluck(tape.rand, n + (sky ? 12 : 0), 0.5))), i % 2 ? 0.04 : 0.07, -0.45 + 0.1 * k, 0.25)));
    tape.add(on(0), bass(root, JIG_EIGHTH * 2.2), 0.1, 0, 0.05);
    tape.add(on(3), bass(fifth, JIG_EIGHTH * 2.2), 0.08, 0, 0.05);
    if (sky) for (const eighth of [0, 3]) tape.add(on(eighth), chime(notes[eighth ? 2 : 0]! + 24), 0.035, eighth ? 0.5 : -0.5, 0.7);
  });
}

/** On their feet: stomping, the hand drum running, squeezebox and whistle. */
function jigBattle(sky: boolean): Loop {
  return jig(sky ? 0.5 : 0.22, -4.5, ({ tape, on, notes, tune }) => {
    for (const eighth of [0, 3]) tape.add(on(eighth), take('stomp', () => stomp(tape.rand)), 0.22, 0, 0.2);
    for (let i = 0; i < 6; i++) tape.add(on(i), take(`hand ${i % 3}`, () => bodhran(tape.rand, i % 3 ? 130 : 92, i % 3 ? 26 : 14)), [0.17, 0.07, 0.1, 0.14, 0.07, 0.11][i]!, 0.25, 0.15);
    for (const [eighth, long] of [[0, 1], [2, 0.8], [3, 1], [5, 0.8]] as const)
      notes.forEach((n, i) => tape.add(on(eighth), once(`chord ${sky} ${n} ${long}`, () => (sky ? soften(pluck(tape.rand, n + 12, 0.6)) : squeeze(n, JIG_EIGHTH * long))), sky ? 0.07 : 0.026, -0.5 + 0.2 * i, 0.3));
    tune((eighth, midi, seconds, accent) => {
      tape.add(on(eighth), once(`whistle ${midi + 12} ${(seconds * 0.8).toFixed(3)}`, () => whistle(tape.rand, midi + 12, seconds * 0.8)), 0.07 * accent, -0.2, 0.4);
      if (sky) tape.add(on(eighth), chime(midi + 12), 0.028 * accent, 0.35, 0.7);
    });
  });
}

/** The fight: a second fiddle in harmony, spoons rattling, tankards, and a shout each four bars. */
function jigOnslaught(sky: boolean): Loop {
  return jig(sky ? 0.5 : 0.25, -5.8, ({ tape, at, on, root, tune }) => {
    tune((eighth, midi, seconds, accent) => tape.add(on(eighth), once(`fiddle ${third(midi)} ${(seconds * 0.8).toFixed(3)}`, () => fiddle(tape.rand, third(midi), seconds * 0.8)), 0.06 * accent, -0.4, 0.25));
    for (let i = 0; i < 12; i++) {
      tape.add(on(i / 2), take('spoon', () => spoon(tape.rand)), i % 6 === 0 ? 0.08 : i % 2 ? 0.028 : 0.05, 0.5, 0.15);
      tape.add(on(i / 2), bodhran(tape.rand, 150, 34), i % 2 ? 0.04 : 0.075, -0.3, 0.12);
    }
    for (const eighth of [0, 2, 3, 5]) tape.add(on(eighth), reed(root + 12, JIG_EIGHTH * 0.8, 0.008, 0.14), 0.09, 0, 0.1);
    if (at % 4 === 3) {
      for (const eighth of [3, 4, 5]) tape.add(on(eighth), take('stomp', () => stomp(tape.rand)), 0.12, 0, 0.2);
      tape.add(on(3), sky ? choir(79, JIG_EIGHTH * 2.5) : crowd(tape.rand, 67, JIG_EIGHTH * 1.8, true), 0.17, 0, 0.4);
    }
    if (at % 2 === 1) tape.add(on(at % 4 === 1 ? 3 : 0), sky ? chime(91) : clink(at % 4 === 1 ? 84 : 87), 0.05, at % 8 < 4 ? -0.6 : 0.6, 0.35);
  });
}

/** The whole room: everyone singing the tune, pipes over the top, tables banged and mugs broken. */
function jigCataclysm(sky: boolean): Loop {
  return jig(sky ? 0.55 : 0.3, -5.6, ({ tape, at, on, root, tune }) => {
    tune((eighth, midi, seconds, accent) => {
      tape.add(on(eighth), once(`voices ${sky} ${midi} ${seconds.toFixed(3)}`, () => (sky ? choir(midi, seconds * 0.7) : crowd(tape.rand, midi - 12, seconds * 0.85, false))), (sky ? 0.09 : 0.14) * accent, 0, 0.45);
      tape.add(on(eighth), once(`top ${sky} ${midi} ${seconds.toFixed(3)}`, () => (sky ? chime(midi + 12) : pipes(midi + 12, seconds * 0.95))), sky ? 0.04 : 0.035 * accent, 0.3, 0.35);
    });
    if (!sky) tape.add(on(0), pipes(55, JIG_BAR), 0.022, -0.35, 0.2);
    for (const eighth of [0, 3]) tape.add(on(eighth), drum(tape.rand, 44, 7), 0.2, 0, 0.3);
    tape.add(on(0), bass(root - 12, JIG_BAR * 0.8), 0.1, 0, 0.1);
    tape.add(on(3), snare(tape.rand), 0.1, 0.15, 0.3);
    if (at % 8 === 0) tape.add(on(0), crash(tape.rand), 0.1, 0.25, 0.4);
    if (!sky && at % 8 === 6) tape.add(on(4), take('smash', () => smash(tape.rand)), 0.09, at < 16 ? -0.55 : 0.55, 0.4);
    if (at % 8 === 7) for (let i = 0; i < 12; i++) tape.add(on(i / 2), snare(tape.rand), 0.025 + 0.008 * i, 0, 0.25);
  });
}

export const tavern: OwnSong = {
  home: [43, [67, 71, 74]],
  // What brings each layer to the loudness of the march's at the same heat.
  trims: { calm: 1.007, tense: 1.262, battle: 1.28, onslaught: 0.722, cataclysm: 0.862, heavenCalm: 0.992, heavenTense: 1.436, heavenBattle: 1.159, heavenOnslaught: 0.843, heavenCataclysm: 0.999 },
  layer: (level, sky) => [jigCalm, jigTense, jigBattle, jigOnslaught, jigCataclysm][level]!(sky),
};
