// What lies on a table: each thing has a name of its own, and glides from where it was to where the
// game says it is now.
import * as THREE from 'three';
import { motionLevel } from '../../ui/motion.js';
import { live } from '../floor/play.js';
import { pictureOf } from '../floor/still.js';

export type V3 = readonly [x: number, y: number, z: number];
export interface Thing {
  id: string;
  /** What it looks like, for the game's `make`. One that begins with `~` is made anew each time. */
  shape: string;
  at: V3;
  /** Turned about the upright first, then tipped, then rolled. */
  turn?: V3;
  size?: number | V3;
  /** Where it comes from when it is new. */
  from?: V3;
  /** How high it is lifted on its way. */
  hop?: number;
  /** Seconds it waits before it sets off, and takes. */
  wait?: number;
  slow?: number;
  /** Whole turns it makes about itself on its way, slower and slower. */
  whirl?: number;
  /** The places it goes through on its way. */
  by?: readonly V3[];
  /** It goes round the middle of the table, not straight: how far round it is, whole turns counted. */
  wind?: number;
  /** Follows at once, for what moves all the time. */
  quick?: boolean;
  press?: (() => void) | undefined;
}
interface Piece {
  thing: Thing;
  object: THREE.Object3D;
  /** The way still to go. */
  path: THREE.Vector3[];
  gone: number;
  long: number;
  from: THREE.Quaternion;
  to: THREE.Quaternion;
  lift: number;
  leaving: boolean;
  /** Where round the middle it set off, and is now. */
  wound: number;
  winds: number;
}
const euler = new THREE.Euler();
const turned = ([x, y, z]: V3): THREE.Quaternion => new THREE.Quaternion().setFromEuler(euler.set(x, y, z, 'YXZ'));
const vec = (v: V3): THREE.Vector3 => new THREE.Vector3(...v);
const same = (a: V3, b: V3): boolean => a.every((v, i) => Math.abs(v - b[i]!) < 1e-5);
const NONE: V3 = [0, 0, 0];
const UP = new THREE.Vector3(0, 1, 0);
const about = (yaw: number): THREE.Quaternion => new THREE.Quaternion().setFromAxisAngle(UP, yaw);

export class Pieces {
  private readonly pieces = new Map<string, Piece>();
  private readonly shapes = new Map<string, THREE.Object3D>();
  private over: string | null = null;
  /** What is drawn instead while nothing changes. */
  private picture: ReturnType<typeof pictureOf> = null;

  constructor(private readonly root: THREE.Object3D, private readonly make: (shape: string) => THREE.Object3D) {}

  private build(shape: string): THREE.Object3D {
    // Words change all the time: they are painted for the occasion.
    if (shape.startsWith('tag:') || shape.startsWith('~')) return live(this.make(shape));
    let proto = this.shapes.get(shape);
    if (!proto) this.shapes.set(shape, (proto = live(this.make(shape))));
    return proto.clone();
  }
  private drop(object: THREE.Object3D, shape: string): void {
    object.removeFromParent();
    // What was painted for this one thing goes with it; the rest is shared.
    if (shape.startsWith('tag:') || shape.startsWith('~')) object.traverse((o) => {
      if (!(o instanceof THREE.Sprite || o.userData.own)) return;
      // Every sprite shares one shape; a sheet of paper has its own.
      if (o instanceof THREE.Mesh) o.geometry.dispose();
      const material = (o as THREE.Sprite).material;
      material.map?.dispose();
      material.dispose();
    });
  }

  /**
   * Draws all of it as the few shapes it comes to, until something is shown, moved or pressed again: for a
   * table nobody plays at. Every man on its board by itself is what the hall would spend most of its time on.
   */
  rest(): void {
    const { root } = this;
    if (this.picture || !root.parent || [...this.pieces.values()].some((p) => p.path.length || p.leaving || p.lift)) return;
    this.picture = pictureOf(root);
    if (!this.picture) return;
    root.parent.add(live(this.picture.group));
    root.removeFromParent();
  }
  wake(): void {
    const { picture } = this;
    if (!picture) return;
    picture.group.parent?.add(this.root);
    picture.group.removeFromParent();
    picture.done();
    this.picture = null;
  }

