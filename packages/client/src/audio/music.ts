// The two background tracks, made from plain arithmetic like the other built-in sounds. Both are
// original. Making one takes a second or so, so the page asks the sound worker for it
// (store/sound/builder.ts). No imports: tools can load this file on its own.

/**
 * The in-game music is layers that play together: a calm bed with a tension layer, an action layer,
 * an onslaught and a cataclysm stacked over it, the same five again in heavenly dress, and a heartbeat (audio/mood.ts says which).
 */
export type GameLayer = 'calm' | 'tense' | 'battle' | 'onslaught' | 'cataclysm' | 'heavenCalm' | 'heavenTense' | 'heavenBattle' | 'heavenOnslaught' | 'heavenCataclysm';

/** The in-game songs. A game plays one of them, chosen at random. */
export const SONGS = ['march', 'storm', 'dunes'] as const;
export type SongId = (typeof SONGS)[number];

/** A layer of the march goes by its own name; the other songs add theirs. */
type OfSong = GameLayer | 'ascend';
/** `ascend` is no loop: it is played once, on the way up to heaven. */
export type TrackId = 'menu' | 'lobby' | 'heart' | OfSong | `${OfSong}@${Exclude<SongId, 'march'>}`;

export const MUSIC_RATE = 44100;

/** One loop, left and right. Its end runs into its start, so it can repeat for ever. */
export type Loop = [Float32Array, Float32Array];

type Samples = Float64Array;

const hz = (midi: number): number => 440 * 2 ** ((midi - 69) / 12);

function voice(seconds: number, fn: (t: number) => number): Samples {
  const out = new Float64Array(Math.round(seconds * MUSIC_RATE));
  for (let i = 0; i < out.length; i++) out[i] = fn(i / MUSIC_RATE);
  return out;
}

/** The mix of one loop: instruments are placed on it, then it is given its room and level. */
class Tape {
  private readonly n: number;
  private readonly dry: [Samples, Samples];
  private readonly send: [Samples, Samples];
  private seed = 7;

  constructor(seconds: number) {
    this.n = Math.round(seconds * MUSIC_RATE);
    this.dry = [new Float64Array(this.n), new Float64Array(this.n)];
    this.send = [new Float64Array(this.n), new Float64Array(this.n)];
  }

  /** Noise from -1 to 1, the same every time. */
  rand = (): number => ((this.seed = (this.seed * 48271) % 2147483647) / 2147483647) * 2 - 1;

  /** Adds a mono voice. Anything past the end wraps to the start, so the loop has no seam. */
  add(at: number, samples: Samples, gain: number, pan: number, room: number): void {
    const from = Math.round(at * MUSIC_RATE);
    const l = gain * Math.cos(((pan + 1) * Math.PI) / 4);
    const r = gain * Math.sin(((pan + 1) * Math.PI) / 4);
    for (let i = 0; i < samples.length; i++) {
      const j = (((from + i) % this.n) + this.n) % this.n;
      const v = samples[i]!;
      this.dry[0][j]! += v * l;
      this.dry[1][j]! += v * r;
      this.send[0][j]! += v * l * room;
      this.send[1][j]! += v * r * room;
    }
  }

  /** Damped feedback combs then all-passes. Run over the loop twice so the tail wraps. */
  private room(input: Samples, delays: readonly number[]): Samples {
    const n = this.n;
    const out = new Float64Array(n);
    for (const seconds of delays) {
      const line = new Float64Array(Math.round(seconds * MUSIC_RATE));
      let low = 0;
      for (let i = 0, p = 0; i < n * 2; i++, p = (p + 1) % line.length) {
        const y = line[p]!;
        low += 0.45 * (y - low);
        line[p] = input[i % n]! + low * 0.82;
        if (i >= n) out[i - n]! += y / delays.length;
      }
    }
    for (const seconds of [0.0051, 0.0017]) {
      const line = new Float64Array(Math.round(seconds * MUSIC_RATE));
      const source = out.slice();
      for (let i = 0, p = 0; i < n * 2; i++, p = (p + 1) % line.length) {
        const held = line[p]!;
        line[p] = source[i % n]! + held * 0.5;
        if (i >= n) out[i - n] = held - 0.5 * line[p]!;
      }
    }
    return out;
  }

