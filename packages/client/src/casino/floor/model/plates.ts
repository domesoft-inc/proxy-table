// The tools the players are made with: blocks, cut plates, rods and hoops with hard edges, each fixed to
// one joint. Larger sides are panelled by themselves: seams, raised plates, bolts and louvres. All that is
// of one material is one mesh, whatever its colour: the colour is in the corners.
import * as THREE from 'three';
import type { P } from '../human/sculpt.js';

/** The joints. Those of the limbs come twice: on the player's right (-x), then on its left. */
export const JOINTS = { hips: 0, waist: 1, chest: 2, head: 3, shoulder: [4, 7], elbow: [5, 8], hand: [6, 9], hip: [10, 13], knee: [11, 14], foot: [12, 15] } as const;
export const JOINT_COUNT = 16;
type Middle = 'hips' | 'waist' | 'chest' | 'head';
type Limb = Exclude<keyof typeof JOINTS, Middle>;
/**
 * What a part is fixed to. A limb takes it on both sides, `[limb, 1]` on the left one alone; `both` puts
 * it on either side of a joint in the middle. Parts for two sides are laid out for the left (+x).
 */
export type Fixed = Middle | Limb | readonly [Limb, -1 | 1] | { both: Middle };

export type Stuff = 'plate' | 'steel' | 'glow';
export interface Paint { stuff: Stuff; colour: THREE.Color }
export const painting = (stuff: Stuff, colour: string): Paint => ({ stuff, colour: new THREE.Color(colour) });

interface Pile { position: number[]; normal: number[]; uv: number[]; color: number[]; joint: number[] }
/** Where the paint is rubbed off. */
const WORN = new THREE.Color('#c9ccd2');
const SOOT = new THREE.Color('#08080a');
/** How often the picture of wear repeats in a metre. */
const WEAR = 2.1;

export interface BlockShape {
  turn?: P;
  /** How wide and deep the top is beside the bottom. */
  top?: readonly [number, number];
  /** How far the top is moved to the side and to the front. */
  lean?: readonly [number, number];
  edge?: number;
  /** Without panels on its sides. */
  plain?: boolean;
}

/** What a triangle is: paint, a rubbed edge, the dark of a seam, or a panel a little lighter or darker. */
type Tone = { worn: number; dark: number; light: number };
const PAINT: Tone = { worn: 0, dark: 0, light: 1 };
const EDGE: Tone = { worn: 0.2, dark: 0, light: 1.05 };
const SEAM: Tone = { worn: 0, dark: 0.82, light: 1 };
const BOLT: Tone = { worn: 0.55, dark: 0, light: 0.9 };

/** Triangles without an order. `normals` only where it is to look round. */
interface Soup { at: number[]; tones: Tone[]; normals?: number[] }

const chance = (a: number, b: number, c: number): number => {
  const v = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453;
  return v - Math.floor(v);
};

