// Songs for Step Riot: the steps out of an osu! map (.osu) or a StepMania one (.sm, .ssc), and steps of
// our own for any other music. Pure: text and samples in, notes out.

/** Seconds into the music, which arrow (left, down, up, right), and until when it is held: 0 for a tap. */
export type Note = [at: number, way: number, until: number];
export interface Chart { name: string; notes: Note[] }
export interface SongFile {
  title: string;
  artist: string;
  /** The music's own file name, as the map gives it. */
  audio: string;
  charts: Chart[];
}

/** Held shorter than this it is a tap. */
const HOLD_S = 0.2;
const NOTES_MOST = 6000;

/** In order of time, no arrow twice at once or while it is held. */
export function tidy(notes: readonly Note[]): Note[] {
  const free = [-1, -1, -1, -1];
  const out: Note[] = [];
  for (const [at, way, until] of [...notes].sort((a, b) => a[0] - b[0] || a[1] - b[1])) {
    if (!Number.isFinite(at) || at < 0 || !(way >= 0 && way < 4) || at < free[way]! + 0.06) continue;
    const held = until - at >= HOLD_S ? until : 0;
    out.push([at, way, held]);
    free[way] = held || at;
    if (out.length >= NOTES_MOST) break;
  }
  return out;
}

/** An osu! map. Of osu!mania its own columns; of the other ways to play, steps where the circles are. */
export function readOsu(text: string): SongFile | null {
  const parts = new Map<string, string[]>();
  let part: string[] = [];
  for (const raw of text.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const line = raw.trim();
    const head = /^\[(\w+)\]$/.exec(line);
    if (head) parts.set(head[1]!, (part = []));
    else if (line && !line.startsWith('//')) part.push(line);
  }
  const field = (where: string, name: string): string => parts.get(where)?.find((l) => l.startsWith(`${name}:`))?.slice(name.length + 1).trim() ?? '';
  const audio = field('General', 'AudioFilename');
  if (!audio) return null;
  const mode = Number(field('General', 'Mode')) || 0;
  const keys = Math.min(18, Math.max(1, Math.round(Number(field('Difficulty', 'CircleSize'))) || 4));
  // How long a slider is: its length over the speed then in force.
  const pace = Number(field('Difficulty', 'SliderMultiplier')) || 1.4;
  const timing = (parts.get('TimingPoints') ?? []).map((l) => l.split(',').map(Number)).filter((p) => Number.isFinite(p[0]) && Number.isFinite(p[1]));
  const slide = (at: number, length: number): number => {
    let beat = timing.find((p) => p[1]! > 0)?.[1] ?? 500;
    let speed = 1;
    for (const [from, value] of timing) {
      if (from! > at) break;
      if (value! > 0) [beat, speed] = [value!, 1];
      else if (value! < 0) speed = Math.min(10, Math.max(0.1, -100 / value!));
    }
    return (length / (pace * 100 * speed)) * beat;
  };
  const notes: Note[] = [];
  let was = [-9, -1];
  let side = 0;
  for (const line of parts.get('HitObjects') ?? []) {
    const f = line.split(',');
    const [x, , time, type, sound] = f.map(Number);
    if (![x, time, type].every(Number.isFinite)) continue;
    const at = time! / 1000;
    if (mode === 3) {
      const column = Math.min(keys - 1, Math.max(0, Math.floor((x! * keys) / 512)));
      notes.push([at, Math.floor((column * 4) / keys), type! & 128 ? (Number(f[5]?.split(':')[0]) || 0) / 1000 : 0]);
      continue;
    }
    if (type! & 8) {
      notes.push([at, side ? 0 : 3, (Number(f[5]) || 0) / 1000]);
      continue;
    }
    let way = Math.min(3, Math.max(0, Math.floor(x! / 128)));
    if (mode === 1) {
      // The drum's skin inside, its rim outside, hand by hand.
      side = 1 - side;
      way = sound! & 10 ? (side ? 0 : 3) : side ? 1 : 2;
    } else if (way === was[1] && at - was[0]! < 0.22) way = (way + (side = 1 - side) * 2 + 1) % 4;
    const long = type! & 2 ? slide(time!, (Number(f[7]) || 0) * (Number(f[6]) || 1)) / 1000 : 0;
    notes.push([at, way, long > 0.45 ? at + long : 0]);
    was = [at, way];
  }
  const title = field('Metadata', 'Title') || audio;
  return { title, artist: field('Metadata', 'Artist'), audio, charts: [{ name: field('Metadata', 'Version') || 'Steps', notes: tidy(notes) }] };
}

