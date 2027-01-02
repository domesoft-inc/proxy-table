// What the in-game songs are made of: the tape they are mixed on and their instruments, all from plain
// arithmetic. No imports: tools can load this file on its own.

export const MUSIC_RATE = 44100;

/** One loop, left and right. Its end runs into its start, so it can repeat for ever. */
export type Loop = [Float32Array, Float32Array];

export type Samples = Float64Array;

export const hz = (midi: number): number => 440 * 2 ** ((midi - 69) / 12);

export function voice(seconds: number, fn: (t: number) => number): Samples {
  const out = new Float64Array(Math.round(seconds * MUSIC_RATE));
  for (let i = 0; i < out.length; i++) out[i] = fn(i / MUSIC_RATE);
  return out;
}

/** How far apart the echoes of the room are, left and right. */
const ROOM = [[0.0297, 0.0371, 0.0411, 0.0437], [0.0313, 0.0359, 0.0427, 0.0461]] as const;

/** Gives samples' memory back at once, not when the browser next tidies up. They are empty after. */
const release = (samples: Samples): void => void (samples.buffer as { transfer?(size: number): unknown }).transfer?.(0);

/** The mix of one loop: instruments are placed on it, then it is given its room and level. */
export class Tape {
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
    const { n, dry: [dryL, dryR], send: [sendL, sendR] } = this;
    for (let i = 0, j = ((from % n) + n) % n; i < samples.length; i++, j = j + 1 === n ? 0 : j + 1) {
      const v = samples[i]!;
      dryL[j]! += v * l;
      dryR[j]! += v * r;
      sendL[j]! += v * l * room;
      sendR[j]! += v * r * room;
    }
  }

  /** Damped feedback combs then all-passes. Run over the loop twice so the tail wraps. */
  private room(input: Samples, delays: readonly number[]): Samples {
    const n = this.n;
    const out = new Float64Array(n);
    for (const seconds of delays) {
      const size = Math.round(seconds * MUSIC_RATE);
      const line = new Float64Array(size);
      let low = 0;
      for (let pass = 0, p = 0; pass < 2; pass++) {
        for (let i = 0; i < n; i++, p = p + 1 === size ? 0 : p + 1) {
          const y = line[p]!;
          low += 0.45 * (y - low);
          line[p] = input[i]! + low * 0.82;
          if (pass === 1) out[i]! += y / delays.length;
        }
      }
    }
    for (const seconds of [0.0051, 0.0017]) {
      const size = Math.round(seconds * MUSIC_RATE);
      const line = new Float64Array(size);
      // The first time round only fills the line, so what goes in is still whole the second time.
      for (let pass = 0, p = 0; pass < 2; pass++) {
        for (let i = 0; i < n; i++, p = p + 1 === size ? 0 : p + 1) {
          const held = line[p]!;
          const fed = out[i]! + held * 0.5;
          line[p] = fed;
          if (pass === 1) out[i] = held - 0.5 * fed;
        }
      }
    }
    return out;
  }

  /** The finished loop, its loudest sample at `peakDb`. Uses the tape up: nothing can be added after. */
  finish(wetness: number, peakDb = -6): Loop {
    // One side at a time, mixed where it lies, and each part let go of as soon as it is done with:
    // they are ten to seventeen megabytes each, and there are never more than five of them.
    let peak = 0;
    for (const c of [0, 1] as const) {
      const wet = this.room(this.send[c], ROOM[c]);
      release(this.send[c]);
      const channel = this.dry[c];
      for (let i = 0; i < channel.length; i++) {
        const v = channel[i]! + wet[i]! * wetness;
        channel[i] = v;
        peak = Math.max(peak, Math.abs(v));
      }
      release(wet);
    }
    const level = 10 ** (peakDb / 20) / peak;
    const levelled = (channel: Samples): Float32Array<ArrayBuffer> => {
      const out = new Float32Array(channel.length);
      for (let i = 0; i < out.length; i++) out[i] = channel[i]! * level;
      return out;
    };
    return [levelled(this.dry[0]), levelled(this.dry[1])];
  }
}

