// What a game at an open table is to the hall: what stands there, what lies on it, and what its player
// can press. One function draws it for who plays and for who watches.
import * as THREE from 'three';
import type { Chair, TableKind } from '@proxytable/shared/tables';
import { motionLevel } from '../../ui/motion.js';
import { fitText, painted } from '../floor/paint.js';
import type { Kit } from '../floor/kit.js';
import type { Thing, V3 } from './pieces.js';

export interface Seen<V = any> {
  v: V;
  /** Yours; null for who watches. */
  seat: number | null;
  /** How many play. */
  n: number;
  phase: 'lobby' | 'playing' | 'over';
  turn: readonly number[];
  chairs: readonly (Chair | null)[];
  winners: readonly number[] | null;
  /** It waits for you. */
  mine: boolean;
  /** How it is looked at now. */
  angle: Angle;
  /** How far the player has turned the view to the left, in radians. */
  turned: number;
  /** What only this screen knows: what is picked up, what the pointer is over. */
  ui: Record<string, any>;
  name(seat: number): string;
  play(move: unknown): void;
  /** Something in `ui` changed. */
  again(): void;
  /** Words for a moment. */
  tell(words: string): void;
}
export type Part = HTMLElement | string;
/** From the chair, from over the table, near what the game is about, or all of it. */
export type Angle = 'seat' | 'top' | 'near' | 'far';
/** All that should be in the picture, and either the side it is seen from or where the eyes are. */
export type Sight = { points: THREE.Vector3[] } & ({ way: THREE.Vector3 } | { eye: THREE.Vector3 });
/** How high above the floor the eyes of who sits at a table are, leaning over it a little. */
const SITTING = 1.78;
export const fromSeat = (yaw: number, r: number, points: THREE.Vector3[], high = SITTING, side = 0): Sight => {
  const { x, z } = ring(yaw, r, side);
  return { points, eye: new THREE.Vector3(x, high, z) };
};
/** Nearly straight down, `yaw` at the foot of the picture. */
export const fromAbove = (yaw: number, points: THREE.Vector3[], lean = 0.1): Sight => ({ points, way: new THREE.Vector3(Math.sin(yaw) * lean, 1, Math.cos(yaw) * lean) });
export interface TableSet<V = any> {
  kind: TableKind;
  /** The table and whatever never changes. */
  build(kit: Kit): void;
  make(shape: string): THREE.Object3D;
  /** All that lies on the table. `s` is null while nobody plays: the table as it is laid out. */
  things(s: Seen<V> | null): Thing[];
  /** What can be pressed that is no thing: a place on a board. */
  hit?(s: Seen<V>, ray: THREE.Ray): { key: string | number; act(): void } | null;
  /** The game's own buttons. */
  bar?(s: Seen<V>): Part[];
  /** Beside each player's name. */
  score?(s: Seen<V>, seat: number): string;
  /** What is said, when the game itself says nothing. */
  words?(s: Seen<V>): string;
  /** What is looked at, from `s.angle`. */
  view(s: Seen<V>): Sight;
  /** The ways to look at it, the usual one first; where nothing is said, only from the chair. */
  angles?: readonly Angle[];
  /** It is walked round: the view turns all the way, and stays. */
  orbit?: boolean;
  /** Where a player is round the table. */
  place(seat: number, n: number): { x: number; z: number; yaw: number };
  colours?: readonly string[];
  /** How it is played, in a few lines. */
  rules: readonly string[];
  /** Between two states: what is heard. */
  sound?(before: Seen<V>, now: Seen<V>): void;
  /** `ui` outlives a change of the game: the set clears it itself. */
  keeps?: boolean;
  /** Every frame, for games of the hand. */
  frame?(s: Seen<V>, dt: number): void;
  /** The pointer, for games of the hand: the button going down and up, and every move. */
  hand?(s: Seen<V>, ray: THREE.Ray, what: 'down' | 'up' | 'move'): boolean | void;
  /** A key, by its KeyboardEvent.code. */
  keys?: readonly string[];
  key?(s: Seen<V>, code: string): void;
}

