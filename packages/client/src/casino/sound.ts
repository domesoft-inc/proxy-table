// The casino's noises, made on the spot so there are no files to ship. They follow the card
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

// ---- The other games. ----

/** A burst of filtered noise: air, cloth, gravel, water. */
interface Burst {
  at: number;
  seconds: number;
  /** The middle of the band let through, and where it slides to. */
  hz: number;
  to?: number;
  loud: number;
  /** How narrow the band is. */
  q?: number;
}

let grain: { of: AudioContext; buffer: AudioBuffer } | null = null;

function noise(bursts: readonly Burst[]): void {
  try {
    const volume = gainFor('cards');
    const audio = volume > 0 ? audioContext() : null;
    if (!audio) return;
    if (audio.state !== 'running') void audio.resume().catch(() => undefined);
    if (grain?.of !== audio) {
      const buffer = audio.createBuffer(1, audio.sampleRate, audio.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
      grain = { of: audio, buffer };
    }
    for (const { at, seconds, hz, to, loud, q = 1 } of bursts) {
      const from = audio.currentTime + at;
      const source = audio.createBufferSource();
      source.buffer = grain.buffer;
      source.loop = true;
      const band = audio.createBiquadFilter();
      band.type = 'bandpass';
      band.Q.value = q;
      band.frequency.setValueAtTime(hz, from);
      if (to) band.frequency.exponentialRampToValueAtTime(to, from + seconds);
      const gain = audio.createGain();
      gain.gain.setValueAtTime(loud * volume, from);
      gain.gain.exponentialRampToValueAtTime(0.001, from + seconds);
      source.connect(band).connect(gain).connect(audio.destination);
      source.start(from, Math.random() * 0.5);
      source.stop(from + seconds);
    }
  } catch {
    // No sound here.
  }
}

/** Lets a sound through at most once in `ms`: for things that happen many times a frame. */
function sparingly<T extends unknown[]>(ms: number, sound: (...args: T) => void): (...args: T) => void {
  let last = 0;
  return (...args) => {
    const now = Date.now();
    if (now - last < ms) return;
    last = now;
    sound(...args);
  };
}

/** A tone or a run of them, one after the other. */
const run = (pitches: readonly number[], gap: number, seconds: number, wave: OscillatorType, loud: number, from = 0): void =>
  play(pitches.map((hz, i) => ({ at: from + i * gap, hz, seconds, wave, loud })));

// Cards and chips.

/** Cards sliding off the deck, `count` of them. */
export const deal = (count = 1): void => noise(Array.from({ length: count }, (_, i) => ({ at: i * 0.16, seconds: 0.11, hz: 3200, to: 1100, loud: 0.5, q: 0.8 })));
/** A card turned face up: a slide and a snap. */
export const flip = (): void => noise([{ at: 0, seconds: 0.09, hz: 1200, to: 3600, loud: 0.35 }, { at: 0.09, seconds: 0.03, hz: 4200, loud: 0.6, q: 2 }]);
/** Chips put down, clay on clay. */
export const chips = (count = 3): void => {
  for (let i = 0; i < count; i++) {
    const at = i * 0.055 + Math.random() * 0.02;
    play([{ at, hz: 2600 + Math.random() * 500, seconds: 0.035, wave: 'sine', loud: 0.14 }, { at, hz: 3900 + Math.random() * 600, seconds: 0.02, wave: 'sine', loud: 0.08 }]);
    noise([{ at, seconds: 0.02, hz: 3000, loud: 0.25, q: 3 }]);
  }
};
/** Lost: two notes going down. */
export const womp = (): void => play([
  { at: 0, hz: 220, to: 180, seconds: 0.22, wave: 'sawtooth', loud: 0.09 },
  { at: 0.24, hz: 165, to: 90, seconds: 0.5, wave: 'sawtooth', loud: 0.09 },
]);
/** Higher or lower, guessed right: a little step up, higher each time in the run. */
export const rise = (step: number): void => run([523, 659, 784].map((hz) => hz * 1.09 ** Math.min(step, 8)), 0.07, 0.12, 'triangle', 0.22);
/** Money taken off the table. */
export const register = (): void => {
  noise([{ at: 0, seconds: 0.08, hz: 2000, loud: 0.3 }]);
  run([1319, 1760], 0.09, 0.45, 'sine', 0.18, 0.06);
  chips(6);
};

// Plinko.

/** The ball on a peg: a little bell, higher the further down it is. */
export const ping = (depth: number): void => play([{ at: 0, hz: 700 + 900 * depth, seconds: 0.09, wave: 'sine', loud: 0.14 }]);
/** A ball let go, or falling in a slot. */
export const plop = (): void => play([{ at: 0, hz: 520, to: 130, seconds: 0.18, wave: 'sine', loud: 0.35 }]);

// The wheel.

/** The pointer flicking over a peg of the wheel. */
export const flick = (): void => {
  noise([{ at: 0, seconds: 0.02, hz: 2600, loud: 0.45, q: 4 }]);
  play([{ at: 0, hz: 420, to: 300, seconds: 0.035, wave: 'triangle', loud: 0.2 }]);
};
/** The push that sets it going, and the air off its rim. */
export const whirl = (seconds: number): void => noise([{ at: 0, seconds: Math.min(1.2, seconds), hz: 300, to: 1400, loud: 0.3 }]);

// Minesweeper.

export const flag = (up: boolean): void => play([{ at: 0, hz: up ? 500 : 800, to: up ? 1000 : 400, seconds: 0.09, wave: 'triangle', loud: 0.25 }]);
/** One square dug, or a whole clearing of them: more pops for more ground. */
export const dig = (squares: number): void => {
  noise([{ at: 0, seconds: 0.07, hz: 900, loud: 0.3 }]);
  if (squares > 1) run(Array.from({ length: Math.min(14, squares) }, (_, i) => 420 + i * 60), 0.028, 0.06, 'sine', 0.13);
};
export const explosion = (): void => {
  noise([{ at: 0, seconds: 1.3, hz: 900, to: 60, loud: 1, q: 0.5 }, { at: 0, seconds: 0.18, hz: 3000, loud: 0.5 }]);
  play([{ at: 0, hz: 120, to: 28, seconds: 0.9, wave: 'triangle', loud: 0.6 }]);
};

// Scratch cards.

/** A second-order filter over `x`, letting through what is above `hz` (high) or below it (low). */
function filtered(x: Float32Array, kind: 'high' | 'low', hz: number, rate: number): Float32Array {
  const w = (2 * Math.PI * hz) / rate;
  const a = Math.sin(w) / (2 * Math.SQRT1_2);
  const c = Math.cos(w);
  const b1 = kind === 'low' ? 1 - c : -(1 + c);
  const b0 = Math.abs(b1) / 2;
  const out = new Float32Array(x.length);
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const v = x[i]!;
    const y = (b0 * v + b1 * x1 + b0 * x2 + 2 * c * y1 - (1 - a) * y2) / (1 + a);
    out[i] = y;
    [x2, x1, y2, y1] = [x1, v, y1, y];
  }
  return out;
}

