// No safe lanes. The contraptions are laid out each by itself, so together they can leave a strip,
// mostly along a wall, where a marble falls past one after another. This finds every such drop and
// puts something in it.
import type { Arc, Bar, Course, Disc, Zone } from './marbleCourse.js';

/** As far as a marble may fall straight down with nothing in its way. */
export const LONGEST_DROP = 250;
/** Room left round what is put in: the widest marble and a little. */
const ROOM = 30;
const COLUMN = 10;
const BAND = 100;

type Thing = { bar: Bar } | { disc: Disc } | { arc: Arc } | { zone: Extract<Zone, { kind: 'cannon' }> };

const TURN = Math.PI * 2;
const inArc = (arc: Arc, a: number): boolean => Math.abs(Math.atan2(Math.sin(a - arc.at), Math.cos(a - arc.at))) <= arc.half + (arc.flap?.reach ?? 0);

/** What is left of a distance once the thing has ridden its way up or down. */
const beyond = (dy: number, bob: Disc['bob'], often: number): number => Math.max(0, Math.abs(dy) - (bob?.reach ?? 0) * often) * Math.sign(dy || 1);

/** How far a point is from anywhere the thing may be; `often` less than 1 leaves out the ends of where it slides to. */
function clear(thing: Thing, x: number, y: number, often = 1): number {
  if ('zone' in thing) return Math.hypot(x - thing.zone.x, y - thing.zone.y) - thing.zone.r - 20;
  if ('disc' in thing) {
    const d = thing.disc;
    const size = d.r + (d.grow?.by ?? 0);
    if (d.swing) return Math.abs(Math.hypot(x - d.x, y - (d.y - d.swing.length)) - d.swing.length) - size;
    const aside = Math.max(0, Math.abs(x - d.x) - (d.slide?.reach ?? 0) * often);
    return Math.hypot(aside, beyond(y - d.y, d.bob, often)) - size - (d.orbit?.r ?? 0);
  }
  if ('arc' in thing) {
    const a = thing.arc;
    const dx = Math.max(0, Math.abs(x - a.x) - (a.slide?.reach ?? 0) * often) * Math.sign(x - a.x || 1);
    const dy = beyond(y - a.y, a.bob, often);
    const d = Math.hypot(dx, dy);
    // Nothing is put inside a drum: turning is what it does to them.
    if (a.kind === 'drum' && a.spin && d < a.r) return 0;
    if (a.spin || inArc(a, Math.atan2(dy, dx))) return Math.abs(d - a.r) - 5;
    return Math.min(...[-1, 1].map((end) => Math.hypot(dx - Math.cos(a.at + end * a.half) * a.r, dy - Math.sin(a.at + end * a.half) * a.r))) - 5;
  }
  const b = thing.bar;
  const aside = Math.max(0, Math.abs(x - b.x) - (b.slide?.reach ?? 0) * often) * Math.sign(x - b.x || 1);
  const dy = beyond(y - b.y, b.bob, often);
  if (b.spin || b.flap) return Math.hypot(aside, dy) - b.half - 5;
  const along = Math.max(-b.half, Math.min(b.half, aside * Math.cos(b.angle) + dy * Math.sin(b.angle)));
  return Math.hypot(aside - Math.cos(b.angle) * along, dy - Math.sin(b.angle) * along) - 5;
}

