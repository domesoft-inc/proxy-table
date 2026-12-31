// The marble physics: marbles fall through a course of contraptions and knock into each other. No
// screen in here, so a race can be run by a test.
import { makeCourse, type Bar, type Course, type Disc, type Section, type Zone } from './marbleCourse.js';

export const STEP = 1 / 120;
/** The most marbles that are really raced; beyond it each one on the course stands for a pack. */
export const MOST_SHOWN = 3000;

/** Something that happened, for the screen to make a show of. */
export interface Hit { x: number; y: number; kind: 'bumper' | 'spring' | 'hammer' | 'portal' | 'saw' | 'boost' | 'cannon' }
const HITS_KEPT = 60;

export interface Race extends Course {
  seconds: number;
  r: number;
  count: number;
  x: Float64Array;
  y: Float64Array;
  vx: Float64Array;
  vy: Float64Array;
  time: number;
  /** The furthest any marble has got, and which. */
  lead: number;
  leader: number;
  winner: number | null;
  random: () => number;
  /** Obstacles by height, so a marble only tries those near it. */
  near: { discs: Disc[]; bars: Bar[]; zones: Zone[] }[];
  /** Since the screen last took them. */
  hits: Hit[];
  /** The last time the race got further, and how far that was. */
  moved: number;
  mark: number;
}

const BAND = 200;
const GRAVITY = 700;
/** Height a race covers in a second, when nothing holds it back or pushes it on. */
const PACE = 150;

function file(race: Race): void {
  for (let i = 0; i <= Math.ceil(race.finish / BAND) + 2; i++) race.near.push({ discs: [], bars: [], zones: [] });
  const put = (top: number, bottom: number, add: (band: Race['near'][number]) => void): void => {
    for (let i = Math.max(0, Math.floor((top - 30) / BAND)); i <= Math.floor((bottom + 30) / BAND); i++) {
      const band = race.near[i];
      if (band) add(band);
    }
  };
  for (const d of race.discs) {
    const out = d.r + (d.grow?.by ?? 0) + (d.orbit?.r ?? 0) + (d.bob?.reach ?? 0);
    put(d.y - out - (d.swing?.length ?? 0), d.y + out, (b) => b.discs.push(d));
  }
  for (const bar of race.bars) {
    const tall = (bar.spin || bar.flap ? bar.half : Math.abs(Math.sin(bar.angle)) * bar.half) + (bar.bob?.reach ?? 0);
    put(bar.y - tall, bar.y + tall, (b) => b.bars.push(bar));
  }
  for (const z of race.zones) {
    if ('h' in z) put(z.y, z.y + z.h, (b) => b.zones.push(z));
    else put(z.y - z.r, z.y + z.r, (b) => b.zones.push(z));
  }
}

export function makeRace(marbles: number, seconds: number, random: () => number, only?: readonly Section[], course?: Course): Race {
  const count = Math.min(MOST_SHOWN, marbles);
  const r = count <= 60 ? 10 : count <= 200 ? 8 : count <= 600 ? 6.5 : count <= 1500 ? 5.5 : 4.5;
  const width = count <= 60 ? 600 : count <= 200 ? 760 : count <= 600 ? 900 : count <= 1500 ? 1200 : 1600;
  const race: Race = {
    ...(course ?? makeCourse(width, PACE * seconds, random, only)),
    r, count, seconds, random,
    x: new Float64Array(count), y: new Float64Array(count), vx: new Float64Array(count), vy: new Float64Array(count),
    near: [], hits: [],
    time: 0, lead: 0, leader: 0, winner: null, moved: 0, mark: 0,
  };
  file(race);
  // Who starts where is shuffled, so no number is favoured.
  const places = Array.from({ length: count }, (_, i) => i);
  for (let i = count - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [places[i], places[j]] = [places[j]!, places[i]!];
  }
  const across = Math.min(count, Math.floor(width / (r * 2 + 2)));
  for (let i = 0; i < count; i++) {
    const place = places[i]!;
    race.x[i] = ((place % across) + 0.5) * (width / across) + (random() - 0.5) * 2;
    race.y[i] = -r - Math.floor(place / across) * (r * 2 + 1);
    race.vx[i] = (random() - 0.5) * 30;
  }
  return race;
}