/**
 * The sound of a coin on paper, to be looped: a light, high hiss whose edge wavers a little every few
 * thousandths of a second, as the coin catches on the fibres.
 */
export function paperGrain(length: number, rate: number, random: () => number = Math.random): Float32Array {
  const noise = Float32Array.from({ length }, () => random() * 2 - 1);
  const out = filtered(filtered(noise, 'high', 3000, rate), 'low', 7500, rate);
  let left = 0;
  let level = 0;
  let bite = 0;
  let power = 0;
  for (let i = 0; i < length; i++) {
    if (left-- <= 0) {
      left = Math.floor(rate * (0.002 + 0.003 * random()));
      level = 0.7 + 0.3 * random() ** 2;
    }
    bite += 0.25 * (level - bite);
    out[i] = out[i]! * bite;
    power += out[i]! ** 2;
  }
  // Brought to one loudness, whatever the noise came out as.
  const scale = 0.09 / Math.sqrt(power / length || 1);
  for (let i = 0; i < length; i++) out[i] = out[i]! * scale;
  return out;
}

let scrape: { of: AudioContext; source: AudioBufferSourceNode; gain: GainNode } | null = null;

/** The coin moving: it sounds for as long as this goes on being called. `speed`, 0 to 1. */
export function rasp(speed = 0.5): void {
  try {
    const volume = gainFor('cards');
    const audio = volume > 0 ? audioContext() : null;
    if (!audio) return;
    if (audio.state !== 'running') void audio.resume().catch(() => undefined);
    if (scrape?.of !== audio) {
      const buffer = audio.createBuffer(1, audio.sampleRate * 2, audio.sampleRate);
      buffer.getChannelData(0).set(paperGrain(buffer.length, audio.sampleRate));
      const source = audio.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      const gain = audio.createGain();
      gain.gain.value = 0;
      source.connect(gain).connect(audio.destination);
      source.start();
      scrape = { of: audio, source, gain };
    }
    const now = audio.currentTime;
    const { source, gain } = scrape;
    source.playbackRate.setTargetAtTime(0.92 + 0.16 * speed, now, 0.02);
    gain.gain.cancelScheduledValues(now);
    gain.gain.setTargetAtTime((0.7 + 0.6 * speed) * volume, now, 0.012);
    // Nothing more from the coin: it has stopped.
    gain.gain.setTargetAtTime(0, now + 0.07, 0.025);
  } catch {
    // No sound here.
  }
}
/** A picture uncovered, a step higher for each one. */
export const uncover = (nth: number): void => play([{ at: 0, hz: 600 * 1.08 ** nth, seconds: 0.14, wave: 'sine', loud: 0.14 }]);