  /** The finished loop, its loudest sample at `peakDb`. */
  finish(wetness: number, peakDb = -6): Loop {
    const wet = [this.room(this.send[0], [0.0297, 0.0371, 0.0411, 0.0437]), this.room(this.send[1], [0.0313, 0.0359, 0.0427, 0.0461])];
    const mix = this.dry.map((channel, c) => channel.map((v, i) => v + wet[c]![i]! * wetness));
    let peak = 0;
    for (const channel of mix) for (const v of channel) peak = Math.max(peak, Math.abs(v));
    const level = 10 ** (peakDb / 20) / peak;
    return [Float32Array.from(mix[0]!, (v) => v * level), Float32Array.from(mix[1]!, (v) => v * level)];
  }
}

/** Plucked string (Karplus-Strong), for the harp. */
function pluck(rand: () => number, midi: number, seconds = 2.2): Samples {
  const period = MUSIC_RATE / hz(midi) - 0.5; // the two-point average adds half a sample
  const size = Math.floor(period);
  const frac = period - size;
  const line = new Float64Array(Math.round(seconds * MUSIC_RATE));
  let soft = 0;
  for (let i = 0; i <= size; i++) line[i] = soft = soft * 0.55 + rand() * 0.45;
  for (let i = size + 1; i < line.length; i++) {
    const a = line[i - size]! * (1 - frac) + line[i - size - 1]! * frac;
    const b = line[i - size - 1]! * (1 - frac) + (line[i - size - 2] ?? 0) * frac;
    line[i] = 0.498 * (a + b);
  }
  const fade = Math.round(0.2 * MUSIC_RATE);
  for (let i = 0; i < fade; i++) line[line.length - 1 - i]! *= i / fade;
  return line;
}

/** Takes the pick's edge off. */
function soften(samples: Samples): Samples {
  let low = 0;
  return samples.map((v) => (low += 0.3 * (v - low)));
}

/** Slow, wide string-like pad: a few detuned soft partials. */
function pad(midi: number, length: number, detune: number): Samples {
  const f = hz(midi) * detune;
  const attack = 0.9;
  const release = 1.4;
  return voice(length + release, (t) => {
    const env = Math.min(1, t / attack) * (t < length ? 1 : Math.max(0, 1 - (t - length) / release));
    const w = 2 * Math.PI * f * t + 0.6 * Math.sin(2 * Math.PI * 4.2 * t) * 0.3;
    return env * (Math.sin(w) + 0.32 * Math.sin(2 * w) + 0.14 * Math.sin(3 * w) + 0.05 * Math.sin(4 * w));
  });
}

/** Breathy flute for the melody. */
function flute(rand: () => number, midi: number, length: number): Samples {
  const f = hz(midi);
  let phase = 0;
  let breath = 0;
  return voice(length + 0.25, (t) => {
    const env = Math.min(1, t / 0.09) * (t < length ? 1 : Math.max(0, 1 - (t - length) / 0.25));
    const vibrato = 1 + 0.005 * Math.min(1, t / 0.5) * Math.sin(2 * Math.PI * 5 * t);
    phase += (2 * Math.PI * f * vibrato) / MUSIC_RATE;
    breath += 0.12 * (rand() - breath);
    return env * (Math.sin(phase) + 0.18 * Math.sin(2 * phase) + 0.06 * Math.sin(3 * phase) + 0.06 * breath);
  });
}

function bass(midi: number, length: number): Samples {
  const f = hz(midi);
  return voice(length + 0.3, (t) => {
    const env = Math.min(1, t / 0.04) * Math.exp(-t * 0.35) * (t < length ? 1 : Math.max(0, 1 - (t - length) / 0.3));
    return env * (Math.sin(2 * Math.PI * f * t) + 0.25 * Math.sin(4 * Math.PI * f * t));
  });
}