/** A StepMania song: every chart of it for four arrows. */
export function readStepmania(text: string): SongFile | null {
  const tags = [...text.replace(/^\uFEFF/, '').replace(/\/\/[^\n]*/g, '').matchAll(/#([A-Za-z0-9]+):([^;]*);/g)].map((m) => [m[1]!.toUpperCase(), m[2]!.trim()] as const);
  const audio = tags.find(([k]) => k === 'MUSIC')?.[1] ?? '';
  if (!audio) return null;
  const pairs = (raw: string): number[][] => raw.split(',').map((p) => p.split('=').map(Number)).filter((p) => p.length >= 2 && p.every(Number.isFinite));
  const charts: Chart[] = [];
  const song = new Map<string, string>();
  let own: Map<string, string> | null = null;
  for (const [key, value] of tags) {
    if (key === 'NOTEDATA') own = new Map();
    else if (key !== 'NOTES') (own ?? song).set(key, value);
    else {
      const parts = value.split(':').map((p) => p.trim());
      const [kind, name, level] = own ? [own.get('STEPSTYPE'), own.get('DIFFICULTY'), own.get('METER')] : [parts[0], parts[2], parts[3]];
      if (kind !== 'dance-single') continue;
      // A chart's own timing counts before the song's.
      const from = own?.has('BPMS') ? own : song;
      charts.push({ name: [name || 'Steps', level].filter(Boolean).join(' '), notes: rows(parts.at(-1)!, pairs(from.get('BPMS') ?? ''), pairs(from.get('STOPS') ?? ''), Number(from.get('OFFSET')) || 0) });
    }
  }
  return { title: song.get('TITLE') || audio, artist: song.get('ARTIST') ?? '', audio, charts };
}

function rows(data: string, bpms: number[][], stops: number[][], offset: number): Note[] {
  const speeds = bpms.filter(([, bpm]) => bpm! > 0).sort((a, b) => a[0]! - b[0]!);
  if (!speeds.length) return [];
  const time = (beat: number): number => {
    let at = -offset;
    speeds.forEach(([from, bpm], i) => {
      const start = i ? from! : 0;
      const end = Math.min(beat, speeds[i + 1]?.[0] ?? Infinity);
      if (end > start) at += ((end - start) * 60) / bpm!;
    });
    for (const [on, long] of stops) if (on! < beat) at += long!;
    return at;
  };
  const notes: Note[] = [];
  const open = new Map<number, Note>();
  data.split(',').forEach((measure, bar) => {
    const lines = measure.split(/\s+/).filter(Boolean);
    lines.forEach((line, i) => {
      for (let way = 0; way < 4; way++) {
        const what = line[way];
        if (!what || !'1234'.includes(what)) continue;
        const at = time((bar + i / lines.length) * 4);
        if (what === '3') {
          const head = open.get(way);
          if (head) head[2] = at;
          open.delete(way);
          continue;
        }
        const note: Note = [at, way, 0];
        notes.push(note);
        if (what !== '1') open.set(way, note);
      }
    });
  });
  return tidy(notes);
}

const FRAME_S = 0.01;
const LEVELS = [
  { name: 'Easy', gap: 0.42, over: 1.9, pairs: 0 },
  { name: 'Medium', gap: 0.24, over: 1.55, pairs: 0.08 },
  { name: 'Hard', gap: 0.14, over: 1.3, pairs: 0.16 },
] as const;

/** Steps for any music, from where it strikes. The same music always gives the same steps. */
export function chartsFor(samples: Float32Array, rate: number): Chart[] {
  const hop = Math.max(1, Math.round(rate * FRAME_S));
  const count = Math.floor(samples.length / hop);
  // How loud the drum's depth and the rest are, a hundredth of a second at a time.
  const low = new Float32Array(count);
  const high = new Float32Array(count);
  const k = 1 - Math.exp((-2 * Math.PI * 160) / rate);
  let bass = 0;
  for (let f = 0; f < count; f++) {
    let [a, b] = [0, 0];
    for (let i = f * hop; i < (f + 1) * hop; i++) {
      bass += (samples[i]! - bass) * k;
      a += bass * bass;
      b += (samples[i]! - bass) ** 2;
    }
    low[f] = Math.log1p(900 * Math.sqrt(a / hop));
    high[f] = Math.log1p(900 * Math.sqrt(b / hop));
  }
  const rise = new Float32Array(count);
  const deep = new Uint8Array(count);
  for (let f = 3; f < count; f++) {
    const a = Math.max(0, low[f]! - Math.max(low[f - 2]!, low[f - 3]!));
    const b = Math.max(0, high[f]! - Math.max(high[f - 2]!, high[f - 3]!));
    rise[f] = a * 1.4 + b;
    deep[f] = a * 1.4 > b ? 1 : 0;
  }
  // What is usual around each moment: a second and a half of it.
  const sums = new Float64Array(count + 1);
  for (let f = 0; f < count; f++) sums[f + 1] = sums[f]! + rise[f]!;
  const usual = (f: number): number => {
    const [from, to] = [Math.max(0, f - 75), Math.min(count, f + 75)];
    return (sums[to]! - sums[from]!) / (to - from);
  };
  const peaks: { f: number; r: number }[] = [];
  for (let f = 3; f < count - 3; f++) {
    const r = rise[f]!;
    if (r < 0.12) continue;
    let top = true;
    for (let d = 1; d <= 3; d++) if (rise[f - d]! > r || rise[f + d]! >= r) top = false;
    if (top) peaks.push({ f, r: r / (usual(f) + 0.05) });
  }
  return LEVELS.map(({ name, gap, over, pairs }) => {
    // The strongest first, each keeping its distance.
    const taken = new Uint8Array(count);
    const wide = Math.round(gap / FRAME_S);
    const kept: number[] = [];
    for (const { f, r } of [...peaks].sort((a, b) => b.r - a.r || a.f - b.f)) {
      if (r < over) break;
      let near = false;
      for (let i = Math.max(0, f - wide + 1); i < Math.min(count, f + wide) && !near; i++) near = taken[i] === 1;
      if (near) continue;
      taken[f] = 1;
      kept.push(f);
    }
    let seed = 7;
    const random = (): number => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) >>> 8) / 0x1000000;
    let was = -1;
    const notes: Note[] = [];
    for (const f of kept.sort((a, b) => a - b)) {
      const choice = (deep[f] ? [0, 3, 1] : [1, 2, 0, 3]).filter((w) => w !== was);
      const way = choice[Math.floor(random() * choice.length)]!;
      was = way;
      notes.push([f * FRAME_S, way, 0]);
      if (deep[f] && random() < pairs) notes.push([f * FRAME_S, 3 - way, 0]);
    }
    return { name, notes: tidy(notes) };
  });
}

/** What a whole song played without a fault is worth, whatever its length. */
export const FULL = 20_000;
/** With fewer steps than this it is worth less: a song of ten steps wins no prize. */
export const ENOUGH = 150;
/** Each step is worth one, a held one two: on the arrow and until its end. */
export const worthOf = (notes: readonly Note[]): number => notes.reduce((sum, n) => sum + (n[2] ? 2 : 1), 0);
export const scoreOf = (good: number, worth: number): number => (worth ? Math.round(FULL * Math.min(1, worth / ENOUGH) * (good / worth)) : 0);
/** How well a step was timed: what it is worth, from how far off it was. */
export const GRADES = [
  { within: 0.045, words: 'PERFECT', good: 1 },
  { within: 0.09, words: 'GREAT', good: 0.7 },
  { within: 0.15, words: 'OK', good: 0.35 },
] as const;