// Marble race.

export const count = (go: boolean): void => play([{ at: 0, hz: go ? 1047 : 523, seconds: go ? 0.45 : 0.16, loud: 0.12 }]);
/** Glass on glass, somewhere in the pack. */
export const clink = sparingly(110, (): void => play([{ at: 0, hz: 2000 + Math.random() * 1800, seconds: 0.03, wave: 'sine', loud: 0.07 }]));
/** What a marble ran into on the course. */
export const obstacle: Record<'bumper' | 'spring' | 'hammer' | 'saw' | 'boost' | 'cannon', () => void> = {
  bumper: sparingly(90, () => play([{ at: 0, hz: 320, to: 640, seconds: 0.1, wave: 'square', loud: 0.07 }])),
  spring: sparingly(150, () => play([{ at: 0, hz: 180, to: 760, seconds: 0.22, wave: 'triangle', loud: 0.22 }])),
  hammer: sparingly(150, () => { noise([{ at: 0, seconds: 0.1, hz: 250, loud: 0.6 }]); play([{ at: 0, hz: 140, to: 70, seconds: 0.14, wave: 'triangle', loud: 0.3 }]); }),
  saw: sparingly(150, () => play([{ at: 0, hz: 1500, to: 900, seconds: 0.09, wave: 'sawtooth', loud: 0.06 }])),
  boost: sparingly(180, () => noise([{ at: 0, seconds: 0.25, hz: 500, to: 3000, loud: 0.35 }])),
  cannon: sparingly(200, () => { noise([{ at: 0, seconds: 0.35, hz: 500, to: 80, loud: 0.8 }]); play([{ at: 0, hz: 100, to: 40, seconds: 0.3, wave: 'triangle', loud: 0.4 }]); }),
};
export const crowd = (): void => noise([{ at: 0, seconds: 2.2, hz: 900, to: 1600, loud: 0.35, q: 0.7 }, { at: 0.15, seconds: 1.8, hz: 2200, loud: 0.18, q: 1.5 }]);

// Billiards.

/** The cue on the ball. `hard`, 0 to 1. */
export const strike = (hard: number): void => {
  noise([{ at: 0, seconds: 0.04, hz: 1800, loud: 0.3 + 0.5 * hard, q: 2 }]);
  play([{ at: 0, hz: 260, to: 120, seconds: 0.06, wave: 'triangle', loud: 0.2 + 0.3 * hard }]);
};
export const clack = sparingly(45, (): void => {
  noise([{ at: 0, seconds: 0.018, hz: 4200, loud: 0.45, q: 5 }]);
  play([{ at: 0, hz: 2100 + Math.random() * 300, seconds: 0.022, wave: 'sine', loud: 0.18 }]);
});
export const pocket = (): void => {
  plop();
  noise([{ at: 0.05, seconds: 0.25, hz: 350, loud: 0.5 }]);
};