/** The main menu and the deck editor: D dorian, 80 bpm, sixteen bars. */
function menu(): Loop {
  const beat = 60 / 80;
  const bar = beat * 4;
  const tape = new Tape(16 * bar);
  // Per bar: bass note, pad chord, harp notes low to high.
  type Chord = readonly [number, readonly number[], readonly number[]];
  const Dm: Chord = [38, [57, 62, 65, 69], [50, 57, 62, 65, 69]];
  const Bb: Chord = [34, [58, 62, 65, 69], [46, 53, 58, 62, 69]];
  const F: Chord = [41, [57, 60, 65, 69], [53, 57, 60, 65, 69]];
  const C: Chord = [36, [55, 60, 64, 67], [48, 55, 60, 64, 67]];
  const G: Chord = [43, [55, 59, 62, 67], [43, 55, 59, 62, 67]];
  const Asus: Chord = [33, [57, 62, 64, 69], [45, 52, 57, 62, 64]];
  const A: Chord = [33, [57, 61, 64, 69], [45, 52, 57, 61, 64]];
  // A pad note is the slowest thing to make and the chords come round again: each is made once.
  const pads = new Map<string, Samples>();
  const held = (midi: number, detune: number): Samples => {
    let made = pads.get(`${midi} ${detune}`);
    if (!made) pads.set(`${midi} ${detune}`, (made = pad(midi, bar, detune)));
    return made;
  };
  [Dm, Bb, F, C, Dm, G, Bb, Asus, Dm, Bb, F, C, G, Bb, Asus, A].forEach(([root, notes, harp], at) => {
    const start = at * bar;
    notes.forEach((n, i) => {
      const pan = -0.6 + 0.4 * i;
      tape.add(start, held(n, 0.997), 0.026, pan, 0.5);
      tape.add(start, held(n, 1.003), 0.026, -pan, 0.5);
    });
    tape.add(start, bass(root, bar - 0.1), 0.13, 0, 0.05);
    // One harp note a beat.
    [0, 2, 3, 4].forEach((step, i) => {
      const late = 0.006 * Math.abs(tape.rand());
      const loud = i === 0 ? 1 : 0.7;
      tape.add(start + i * beat + late, soften(pluck(tape.rand, harp[step]!)), 0.15 * loud, -0.35 + 0.15 * step, 0.35);
    });
  });
  // The tune: [bar, beat, note, beats]. Long, low notes with plenty of rest.
  const melody = [
    [4, 0, 69, 3], [5, 0, 67, 3], [6, 0, 65, 2], [6, 2, 69, 2], [7, 0, 64, 3],
    [10, 0, 72, 2], [10, 2, 69, 2], [11, 0, 67, 3],
    [12, 0, 71, 2], [12, 2, 67, 2], [13, 0, 69, 3], [14, 0, 64, 2], [14, 2, 62, 2], [15, 0, 61, 3],
  ] as const;
  for (const [at, on, midi, beats] of melody) tape.add(at * bar + on * beat, flute(tape.rand, midi, beats * beat * 0.95), 0.06, 0.12, 0.6);
  return tape.finish(0.55);
}

/** Soft electric piano: a sine that starts a little bright. */
function keys(midi: number, length: number): Samples {
  const f = hz(midi);
  return voice(length + 0.2, (t) => {
    const env = Math.min(1, t / 0.008) * Math.exp(-t * 2.2) * (t < length ? 1 : Math.max(0, 1 - (t - length) / 0.2));
    const w = 2 * Math.PI * f * t;
    return env * (Math.sin(w + 0.9 * Math.exp(-t * 5) * Math.sin(w)) + 0.12 * Math.sin(2 * w));
  });
}

/** Vibraphone: a ringing bar with its slow shimmer. */
function vibes(midi: number, length: number): Samples {
  const f = hz(midi);
  return voice(length + 0.6, (t) => {
    const env = Math.min(1, t / 0.006) * Math.exp(-t * 1.6) * (t < length ? 1 : Math.max(0, 1 - (t - length) / 0.6));
    const shimmer = 1 + 0.18 * Math.sin(2 * Math.PI * 5.5 * t);
    return env * shimmer * (Math.sin(2 * Math.PI * f * t) + 0.12 * Math.exp(-t * 8) * Math.sin(2 * Math.PI * 4 * f * t));
  });
}

function shaker(rand: () => number): Samples {
  let last = 0;
  return voice(0.09, (t) => {
    const noise = rand();
    const bright = noise - last;
    last = noise;
    return bright * Math.min(1, t / 0.015) * Math.exp(-t * 55);
  });
}

/** The click of a stick on a drum's rim. */
function rim(rand: () => number): Samples {
  return voice(0.08, (t) => Math.min(1, t / 0.001) * Math.exp(-t * 90) * (Math.sin(2 * Math.PI * 820 * t) + 0.4 * rand()));
}