/** Plucked string (Karplus-Strong), for the harp. */
export function pluck(rand: () => number, midi: number, seconds = 2.2): Samples {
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
export function soften(samples: Samples): Samples {
  let low = 0;
  return samples.map((v) => (low += 0.3 * (v - low)));
}

/** Soft electric piano: a sine that starts a little bright. */
export function keys(midi: number, length: number): Samples {
  const f = hz(midi);
  return voice(length + 0.2, (t) => {
    const env = Math.min(1, t / 0.008) * Math.exp(-t * 2.2) * (t < length ? 1 : Math.max(0, 1 - (t - length) / 0.2));
    const w = 2 * Math.PI * f * t;
    return env * (Math.sin(w + 0.9 * Math.exp(-t * 5) * Math.sin(w)) + 0.12 * Math.sin(2 * w));
  });
}

/** Vibraphone: a ringing bar with its slow shimmer. */
export function vibes(midi: number, length: number): Samples {
  const f = hz(midi);
  return voice(length + 0.6, (t) => {
    const env = Math.min(1, t / 0.006) * Math.exp(-t * 1.6) * (t < length ? 1 : Math.max(0, 1 - (t - length) / 0.6));
    const shimmer = 1 + 0.18 * Math.sin(2 * Math.PI * 5.5 * t);
    return env * shimmer * (Math.sin(2 * Math.PI * f * t) + 0.12 * Math.exp(-t * 8) * Math.sin(2 * Math.PI * 4 * f * t));
  });
}

/** Slow, wide string-like pad: a few detuned soft partials. */
export function pad(midi: number, length: number, detune: number): Samples {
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
export function flute(rand: () => number, midi: number, length: number): Samples {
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

export function bass(midi: number, length: number): Samples {
  const f = hz(midi);
  return voice(length + 0.3, (t) => {
    const env = Math.min(1, t / 0.04) * Math.exp(-t * 0.35) * (t < length ? 1 : Math.max(0, 1 - (t - length) / 0.3));
    return env * (Math.sin(2 * Math.PI * f * t) + 0.25 * Math.sin(4 * Math.PI * f * t));
  });
}

/** A drum: a thud that drops in pitch, with some skin noise. */
export function drum(rand: () => number, low: number, decay: number): Samples {
  let noise = 0;
  let phase = 0;
  return voice(0.7, (t) => {
    noise += 0.1 * (rand() - noise);
    phase += (2 * Math.PI * (low + low * 0.7 * Math.exp(-t * 30))) / MUSIC_RATE;
    return Math.min(1, t / 0.003) * (Math.sin(phase) * Math.exp(-t * decay) + noise * Math.exp(-t * 20));
  });
}

/** A snare: a short tone with a rattle of noise. */
export function snare(rand: () => number): Samples {
  let low = 0;
  return voice(0.25, (t) => {
    const noise = rand();
    low += 0.25 * (noise - low);
    return Math.min(1, t / 0.001) * (0.5 * Math.sin(2 * Math.PI * 190 * t) * Math.exp(-t * 28) + (noise - low) * 0.8 * Math.exp(-t * 18));
  });
}

/** A cymbal crash: a long wash of bright noise. */
export function crash(rand: () => number): Samples {
  let last = 0;
  return voice(1.8, (t) => {
    const noise = rand();
    const bright = noise - last;
    last = noise;
    return bright * Math.min(1, t / 0.004) * Math.exp(-t * 2.6);
  });
}

/** Bowed or blown: a saw-like tone with its top taken off. `bright`: how much top is left. */
export function reed(midi: number, length: number, attack: number, bright: number): Samples {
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
export function choir(midi: number, length: number): Samples {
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
export function chime(midi: number): Samples {
  const f = hz(midi);
  return voice(2.4, (t) => {
    const w = 2 * Math.PI * f * t;
    return Math.min(1, t / 0.004) * (Math.sin(w) * Math.exp(-t * 2) + 0.3 * Math.sin(2.76 * w) * Math.exp(-t * 5));
  });
}

export const made = new Map<string, Samples>();
let hits = 0;

/** Lets the kept notes go: done around each loop, which also makes every loop come out the same each time. */
export function forget(): void {
  made.clear();
  hits = 0;
}
/** A note that comes round again is made once. */
export function once(key: string, make: () => Samples): Samples {
  let found = made.get(key);
  if (!found) made.set(key, (found = make()));
  return found;
}
/** A struck thing: a few takes of it, used in turn, so that no two in a row are the same. */
export const take = (key: string, make: () => Samples): Samples => once(`${key} ${hits++ % 5}`, make);

/** A two-pole resonator: the ring of a wooden body or of a mouth. */
export function resonate(input: Samples, freq: number, width: number): Samples {
  const r = Math.exp((-Math.PI * width) / MUSIC_RATE);
  const c = 2 * r * Math.cos((2 * Math.PI * freq) / MUSIC_RATE);
  const g = (1 - r * r) * Math.sin((2 * Math.PI * freq) / MUSIC_RATE);
  let y1 = 0;
  let y2 = 0;
  return input.map((v) => {
    const y = g * v + c * y1 - r * r * y2;
    y2 = y1;
    y1 = y;
    return y;
  });
}

/** A saw with no harsh top, from its harmonics. */
export function saw(phase: number, f: number, most = 14): number {
  let out = 0;
  for (let k = 1; k <= most && k * f < 9000; k++) out += Math.sin(k * phase) / k;
  return out;
}

/** A note of a written tune. `unit`: where in the bar it starts, in that song's smallest step. */
export interface Written { bar: number; unit: number; midi: number; long: number }

export const PITCH: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

/** One string a bar: "A4:2 C#5 r Bb4". A bar that does not add up is a mistake, and says so. */
export function written(bars: readonly string[], units: number): Written[] {
  return bars.flatMap((text, bar) => {
    let unit = 0;
    const out: Written[] = [];
    for (const word of text.split(' ')) {
      const [name, long = '1'] = word.split(':');
      if (name !== 'r') {
        const [, letter, mark, octave] = /^([A-G])([#b]?)(\d)$/.exec(name!)!;
        out.push({ bar, unit, midi: 12 * (Number(octave) + 1) + PITCH[letter!]! + (mark === '#' ? 1 : mark === 'b' ? -1 : 0), long: Number(long) });
      }
      unit += Number(long);
    }
    if (unit !== units) throw new Error(`Bar ${bar + 1} "${text}" is ${unit} long, not ${units}`);
    return out;
  });
}

/** Heaven is the same tune in the major: thirds, sixths and sevenths over the tonic go up. */
export function brighten(midi: number, tonic: number, also: readonly number[] = []): number {
  const step = (((midi - tonic) % 12) + 12) % 12;
  return [3, 8, 10, ...also].includes(step) ? midi + 1 : midi;
}

export interface Measure {
  tape: Tape;
  at: number;
  /** The time of a step of this bar, in seconds. */
  on(unit: number): number;
  /** The tune's notes that fall in this bar. */
  tune(play: (unit: number, midi: number, seconds: number) => void): void;
}

/** A loop of `bars` bars of `units` steps. `place`: how far into its bar a step falls, for a lilt. */
export function compose(bars: number, units: number, unitSeconds: number, wetness: number, notes: readonly Written[], play: (measure: Measure) => void, place: (unit: number) => number = (u) => u): Loop {
  const barSeconds = units * unitSeconds;
  const tape = new Tape(bars * barSeconds);
  for (let at = 0; at < bars; at++) {
    const on = (unit: number): number => at * barSeconds + place(unit) * unitSeconds;
    play({
      tape,
      at,
      on,
      tune: (sound) => {
        for (const n of notes) if (n.bar === at) sound(n.unit, n.midi, on(n.unit + n.long) - on(n.unit));
      },
    });
  }
  forget(); // All of it is on the tape: the kept notes and the room need not be there together.
  return tape.finish(wetness, -6);
}

/** Many partials, each with its own pitch ratio, loudness and speed of dying: bells and struck metal. */
export function struck(f: number, length: number, parts: readonly (readonly [number, number, number])[]): Samples {
  return voice(length, (t) => Math.min(1, t / 0.001) * Math.min(1, (length - t) / 0.02) * parts.reduce((sum, [ratio, gain, decay]) => sum + gain * Math.sin(2 * Math.PI * f * ratio * t) * Math.exp(-t * decay), 0));
}

/** A held tone made of the given harmonics. */
export function held(midi: number, length: number, partials: readonly number[], attack: number, release: number, wobble = 0): Samples {
  const f = hz(midi);
  let phase = 0;
  return voice(length + release, (t) => {
    const env = Math.min(1, t / attack) * (t < length ? 1 : Math.max(0, 1 - (t - length) / release));
    phase += (2 * Math.PI * f * (1 + wobble * Math.sin(2 * Math.PI * 5.2 * t))) / MUSIC_RATE;
    return env * partials.reduce((sum, gain, k) => sum + (gain ? gain * Math.sin((k + 1) * phase) : 0), 0);
  });
}

/** Noise, filtered between two frequencies, with its own shape over time. */
export function hiss(rand: () => number, length: number, low: number, high: number, shape: (t: number) => number): Samples {
  const a = 1 - Math.exp((-2 * Math.PI * high) / MUSIC_RATE);
  const b = 1 - Math.exp((-2 * Math.PI * low) / MUSIC_RATE);
  let top = 0;
  let bottom = 0;
  return voice(length, (t) => {
    top += a * (rand() - top);
    bottom += b * (top - bottom);
    return (top - bottom) * shape(t);
  });
}

/** A song with its own way of building: its five layers, on earth and in heaven. */
export interface OwnSong {
  /** The heavenly home chord, which the swell on the way up runs through. */
  home: readonly [number, readonly number[]];
  trims: Record<string, number>;
  layer(level: number, sky: boolean): Loop;
}
