// Games played at their machine, without leaving the hall: what the floor gives such a game (the
// pointer, the way back) and what the game gives the floor (where your eyes go, what is written).
// What a game looks like is plain data, a `look`: the machine draws it for whoever plays and, passed on
// by the server, for everyone else in the hall.
import * as THREE from 'three';

/** Where your eyes are and what they look at, in the station's own space. */
export interface View {
  from: THREE.Vector3;
  to: THREE.Vector3;
  /** Which way is up, where that is not simply up. */
  up?: THREE.Vector3;
  /** The up and down angle it takes in, where that is not `FOV`. */
  fov?: number;
  /** Nothing nearer than this is drawn: what hangs between you and the table. */
  near?: number;
}
/** As near as anything is drawn. */
export const NEAR = 0.08;

/** The up and down angle the picture takes in while you play. */
export const FOV = 45;

export interface Host {
  /** What the pointer is on, of one surface; null when it is elsewhere. */
  on(mesh: THREE.Mesh): THREE.Intersection | null;
  /** The first of these things that the pointer is on, or of what hangs on them. */
  pick(things: THREE.Object3D[]): THREE.Intersection | null;
  /** The pointer's line of sight, in the station's own space. */
  sight(): THREE.Ray;
  /** Width of the picture over its height. */
  aspect(): number;
  /** The part of the picture, from its foot up, that the words and buttons cover. */
  below(): number;
  /** Shows a look on the machine, here and to the others; `mine` is what is shown here instead. */
  show(look: object, mine?: object): void;
  /** Asks the server to spin this machine's wheel for everyone at it; false without one. */
  spin(): boolean;
  /** What another player's game shows at this machine, if there is one. */
  here(): object | null;
  /** The purse on screen should be written anew. */
  purse(): void;
  /** How far you have turned the view to the left, in radians. */
  turned(): number;
}

/** A place at a machine. */
export interface Stool {
  x: number;
  z: number;
  yaw: number;
  /** It is yours by the rules of the game: whoever has none makes way for you. */
  own?: boolean;
  /** There is no chair here: you stand, also where the others sit. */
  waits?: boolean;
}

export interface Played {
  /** Written over the picture: the game's words and buttons. */
  panel: HTMLElement;
  view(): View;
  /** Where the others see you, in the station's own space; `yaw` 0 looks at its back. */
  stand(): Stool;
  /** Other places there, for when somebody has that one. */
  spare?: readonly Stool[];
  /** Every frame. */
  move?(dt: number): void;
  /** The pointer moved, with or without a button. */
  point?(e: PointerEvent): void;
  press?(e: PointerEvent): void;
  release?(e: PointerEvent): void;
  wheel?(e: WheelEvent): void;
  /** The right button, held, is the game's own now; otherwise it looks around. */
  turns?(): boolean;
  /** The held right button goes all the way round it, and the view stays where you leave it. */
  orbit?: boolean;
  /** A key was pressed (KeyboardEvent.code); whether it was the game's. */
  key?(code: string): boolean;
  /** Keys held down that the game follows (KeyboardEvent.code). */
  held?: Set<string>;
  /** Whether this key is the game's now, whatever else it does in the hall. */
  claims?(code: string): boolean;
  /** The server's word on the shared wheel. */
  heard?(msg: { ms?: number; at?: number }): void;
  /** Pizza Rolls already paid but not yet shown. */
  hidden?(): number;
  close(): void;
}

/** A machine that is played where it stands. */
export interface Stand {
  /** Shows a game, or its own picture again. A look from another player may be anything at all. */
  show(look: object | null): void;
  /** The games of the others at the same machine, beside the one shown. */
  others?(looks: object[]): void;
  /** Every frame, whoever plays. `away` is how far off you are, in metres. */
  move?(dt: number, away: number): void;
  /** Sits you down at it. */
  sit(host: Host): Played;
}
/** How a machine says it can be played where it stands. */
export type Offer = (stand: Stand) => void;

/** For reading a look that came from another player. */
export const isNumbers = (v: unknown, least = 0): v is number[] => Array.isArray(v) && v.length >= least && v.every((n) => typeof n === 'number' && Number.isFinite(n));

/** A number or some words that another player sent, whatever it really is. */
export const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
export const text = (v: unknown, most: number): string => (typeof v === 'string' ? v.slice(0, most) : '');

/** Marks what moves only while someone plays, so that it is not joined to the building (still.ts). */
export function live<T extends THREE.Object3D>(thing: T): T {
  thing.traverse((o) => void (o.userData.live = true));
  return thing;
}