/** Where a swinging hammer's head is now. */
/** How big a disc is just now. */
export const discR = (d: Disc, time: number): number => (d.grow ? d.r + d.grow.by * (0.5 + 0.5 * Math.sin(time * d.grow.rate + d.grow.phase)) : d.r);
const rise = (o: { bob?: Disc['bob'] }, time: number): number => (o.bob ? Math.sin(time * o.bob.rate + o.bob.phase) * o.bob.reach : 0);
/** Whether a pulsing zone is pushing just now. */
export const beating = (z: { beat?: { period: number; on: number; phase: number } }, time: number): boolean => !z.beat || (time + z.beat.phase) % z.beat.period < z.beat.on;

export function discAt(d: Disc, time: number): [number, number] {
  const [x, y] = path(d, time);
  return [x, y + rise(d, time)];
}

function path(d: Disc, time: number): [number, number] {
  if (d.slide) return [d.x + Math.sin(time * d.slide.rate + d.slide.phase) * d.slide.reach, d.y];
  if (d.orbit) return [d.x + Math.cos(time * d.orbit.rate + d.orbit.phase) * d.orbit.r, d.y + Math.sin(time * d.orbit.rate + d.orbit.phase) * d.orbit.r];
  if (!d.swing) return [d.x, d.y];
  const { length, reach, rate, phase } = d.swing;
  const a = Math.sin(time * rate + phase) * reach;
  return [d.x + Math.sin(a) * length, d.y - length + Math.cos(a) * length];
}

/** A bar's two ends now, and its middle. */
export function barAt(bar: Bar, time: number): { x: number; y: number; x1: number; y1: number; x2: number; y2: number } {
  const x = bar.x + (bar.slide ? Math.sin(time * bar.slide.rate + bar.slide.phase) * bar.slide.reach : 0);
  const turn = bar.angle + bar.spin * time + (bar.flap ? Math.sin(time * bar.flap.rate + bar.flap.phase) * bar.flap.reach : 0);
  const ax = Math.cos(turn) * bar.half;
  const ay = Math.sin(turn) * bar.half;
  const y = bar.y + rise(bar, time);
  return { x, y, x1: x - ax, y1: y - ay, x2: x + ax, y2: y + ay };
}

/** A trapdoor that is open just now. */
export const gone = (o: { blink?: Bar['blink'] }, time: number): boolean => !!o.blink && (time + o.blink.phase) % o.blink.period < o.blink.open;

/** Which way a cannon's barrel points just now: downward, swinging. */
export const aim = (z: { phase: number }, time: number): number => Math.PI / 2 + Math.sin(time * 2.2 + z.phase) * 1.25;

/** Puts marble `i` outside whatever is at (px, py) within `reach`, and bounces it off a surface moving at (sx, sy). */
function bounce(race: Race, i: number, px: number, py: number, reach: number, sx: number, sy: number, kick = 0): boolean {
  const dx = race.x[i]! - px;
  const dy = race.y[i]! - py;
  const far = dx * dx + dy * dy;
  if (far >= reach * reach) return false;
  const d = Math.sqrt(far) || 0.01;
  const nx = dx / d;
  // Straight up only from dead centre: a level touch has no upward part.
  const ny = far ? dy / d : -1;
  race.x[i] = px + nx * reach;
  race.y[i] = py + ny * reach;
  const into = (race.vx[i]! - sx) * nx + (race.vy[i]! - sy) * ny;
  if (into < 0) {
    race.vx[i] = race.vx[i]! - 1.55 * into * nx;
    race.vy[i] = race.vy[i]! - 1.55 * into * ny;
  }
  if (kick) {
    // Thrown off at least this fast, and a little off true so no two go alike.
    const out = race.vx[i]! * nx + race.vy[i]! * ny;
    if (out < kick) {
      race.vx[i] = race.vx[i]! + (kick - out) * nx + (race.random() - 0.5) * 90;
      race.vy[i] = race.vy[i]! + (kick - out) * ny;
    }
  }
  return true;
}

function nearest(x: number, y: number, x1: number, y1: number, x2: number, y2: number): [number, number] {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const t = Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / (dx * dx + dy * dy)));
  return [x1 + dx * t, y1 + dy * t];
}