/** The waiting room: easy lift music, a bossa nova in C at 112 bpm, sixteen bars. */
function lobby(): Loop {
  const beat = 60 / 112;
  const bar = beat * 4;
  const tape = new Tape(16 * bar);
  // Per bar: bass root, its fifth, the piano's chord.
  type Chord = readonly [number, number, readonly number[]];
  const Cmaj7: Chord = [36, 43, [59, 64, 67, 72]];
  const Am7: Chord = [33, 40, [60, 64, 67, 69]];
  const Dm7: Chord = [38, 45, [60, 62, 65, 69]];
  const G7: Chord = [43, 38, [59, 62, 65, 69]];
  const Em7: Chord = [40, 47, [59, 62, 64, 67]];
  const A7: Chord = [33, 40, [61, 64, 67, 69]];
  const Fmaj7: Chord = [41, 36, [60, 64, 65, 69]];
  const Fm6: Chord = [41, 36, [60, 62, 65, 68]];
  const chords = [Cmaj7, Am7, Dm7, G7, Em7, A7, Dm7, G7, Fmaj7, Fm6, Em7, A7, Dm7, G7, Cmaj7, G7];
  chords.forEach(([root, fifth, chord], at) => {
    const start = at * bar;
    const on = (b: number): number => start + b * beat;
    // Bass on one and three, each with its pickup.
    tape.add(on(0), bass(root, beat * 1.3), 0.16, 0, 0.03);
    tape.add(on(1.5), bass(root, beat * 0.3), 0.09, 0, 0.03);
    tape.add(on(2), bass(fifth, beat * 1.3), 0.13, 0, 0.03);
    tape.add(on(3.5), bass(fifth, beat * 0.3), 0.08, 0, 0.03);
    for (const b of [0, 1.5, 3]) chord.forEach((n, i) => tape.add(on(b) + i * 0.006, keys(n, beat * 0.8), b === 0 ? 0.045 : 0.035, -0.45 + 0.12 * i, 0.3));
    for (let i = 0; i < 8; i++) tape.add(on(i / 2), shaker(tape.rand), i % 2 ? 0.035 : 0.018, 0.35, 0.1);
    for (const b of at % 2 ? [1, 2.5] : [0, 1.5, 3]) tape.add(on(b), rim(tape.rand), 0.022, -0.25, 0.25);
  });
  // The tune: [bar, beat, note, beats].
  const melody = [
    [0, 0, 76, 1.5], [0, 1.5, 79, 2], [1, 0, 76, 1], [1, 1, 72, 2], [2, 0, 74, 1.5], [2, 1.5, 77, 1.5], [3, 0, 74, 2.5],
    [4, 0, 71, 1.5], [4, 1.5, 74, 2], [5, 0, 73, 1], [5, 1, 76, 2], [6, 0, 77, 1], [6, 1, 76, 0.5], [6, 1.5, 74, 2], [7, 0, 71, 2],
    [8, 0, 81, 2.5], [9, 0, 80, 2.5], [10, 0, 79, 1.5], [10, 1.5, 76, 2], [11, 0, 73, 2.5],
    [12, 0, 74, 1], [12, 1, 77, 1], [12, 2, 81, 1.5], [13, 0, 79, 1.5], [13, 1.5, 77, 2], [14, 0, 76, 3], [15, 2, 67, 0.5], [15, 2.5, 71, 0.5], [15, 3, 74, 1],
  ] as const;
  for (const [at, on, midi, beats] of melody) tape.add(at * bar + on * beat, vibes(midi, beats * beat), 0.07, 0.15, 0.4);
  return tape.finish(0.4);
}

// ---- In the game. ----
//
// Three songs built the same way: 16 bars in five levels that are heard on top of one another. All
// of a song walks one rhythm and shares one theme, so a new level is the same music grown bigger,
// and climbing only ever adds. Heaven is the same song again: a major key, harps and a choir.

/** A chord for two bars: bass note and three notes over it. */
type GameChord = readonly [number, readonly [number, number, number]];

interface Song {
  /** Beats to the minute. */
  tempo: number;
  /** Where the rhythm falls in a bar, in beats; and the same walked faster, for the top tiers. */
  walk: readonly number[];
  run: readonly number[];
  /** Where the battle's snare falls. */
  backbeat: readonly number[];
  earth: readonly GameChord[];
  heaven: readonly GameChord[];
  /** The theme, two bars to a chord: [beat, which note of the chord, octaves up, beats held]. */
  theme: readonly (readonly [number, number, number, number])[];
  /** The calm's quiet rhythm instrument. */
  pulse(rand: () => number, midi: number): Samples;
  /** What carries the theme in battle. */
  lead(rand: () => number, midi: number, seconds: number): Samples;
}

