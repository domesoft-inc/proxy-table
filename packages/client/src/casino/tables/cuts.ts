// The cuts of Operation: each ailment has a way out of its own, through which the part is drawn without
// touching the sides. Lengths are in halves of the plate's width; what is done to the hand is here too.
import { AILMENTS } from '@proxytable/shared/tables';
import * as THREE from 'three';

/** Half the plate's height. */
export const TALL = 0.62;
/** Half a part's width. */
export const PART = 0.07;
type P = readonly [x: number, y: number];
const WAYS: readonly (readonly P[])[] = [
  [[-0.75, 0.38], [-0.75, -0.3], [-0.52, -0.42], [-0.3, -0.3], [-0.3, 0.28], [-0.07, 0.4], [0.15, 0.28], [0.15, -0.28], [0.38, -0.4], [0.6, -0.25], [0.62, 0.15], [1, 0.3]],
  [[-0.7, 0.2], [-0.2, -0.18], [0.35, 0.18], [1, -0.05]],
  [[-0.82, -0.35], [-0.42, 0.28], [0, -0.3], [0.42, 0.28], [0.78, -0.12], [1, -0.15]],
  [[-0.8, 0.3], [-0.4, -0.25], [0.1, -0.25], [0.38, 0.22], [0.72, 0.22], [1, 0]],
  [[-0.75, -0.41], [0.45, -0.41], [0.68, -0.2], [0.45, 0], [-0.5, 0], [-0.72, 0.2], [-0.5, 0.41], [1, 0.41]],
  [[-0.8, 0.38], [-0.78, -0.25], [-0.55, -0.42], [-0.34, -0.25], [-0.32, 0.25], [-0.05, 0.42], [0.3, 0.2], [0.42, -0.25], [0.7, -0.4], [1, -0.4]],
  [[-0.8, -0.38], [-0.25, -0.35], [-0.08, -0.05], [-0.3, 0.25], [0, 0.42], [0.35, 0.3], [0.5, -0.1], [0.68, -0.35], [1, -0.35]],
  [[-0.75, -0.42], [-0.5, 0.1], [0, 0.38], [0.45, 0.12], [0.62, -0.25], [1, -0.4]],
  [[0.15, 0], [-0.6, 0], [-0.82, -0.2], [-0.6, -0.42], [0.55, -0.42], [0.8, -0.22], [0.8, 0.22], [0.55, 0.42], [-1, 0.42]],
  [[-0.75, -0.36], [-0.15, -0.34], [0.12, -0.05], [0.05, 0.3], [0.45, 0.4], [1, 0.1]],
  [[-0.82, -0.4], [-0.42, -0.38], [-0.32, -0.05], [0.05, 0.02], [0.16, 0.34], [0.48, 0.38], [0.62, 0], [1, -0.1]],
  [[-0.5, 0.42], [-0.74, -0.02], [-0.38, -0.4], [0.28, -0.4], [0.6, -0.08], [0.66, 0.26], [1, 0.38]],
];
export const STEPS = 200;
const made = new Map<number, THREE.Vector2[]>();
/** The middle of the way out, in even steps. */
export function wayOf(what: number): readonly THREE.Vector2[] {
  let way = made.get(what);
  if (!way) {
    const curve = new THREE.CatmullRomCurve3(WAYS[what]!.map(([x, y]) => new THREE.Vector3(x, y, 0)), false, 'centripetal');
    made.set(what, (way = curve.getSpacedPoints(STEPS).map((p) => new THREE.Vector2(p.x, p.y))));
  }
  return way;
}
/** How far a part may stray from the middle. */
export const roomOf = (what: number): number => 0.108 - AILMENTS[what]!.hard * 0.07;
/** The seconds there are, and those that earn the bonus. */
export const timeOf = (what: number): number => {
  const way = wayOf(what);
  return Math.round(9 + way[0]!.distanceTo(way[1]!) * STEPS * 3 + AILMENTS[what]!.hard * 6);
};
export const fastOf = (what: number): number => timeOf(what) * 0.5;

/** How narrow it is now, for walls that beat: 1 is as wide as ever. */
export const BEATS = 5;
export function squeeze(what: number, t: number): number {
  if (AILMENTS[what]!.trick !== 'beat') return 1;
  const beat = Math.max(0, Math.sin(t * 3.4)) ** 3;
  return 1 - 0.5 * (Math.round(beat * (BEATS - 1)) / (BEATS - 1));
}
const KICK = 3.1;
/** Until the next kick, in seconds; below 0 while it kicks. */
export const kickIn = (t: number): number => {
  const k = t % KICK;
  return k < 0.4 && t > KICK ? -k : KICK - k;
};
/** Where the two butterflies are. */
export function flies(what: number, t: number): THREE.Vector2[] {
  if (AILMENTS[what]!.trick !== 'flutter') return [];
  const way = wayOf(what);
  return [0.36, 0.72].map((at, i) => {
    const k = Math.round(at * STEPS);
    const along = way[k + 1]!.clone().sub(way[k - 1]!).normalize();
    const off = Math.sin(t * (1.5 + i * 0.35) + 1.2 + i * 2) * 0.46;
    return new THREE.Vector2(way[k]!.x - along.y * off, way[k]!.y + along.x * off);
  });
}
const FLY = 0.05;

