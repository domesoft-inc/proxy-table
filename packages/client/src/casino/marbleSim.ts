// The marble physics: marbles fall through a course of contraptions and knock into each other. No
// screen in here, so a race can be run by a test.
import { makeCourse, type Arc, type Bar, type Course, type Disc, type Section, type Zone } from './marbleCourse.js';

export const STEP = 1 / 120;
/** The most marbles that are really raced; beyond it each one on the course stands for a pack. */
export const MOST_SHOWN = 3000;

/** Something that happened, for the screen to make a show of. */
export interface Hit { x: number; y: number; kind: 'bumper' | 'spring' | 'hammer' | 'saw' | 'boost' | 'cannon' }
const HITS_KEPT = 60;

/** Where an obstacle is and how it moves, worked out once a step however many marbles are near it. */
interface DiscNow { of: Disc; time: number; gone: boolean; x: number; y: number; sx: number; sy: number; reach: number }
interface BarNow {
  of: Bar; time: number; gone: boolean;
  x: number; y: number; x1: number; y1: number; dx: number; dy: number; long: number;
  /** No marble outside these touches it. */
  top: number; bottom: number; left: number; right: number;
  moving: boolean; turning: number; slid: number; lift: number;
}

interface ArcNow {
  of: Arc; time: number; gone: boolean;
  x: number; y: number; angle: number;
  /** Its two ends. */
  x1: number; y1: number; x2: number; y2: number;
  turning: number; sx: number; sy: number;
}

export interface Race extends Course {
  seconds: number;
  r: number;
  count: number;
  x: Float64Array;
  y: Float64Array;
  vx: Float64Array;
  vy: Float64Array;
  /** How fast each rolls, in radians a second, clockwise, and how far it has turned. */
  spin: Float64Array;
  turn: Float64Array;
  /** The furthest each has got, when it last got further, and how often it has hopped since. */
  deep: Float64Array;
  since: Float64Array;
  hops: Float64Array;
  time: number;
  /** The furthest any marble has got, and which. */
  lead: number;
  leader: number;
  winner: number | null;
  random: () => number;
  /** Obstacles by height, so a marble only tries those near it. */
  near: { discs: DiscNow[]; bars: BarNow[]; arcs: ArcNow[]; zones: Zone[] }[];
  /** Since the screen last took them. */
  hits: Hit[];
  /** The last time the race got further, and how far that was. */
  moved: number;
  mark: number;
}

const BAND = 200;
/** Half as thick as a bar is. */
const BAR_HALF = 5;
/** Glass, not foam: a hard fall, thin air, little bounce, and a grip that turns sliding into rolling. */
const GRAVITY = 950;
const AIR = 0.4;
/** The share of its speed a marble keeps when it strikes something hard. Put down gently it does not bounce. */
const BOUNCE = 0.42;
const CLACK = 0.65;
const SOFT = 45;
const GRIP = 0.35;
const HEAVE = 0.6;
/** Seconds a marble may get no further before it hops. */
const STUCK = 4;
/** Height a race covers in a second, when nothing holds it back or pushes it on. */
const PACE = 150;