export const COLOURS = ['#ff5a4a', '#3d8bff', '#ffd23f', '#5cf08a', '#c86bff', '#ff9a3d', '#39e0e0', '#ff7ac8'] as const;
/** A place `r` from the middle, on the side a player at `yaw` sits. */
export const ring = (yaw: number, r: number, side = 0): { x: number; z: number } => ({ x: Math.sin(yaw) * r + Math.cos(yaw) * side, z: Math.cos(yaw) * r - Math.sin(yaw) * side });
export const around = (r: number) => (seat: number, n: number): { x: number; z: number; yaw: number } => {
  const yaw = (seat / Math.max(1, n)) * Math.PI * 2;
  return { ...ring(yaw, r), yaw };
};
/** Two face each other; four sit at the four sides. */
export const sides = (r: number) => (seat: number, n: number): { x: number; z: number; yaw: number } => {
  const yaw = n < 3 ? seat * Math.PI : (seat * Math.PI) / 2;
  return { ...ring(yaw, r), yaw };
};
export const box3 = (x1: number, x2: number, y1: number, y2: number, z1: number, z2: number): THREE.Vector3[] => [x1, x2].flatMap((x) => [y1, y2].flatMap((y) => [z1, z2].map((z) => new THREE.Vector3(x, y, z))));
/** How far cards held up before you are tipped: less where you look at them from above. */
export const tipOf = (s: Pick<Seen, 'angle'>): number => (s.angle === 'top' ? 0.3 : 1.05);
/** Cards held up before a player: where each is, seen from their side. */
export function held(count: number, yaw: number, o: { r: number; y: number; gap: number; most: number; tip?: number; rows?: number }): { at: V3; turn: V3 }[] {
  const rows = o.rows ?? 1;
  const each = Math.ceil(count / rows);
  return Array.from({ length: count }, (_, i) => {
    const row = Math.floor(i / each);
    const inRow = Math.min(each, count - row * each);
    const k = (i % each) - (inRow - 1) / 2;
    const gap = Math.min(o.gap, o.most / Math.max(1, inRow));
    const { x, z } = ring(yaw, o.r + row * 0.05, k * gap);
    const tip = o.tip ?? 1.05;
    return { at: [x, o.y + k * 0.0006 + (rows - 1 - row) * 0.17, z] as V3, turn: [tip, yaw, 0] as V3 };
  });
}
/** Where a line of sight meets a level surface. */
export function onLevel(ray: THREE.Ray, y: number): THREE.Vector3 | null {
  return ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -y), new THREE.Vector3());
}

/** The same on something that lies tipped, in its own measures: `x` to its right, `z` towards you. */
export function onTilted(ray: THREE.Ray, at: V3, turn: V3): { x: number; z: number } | null {
  const own = tilt(at, turn).invert();
  const p = ray.clone().applyMatrix4(own).intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), new THREE.Vector3());
  return p && { x: p.x, z: p.z };
}
const tilt = (at: V3, turn: V3): THREE.Matrix4 => new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...turn, 'YXZ')).setPosition(...at);
/** A place on something tipped, back in the table's own measures. */
export const tilted = (at: V3, turn: V3, x: number, y: number, z: number): V3 => {
  const p = new THREE.Vector3(x, y, z).applyMatrix4(tilt(at, turn));
  return [p.x, p.y, p.z];
};
/** The corners of a room seen from `yaw`: from side to side, in height, and towards you. */
export const boxFrom = (yaw: number, side1: number, side2: number, y1: number, y2: number, r1: number, r2: number): THREE.Vector3[] => [side1, side2].flatMap((side) => [y1, y2].flatMap((y) => [r1, r2].map((r) => {
  const { x, z } = ring(yaw, r, side);
  return new THREE.Vector3(x, y, z);
})));
/** Gives men that are all alike a name each, so that they are seen to go from place to place. */
export class Movers {
  private readonly at = new Map<number, number[]>();
  /** The places as they are now; back come the names, in the same order. */
  name(owner: number, places: readonly number[]): string[] {
    const before = this.at.get(owner) ?? [];
    const open = places.map((_, i) => i);
    const names: string[] = Array<string>(places.length);
    const now: number[] = [];
    const moved: number[] = [];
    for (let man = 0; man < places.length; man++) {
      const k = open.findIndex((i) => places[i] === before[man]);
      if (k < 0) moved.push(man);
      else {
        names[open[k]!] = `${owner}-${man}`;
        now[man] = places[open[k]!]!;
        open.splice(k, 1);
      }
    }
    moved.forEach((man, k) => {
      names[open[k]!] = `${owner}-${man}`;
      now[man] = places[open[k]!]!;
    });
    this.at.set(owner, now);
    return names;
  }
}