/** Marbles pushing each other apart, found through a grid of marble-sized squares. */
function jostle(race: Race): void {
  const { count, r, x, y, vx, vy } = race;
  const size = r * 2;
  const squares = new Map<number, number[]>();
  for (let i = 0; i < count; i++) {
    const cx = Math.floor(x[i]! / size);
    const cy = Math.floor(y[i]! / size);
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        for (const j of squares.get((cy + dy) * 4096 + cx + dx) ?? []) {
          const ox = x[i]! - x[j]!;
          const oy = y[i]! - y[j]!;
          const far = ox * ox + oy * oy;
          if (far >= size * size) continue;
          const d = Math.sqrt(far) || 0.01;
          const nx = far ? ox / d : 1;
          const ny = oy / d;
          const apart = (size - d) / 2;
          x[i] = x[i]! + nx * apart;
          y[i] = y[i]! + ny * apart;
          x[j] = x[j]! - nx * apart;
          y[j] = y[j]! - ny * apart;
          const closing = (vx[i]! - vx[j]!) * nx + (vy[i]! - vy[j]!) * ny;
          if (closing >= 0) continue;
          const push = closing * 0.8;
          vx[i] = vx[i]! - push * nx;
          vy[i] = vy[i]! - push * ny;
          vx[j] = vx[j]! + push * nx;
          vy[j] = vy[j]! + push * ny;
        }
      }
    }
    const key = cy * 4096 + cx;
    const square = squares.get(key);
    if (square) square.push(i);
    else squares.set(key, [i]);
  }
}

function note(race: Race, hit: Hit): void {
  if (race.hits.length < HITS_KEPT) race.hits.push(hit);
}

/** Air, slime, pads, cannons, whirlpools and portals. */
function zones(race: Race, i: number, list: readonly Zone[]): void {
  for (const z of list) {
    const x = race.x[i]!;
    const y = race.y[i]!;
    if ('beat' in z && !beating(z, race.time)) continue;
    if ('h' in z) {
      if (x < z.x || x > z.x + z.w || y < z.y || y > z.y + z.h) continue;
      if (z.kind === 'goo') {
        race.vx[i] = race.vx[i]! * (1 - 4 * STEP);
        race.vy[i] = race.vy[i]! * (1 - 4 * STEP);
      } else if (z.kind === 'boost') {
        if (race.time - z.struck > 0.15) note(race, { x, y, kind: 'boost' });
        z.struck = race.time;
        race.vx[i] = z.fx || race.vx[i]!;
        race.vy[i] = z.fy;
      } else {
        race.vx[i] = race.vx[i]! + z.fx * STEP;
        race.vy[i] = race.vy[i]! + z.fy * STEP;
      }
      continue;
    }
    const dx = x - z.x;
    const dy = y - z.y;
    const d = Math.hypot(dx, dy) || 0.01;
    if (z.kind === 'vortex') {
      if (d > z.r) continue;
      // Round more than in, and both weaker than the fall, so nothing is held for good.
      const round = 900 * z.turn * STEP;
      const inward = 420 * STEP;
      race.vx[i] = race.vx[i]! + (-dy / d) * round - (dx / d) * inward;
      race.vy[i] = race.vy[i]! + (dx / d) * round - (dy / d) * inward;
    } else if (z.kind === 'magnet') {
      if (d > z.r) continue;
      const pull = 1500 * (0.4 + 0.6 * (1 - d / z.r)) * STEP;
      race.vx[i] = race.vx[i]! - (dx / d) * pull;
      race.vy[i] = race.vy[i]! - (dy / d) * pull;
    } else if (z.kind === 'push') {
      if (d > z.r) continue;
      const shove = 2000 * (1 - d / z.r) * STEP;
      race.vx[i] = race.vx[i]! + (dx / d) * shove;
      race.vy[i] = race.vy[i]! + (dy / d) * shove;
    } else if (z.kind === 'cannon') {
      if (d >= z.r) continue;
      const way = aim(z, race.time) + (race.random() - 0.5) * 0.2;
      // Set down clear of the mouth, or it would be caught again at once.
      race.x[i] = z.x + Math.cos(way) * (z.r + race.r + 2);
      race.y[i] = z.y + Math.sin(way) * (z.r + race.r + 2);
      race.vx[i] = Math.cos(way) * 640;
      race.vy[i] = Math.sin(way) * 640;
      z.struck = race.time;
      note(race, { x: z.x, y: z.y, kind: 'cannon' });
    } else if (d < z.r) {
      note(race, { x: z.x, y: z.y, kind: 'portal' });
      z.struck = race.time;
      race.x[i] = z.tx + (race.random() - 0.5) * z.r;
      race.y[i] = z.ty + (race.random() - 0.5) * z.r * 0.5;
      race.vx[i] = (race.random() - 0.5) * 220;
      race.vy[i] = 60;
      note(race, { x: z.tx, y: z.ty, kind: 'portal' });
    }
  }
}