function file(race: Race): void {
  for (let i = 0; i <= Math.ceil(race.finish / BAND) + 2; i++) race.near.push({ discs: [], bars: [], arcs: [], zones: [] });
  const put = (top: number, bottom: number, add: (band: Race['near'][number]) => void): void => {
    for (let i = Math.max(0, Math.floor((top - 30) / BAND)); i <= Math.floor((bottom + 30) / BAND); i++) {
      const band = race.near[i];
      if (band) add(band);
    }
  };
  for (const d of race.discs) {
    const now: DiscNow = { of: d, time: -1, gone: false, x: 0, y: 0, sx: 0, sy: 0, reach: 0 };
    const out = d.r + (d.grow?.by ?? 0) + (d.orbit?.r ?? 0) + (d.bob?.reach ?? 0);
    put(d.y - out - (d.swing?.length ?? 0), d.y + out, (b) => b.discs.push(now));
  }
  for (const bar of race.bars) {
    const now: BarNow = { of: bar, time: -1, gone: false, x: 0, y: 0, x1: 0, y1: 0, dx: 0, dy: 0, long: 0, top: 0, bottom: 0, left: 0, right: 0, moving: false, turning: 0, slid: 0, lift: 0 };
    const tall = (bar.spin || bar.flap ? bar.half : Math.abs(Math.sin(bar.angle)) * bar.half) + Math.abs(bar.bob?.reach ?? 0);
    put(bar.y - tall, bar.y + tall, (b) => b.bars.push(now));
  }
  for (const arc of race.arcs) {
    const now: ArcNow = { of: arc, time: -1, gone: false, x: 0, y: 0, angle: 0, x1: 0, y1: 0, x2: 0, y2: 0, turning: 0, sx: 0, sy: 0 };
    const out = arc.r + (arc.bob?.reach ?? 0);
    put(arc.y - out, arc.y + out, (b) => b.arcs.push(now));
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
    spin: new Float64Array(count), turn: new Float64Array(count),
    deep: new Float64Array(count).fill(-Infinity), since: new Float64Array(count), hops: new Float64Array(count),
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

/** A curve's middle now, and the angle its own middle stands at. */
export function arcAt(arc: Arc, time: number): { x: number; y: number; angle: number } {
  return {
    x: arc.x + (arc.slide ? Math.sin(time * arc.slide.rate + arc.slide.phase) * arc.slide.reach : 0),
    y: arc.y + rise(arc, time),
    angle: arc.at + arc.spin * time + (arc.flap ? Math.sin(time * arc.flap.rate + arc.flap.phase) * arc.flap.reach : 0),
  };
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
    const press = -into * (1 + BOUNCE * Math.max(0, Math.min(1, (-into - SOFT) / 120)));
    // Where it touches, it slides by this much; the grip turns that into rolling, no harder than it is pressed.
    const slip = (race.vy[i]! - sy) * nx - (race.vx[i]! - sx) * ny - race.spin[i]! * race.r;
    const most = GRIP * press;
    const hold = Math.max(-most, Math.min(most, (-slip * 2) / 7));
    race.vx[i] = race.vx[i]! + press * nx - hold * ny;
    race.vy[i] = race.vy[i]! + press * ny + hold * nx;
    race.spin[i] = race.spin[i]! - (2.5 * hold) / race.r;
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

function placeDisc(now: DiscNow, race: Race): void {
  const d = now.of;
  now.time = race.time;
  now.gone = gone(d, race.time);
  if (now.gone) return;
  [now.x, now.y] = discAt(d, race.time);
  now.reach = discR(d, race.time) + race.r;
  if (!(d.swing || d.slide || d.orbit || d.bob)) return;
  const [bx, by] = discAt(d, race.time - STEP);
  now.sx = (now.x - bx) / STEP;
  now.sy = (now.y - by) / STEP;
}

function placeBar(now: BarNow, race: Race): void {
  const bar = now.of;
  const { time } = race;
  now.time = time;
  now.gone = gone(bar, time);
  if (now.gone) return;
  const at = barAt(bar, time);
  now.x = at.x;
  now.y = at.y;
  now.x1 = at.x1;
  now.y1 = at.y1;
  now.dx = at.x2 - at.x1;
  now.dy = at.y2 - at.y1;
  now.long = now.dx * now.dx + now.dy * now.dy;
  const reach = race.r + BAR_HALF + 0.01;
  now.top = Math.min(at.y1, at.y2) - reach;
  now.bottom = Math.max(at.y1, at.y2) + reach;
  now.left = Math.min(at.x1, at.x2) - reach;
  now.right = Math.max(at.x1, at.x2) + reach;
  now.slid = bar.slide ? Math.cos(time * bar.slide.rate + bar.slide.phase) * bar.slide.reach * bar.slide.rate : 0;
  now.turning = bar.spin + (bar.flap ? Math.cos(time * bar.flap.rate + bar.flap.phase) * bar.flap.reach * bar.flap.rate : 0);
  now.lift = bar.bob ? Math.cos(time * bar.bob.rate + bar.bob.phase) * bar.bob.reach * bar.bob.rate : 0;
  now.moving = !!(now.turning || bar.slide || bar.bob);
}

function placeArc(now: ArcNow, race: Race): void {
  const arc = now.of;
  const { time } = race;
  now.time = time;
  now.gone = gone(arc, time);
  if (now.gone) return;
  const at = arcAt(arc, time);
  now.x = at.x;
  now.y = at.y;
  now.angle = at.angle;
  now.x1 = at.x + Math.cos(at.angle - arc.half) * arc.r;
  now.y1 = at.y + Math.sin(at.angle - arc.half) * arc.r;
  now.x2 = at.x + Math.cos(at.angle + arc.half) * arc.r;
  now.y2 = at.y + Math.sin(at.angle + arc.half) * arc.r;
  now.turning = arc.spin + (arc.flap ? Math.cos(time * arc.flap.rate + arc.flap.phase) * arc.flap.reach * arc.flap.rate : 0);
  now.sx = arc.slide ? Math.cos(time * arc.slide.rate + arc.slide.phase) * arc.slide.reach * arc.slide.rate : 0;
  now.sy = arc.bob ? Math.cos(time * arc.bob.rate + arc.bob.phase) * arc.bob.reach * arc.bob.rate : 0;
}

/** Marble `i` against a curve: the nearest point of it is on the ring, or at one of its ends. */
function againstArc(race: Race, i: number, now: ArcNow): void {
  const arc = now.of;
  const reach = race.r + BAR_HALF;
  const dy = race.y[i]! - now.y;
  if (Math.abs(dy) > arc.r + reach) return;
  const dx = race.x[i]! - now.x;
  if (Math.abs(dx) > arc.r + reach) return;
  const far = dx * dx + dy * dy;
  const near = Math.max(0, arc.r - reach);
  if (far > (arc.r + reach) ** 2 || far < near * near) return;
  let px: number;
  let py: number;
  const off = Math.atan2(dy, dx) - now.angle;
  if (Math.abs(Math.atan2(Math.sin(off), Math.cos(off))) <= arc.half) {
    const d = Math.sqrt(far) || 0.01;
    px = now.x + (dx / d) * arc.r;
    py = now.y + (dy / d) * arc.r;
  } else {
    const first = (race.x[i]! - now.x1) ** 2 + (race.y[i]! - now.y1) ** 2 < (race.x[i]! - now.x2) ** 2 + (race.y[i]! - now.y2) ** 2;
    px = first ? now.x1 : now.x2;
    py = first ? now.y1 : now.y2;
  }
  if (!bounce(race, i, px, py, reach, now.sx - (py - now.y) * now.turning, now.sy + (px - now.x) * now.turning, arc.kind === 'spring' ? 400 : 0)) return;
  if (arc.kind === 'spring') {
    if (race.time - arc.struck > 0.15) note(race, { x: px, y: py, kind: 'spring' });
    arc.struck = race.time;
  }
}

/** A grid of marble-sized squares: the first and last marble in each, and who comes after whom. Kept between steps. */
let first = new Int32Array(0);
let last = new Int32Array(0);
let after = new Int32Array(0);

/** Marbles pushing each other apart, found through that grid. */
function jostle(race: Race): void {
  const { count, r, x, y, vx, vy } = race;
  const size = r * 2;
  let low = Infinity;
  let high = -Infinity;
  for (let i = 0; i < count; i++) {
    if (y[i]! < low) low = y[i]!;
    if (y[i]! > high) high = y[i]!;
  }
  // A square to spare all round, so that a marble's neighbours are always in it. They are pushed about on the way.
  const cols = Math.ceil(race.width / size) + 6;
  const base = Math.floor(low / size) - 3;
  const rows = Math.floor(high / size) - base + 4;
  if (first.length < cols * rows) {
    first = new Int32Array(cols * rows);
    last = new Int32Array(cols * rows);
  }
  if (after.length < count) after = new Int32Array(count);
  first.fill(-1, 0, cols * rows);
  const reach = size * size;
  for (let i = 0; i < count; i++) {
    // Kept in hand while its neighbours are gone through, and put back after.
    let xi = x[i]!;
    let yi = y[i]!;
    let vxi = vx[i]!;
    let vyi = vy[i]!;
    const cx = Math.max(1, Math.min(cols - 2, Math.floor(xi / size) + 2));
    const cy = Math.max(1, Math.min(rows - 2, Math.floor(yi / size) - base));
    for (let row = cy - 1; row <= cy + 1; row++) {
      for (let square = row * cols + cx - 1, end = square + 2; square <= end; square++) {
        for (let j = first[square]!; j >= 0; j = after[j]!) {
          const ox = xi - x[j]!;
          const oy = yi - y[j]!;
          const far = ox * ox + oy * oy;
          if (far >= reach) continue;
          const d = Math.sqrt(far) || 0.01;
          const nx = far ? ox / d : 1;
          const ny = oy / d;
          // A little more than half each: one pass has to hold up a whole heap.
          const apart = (size - d) * HEAVE;
          xi += nx * apart;
          yi += ny * apart;
          x[j] = x[j]! - nx * apart;
          y[j] = y[j]! - ny * apart;
          const closing = (vxi - vx[j]!) * nx + (vyi - vy[j]!) * ny;
          if (closing >= 0) continue;
          // A clack when they meet at speed; pressed together in a heap they lie still.
          const push = (closing * (closing > -SOFT ? 1 : 1 + CLACK * Math.min(1, (-closing - SOFT) / 120))) / 2;
          vxi -= push * nx;
          vyi -= push * ny;
          vx[j] = vx[j]! + push * nx;
          vy[j] = vy[j]! + push * ny;
        }
      }
    }
    x[i] = xi;
    y[i] = yi;
    vx[i] = vxi;
    vy[i] = vyi;
    const own = cy * cols + cx;
    after[i] = -1;
    if (first[own]! < 0) first[own] = i;
    else after[last[own]!] = i;
    last[own] = i;
  }
}

function note(race: Race, hit: Hit): void {
  if (race.hits.length < HITS_KEPT) race.hits.push(hit);
}

/** Air, slime, pads, cannons, and whirlpools. */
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
    } else {
      if (d >= z.r) continue;
      const way = aim(z, race.time) + (race.random() - 0.5) * 0.2;
      // Set down clear of the mouth, or it would be caught again at once.
      race.x[i] = z.x + Math.cos(way) * (z.r + race.r + 2);
      race.y[i] = z.y + Math.sin(way) * (z.r + race.r + 2);
      race.vx[i] = Math.cos(way) * 640;
      race.vy[i] = Math.sin(way) * 640;
      z.struck = race.time;
      note(race, { x: z.x, y: z.y, kind: 'cannon' });
    }
  }
}