/**
 * The view that fills the picture with a flat thing `w` by `h`, seen straight on. `below` is the part
 * of the picture left free under it for the words, and `room` how
 * much more than the thing is seen (1 is just the thing).
 */
export function straightOn(thing: THREE.Object3D, w: number, h: number, aspect: number, below = 0.16, room = 1.05): View {
  const high = Math.max((h * room) / (1 - below), (w * room) / aspect);
  const away = high / 2 / Math.tan((FOV * Math.PI) / 360);
  const up = new THREE.Vector3(0, 1, 0).applyQuaternion(thing.quaternion);
  const ahead = new THREE.Vector3(0, 0, 1).applyQuaternion(thing.quaternion);
  const to = thing.position.clone().addScaledVector(up, (-below / 2) * high);
  return { from: to.clone().addScaledVector(ahead, away), to, up };
}

/** The corners of a block of space, for `frame`. */
export const corners = (x1: number, x2: number, y1: number, y2: number, z1: number, z2: number): THREE.Vector3[] =>
  [x1, x2].flatMap((x) => [y1, y2].flatMap((y) => [z1, z2].map((z) => new THREE.Vector3(x, y, z))));

/** The view from the side of `way` that takes in all of `points`, with the part `below` of the picture left free under them. */
export function frame(points: readonly THREE.Vector3[], way: THREE.Vector3, aspect: number, below = 0.18): View {
  const back = way.clone().normalize();
  const right = new THREE.Vector3(0, 1, 0).cross(back).normalize();
  const up = back.clone().cross(right);
  const middle = new THREE.Box3().setFromPoints([...points]).getCenter(new THREE.Vector3());
  const tan = Math.tan((FOV * Math.PI) / 360);
  const high = 2 - 2 * below - 0.1;
  let to = middle;
  let away = 0.6;
  // Far enough for the narrowest window; it nearly always fits long before that.
  for (let i = 0; i < 160; i++, away *= 1.05) {
    // Aimed anew at each step: near things fill more of the picture than far ones.
    let fits = true;
    to = middle.clone();
    for (let k = 0; k < 4; k++) {
      let [left, over, low, top] = [Infinity, -Infinity, Infinity, -Infinity];
      for (const p of points) {
        const rel = p.clone().sub(to);
        const deep = Math.max(0.05, away - rel.dot(back)) * tan;
        const x = rel.dot(right) / (deep * aspect);
        const y = rel.dot(up) / deep;
        left = Math.min(left, x);
        over = Math.max(over, x);
        low = Math.min(low, y);
        top = Math.max(top, y);
      }
      fits = over - left <= 1.9 && top - low <= high;
      to.addScaledVector(right, ((left + over) / 2) * away * tan * aspect).addScaledVector(up, ((low + top) / 2 - below) * away * tan);
    }
    if (fits) break;
  }
  return { from: to.clone().addScaledVector(back, away), to };
}

/** The view of somebody whose eyes are at `eye`, straight towards `about`: tipped and widened until `points` are in the picture, as in `frame`. */
export function seated(eye: THREE.Vector3, points: readonly THREE.Vector3[], aspect: number, below = 0.18, about: readonly THREE.Vector3[] = points): View {
  const from = eye.clone();
  const to = new THREE.Box3().setFromPoints([...about]).getCenter(new THREE.Vector3());
  const high = 2 - 2 * below - 0.1;
  let tan = 1;
  for (let i = 0; i < 30; i++) {
    for (let k = 0; k < 8; k++) {
      const back = from.clone().sub(to).normalize();
      const right = new THREE.Vector3(0, 1, 0).cross(back).normalize();
      const up = back.clone().cross(right);
      const away = from.distanceTo(to);
      let [side, low, top] = [0, Infinity, -Infinity];
      for (const p of points) {
        const rel = p.clone().sub(from);
        const deep = Math.max(0.05, -rel.dot(back));
        side = Math.max(side, Math.abs(rel.dot(right)) / deep);
        low = Math.min(low, rel.dot(up) / deep);
        top = Math.max(top, rel.dot(up) / deep);
      }
      tan = Math.max((top - low) / high, side / (0.95 * aspect));
      to.addScaledVector(up, ((low + top) / 2 - below * tan) * away);
    }
    if (tan <= WIDEST) break;
    // Too much for one look: lean back, and up a little.
    from.add(from.clone().sub(to).normalize().multiplyScalar(0.07)).add(new THREE.Vector3(0, 0.02, 0));
  }
  return { from, to, fov: (Math.atan(Math.max(0.3, tan)) * 360) / Math.PI };
}
/** Half the widest angle of a seated look, as a slope: wider, and things at the edge are drawn out. */
const WIDEST = Math.tan((29 * Math.PI) / 180);