/** Lays panels on a flat side with four corners, seen from outside against the clock. */
function panels(soup: Soup, corners: readonly THREE.Vector3[], deep = 0): void {
  const [a, b, c, d] = corners as [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3];
  const quad = (p: THREE.Vector3, q: THREE.Vector3, r: THREE.Vector3, s: THREE.Vector3, tone: Tone): void => {
    for (const v of [p, q, r, p, r, s]) soup.at.push(v.x, v.y, v.z);
    soup.tones.push(tone, tone);
  };
  const wide = (a.distanceTo(b) + d.distanceTo(c)) / 2;
  const high = (a.distanceTo(d) + b.distanceTo(c)) / 2;
  const least = Math.min(wide, high);
  if (least < 0.036) return quad(a, b, c, d, PAINT);
  const luck = chance(wide * 31, high * 57, (a.x + b.y * 2 + c.z * 3) * 13 + deep);
  const long = Math.max(wide, high);
  if (deep < 2 && long > 0.1 && (long / least > 1.45 || least > 0.13)) {
    const t = 0.36 + 0.28 * luck;
    if (wide > high) {
      const [low, top] = [a.clone().lerp(b, t), d.clone().lerp(c, t)];
      panels(soup, [a, low, top, d], deep + 1);
      panels(soup, [low, b, c, top], deep + 1);
    } else {
      const [left, right] = [a.clone().lerp(d, t), b.clone().lerp(c, t)];
      panels(soup, [a, b, right, left], deep + 1);
      panels(soup, [left, right, c, d], deep + 1);
    }
    return;
  }
  const out = b.clone().sub(a).cross(d.clone().sub(a)).normalize();
  const gap = Math.min(0.0045, least * 0.07);
  const inset = (by: number, up: number): THREE.Vector3[] => corners.map((p, i) => {
    const on = corners[(i + 1) % 4]!.clone().sub(p).normalize();
    const back = corners[(i + 3) % 4]!.clone().sub(p).normalize();
    return p.clone().addScaledVector(on, by).addScaledVector(back, by).addScaledVector(out, up);
  });
  const around = (from: THREE.Vector3[], to: THREE.Vector3[], tone: Tone): void => {
    for (let i = 0; i < 4; i++) quad(from[i]!, from[(i + 1) % 4]!, to[(i + 1) % 4]!, to[i]!, tone);
  };
  const rim = inset(gap, 0);
  const floor = inset(gap * 2.1, -0.003);
  around([a, b, c, d], rim, PAINT);
  around(rim, floor, SEAM);
  if (least > 0.05 && luck > 0.76) {
    // A louvre: slats over the dark, across the longer way.
    const [p, q, r, s] = (wide > high ? [floor[3]!, floor[0]!, floor[1]!, floor[2]!] : floor) as [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3];
    quad(p, q, r, s, SEAM);
    const slats = Math.max(3, Math.round(long / 0.016));
    for (let i = 0; i < slats; i++) {
      const at = (t: number, up: number): [THREE.Vector3, THREE.Vector3] => [p.clone().lerp(s, t).addScaledVector(out, up), q.clone().lerp(r, t).addScaledVector(out, up)];
      const [l0, r0] = at((i + 0.15) / slats, 0.0005);
      const [l1, r1] = at((i + 0.8) / slats, 0.0075);
      const [l2, r2] = at((i + 0.85) / slats, 0.0005);
      quad(l0, r0, r1, l1, PAINT);
      quad(l1, r1, r2, l2, EDGE);
    }
    return;
  }
  const top = inset(gap * 2.9, 0.0035);
  around(floor, top, EDGE);
  quad(top[0]!, top[1]!, top[2]!, top[3]!, { worn: 0, dark: 0, light: 0.82 + 0.34 * chance(luck, wide, high) });
  if (least < 0.06) return;
  for (const p of inset(gap * 2.9 + 0.009, 0.0035)) {
    const on = b.clone().sub(a).normalize().multiplyScalar(0.0042);
    const up = out.clone().cross(on);
    const ring = (lift: number, size: number): THREE.Vector3[] => Array.from({ length: 6 }, (_, i) => p.clone().addScaledVector(on, Math.cos((i * Math.PI) / 3) * size).addScaledVector(up, Math.sin((i * Math.PI) / 3) * size).addScaledVector(out, lift));
    const [low, high] = [ring(0, 1), ring(0.003, 0.8)];
    for (let i = 0; i < 6; i++) quad(low[i]!, low[(i + 1) % 6]!, high[(i + 1) % 6]!, high[i]!, BOLT);
    quad(high[0]!, high[1]!, high[2]!, high[3]!, BOLT);
    quad(high[0]!, high[3]!, high[4]!, high[5]!, BOLT);
  }
}

