// The sound workbench: everything is computed sample by sample in plain code (no recordings, no
// files), so a sound can be layered, filtered and put in a room, and tested without a browser.
import { rng } from '../../cosmetics/fx.js';

export const RATE = 32000;
const TAU = Math.PI * 2;

export type Wave = Float32Array;
/** A value that may change over the sound: a number, or a function of seconds. */
export type Curve = number | ((t: number) => number);
const val = (c: Curve, t: number): number => (typeof c === 'number' ? c : c(t));
const size = (seconds: number): number => Math.max(1, Math.round(seconds * RATE));

/** A straight-line path through [seconds, value] points. */
export function path(...points: [number, number][]): (t: number) => number {
  // Asked for every sample: two flat lists are much quicker to read than pairs.
  const last = points.length - 1;
  const at = new Float64Array(points.length);
  const value = new Float64Array(points.length);
  for (let i = 0; i <= last; i++) [at[i], value[i]] = points[i]!;
  return (t) => {
    if (t <= at[0]!) return value[0]!;
    for (let i = 1; i <= last; i++) {
      if (t <= at[i]!) {
        const a = at[i - 1]!;
        const va = value[i - 1]!;
        return va + ((value[i]! - va) * (t - a)) / Math.max(1e-6, at[i]! - a);
      }
    }
    return value[last]!;
  };
}

/** Multiplies by an attack ramp and an exponential fall that reaches silence at the end. */
export function env(w: Wave, attack = 0.005, curve = 4, hold = 0): Wave {
  const n = w.length;
  const a = size(attack);
  const h = a + size(hold);
  for (let i = 0; i < n; i++) {
    let g = 1;
    if (i < a) g = i / a;
    else if (i > h) {
      const k = (i - h) / Math.max(1, n - h);
      g = Math.exp(-curve * k) * (1 - k);
    }
    w[i]! *= g;
  }
  return w;
}

export function gainCurve(w: Wave, g: Curve): Wave {
  for (let i = 0; i < w.length; i++) w[i]! *= val(g, i / RATE);
  return w;
}

export function noise(seconds: number, color: 'white' | 'pink' | 'brown' = 'white', seed = 1): Wave {
  const random = rng(seed * 977 + 13);
  const w = new Float32Array(size(seconds));
  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  let brown = 0;
  for (let i = 0; i < w.length; i++) {
    const x = random() * 2 - 1;
    if (color === 'white') w[i] = x;
    else if (color === 'pink') {
      b0 = 0.99765 * b0 + x * 0.099046;
      b1 = 0.963 * b1 + x * 0.2965164;
      b2 = 0.57 * b2 + x * 1.0526913;
      w[i] = (b0 + b1 + b2 + x * 0.1848) * 0.25;
    } else {
      brown = (brown + 0.02 * x) / 1.02;
      w[i] = brown * 3.5;
    }
  }
  return w;
}

/** Smooths the joins of a sawtooth or square so it does not ring falsely. */
const blep = (p: number, d: number): number => (p < d ? ((x) => x + x - x * x - 1)(p / d) : p > 1 - d ? ((x) => x * x + x + x + 1)((p - 1) / d) : 0);

export function osc(seconds: number, freq: Curve, shape: 'sine' | 'saw' | 'square' | 'triangle' = 'sine', phase = 0): Wave {
  const w = new Float32Array(size(seconds));
  let p = phase;
  for (let i = 0; i < w.length; i++) {
    const d = Math.max(1e-5, Math.min(0.45, val(freq, i / RATE) / RATE));
    p += d;
    p -= Math.floor(p);
    if (shape === 'sine') w[i] = Math.sin(p * TAU);
    else if (shape === 'saw') w[i] = 2 * p - 1 - blep(p, d);
    else if (shape === 'square') w[i] = (p < 0.5 ? 1 : -1) + blep(p, d) - blep((p + 0.5) % 1, d);
    else w[i] = 4 * Math.abs(p - 0.5) - 1;
  }
  return w;
}

/** A two-pole filter; the cutoff may sweep. */
export function filter(input: Wave, type: 'low' | 'high' | 'band', freq: Curve, q = 0.8): Wave {
  const out = new Float32Array(input.length);
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  let a1 = 0;
  let a2 = 0;
  for (let i = 0; i < input.length; i++) {
    if (i % 32 === 0) {
      const f = Math.max(15, Math.min(RATE * 0.45, val(freq, i / RATE)));
      const w0 = (TAU * f) / RATE;
      const cos = Math.cos(w0);
      const alpha = Math.sin(w0) / (2 * q);
      const a0 = 1 + alpha;
      if (type === 'low') [b0, b1, b2] = [(1 - cos) / 2 / a0, (1 - cos) / a0, (1 - cos) / 2 / a0];
      else if (type === 'high') [b0, b1, b2] = [(1 + cos) / 2 / a0, -(1 + cos) / a0, (1 + cos) / 2 / a0];
      else [b0, b1, b2] = [alpha / a0, 0, -alpha / a0];
      a1 = (-2 * cos) / a0;
      a2 = (1 - alpha) / a0;
    }
    const x = input[i]!;
    const y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1;
    x1 = x;
    y2 = y1;
    y1 = y;
    out[i] = y;
  }
  return out;
}