/** Calls `mark(x, y)` all along what a falling marble would land on. */
function surface(thing: Thing, mark: (from: number, to: number, y: number) => void): void {
  if ('zone' in thing) return mark(thing.zone.x - thing.zone.r, thing.zone.x + thing.zone.r, thing.zone.y);
  if ('disc' in thing) {
    const d = thing.disc;
    const wide = d.r + (d.orbit?.r ?? 0) + (d.slide ? d.slide.reach * 0.7 : 0) + (d.swing ? Math.sin(Math.min(1.5, d.swing.reach)) * d.swing.length * 0.7 : 0);
    return mark(d.x - wide, d.x + wide, d.y);
  }
  if ('arc' in thing) {
    const a = thing.arc;
    if (a.kind === 'drum' && a.spin) for (const down of [-0.6, 0, 0.6]) mark(a.x - a.r * 0.8, a.x + a.r * 0.8, a.y + down * a.r);
    const parts = Math.max(4, Math.ceil((a.half * 2 * a.r) / COLUMN));
    for (let i = 0; i <= parts; i++) {
      const way = a.at - a.half + (i / parts) * a.half * 2;
      const x = a.x + Math.cos(way) * a.r;
      mark(x - 4, x + 4, a.y + Math.sin(way) * a.r);
    }
    return;
  }
  const b = thing.bar;
  if (b.spin || b.flap) return mark(b.x - b.half * 0.9, b.x + b.half * 0.9, b.y);
  const parts = Math.max(1, Math.ceil((b.half * 2) / COLUMN));
  const loose = (b.slide?.reach ?? 0) * 0.5 + 4;
  for (let i = 0; i <= parts; i++) {
    const along = -b.half + (i / parts) * b.half * 2;
    mark(b.x + Math.cos(b.angle) * along - loose, b.x + Math.cos(b.angle) * along + loose, b.y + Math.sin(b.angle) * along);
  }
}

const thingsOf = (course: Course): Thing[] => [
  ...course.bars.map((bar) => ({ bar })), ...course.discs.map((disc) => ({ disc })), ...course.arcs.map((arc) => ({ arc })),
  ...course.zones.flatMap((zone) => (zone.kind === 'cannon' ? [{ zone }] : [])),
];

/** What lies under each column of the course, from the top. */
function columns(course: Course): number[][] {
  const made = Array.from({ length: Math.ceil(course.width / COLUMN) }, () => [] as number[]);
  for (const thing of thingsOf(course)) surface(thing, (from, to, y) => mark(made, from, to, y));
  for (const c of made) c.sort((a, b) => a - b);
  return made;
}
function mark(made: number[][], from: number, to: number, y: number): void {
  for (let i = Math.max(0, Math.floor(from / COLUMN)); i <= Math.min(made.length - 1, Math.floor(to / COLUMN)); i++) made[i]!.push(y);
}

/** The longest straight drop on the course, and where: for the tests. */
export function longestDrop(course: Course): { drop: number; x: number; y: number } {
  let worst = { drop: 0, x: 0, y: 0 };
  for (const [i, ys] of columns(course).entries()) {
    let was = 0;
    for (const y of [...ys, course.finish]) {
      if (y > course.finish) break;
      if (y - was > worst.drop) worst = { drop: y - was, x: (i + 0.5) * COLUMN, y: was };
      was = y;
    }
  }
  return worst;
}

/** How far from its middle a thing may be met, over and above where it is drawn at rest. */
function spread(thing: Thing): number {
  if ('zone' in thing) return thing.zone.r;
  if ('disc' in thing) {
    const d = thing.disc;
    return d.r + (d.orbit?.r ?? 0) + (d.grow?.by ?? 0) + (d.bob?.reach ?? 0) + (d.swing?.length ?? 0);
  }
  const it = 'arc' in thing ? thing.arc : thing.bar;
  return (it.spin || it.flap ? ('r' in it ? it.r * 2 : it.half) : 0) + (it.bob?.reach ?? 0);
}

/** Whether it is a tall rail standing still, close beside the point: as good as a wall. */
const upright = (thing: Thing, x: number, y: number): boolean => 'bar' in thing && !thing.bar.spin && !thing.bar.flap && !thing.bar.slide && !thing.bar.bob
  && thing.bar.half > 60 && Math.abs(Math.cos(thing.bar.angle)) < 0.05 && Math.abs(x - thing.bar.x) < 42 && Math.abs(y + 15 - thing.bar.y) < thing.bar.half - 30;