/** A block with its edges cut off. */
function block([w, h, d]: P, { top = [1, 1], lean = [0, 0], edge = Math.min(0.009, Math.min(w, h, d) * 0.14), plain = false }: BlockShape): Soup {
  const half = [w / 2, h / 2, d / 2];
  const corner = (signs: readonly number[], out: number): THREE.Vector3 => {
    const p = half.map((size, axis) => signs[axis]! * (axis === out ? size : size - edge));
    const up = (p[1]! + half[1]!) / h;
    return new THREE.Vector3(p[0]! * (1 + (top[0] - 1) * up) + lean[0] * up, p[1]!, p[2]! * (1 + (top[1] - 1) * up) + lean[1] * up);
  };
  const soup: Soup = { at: [], tones: [] };
  /** Turned so that it is seen from outside: the middle of the block is at 0. */
  const outward = (points: THREE.Vector3[]): THREE.Vector3[] => {
    const [a, b, c] = points as [THREE.Vector3, THREE.Vector3, THREE.Vector3];
    return b.clone().sub(a).cross(c.clone().sub(a)).dot(a) > 0 ? points : points.reverse();
  };
  const face = (points: THREE.Vector3[], tone: Tone): void => {
    const row = outward(points);
    for (let i = 1; i < row.length - 1; i++) {
      for (const v of [row[0]!, row[i]!, row[i + 1]!]) soup.at.push(v.x, v.y, v.z);
      soup.tones.push(tone);
    }
  };
  const signs = (axis: number, s: number, other: number, a: number, b: number): number[] => {
    const out = [0, 0, 0];
    out[axis] = s;
    out[other] = a;
    out[3 - axis - other] = b;
    return out;
  };
  for (let axis = 0; axis < 3; axis++) for (const s of [-1, 1]) {
    const next = (axis + 1) % 3;
    const side = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => corner(signs(axis, s, next, a!, b!), axis));
    if (plain) face(side, PAINT);
    else panels(soup, outward(side));
  }
  for (let axis = 0; axis < 3; axis++) for (const a of [-1, 1]) for (const b of [-1, 1]) {
    const [u, v] = [(axis + 1) % 3, (axis + 2) % 3];
    const to = (end: number): number[] => signs(axis, end, u, a, b);
    face([corner(to(-1), u), corner(to(-1), v), corner(to(1), v), corner(to(1), u)], EDGE);
  }
  for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) face([0, 1, 2].map((out) => corner([x, y, z], out)), EDGE);
  return soup;
}

export type Outline = readonly (readonly [number, number])[];
const area = (o: Outline): number => o.reduce((sum, [x, y], i) => sum + x * o[(i + 1) % o.length]![1] - o[(i + 1) % o.length]![0] * y, 0) / 2;
/** The outline `by` further in, or nothing when it is too narrow for that. */
function within(outline: Outline, by: number): Outline | null {
  const sign = Math.sign(area(outline));
  const count = outline.length;
  const out = outline.map(([x, y], i): [number, number] => {
    const [px, py] = outline[(i + count - 1) % count]!;
    const [nx, ny] = outline[(i + 1) % count]!;
    const [al, bl] = [Math.hypot(x - px, y - py) || 1, Math.hypot(nx - x, ny - y) || 1];
    const a = [(-(y - py) / al) * sign, ((x - px) / al) * sign] as const;
    const b = [(-(ny - y) / bl) * sign, ((nx - x) / bl) * sign] as const;
    const k = by / Math.max(0.45, 1 + a[0] * b[0] + a[1] * b[1]);
    return [x + (a[0] + b[0]) * k, y + (a[1] + b[1]) * k];
  });
  // Every edge still runs the way it did.
  const sound = out.every(([x, y], i) => {
    const [j, [nx, ny]] = [(i + 1) % count, out[(i + 1) % count]!];
    return (nx - x) * (outline[j]![0] - outline[i]![0]) + (ny - y) * (outline[j]![1] - outline[i]![1]) > 0;
  });
  return sound && area(out) / area(outline) > 0.3 ? out : null;
}

function soupOf(shape: THREE.BufferGeometry, smooth: boolean, tone: (facing: THREE.Vector3) => Tone = () => PAINT): Soup {
  const flat = shape.index ? shape.toNonIndexed() : shape;
  const at = Array.from(flat.getAttribute('position').array);
  const soup: Soup = { at, tones: [] };
  if (smooth) soup.normals = Array.from(flat.getAttribute('normal').array);
  const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  for (let i = 0; i < at.length; i += 9) {
    a.fromArray(at, i);
    soup.tones.push(tone(b.fromArray(at, i + 3).sub(a).cross(c.fromArray(at, i + 6).sub(a)).normalize()));
  }
  if (flat !== shape) flat.dispose();
  shape.dispose();
  return soup;
}

/** The numbers as whole ones, `most` for 1. Written out: `from` with a function takes ten times as long. */
function small<T extends Int16Array | Uint16Array>(to: T, from: readonly number[], most: number): T {
  for (let i = 0; i < from.length; i++) to[i] = Math.round(from[i]! * most);
  return to;
}

export class Plates {
  private readonly piles = new Map<Stuff, Pile>();
  private frame = new THREE.Matrix4();