export function sum(...waves: (Wave | [Wave, number])[]): Wave {
  const parts = waves.map((w) => (Array.isArray(w) ? w : ([w, 1] as [Wave, number])));
  const out = new Float32Array(Math.max(...parts.map(([w]) => w.length)));
  for (const [w, g] of parts) for (let i = 0; i < w.length; i++) out[i]! += w[i]! * g;
  return out;
}

export function drive(w: Wave, amount: number): Wave {
  const top = Math.tanh(amount);
  for (let i = 0; i < w.length; i++) w[i] = Math.tanh(w[i]! * amount) / top;
  return w;
}

/** Something struck: a set of ringing partials, each [hertz, loudness, seconds to die]. */
export function modal(partials: readonly (readonly [number, number, number])[], click = 0.3, seed = 3): Wave {
  const long = Math.max(...partials.map((p) => p[2]));
  const w = new Float32Array(size(long));
  partials.forEach(([freq, amp, decay], k) => {
    const n = Math.min(w.length, size(decay));
    const step = (TAU * Math.min(freq, RATE * 0.45)) / RATE;
    const fall = Math.exp(-6.9 / n);
    let a = amp;
    for (let i = 0; i < n; i++) {
      w[i]! += Math.sin(step * i + k) * a;
      a *= fall;
    }
  });
  if (click > 0) {
    const hit = env(filter(noise(0.012, 'white', seed), 'high', 1800), 0.0003, 6);
    for (let i = 0; i < hit.length && i < w.length; i++) w[i]! += hit[i]! * click;
  }
  return w;
}

/** A plucked string (Karplus-Strong). `bright` 0 to 1. */
export function pluck(freq: number, seconds: number, bright = 0.5, seed = 5): Wave {
  const random = rng(seed * 31 + Math.round(freq));
  const period = Math.max(2, Math.round(RATE / freq));
  const line = new Float32Array(period);
  let last = 0;
  for (let i = 0; i < period; i++) {
    last += (random() * 2 - 1 - last) * (0.25 + bright * 0.75);
    line[i] = last;
  }
  const out = new Float32Array(size(seconds));
  const loss = Math.pow(0.001, 1 / (freq * seconds));
  for (let i = 0, p = 0; i < out.length; i++, p = (p + 1) % period) {
    const v = line[p]!;
    out[i] = v;
    line[p] = (v * (0.5 + bright * 0.45) + line[(p + 1) % period]! * (0.5 - bright * 0.45)) * loss;
  }
  return out;
}

/** Mouth shapes: the three resonances of a vowel. */
export const VOWELS = {
  a: [730, 1090, 2440],
  e: [530, 1840, 2480],
  i: [300, 2250, 2900],
  o: [500, 850, 2400],
  u: [320, 750, 2250],
  uh: [620, 1200, 2380],
  r: [490, 1350, 1690],
  m: [280, 900, 2200],
} as const;
export type Vowel = keyof typeof VOWELS;

export interface VoiceOptions {
  /** 0 to 1: air mixed into the tone. */
  breath?: number;
  /** 0 to 1: gravel, the pitch shaking irregularly. */
  rough?: number;
  vibrato?: number;
  /** Scales the mouth: below 1 is a bigger throat. */
  tract?: number;
  seed?: number;
}

/** A throat: a buzzing source shaped by a mouth that moves through `vowels` over the sound. */
export function voice(seconds: number, pitch: Curve, vowels: readonly Vowel[], o: VoiceOptions = {}): Wave {
  const { breath = 0.08, rough = 0, vibrato = 0.012, tract = 1, seed = 7 } = o;
  const random = rng(seed * 53 + 1);
  const n = size(seconds);
  const source = new Float32Array(n);
  let p = 0;
  let jitter = 0;
  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    if (i % 90 === 0) jitter = (random() - 0.5) * rough * 0.5;
    const d = Math.max(1e-5, (val(pitch, t) * (1 + Math.sin(t * TAU * 5.5) * vibrato + jitter)) / RATE);
    p += d;
    p -= Math.floor(p);
    // A glottal pulse: opens slowly, shuts sharply.
    const pulse = p < 0.6 ? Math.sin((p / 0.6) * Math.PI * 0.5) ** 2 : Math.max(0, 1 - (p - 0.6) / 0.12);
    source[i] = (pulse - 0.34) * (1 + (random() - 0.5) * rough) + (random() * 2 - 1) * breath * 0.5;
  }
  const at = (k: number) => (t: number): number => {
    const q = Math.max(0, Math.min(1, t / seconds)) * (vowels.length - 1);
    const i = Math.min(vowels.length - 2, Math.floor(q));
    if (vowels.length < 2) return VOWELS[vowels[0]!][k]! * tract;
    return (VOWELS[vowels[i]!][k]! + (VOWELS[vowels[i + 1]!][k]! - VOWELS[vowels[i]!][k]!) * (q - i)) * tract;
  };
  return sum([filter(source, 'band', at(0), 5), 2.6], [filter(source, 'band', at(1), 8), 1.7], [filter(source, 'band', at(2), 9), 0.9], [filter(source, 'low', 420 * tract), 0.35]);
}