export interface Grip {
  what: number;
  /** Which operation this is, so that the next one begins anew. */
  count: number;
  /** Where the part is, how fast it goes, and where the hand wants it. */
  at: THREE.Vector2;
  speed: THREE.Vector2;
  to: THREE.Vector2;
  /** Where the tweezers took hold of it. */
  off: THREE.Vector2;
  held: boolean;
  /** How far along the way it is, in steps. */
  step: number;
  time: number;
  /** Seconds in which nothing is touched, after a touch. */
  safe: number;
  touched: number;
  /** All is said to the table. */
  done: boolean;
}
export function gripOn(what: number, count: number, part = 0, touched = 0): Grip {
  const step = Math.round(part * STEPS);
  const at = wayOf(what)[step]!.clone();
  return { what, count, at, speed: new THREE.Vector2(), to: at.clone(), off: new THREE.Vector2(), held: false, step, time: 0, safe: 0.4, touched, done: false };
}
/** What the part does by itself on top of what the hand does. */
export function shake(g: Grip): THREE.Vector2 {
  const { trick, hard } = AILMENTS[g.what]!;
  const room = roomOf(g.what);
  const t = g.time;
  if (trick === 'shiver' && g.held) {
    const k = room * (0.35 + hard * 0.35);
    return new THREE.Vector2(Math.sin(t * 8.3) * 0.6 + Math.sin(t * 13.7) * 0.4, Math.cos(t * 7.1) * 0.6 + Math.sin(t * 15.1) * 0.4).multiplyScalar(k);
  }
  const kick = trick === 'kick' ? -kickIn(t) : -1;
  return kick >= 0 ? new THREE.Vector2(0.4, 1).multiplyScalar(room * 0.85 * Math.sin(kick * 26) * (1 - kick / 0.4)) : new THREE.Vector2();
}
/** The hand locks now and then. */
export const locked = (g: Grip): boolean => AILMENTS[g.what]!.trick === 'cramp' && g.time % 2.6 > 1.9;
/** Goes on by `dt` seconds: what came of it. */
export function pull(g: Grip, dt: number): 'touch' | 'out' | 'late' | null {
  const { trick } = AILMENTS[g.what]!;
  const way = wayOf(g.what);
  g.time += dt;
  g.safe = Math.max(0, g.safe - dt);
  if (g.time >= timeOf(g.what)) return 'late';
  const before = g.at.clone();
  if (trick === 'slip') {
    // It slides on by itself, held or not.
    if (g.held) g.speed.addScaledVector(g.to.clone().sub(g.at), 26 * dt);
    g.speed.multiplyScalar(Math.exp(-dt * (g.held ? 4.2 : 2.4))).clampLength(0, 1.3);
    g.at.addScaledVector(g.speed, dt);
  } else if (g.held && !locked(g)) {
    const go = g.to.clone().sub(g.at).multiplyScalar(1 - Math.exp(-dt * 20));
    g.at.add(go.clampLength(0, 1.5 * dt));
  }
  // Only the way just before and behind it counts, so that no bend can be cut.
  const nearest = (p: THREE.Vector2): number => {
    let found = g.step;
    for (let i = Math.max(0, g.step - 14); i <= Math.min(STEPS, g.step + 14); i++) if (way[i]!.distanceToSquared(p) < way[found]!.distanceToSquared(p)) found = i;
    return found;
  };
  g.step = nearest(g.at);
  if (g.step >= STEPS - 2) return 'out';
  const where = g.at.clone().add(shake(g));
  const room = roomOf(g.what) * squeeze(g.what, g.time);
  const touch = way[g.step]!.distanceTo(where) > room || flies(g.what, g.time).some((f) => f.distanceTo(where) < PART + FLY);
  if (!touch) return null;
  if (g.safe) {
    // Just after a touch it stops at the side instead.
    g.at.copy(before);
    return null;
  }
  g.touched += 1;
  // Back to the middle, a little way behind, out of the tweezers.
  g.step = Math.max(0, g.step - 8);
  g.at.copy(way[g.step]!);
  g.to.copy(g.at);
  g.speed.set(0, 0);
  g.held = false;
  g.safe = 1.2;
  return 'touch';
}