// Tic-tac-toe.

/** A mark chalked in: the cross in two strokes, the ring in one. */
export const chalk = (mark: 'X' | 'O'): void => noise(mark === 'X'
  ? [{ at: 0, seconds: 0.09, hz: 2500, to: 4000, loud: 0.45 }, { at: 0.11, seconds: 0.09, hz: 2500, to: 4000, loud: 0.45 }]
  : [{ at: 0, seconds: 0.24, hz: 1600, to: 3200, loud: 0.4 }]);
/** The line struck through three. */
export const slash = (): void => {
  noise([{ at: 0, seconds: 0.3, hz: 800, to: 5000, loud: 0.5 }]);
  run([523, 784, 1047], 0.08, 0.2, 'triangle', 0.2, 0.2);
};
export const draws = (): void => run([392, 392], 0.18, 0.14, 'triangle', 0.2);

// Battleship.

/** A shell on its way, then what it came down on: `after` is when it lands. */
export const salvo = (hit: boolean, sunk: boolean): void => {
  play([{ at: 0, hz: 1500, to: 350, seconds: 0.35, wave: 'sine', loud: 0.09 }]);
  if (!hit) {
    noise([{ at: 0.35, seconds: 0.45, hz: 1800, to: 500, loud: 0.45 }]);
    return play([{ at: 0.35, hz: 300, to: 90, seconds: 0.2, wave: 'sine', loud: 0.3 }]);
  }
  noise([{ at: 0.35, seconds: sunk ? 1.4 : 0.6, hz: 1200, to: 70, loud: 0.9, q: 0.5 }]);
  play([{ at: 0.35, hz: 110, to: 30, seconds: sunk ? 1.1 : 0.45, wave: 'triangle', loud: 0.55 }]);
  if (sunk) run([440, 370, 311, 220], 0.16, 0.3, 'sawtooth', 0.08, 0.9);
};
/** A ship set down, or one that will not fit. */
export const berth = (): void => {
  noise([{ at: 0, seconds: 0.25, hz: 900, to: 300, loud: 0.4 }]);
  play([{ at: 0, hz: 160, to: 90, seconds: 0.15, wave: 'triangle', loud: 0.35 }]);
};
export const deny = (): void => run([150, 150], 0.11, 0.08, 'square', 0.1);
/** A spark jumping. */
export const zing = (): void => play([{ at: 0, hz: 2400, to: 300, seconds: 0.12, wave: 'sawtooth', loud: 0.1 }, { at: 0.05, hz: 3100, to: 900, seconds: 0.09, loud: 0.06 }]);
export const swivel = (): void => run([500, 750], 0.05, 0.05, 'triangle', 0.2);
/** The ship's bell: your turn. */
export const bell = (): void => play([
  { at: 0, hz: 880, seconds: 0.9, wave: 'sine', loud: 0.16 },
  { at: 0, hz: 2430, seconds: 0.4, wave: 'sine', loud: 0.06 },
]);

// Air hockey.

export const puck = sparingly(60, (hard: number): void => {
  noise([{ at: 0, seconds: 0.03, hz: 2400, loud: 0.25 + 0.5 * hard, q: 3 }]);
  play([{ at: 0, hz: 700, to: 450, seconds: 0.04, wave: 'triangle', loud: 0.15 + 0.25 * hard }]);
});
export const rail = sparingly(60, (hard: number): void => play([{ at: 0, hz: 240, to: 150, seconds: 0.06, wave: 'triangle', loud: 0.15 + 0.3 * hard }]));
/** The horn for a goal: cheerful for yours, flat for theirs. */
export const horn = (mine: boolean): void => {
  const notes = mine ? [392, 494, 587] : [233, 247, 156];
  play(notes.map((hz) => ({ at: 0, hz, seconds: 0.7, wave: 'sawtooth' as const, loud: 0.07 })));
  if (mine) crowd();
};