const SONG: Record<SongId, Song> = {
  /** A three-three-two march in D minor. */
  march: {
    tempo: 112,
    walk: [0, 1.5, 3],
    run: [0, 0.75, 1.5, 2, 2.75, 3.5],
    backbeat: [2],
    earth: [
      [38, [62, 65, 69]], [34, [62, 65, 70]], [41, [60, 65, 69]], [36, [60, 64, 67]],
      [38, [62, 65, 69]], [34, [62, 65, 70]], [43, [62, 67, 70]], [33, [61, 64, 69]],
    ],
    heaven: [
      [38, [62, 66, 69]], [43, [62, 67, 71]], [35, [62, 66, 71]], [33, [61, 64, 69]],
      [38, [62, 66, 69]], [43, [62, 67, 71]], [40, [64, 67, 71]], [33, [61, 64, 69]],
    ],
    theme: [[0, 0, 0, 1.5], [1.5, 1, 0, 1.5], [3, 2, 0, 1], [4, 0, 1, 1.5], [5.5, 2, 0, 1.5], [7, 1, 0, 1]],
    pulse: (rand, midi) => soften(pluck(rand, midi, 1.4)),
    lead: (_rand, midi, seconds) => reed(midi, seconds * 0.9, 0.035, 0.18),
  },
  /** A fast gallop in E minor, with bells in the quiet and bright brass in the fight. */
  storm: {
    tempo: 132,
    walk: [0, 1, 1.5, 2, 3, 3.5],
    run: [0, 0.5, 0.75, 1, 1.5, 1.75, 2, 2.5, 2.75, 3, 3.5, 3.75],
    backbeat: [1, 3],
    earth: [
      [40, [64, 67, 71]], [36, [64, 67, 72]], [43, [62, 67, 71]], [38, [62, 66, 69]],
      [40, [64, 67, 71]], [36, [64, 67, 72]], [33, [64, 69, 72]], [35, [63, 66, 71]],
    ],
    heaven: [
      [40, [64, 68, 71]], [33, [64, 69, 73]], [37, [64, 68, 73]], [35, [63, 66, 71]],
      [40, [64, 68, 71]], [33, [64, 69, 73]], [42, [66, 69, 73]], [35, [63, 66, 71]],
    ],
    theme: [[0, 0, 0, 1], [1, 0, 0, 0.5], [1.5, 1, 0, 0.5], [2, 2, 0, 2], [4, 1, 0, 1], [5, 2, 0, 1], [6, 0, 1, 2]],
    pulse: (_rand, midi) => vibes(midi, 0.5),
    lead: (_rand, midi, seconds) => reed(midi, seconds * 0.9, 0.015, 0.3),
  },
  /** A slow, heavy desert sway in A, with plucked strings and a pipe. */
  dunes: {
    tempo: 96,
    walk: [0, 0.75, 1.5, 2.5, 3],
    run: [0, 0.75, 1.25, 1.5, 2, 2.5, 3, 3.5],
    backbeat: [3],
    earth: [
      [33, [61, 64, 69]], [34, [62, 65, 70]], [31, [62, 67, 70]], [33, [61, 64, 69]],
      [38, [62, 65, 69]], [34, [62, 65, 70]], [31, [62, 67, 70]], [33, [61, 64, 69]],
    ],
    heaven: [
      [33, [61, 64, 69]], [38, [62, 66, 69]], [42, [61, 66, 69]], [40, [59, 64, 68]],
      [33, [61, 64, 69]], [38, [62, 66, 69]], [35, [62, 66, 71]], [40, [59, 64, 68]],
    ],
    theme: [[0, 0, 0, 1], [1, 1, 0, 0.5], [1.5, 0, 0, 0.5], [2, 2, 0, 2], [4, 2, 0, 0.75], [4.75, 1, 0, 0.75], [5.5, 0, 0, 0.5], [6, 1, 0, 2]],
    pulse: (rand, midi) => pluck(rand, midi, 0.9),
    lead: (rand, midi, seconds) => flute(rand, midi + 12, seconds * 0.9),
  },
};

/** A drum: a thud that drops in pitch, with some skin noise. */
function drum(rand: () => number, low: number, decay: number): Samples {
  let noise = 0;
  let phase = 0;
  return voice(0.7, (t) => {
    noise += 0.1 * (rand() - noise);
    phase += (2 * Math.PI * (low + low * 0.7 * Math.exp(-t * 30))) / MUSIC_RATE;
    return Math.min(1, t / 0.003) * (Math.sin(phase) * Math.exp(-t * decay) + noise * Math.exp(-t * 20));
  });
}

/** A snare: a short tone with a rattle of noise. */
function snare(rand: () => number): Samples {
  let low = 0;
  return voice(0.25, (t) => {
    const noise = rand();
    low += 0.25 * (noise - low);
    return Math.min(1, t / 0.001) * (0.5 * Math.sin(2 * Math.PI * 190 * t) * Math.exp(-t * 28) + (noise - low) * 0.8 * Math.exp(-t * 18));
  });
}