/** One 120th of a second. */
export function step(race: Race): void {
  const { count, r, x, y, vx, vy, width, random } = race;
  race.time += STEP;
  // Ahead of time the course leans back, behind it steepens, for every marble alike: a race takes
  // about as long as it says. The air only thickens for a race far ahead of itself.
  const ahead = (race.lead - (race.finish * race.time) / race.seconds) / 250;
  const fall = GRAVITY * Math.max(0.5, Math.min(1.5, 1 - ahead * 0.35)) * STEP;
  const drag = 1 - (AIR + Math.max(0, Math.min(4, ahead - 0.8)) * 1.3) * STEP;
  // Never so fast that a step would carry it through a rail.
  const fastest = (r + BAR_HALF) * 84;
  for (let i = 0; i < count; i++) {
    vy[i] = vy[i]! + fall;
    vx[i] = vx[i]! * drag;
    vy[i] = vy[i]! * drag;
    const square = vx[i]! * vx[i]! + vy[i]! * vy[i]!;
    if (square > fastest * fastest) {
      const speed = Math.hypot(vx[i]!, vy[i]!);
      vx[i] = (vx[i]! / speed) * fastest;
      vy[i] = (vy[i]! / speed) * fastest;
    } else if (square < 36) {
      // Balanced on something: a nudge.
      vx[i] = vx[i]! + (random() - 0.5) * 90;
      vy[i] = vy[i]! - random() * 40;
    }
    x[i] = x[i]! + vx[i]! * STEP;
    y[i] = y[i]! + vy[i]! * STEP;
    race.turn[i] = race.turn[i]! + race.spin[i]! * STEP;
    if (y[i]! > race.deep[i]! + 12) {
      race.deep[i] = y[i]!;
      race.since[i] = race.time;
      race.hops[i] = 0;
    } else if (race.time - race.since[i]! > STUCK + race.hops[i]! * 1.7) {
      // Lying in a corner it would never leave: it hops, harder each time, and has landed before the next.
      const hard = 1 + Math.min(4, race.hops[i]!) * 0.1;
      race.hops[i] = race.hops[i]! + 1;
      vx[i] = (random() - 0.5) * 700 * hard;
      vy[i] = -380 * hard;
    }
  }
  jostle(race);
  for (let i = 0; i < count; i++) {
    const band = race.near[Math.floor(y[i]! / BAND)];
    if (band) {
      zones(race, i, band.zones);
      for (const now of band.discs) {
        if (now.time !== race.time) placeDisc(now, race);
        if (now.gone || Math.abs(y[i]! - now.y) >= now.reach || Math.abs(x[i]! - now.x) >= now.reach) continue;
        const d = now.of;
        if (bounce(race, i, now.x, now.y, now.reach, now.sx, now.sy, d.kind === 'bumper' ? 320 : d.kind === 'saw' ? 260 : 0) && d.kind !== 'peg') {
          if (race.time - d.struck > 0.15) note(race, { x: now.x, y: now.y, kind: d.kind });
          d.struck = race.time;
        }
      }
      for (const now of band.arcs) {
        if (now.time !== race.time) placeArc(now, race);
        if (!now.gone) againstArc(race, i, now);
      }
      for (const now of band.bars) {
        if (now.time !== race.time) placeBar(now, race);
        if (now.gone || y[i]! < now.top || y[i]! > now.bottom || x[i]! < now.left || x[i]! > now.right) continue;
        const bar = now.of;
        // The nearest point of it.
        const t = Math.max(0, Math.min(1, ((x[i]! - now.x1) * now.dx + (y[i]! - now.y1) * now.dy) / now.long));
        const px = now.x1 + now.dx * t;
        const py = now.y1 + now.dy * t;
        const sx = -(py - now.y) * now.turning + now.slid + Math.cos(bar.angle) * bar.carry;
        const sy = (px - now.x) * now.turning + Math.sin(bar.angle) * bar.carry + now.lift;
        if (!bounce(race, i, px, py, r + BAR_HALF, now.moving ? sx : 0, now.moving ? sy : 0, bar.kind === 'spring' ? 430 : 0)) continue;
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
    // Shoved into a wall by a heap, or right through it: the wall always pushes back into the course.
    if (x[i]! < r) bounce(race, i, Math.min(0, x[i]! - 0.01), y[i]!, r, 0, 0);
    else if (x[i]! > width - r) bounce(race, i, Math.max(width, x[i]! + 0.01), y[i]!, r, 0, 0);
    if (x[i]! < r) x[i] = r;
    else if (x[i]! > width - r) x[i] = width - r;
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