/** A stereo take being assembled. */
export class Mix {
  left = new Float32Array(RATE);
  right = new Float32Array(RATE);
  length = 1;

  /** Lays `w` in at `at` seconds. `pan` -1 (left) to 1. */
  add(w: Wave, at = 0, gain = 1, pan = 0): this {
    const start = size(at) - 1;
    const end = start + w.length;
    if (end > this.left.length) {
      const grow = (old: Float32Array): Float32Array<ArrayBuffer> => {
        const next = new Float32Array(Math.max(end, old.length * 2));
        next.set(old);
        return next;
      };
      this.left = grow(this.left);
      this.right = grow(this.right);
    }
    const l = gain * Math.cos(((pan + 1) * Math.PI) / 4) * Math.SQRT2;
    const r = gain * Math.sin(((pan + 1) * Math.PI) / 4) * Math.SQRT2;
    for (let i = 0; i < w.length; i++) {
      this.left[start + i]! += w[i]! * l;
      this.right[start + i]! += w[i]! * r;
    }
    this.length = Math.max(this.length, end);
    return this;
  }

  /** Puts the whole take in a room. `room` 0 (booth) to 1 (cavern); `wet` how much of it. */
  reverb(room = 0.5, wet = 0.25, damp = 0.35): this {
    const tail = size(0.25 + room * 2.2);
    const total = this.length + tail;
    this.add(new Float32Array(1), total / RATE, 0);
    const feedback = 0.7 + room * 0.27;
    const spread = 0.5 + room * 0.8;
    const input = new Float32Array(total);
    for (let i = 0; i < this.length; i++) input[i] = (this.left[i]! + this.right[i]!) * 0.5;
    [this.left, this.right].forEach((channel, side) => {
      const out = new Float32Array(total);
      for (const delay of [1116, 1188, 1277, 1356, 1422, 1491]) {
        const n = Math.round(delay * spread * (RATE / 44100)) + side * 17;
        const line = new Float32Array(n);
        let store = 0;
        for (let i = 0, p = 0; i < total; i++, p = p + 1 === n ? 0 : p + 1) {
          const y = line[p]!;
          store = y * (1 - damp) + store * damp;
          line[p] = input[i]! + store * feedback;
          out[i]! += y;
        }
      }
      for (const delay of [556, 341, 225]) {
        const n = Math.round(delay * (RATE / 44100)) + side * 11;
        const line = new Float32Array(n);
        for (let i = 0, p = 0; i < total; i++, p = p + 1 === n ? 0 : p + 1) {
          const y = line[p]!;
          const x = out[i]!;
          line[p] = x + y * 0.5;
          out[i] = y - x;
        }
      }
      for (let i = 0; i < total; i++) channel[i] = channel[i]! * (1 - wet * 0.4) + out[i]! * wet * 0.22;
    });
    this.length = total;
    return this;
  }

  /** The finished take: levelled, with the dead air trimmed and the end faded. */
  render(): [Float32Array, Float32Array] {
    let n = Math.min(this.length, size(6));
    let peak = 1e-6;
    for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(this.left[i]!), Math.abs(this.right[i]!));
    while (n > 1 && Math.abs(this.left[n - 1]!) < peak * 0.004 && Math.abs(this.right[n - 1]!) < peak * 0.004) n--;
    const fade = Math.min(n, size(0.04));
    const out = [this.left, this.right].map((c) => {
      const w = c.slice(0, n);
      // A gentle squeeze brings the body up without clipping the hit.
      for (let i = 0; i < n; i++) w[i] = (Math.tanh((w[i]! / peak) * 1.6) / Math.tanh(1.6)) * 0.9;
      for (let i = 0; i < fade; i++) w[n - 1 - i]! *= i / fade;
      return w;
    });
    return [out[0]!, out[1]!];
  }
}