/** A cymbal crash: a long wash of bright noise. */
function crash(rand: () => number): Samples {
  let last = 0;
  return voice(1.8, (t) => {
    const noise = rand();
    const bright = noise - last;
    last = noise;
    return bright * Math.min(1, t / 0.004) * Math.exp(-t * 2.6);
  });
}

/** Bowed or blown: a saw-like tone with its top taken off. `bright`: how much top is left. */
function reed(midi: number, length: number, attack: number, bright: number): Samples {
  const f = hz(midi);
  let low = 0;
  return voice(length + 0.15, (t) => {
    const env = Math.min(1, t / attack) * (t < length ? 1 : Math.max(0, 1 - (t - length) / 0.15));
    let saw = 0;
    for (let k = 1; k <= 7; k++) saw += Math.sin(2 * Math.PI * f * k * t) / k;
    low += bright * (saw - low);
    return env * low;
  });
}

/** Many soft voices singing "ah", far off. */
function choir(midi: number, length: number): Samples {
  const f = hz(midi);
  const out = new Float64Array(Math.round((length + 0.8) * MUSIC_RATE));
  [0.995, 1, 1.006].forEach((detune, v) => {
    let phase = v * 2.1;
    for (let i = 0; i < out.length; i++) {
      const t = i / MUSIC_RATE;
      const env = Math.min(1, t / 0.18) * (t < length ? 1 : Math.max(0, 1 - (t - length) / 0.8));
      phase += (2 * Math.PI * f * detune * (1 + 0.006 * Math.sin(2 * Math.PI * (4.6 + v * 0.4) * t))) / MUSIC_RATE;
      out[i]! += (env / 3) * (Math.sin(phase) + 0.35 * Math.sin(2 * phase) + 0.22 * Math.sin(3 * phase) + 0.06 * Math.sin(5 * phase));
    }
  });
  return out;
}

/** A small high chime. */
function chime(midi: number): Samples {
  const f = hz(midi);
  return voice(2.4, (t) => {
    const w = 2 * Math.PI * f * t;
    return Math.min(1, t / 0.004) * (Math.sin(w) * Math.exp(-t * 2) + 0.3 * Math.sin(2.76 * w) * Math.exp(-t * 5));
  });
}

interface Bar {
  tape: Tape;
  at: number;
  /** The time of a beat of this bar, in seconds. */
  on(beat: number): number;
  song: Song;
  root: number;
  notes: readonly [number, number, number];
  /** The theme's notes that fall in this bar. */
  theme(play: (beat: number, midi: number, seconds: number) => void): void;
}

function layer(song: Song, sky: boolean, wetness: number, peakDb: number, play: (bar: Bar) => void): Loop {
  const beatSeconds = 60 / song.tempo;
  const barSeconds = beatSeconds * 4;
  const chords = sky ? song.heaven : song.earth;
  const tape = new Tape(16 * barSeconds);
  for (let at = 0; at < 16; at++) {
    const [root, notes] = chords[Math.floor(at / 2)]!;
    play({
      tape,
      at,
      song,
      root,
      notes,
      on: (beat) => at * barSeconds + beat * beatSeconds,
      theme: (sound) => {
        for (const [beat, note, up, held] of song.theme) {
          if (Math.floor(beat / 4) === at % 2) sound(beat % 4, notes[note]! + 12 * up, held * beatSeconds);
        }
      },
    });
  }
  return tape.finish(wetness, peakDb);
}

/** Calm: the walk, quietly plucked, over held chords; now and then the theme, far off. */
function calm(song: Song, sky: boolean): Loop {
  const GAME_BEAT = 60 / song.tempo;
  const GAME_BAR = GAME_BEAT * 4;
  return layer(song, sky, sky ? 0.8 : 0.5, -8, ({ tape, at, on, root, notes, theme }) => {
    notes.forEach((n, i) => tape.add(on(0), sky ? choir(n, GAME_BAR) : pad(n - 12, GAME_BAR, 1), sky ? 0.045 : 0.03, -0.45 + 0.45 * i, 0.5));
    tape.add(on(0), bass(root, GAME_BAR - 0.1), 0.08, 0, 0.1);
    song.walk.forEach((beat, i) => tape.add(on(beat), song.pulse(tape.rand, notes[[0, 1, 2][i % 3]!]!), i ? 0.1 : 0.13, -0.3 + 0.3 * (i % 3), 0.5));
    tape.add(on(0), drum(tape.rand, 46, 9), 0.07, 0, 0.4);
    // The theme comes through in the second half of every eight bars.
    if (at % 8 >= 4) theme((beat, midi, seconds) => tape.add(on(beat), sky ? chime(midi + 12) : flute(tape.rand, midi, seconds * 0.9), sky ? 0.035 : 0.045, 0.15, 0.65));
  });
}