/** One 120th of a second. */
export function step(race: Race): void {
  const { count, r, x, y, vx, vy, width, random } = race;
  race.time += STEP;
  // Ahead of time the air thickens, behind it thins, for every marble alike: a race takes about as
  // long as it says.
  const ahead = (race.lead - (race.finish * race.time) / race.seconds) / 250;
  const drag = 1 - 2.4 * Math.max(0.15, Math.min(3, 1 + ahead)) * STEP;
  const fastest = r * 100;
  for (let i = 0; i < count; i++) {
    vy[i] = vy[i]! + GRAVITY * STEP;
    vx[i] = vx[i]! * drag;
    vy[i] = vy[i]! * drag;
    const speed = Math.hypot(vx[i]!, vy[i]!);
    if (speed > fastest) {
      vx[i] = (vx[i]! / speed) * fastest;
      vy[i] = (vy[i]! / speed) * fastest;
    } else if (speed < 6) {
      // Balanced on something: a nudge.
      vx[i] = vx[i]! + (random() - 0.5) * 90;
      vy[i] = vy[i]! - random() * 40;
    }
    x[i] = x[i]! + vx[i]! * STEP;
    y[i] = y[i]! + vy[i]! * STEP;
  }
  jostle(race);
  for (let i = 0; i < count; i++) {
    const band = race.near[Math.floor(y[i]! / BAND)];
    if (band) {
      zones(race, i, band.zones);
      for (const d of band.discs) {
        if (gone(d, race.time)) continue;
        const [px, py] = discAt(d, race.time);
        let sx = 0;
        let sy = 0;
        if (d.swing || d.slide || d.orbit || d.bob) {
          const [bx, by] = discAt(d, race.time - STEP);
          sx = (px - bx) / STEP;
          sy = (py - by) / STEP;
        }
        if (bounce(race, i, px, py, discR(d, race.time) + r, sx, sy, d.kind === 'bumper' ? 320 : d.kind === 'saw' ? 260 : 0) && d.kind !== 'peg') {
          if (race.time - d.struck > 0.15) note(race, { x: px, y: py, kind: d.kind });
          d.struck = race.time;
        }
      }
      for (const bar of band.bars) {
        if (gone(bar, race.time)) continue;
        const at = barAt(bar, race.time);
        const [px, py] = nearest(x[i]!, y[i]!, at.x1, at.y1, at.x2, at.y2);
        const slid = bar.slide ? Math.cos(race.time * bar.slide.rate + bar.slide.phase) * bar.slide.reach * bar.slide.rate : 0;
        const turning = bar.spin + (bar.flap ? Math.cos(race.time * bar.flap.rate + bar.flap.phase) * bar.flap.reach * bar.flap.rate : 0);
        const sx = -(py - at.y) * turning + slid + Math.cos(bar.angle) * bar.carry;
        const lift = bar.bob ? Math.cos(race.time * bar.bob.rate + bar.bob.phase) * bar.bob.reach * bar.bob.rate : 0;
        const sy = (px - at.x) * turning + Math.sin(bar.angle) * bar.carry + lift;
        const moving = turning || bar.slide || bar.bob;
        if (!bounce(race, i, px, py, r + 5, moving ? sx : 0, moving ? sy : 0, bar.kind === 'spring' ? 430 : 0)) continue;
        if (bar.carry) {
          // The belt takes hold.
          vx[i] = vx[i]! + (sx - vx[i]!) * 0.12;
          vy[i] = vy[i]! + (sy - vy[i]!) * 0.12;
        }
        if (bar.kind === 'spring') {
          if (race.time - bar.struck > 0.15) note(race, { x: px, y: py, kind: 'spring' });
          bar.struck = race.time;
        }
      }
    }
    if (x[i]! < r) {
      x[i] = r;
      vx[i] = Math.abs(vx[i]!) * 0.5;
    } else if (x[i]! > width - r) {
      x[i] = width - r;
      vx[i] = -Math.abs(vx[i]!) * 0.5;
    }
  }
  let best = -Infinity;
  for (let i = 0; i < count; i++) {
    if (y[i]! > best) {
      best = y[i]!;
      race.leader = i;
    }
  }
  race.lead = Math.max(race.lead, best);
  if (race.lead > race.mark + 12) {
    race.mark = race.lead;
    race.moved = race.time;
  } else if (race.time - race.moved > 4) {
    // Nobody has got any further for a while: the course gives a shake to those in front.
    race.moved = race.time;
    for (let i = 0; i < count; i++) {
      if (y[i]! < best - 300) continue;
      vx[i] = vx[i]! + (random() - 0.5) * 700;
      vy[i] = vy[i]! + (random() - 0.3) * 600;
    }
  }
  if (race.winner === null && best >= race.finish) race.winner = race.leader;
}