/** Something that gently swells and sinks: `beat` gets a number that goes between 0 and 1. */
function beating(sprite: THREE.Sprite, beat: (part: number) => void): THREE.Sprite {
  beat(1);
  sprite.onBeforeRender = () => beat(motionLevel() === 'full' ? 0.5 + Math.sin(performance.now() / 260) / 2 : 1);
  return sprite;
}
/** The light round the name of who is to play, `w` by `h`. */
function shine(w: number, h: number, colour: string): THREE.Sprite {
  const [W, H] = [640, Math.round((640 * (h + w * 0.25)) / (w * 1.25))];
  const map = painted(W, H, (g) => {
    g.shadowColor = g.strokeStyle = g.fillStyle = colour;
    g.beginPath();
    g.roundRect(64, 64, W - 128, H - 128, 46);
    g.lineWidth = 16;
    for (const blur of [60, 30]) {
      g.shadowBlur = blur;
      g.fill();
      g.stroke();
    }
  });
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false }));
  sprite.scale.set(w * 1.25, h + w * 0.25, 1);
  sprite.renderOrder = -1;
  return beating(sprite, (part) => void (sprite.material.opacity = 0.55 + part * 0.45));
}
/** An arrow that points down at who is to play. */
export function turnArrow(colour = '#ffd23f'): THREE.Object3D {
  const map = painted(160, 176, (g) => {
    g.beginPath();
    for (const [x, y] of [[56, 24], [104, 24], [104, 84], [140, 84], [80, 152], [20, 84], [56, 84]] as const) g.lineTo(x, y);
    g.closePath();
    g.lineJoin = 'round';
    g.strokeStyle = '#1a0c14';
    g.lineWidth = 18;
    g.stroke();
    g.shadowColor = g.fillStyle = colour;
    g.shadowBlur = 16;
    g.fill();
  });
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false }));
  sprite.scale.set(0.2, 0.22, 1);
  // It hangs by its tip, so that it nods whichever way it is looked at.
  return new THREE.Group().add(beating(sprite, (part) => void sprite.center.set(0.5, 0.06 - part * 0.16)));
}
/** A name or a number over the table, always facing you: `tag:words|small words|colour|width`, and `|now` where it glows. */
export function tag(shape: string): THREE.Object3D {
  const [big = '', small = '', colour = '#ffe58a', wide = '0.5', now = ''] = shape.slice(4).split('|');
  const map = painted(512, small ? 190 : 130, (g) => {
    const h = small ? 190 : 130;
    g.fillStyle = 'rgba(14, 6, 14, 0.84)';
    g.beginPath();
    g.roundRect(5, 5, 502, h - 10, 40);
    g.fill();
    g.strokeStyle = colour;
    g.lineWidth = 6;
    g.stroke();
    g.fillStyle = colour;
    fitText(g, big, 256, 66, 450, 74);
    g.fillStyle = '#fff4d6';
    if (small) fitText(g, small, 256, 138, 450, 54);
  });
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false }));
  const w = Number(wide);
  sprite.scale.set(w, (w * (small ? 190 : 130)) / 512, 1);
  const group = new THREE.Group();
  if (now) group.add(shine(w, sprite.scale.y, colour));
  group.add(sprite);
  return group;
}