/** Tense: the walk is struck now, on drum and bass, with strings ticking the eighths between. */
function tense(song: Song, sky: boolean): Loop {
  const GAME_BEAT = 60 / song.tempo;
  const GAME_BAR = GAME_BEAT * 4;
  return layer(song, sky, sky ? 0.55 : 0.3, -9, ({ tape, on, root, notes }) => {
    for (const beat of song.walk) {
      tape.add(on(beat), drum(tape.rand, 62, 11), 0.15, -0.1, 0.25);
      tape.add(on(beat), reed(root + 12, GAME_BEAT * 0.6, 0.008, 0.08), 0.12, 0, 0.1);
    }
    for (let i = 0; i < 8; i++) {
      const hit = song.walk.includes(i / 2);
      const midi = notes[[0, 1, 2, 1][i % 4]!]!;
      tape.add(on(i / 2), sky ? soften(pluck(tape.rand, midi + 12, 0.7)) : reed(midi, GAME_BEAT * 0.2, 0.01, 0.2), hit ? 0.075 : 0.04, 0.4, 0.35);
    }
  });
}

/** Battle: war drums on the walk, a snare in the middle of the bar, and the theme on the horns. */
function battle(song: Song, sky: boolean): Loop {
  const GAME_BEAT = 60 / song.tempo;
  const GAME_BAR = GAME_BEAT * 4;
  return layer(song, sky, sky ? 0.55 : 0.3, -6, ({ tape, at, on, notes, theme }) => {
    for (const beat of song.walk) tape.add(on(beat), drum(tape.rand, 46, 7), 0.24, 0, 0.25);
    for (const beat of song.backbeat) tape.add(on(beat), snare(tape.rand), 0.13, 0.1, 0.3);
    for (let i = 0; i < 8; i++) tape.add(on(i / 2), shaker(tape.rand), i % 2 ? 0.045 : 0.025, -0.4, 0.1);
    theme((beat, midi, seconds) => {
      tape.add(on(beat), song.lead(tape.rand, midi, seconds), 0.13, 0.1, 0.45);
      if (sky) tape.add(on(beat), choir(midi, seconds * 0.8), 0.08, -0.15, 0.55);
    });
    for (const beat of song.walk) notes.forEach((n, i) => tape.add(on(beat), reed(n - 12, GAME_BEAT * 0.45, 0.02, 0.1), 0.035, -0.4 + 0.4 * i, 0.3));
    if (at % 8 === 0) tape.add(on(0), crash(tape.rand), 0.09, 0.25, 0.4);
  });
}

/** Onslaught: the walk at twice the pace, and sixteenths racing through it. */
function onslaught(song: Song, sky: boolean): Loop {
  const GAME_BEAT = 60 / song.tempo;
  const GAME_BAR = GAME_BEAT * 4;
  return layer(song, sky, sky ? 0.45 : 0.22, -7, ({ tape, on, root, notes }) => {
    for (let step = 0; step < 16; step++) {
      const beat = step / 4;
      const hit = song.run.includes(beat);
      const midi = notes[[0, 1, 2, 1][step % 4]!]! + 12;
      tape.add(on(beat), sky ? soften(pluck(tape.rand, midi, 0.6)) : reed(midi, GAME_BEAT * 0.17, 0.005, 0.26), hit ? 0.09 : 0.045, step % 8 < 4 ? 0.5 : -0.5, 0.25);
      tape.add(on(beat), drum(tape.rand, hit ? 85 : 120, hit ? 14 : 22), hit ? 0.13 : 0.045, step % 2 ? 0.35 : -0.35, 0.15);
    }
    for (const beat of song.run) tape.add(on(beat), reed(root + 24, GAME_BEAT * 0.22, 0.006, 0.12), 0.08, 0, 0.1);
    for (const beat of [1, 3]) tape.add(on(beat), snare(tape.rand), 0.1, -0.15, 0.25);
  });
}