  /** What `lay` adds is laid out from `at`, turned by `turn`. */
  from(at: P, turn: P, lay: () => void): void {
    const was = this.frame;
    this.frame = was.clone().multiply(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...turn)).setPosition(...at));
    lay();
    this.frame = was;
  }

  private put(fixed: Fixed, paint: Paint, { at: points, tones, normals }: Soup, at: P, turn: P = [0, 0, 0]): void {
    const placed = this.frame.clone().multiply(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...turn)).setPosition(...at));
    const sides: [number, number][] = typeof fixed === 'string'
      ? typeof JOINTS[fixed] === 'number' ? [[JOINTS[fixed] as number, 1]] : [-1, 1].map((s, i) => [(JOINTS[fixed] as readonly number[])[i]!, s])
      : 'both' in fixed ? [-1, 1].map((s) => [JOINTS[fixed.both], s]) : [[JOINTS[fixed[0]][fixed[1] < 0 ? 0 : 1], fixed[1]]];
    let pile = this.piles.get(paint.stuff);
    if (!pile) this.piles.set(paint.stuff, (pile = { position: [], normal: [], uv: [], color: [], joint: [] }));
    const v = new THREE.Vector3();
    const whole: number[] = [];
    const m = placed.elements;
    let [low, high] = [Infinity, -Infinity];
    for (let i = 0; i < points.length; i += 3) {
      const [x, y, z] = [points[i]!, points[i + 1]!, points[i + 2]!];
      const up = m[1]! * x + m[5]! * y + m[9]! * z + m[13]!;
      whole.push(m[0]! * x + m[4]! * y + m[8]! * z + m[12]!, up, m[2]! * x + m[6]! * y + m[10]! * z + m[14]!);
      low = Math.min(low, up);
      high = Math.max(high, up);
    }
    const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    const facing = new THREE.Vector3();
    const colour = new THREE.Color();
    const shaded = paint.stuff !== 'glow';
    for (let i = 0; i < tones.length; i++) {
      const tone = tones[i]!;
      a.fromArray(whole, i * 9);
      facing.subVectors(b.fromArray(whole, i * 9 + 3), a).cross(c.fromArray(whole, i * 9 + 6).sub(a)).normalize();
      colour.copy(paint.colour);
      if (shaded) colour.multiplyScalar(tone.light).lerp(WORN, tone.worn).lerp(SOOT, tone.dark);
      const [ax, ay, az] = [Math.abs(facing.x), Math.abs(facing.y), Math.abs(facing.z)];
      for (const [joint, s] of sides) for (let k = 0; k < 3; k++) {
        // Mirrored, a triangle runs the other way round.
        const from = i * 9 + (s < 0 ? (3 - k) % 3 : k) * 3;
        const [x, y, z] = [whole[from]!, whole[from + 1]!, whole[from + 2]!];
        pile.position.push(x * s, y, z);
        if (normals) v.fromArray(normals, from).transformDirection(placed);
        else v.copy(facing);
        pile.normal.push(v.x * s, v.y, v.z);
        const [u, w] = ax > ay && ax > az ? [z, y] : ay > az ? [x, z] : [x, y];
        pile.uv.push(u * WEAR + joint * 0.37, w * WEAR);
        // Oil and dust gather low on each part.
        const clean = shaded ? 0.66 + 0.4 * ((y - low) / Math.max(1e-6, high - low)) : 1;
        pile.color.push(Math.min(1, colour.r * clean), Math.min(1, colour.g * clean), Math.min(1, colour.b * clean));
        pile.joint.push(joint, 0, 0, 0);
      }
    }
  }

  block(fixed: Fixed, paint: Paint, size: P, at: P, shape: BlockShape = {}): void {
    this.put(fixed, paint, block(size, paint.stuff === 'glow' ? { ...shape, plain: true } : shape), at, shape.turn);
  }

  /** A plate cut to an outline, which runs against the clock and is seen from the front. */
  slab(fixed: Fixed, paint: Paint, outline: Outline, thick: number, at: P, turn: P = [0, 0, 0]): void {
    const cut = (shape: Outline, deep: number, edge: number): THREE.BufferGeometry => {
      const g = new THREE.ExtrudeGeometry(new THREE.Shape(shape.map((p) => new THREE.Vector2(...p))), { depth: deep - 2 * edge, bevelThickness: edge, bevelSize: edge, bevelOffset: -edge, bevelSegments: 1 });
      return g.translate(0, 0, edge - deep / 2);
    };
    const edges = ({ z }: THREE.Vector3): Tone => (Math.abs(z) > 0.2 && Math.abs(z) < 0.95 ? EDGE : PAINT);
    this.put(fixed, paint, soupOf(cut(outline, thick, Math.min(0.007, thick * 0.3)), false, edges), at, turn);
    if (paint.stuff === 'glow') return;
    // A seam follows the outline, and a plate lies inside it, on the front and on the back.
    const [seam, foot, top] = [within(outline, 0.0085), within(outline, 0.011), within(outline, 0.0145)];
    if (!seam || !foot || !top) return;
    const raised: Soup = { at: [], tones: [] };
    const corners = (o: Outline): THREE.Vector2[] => o.map((p) => new THREE.Vector2(...p));
    for (const side of [1, -1]) {
      const lay = (points: readonly P[], tone: Tone): void => {
        for (const [x, y, z] of side > 0 === area(outline) > 0 ? points : [...points].reverse()) raised.at.push(x, y, z * side);
        raised.tones.push(tone);
      };
      const lid = (o: Outline, z: number, tone: Tone): void => {
        for (const three of THREE.ShapeUtils.triangulateShape(corners(o), [])) lay(three.map((i): P => [o[i]![0], o[i]![1], z]), tone);
      };
      lid(seam, thick / 2 + 0.0006, SEAM);
      foot.forEach(([x, y], i) => {
        const j = (i + 1) % foot.length;
        const [low, high] = [thick / 2, thick / 2 + 0.0045];
        lay([[x, y, low], [foot[j]![0], foot[j]![1], low], [top[j]![0], top[j]![1], high]], EDGE);
        lay([[x, y, low], [top[j]![0], top[j]![1], high], [top[i]![0], top[i]![1], high]], EDGE);
      });
      lid(top, thick / 2 + 0.0045, { ...PAINT, light: 1.1 });
    }
    this.put(fixed, paint, raised, at, turn);
  }

  /** On end, until it is turned. */
  rod(fixed: Fixed, paint: Paint, top: number, bottom: number, long: number, at: P, turn?: P, sides = 14): void {
    this.put(fixed, paint, soupOf(new THREE.CylinderGeometry(top, bottom, long, sides), sides > 8), at, turn);
  }

  /** Lies open to the front, until it is turned. */
  hoop(fixed: Fixed, paint: Paint, wide: number, thick: number, at: P, turn?: P, sides = 18): void {
    this.put(fixed, paint, soupOf(new THREE.TorusGeometry(wide, thick, 6, sides), true), at, turn);
  }

  /** The top half of a ball, or as much of it as `to` says: 1 is all. */
  dome(fixed: Fixed, paint: Paint, size: P, at: P, turn?: P, to = 0.5): void {
    this.put(fixed, paint, soupOf(new THREE.SphereGeometry(1, 20, 10, 0, Math.PI * 2, 0, to * Math.PI).scale(...size), true), at, turn);
  }

  /** A cable through the points. */
  hose(fixed: Fixed, paint: Paint, points: readonly P[], thick: number): void {
    const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)));
    this.put(fixed, paint, soupOf(new THREE.TubeGeometry(curve, points.length * 4, thick, 6), true), [0, 0, 0]);
  }

  meshes(materials: Record<Stuff, THREE.Material>, skeleton: THREE.Skeleton): THREE.SkinnedMesh[] {
    return [...this.piles].map(([stuff, pile]) => {
      const g = new THREE.BufferGeometry();
      // There are many corners: all but the places are kept small.
      const count = pile.position.length / 3;
      const weight = new Uint8Array(count * 4);
      for (let i = 0; i < count; i++) weight[i * 4] = 255;
      g.setAttribute('position', new THREE.Float32BufferAttribute(pile.position, 3));
      g.setAttribute('normal', new THREE.BufferAttribute(small(new Int16Array(count * 3), pile.normal, 32767), 3, true));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(pile.uv, 2));
      g.setAttribute('color', new THREE.BufferAttribute(small(new Uint16Array(count * 3), pile.color, 65535), 3, true));
      g.setAttribute('skinIndex', new THREE.BufferAttribute(new Uint8Array(pile.joint), 4));
      g.setAttribute('skinWeight', new THREE.BufferAttribute(weight, 4, true));
      const mesh = new THREE.SkinnedMesh(g, materials[stuff]);
      // Round the whole player in any pose, as with the people.
      mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.95, 0), 1.3);
      mesh.bind(skeleton, new THREE.Matrix4());
      return mesh;
    });
  }
}