  show(things: readonly Thing[]): void {
    this.wake();
    const still = motionLevel() !== 'full';
    const named = new Set(things.map((t) => t.id));
    for (const [id, piece] of this.pieces) if (!named.has(id)) {
      if (still || piece.thing.quick || piece.thing.shape.startsWith('tag:')) {
        this.drop(piece.object, piece.thing.shape);
        this.pieces.delete(id);
      } else piece.leaving = true;
    }
    for (const thing of things) {
      const was = this.pieces.get(thing.id);
      const to = turned(thing.turn ?? NONE);
      if (!was) {
        const object = this.build(thing.shape);
        object.userData.piece = thing.id;
        this.root.add(object);
        const piece: Piece = { thing, object, path: [], gone: 1, long: 1, from: to, to, lift: 0, leaving: false, wound: thing.wind ?? 0, winds: thing.wind ?? 0 };
        this.pieces.set(thing.id, piece);
        object.position.set(...(thing.from && !still ? thing.from : thing.at));
        object.quaternion.copy(to);
        if (thing.from && !still) this.send(piece, thing);
      } else {
        if (was.thing.shape !== thing.shape) {
          const object = this.build(thing.shape);
          object.userData.piece = thing.id;
          object.position.copy(was.object.position);
          object.quaternion.copy(was.object.quaternion);
          this.drop(was.object, was.thing.shape);
          this.root.add(object);
          was.object = object;
        }
        const moved = was.leaving || !same(was.thing.at, thing.at) || !same(was.thing.turn ?? NONE, thing.turn ?? NONE);
        was.leaving = false;
        was.from = was.object.quaternion.clone();
        was.to = to;
        was.thing = thing;
        if (moved && (still || thing.quick)) {
          if (still) was.object.position.set(...thing.at);
          was.object.quaternion.copy(to);
          was.winds = thing.wind ?? 0;
          was.path = [];
        } else if (moved) this.send(was, thing);
      }
      const { object } = this.pieces.get(thing.id)!;
      const size = thing.size ?? 1;
      if (typeof size === 'number') object.scale.setScalar(size);
      else object.scale.set(...size);
    }
  }
  private send(piece: Piece, thing: Thing): void {
    piece.path = [piece.object.position.clone(), ...(thing.by ?? []).map(vec), vec(thing.at)];
    const far = piece.path.reduce((sum, p, i) => sum + (i ? p.distanceTo(piece.path[i - 1]!) : 0), 0);
    piece.long = thing.slow ?? Math.min(0.9, 0.2 + far * 0.45) * Math.max(1, (piece.path.length - 1) * 0.5);
    piece.gone = -(thing.wait ?? 0);
    piece.wound = piece.winds;
  }

  move(dt: number): void {
    const off = motionLevel() === 'off';
    for (const [id, p] of this.pieces) {
      if (p.leaving) {
        p.object.scale.multiplyScalar(Math.exp(-dt * 14));
        if (p.object.scale.x < 0.06) {
          this.drop(p.object, p.thing.shape);
          this.pieces.delete(id);
        }
        continue;
      }
      if (p.thing.quick) {
        p.object.position.lerp(vec(p.thing.at), 1 - Math.exp(-dt * 16));
        continue;
      }
      if (p.path.length) {
        p.gone += dt;
        const t = Math.min(1, Math.max(0, p.gone / p.long));
        const legs = p.path.length - 1;
        const whole = t * legs;
        const leg = Math.min(legs - 1, Math.floor(whole));
        const part = whole - leg;
        const soft = part * part * (3 - 2 * part);
        p.object.position.lerpVectors(p.path[leg]!, p.path[leg + 1]!, soft);
        p.object.position.y += Math.sin(soft * Math.PI) * (p.thing.hop ?? Math.min(0.2, p.path[leg]!.distanceTo(p.path[leg + 1]!) * 0.25));
        p.object.quaternion.slerpQuaternions(p.from, p.to, t * t * (3 - 2 * t));
        if (p.thing.wind !== undefined) {
          // Straight on, seen from something that turns with it.
          const end = p.thing.wind;
          const now = (p.winds = p.wound + (end - p.wound) * soft);
          p.object.position.copy(p.path[0]!.clone().applyAxisAngle(UP, -p.wound).lerp(p.path.at(-1)!.clone().applyAxisAngle(UP, -end), soft)).applyAxisAngle(UP, now);
          const [q0, q1] = [about(-p.wound).multiply(p.from), about(-end).multiply(p.to)];
          p.object.quaternion.copy(about(now).multiply(q0.slerp(q1, soft)));
        }
        if (p.thing.whirl) p.object.quaternion.multiply(turned([0, -p.thing.whirl * Math.PI * 2 * (1 - t) ** 2.4, 0]));
        if (t === 1) p.path = [];
      }
      // What the pointer is on rises a little.
      const lift = !off && this.over === id && p.thing.press ? 0.025 : 0;
      if (p.lift !== lift && !p.path.length) {
        p.lift += (lift - p.lift) * Math.min(1, dt * 18);
        if (Math.abs(p.lift - lift) < 0.0005) p.lift = lift;
        p.object.position.set(p.thing.at[0], p.thing.at[1] + p.lift, p.thing.at[2]);
      }
    }
  }

  /** Whether something is still on its way. */
  get busy(): boolean {
    return [...this.pieces.values()].some((p) => p.path.length > 0);
  }
  /** Everything that can be pressed. */
  targets(): THREE.Object3D[] {
    return [...this.pieces.values()].flatMap((p) => (p.thing.press && !p.leaving ? [p.object] : []));
  }
  /** The thing that a part of the picture belongs to. */
  of(object: THREE.Object3D | null): Thing | null {
    for (let o = object; o; o = o.parent) if (typeof o.userData.piece === 'string') return this.pieces.get(o.userData.piece)?.thing ?? null;
    return null;
  }
  point(id: string | null): void {
    this.over = id;
  }
}