/** Cataclysm: a great drum on every beat, the theme an octave up, the whole choir and crashing metal. */
function cataclysm(song: Song, sky: boolean): Loop {
  const GAME_BEAT = 60 / song.tempo;
  const GAME_BAR = GAME_BEAT * 4;
  return layer(song, sky, sky ? 0.5 : 0.3, -7, ({ tape, at, on, notes, theme }) => {
    for (const beat of [0, 1, 2, 3]) tape.add(on(beat), drum(tape.rand, 40, 6), 0.2, 0, 0.3);
    for (const beat of song.walk) notes.forEach((n, i) => tape.add(on(beat), choir(n + 12, GAME_BEAT * 0.8), 0.06, -0.6 + 0.6 * i, 0.5));
    theme((beat, midi, seconds) => {
      tape.add(on(beat), reed(midi + 12, seconds * 0.9, 0.025, 0.24), 0.08, -0.1, 0.45);
      if (sky) tape.add(on(beat), chime(midi + 12), 0.05, 0.4, 0.65);
    });
    if (at % 2 === 0) tape.add(on(0), crash(tape.rand), 0.11, 0.25, 0.4);
    // A roll into every fourth bar.
    if (at % 4 === 3) for (let i = 0; i < 12; i++) tape.add(on(3 + i / 12), snare(tape.rand), 0.04 + 0.012 * i, 0, 0.3);
  });
}

/** Lub-dub, 72 to the minute. */
function heart(): Loop {
  const tape = new Tape(5 / 6);
  const thump = (f: number): Samples => voice(0.22, (t) => Math.min(1, t / 0.008) * Math.exp(-t * 22) * (Math.sin(2 * Math.PI * f * t) + 0.45 * Math.sin(4 * Math.PI * f * t)));
  tape.add(0.02, thump(58), 0.5, 0, 0);
  tape.add(0.24, thump(50), 0.35, 0, 0);
  return tape.finish(0);
}

/**
 * The way up: a swell drawn in like a breath, a harp running up the home chord, and at 2.4 s it
 * opens into choir and chimes, where the heavenly song takes over.
 */
function ascend(song: Song): Loop {
  const tape = new Tape(7);
  const [root, notes] = song.heaven[0]!;
  const OPEN = 2.4;
  tape.add(0, crash(tape.rand).reverse(), 0.1, 0, 0.5);
  for (let i = 0; i < 16; i++) {
    // Quicker towards the top.
    const at = OPEN * (1 - (1 - i / 16) ** 1.6);
    tape.add(at, soften(pluck(tape.rand, notes[i % 3]! + 12 * Math.floor(i / 3) - 12, 1.6)), 0.09 + 0.004 * i, -0.6 + i * 0.08, 0.6);
  }
  notes.forEach((n, i) => {
    tape.add(0.6, choir(n, 3), 0.07, -0.5 + 0.5 * i, 0.8);
    tape.add(OPEN, choir(n + 12, 1.6), 0.09, 0.5 - 0.5 * i, 0.8);
    tape.add(OPEN + 0.09 * i, chime(n + 24), 0.07, -0.4 + 0.4 * i, 0.9);
  });
  tape.add(OPEN, bass(root, 1.8), 0.14, 0, 0.2);
  tape.add(OPEN, crash(tape.rand), 0.07, 0, 0.6);
  const loop = tape.finish(0.7, -6);
  // It does not repeat: no tail of its end at its start, and it dies away.
  for (const channel of loop) {
    const tail = MUSIC_RATE * 1.5;
    for (let i = 0; i < tail; i++) channel[channel.length - 1 - i]! *= i / tail;
    for (let i = 0; i < 400; i++) channel[i]! *= i / 400;
  }
  return loop;
}

const LAYERS: Record<OfSong, (song: Song) => Loop> = {
  ascend,
  calm: (song) => calm(song, false),
  tense: (song) => tense(song, false),
  battle: (song) => battle(song, false),
  onslaught: (song) => onslaught(song, false),
  cataclysm: (song) => cataclysm(song, false),
  heavenCalm: (song) => calm(song, true),
  heavenTense: (song) => tense(song, true),
  heavenBattle: (song) => battle(song, true),
  heavenOnslaught: (song) => onslaught(song, true),
  heavenCataclysm: (song) => cataclysm(song, true),
};

export function renderTrack(track: TrackId): Loop {
  if (track === 'menu') return menu();
  if (track === 'lobby') return lobby();
  if (track === 'heart') return heart();
  const [layerName, song = 'march'] = track.split('@') as [OfSong, SongId?];
  return LAYERS[layerName](SONG[song]);
}