export function closeGaps(course: Course, random: () => number): void {
  const things = thingsOf(course);
  const near: Thing[][] = Array.from({ length: Math.ceil(course.finish / BAND) + 8 }, () => []);
  const file = (thing: Thing): void => {
    let low = Infinity;
    let high = -Infinity;
    surface(thing, (_, __, y) => {
      low = Math.min(low, y);
      high = Math.max(high, y);
    });
    const loose = spread(thing) + 70;
    for (let i = Math.max(0, Math.floor((low - loose) / BAND)); i <= Math.min(near.length - 1, Math.floor((high + loose) / BAND)); i++) near[i]!.push(thing);
  };
  things.forEach(file);
  const ground = columns(course);
  /** Less care is taken of what slides about where a long drop has found no place yet. */
  let often = 1;
  const free = (x: number, y: number, size: number): boolean => (near[Math.floor(y / BAND)] ?? []).every((thing) => thing === wallBar || clear(thing, x, y, often) > size + ROOM);
  /** The upright rail a wedge is being put on: it may touch that one. */
  let wallBar: Thing | null = null;
  const add = (thing: Thing): void => {
    file(thing);
    surface(thing, (from, to, y) => mark(ground, from, to, y));
    if ('bar' in thing) course.bars.push(thing.bar);
    else if ('disc' in thing) course.discs.push(thing.disc);
  };
  /** How far below `y` the next thing is in column `i`, and how far above it the last. */
  const around = (i: number, y: number): [number, number] => {
    let up = 0;
    let down = course.finish;
    for (const at of ground[i]!) {
      if (at <= y) up = Math.max(up, at);
      else down = Math.min(down, at);
    }
    return [y - up, down - y];
  };
  const last = ground.length - 1;
  for (let y = 190; y < course.finish - 90; y += 18) {
    for (let i = 0; i <= last; i++) {
      const [up, down] = around(i, y);
      if (up + down <= LONGEST_DROP || up < 90) continue;
      // Late enough in the drop to be worth it, unless there is little left of it.
      if (up < LONGEST_DROP * 0.55 && down > 120) continue;
      const x = (i + 0.5) * COLUMN;
      often = up > LONGEST_DROP ? 0.45 : 1;
      wallBar = i < 3 || i > last - 3 ? null : (near[Math.floor(y / BAND)] ?? []).find((thing) => upright(thing, x, y)) ?? null;
      if (wallBar || i < 3 || i > last - 3) {
        // A wedge on the wall, throwing what slides down it back into the race.
        const middle = wallBar && 'bar' in wallBar ? wallBar.bar.x : null;
        const side = (middle === null ? i < 3 : x > middle) ? 1 : -1;
        const wall = middle !== null ? middle + side * 3 : side > 0 ? 0 : course.width;
        for (const long of wallBar ? [70, 48, 32] : [95, 70, 48]) {
          const tilt = 0.5 + random() * 0.25;
          const ends = [0.35, 0.7, 1].map((s) => [wall + side * Math.cos(tilt) * long * s, y + Math.sin(tilt) * long * s] as const);
          // Beside a rail in the middle both ways on are narrow: more room is left there.
          if (!ends.every(([px, py]) => free(px, py, wallBar ? 14 : 5))) continue;
          add({ bar: { kind: random() < 0.25 ? 'spring' : 'ramp', x: wall + (side * Math.cos(tilt) * long) / 2, y: y + (Math.sin(tilt) * long) / 2, half: long / 2, angle: side * tilt, spin: 0, carry: 0, struck: -9 } });
          break;
        }
        wallBar = null;
        continue;
      }
      const roll = random();
      if (roll < 0.3 && free(x, y, 34)) {
        const spin = (random() < 0.5 ? -1 : 1) * (1.5 + random());
        const angle = random() * TURN;
        for (const turn of [0, Math.PI / 2]) add({ bar: { kind: 'blade', x, y, half: 30, angle: angle + turn, spin, carry: 0, struck: -9 } });
      } else if (roll < 0.6 && free(x, y, 26)) add({ bar: { kind: 'ramp', x, y, half: 24, angle: (random() < 0.5 ? -1 : 1) * (0.5 + random() * 0.3), spin: 0, carry: 0, struck: -9 } });
      else if (roll < 0.8 && free(x, y, 18)) add({ disc: { x, y, r: 17, kind: 'bumper', struck: -9 } });
      else if (free(x, y, 7)) add({ disc: { x, y, r: 7, kind: 'peg', struck: -9 } });
    }
  }
}
