// The tools the people are made with: rounded shapes run through a row of cross-sections, and shapes
// joined softly into one another. Everything hangs on bones, and all of one material is one mesh.
import * as THREE from 'three';

export type P = readonly [number, number, number];

export const clamp = (v: number, lo = 0, hi = 1): number => Math.max(lo, Math.min(hi, v));
export const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
export const ease = (from: number, to: number, v: number): number => {
  const t = clamp((v - from) / (to - from));
  return t * t * (3 - 2 * t);
};

/** The same numbers for the same seed. */
export function numbers(seed: number): () => number {
  let s = (seed ^ 0x9e3779b9) >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const spot = (x: number, y: number, z: number): number => {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(z, 2147483647 - 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
/** Smooth noise from 0 to 1. Written out, as it is asked for a million times to a person. */
export function noise(x: number, y: number, z = 0): number {
  const i = Math.floor(x);
  const j = Math.floor(y);
  const k = Math.floor(z);
  let u = x - i;
  let v = y - j;
  let w = z - k;
  u *= u * (3 - 2 * u);
  v *= v * (3 - 2 * v);
  const a = spot(i, j, k);
  const b = spot(i, j + 1, k);
  const low = a + (spot(i + 1, j, k) - a) * u;
  const near = low + (b + (spot(i + 1, j + 1, k) - b) * u - low) * v;
  if (!w) return near;
  w *= w * (3 - 2 * w);
  const c = spot(i, j, k + 1);
  const d = spot(i, j + 1, k + 1);
  const deep = c + (spot(i + 1, j, k + 1) - c) * u;
  return near + (deep + (d + (spot(i + 1, j + 1, k + 1) - d) * u - deep) * v - near) * w;
}

/** A cross-section: its middle, how far it goes to the sides, to the front and to the back, and how square it is. */
export interface Ring { at: P; side: number; front: number; back?: number; square?: number }

const spline = (a: number, b: number, c: number, d: number, t: number): number =>
  0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);

/** Between the rings the shape bends smoothly. */
function fill(rings: readonly Ring[], each: number): Required<Ring>[] {
  const whole = rings.map((r) => ({ square: 2, ...r, back: r.back ?? r.front }));
  const out: Required<Ring>[] = [];
  for (let i = 0; i < whole.length - 1; i++) {
    const four = [whole[Math.max(0, i - 1)]!, whole[i]!, whole[i + 1]!, whole[Math.min(whole.length - 1, i + 2)]!] as const;
    for (let k = 0; k < each; k++) {
      const of = (get: (r: Required<Ring>) => number): number => spline(get(four[0]), get(four[1]), get(four[2]), get(four[3]), k / each);
      out.push({
        at: [of((r) => r.at[0]), of((r) => r.at[1]), of((r) => r.at[2])],
        side: Math.max(1e-4, of((r) => r.side)), front: Math.max(1e-4, of((r) => r.front)), back: Math.max(1e-4, of((r) => r.back)), square: of((r) => r.square),
      });
    }
  }
  out.push(whole.at(-1)!);
  return out;
}

const bent = (v: number, square: number): number => Math.sign(v) * Math.abs(v) ** (2 / square);

function grid(across: number, rows: number, at: (u: number, v: number) => P, flip: boolean, wraps: boolean): THREE.BufferGeometry {
  const position: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  for (let j = 0; j <= rows; j++) for (let i = 0; i <= across; i++) {
    position.push(...at(i / across, j / rows));
    uv.push(i / across, j / rows);
  }
  for (let j = 0; j < rows; j++) for (let i = 0; i < across; i++) {
    const a = j * (across + 1) + i;
    const [b, c, d] = [a + 1, a + across + 1, a + across + 2];
    if (flip) index.push(a, c, b, b, c, d);
    else index.push(a, b, c, b, d, c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  if (wraps) {
    // No crease where the two ends meet.
    const n = g.getAttribute('normal');
    const sum = new THREE.Vector3();
    for (let j = 0; j <= rows; j++) {
      const a = j * (across + 1);
      const b = a + across;
      sum.set(n.getX(a) + n.getX(b), n.getY(a) + n.getY(b), n.getZ(a) + n.getZ(b)).normalize();
      n.setXYZ(a, sum.x, sum.y, sum.z);
      n.setXYZ(b, sum.x, sum.y, sum.z);
    }
  }
  return g;
}
export { grid };

export interface Loft { across?: number; each?: number; along?: 'y' | 'z'; bend?: (p: P, u: number, v: number) => P }
/**
 * A skin over the rings, from the first to the last: standing on end, or lying with its front up. In the
 * picture on it, u goes round with the front in the middle, and v from the first ring to the last.
 */
export function loft(rings: readonly Ring[], { across = 24, each = 4, along = 'y', bend }: Loft = {}): THREE.BufferGeometry {
  const rows = fill(rings, each);
  const k = along === 'y' ? 1 : 2;
  const forward = rows.at(-1)!.at[k] > rows[0]!.at[k];
  return grid(across, rows.length - 1, (u, v) => {
    const r = rows[Math.round(v * (rows.length - 1))]!;
    const turn = (u - 0.5) * Math.PI * 2;
    const x = r.at[0] + r.side * bent(Math.sin(turn), r.square);
    const c = Math.cos(turn);
    const out = (c > 0 ? r.front : r.back) * bent(c, r.square);
    const p: P = along === 'y' ? [x, r.at[1], r.at[2] + out] : [x, r.at[1] + out, r.at[2]];
    return bend ? bend(p, u, v) : p;
  }, forward !== (along === 'y'), true);
}

/** A round string through the points. */
export function tube(points: readonly P[], thick: (v: number) => number, across = 8, rows = 10): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)));
  const { normals, binormals } = curve.computeFrenetFrames(rows);
  const here = new THREE.Vector3();
  return grid(across, rows, (u, v) => {
    const i = Math.round(v * rows);
    curve.getPoint(v, here);
    const a = u * Math.PI * 2;
    const r = thick(v);
    here.addScaledVector(normals[i]!, Math.cos(a) * r).addScaledVector(binormals[i]!, Math.sin(a) * r);
    return [here.x, here.y, here.z];
  }, false, true);
}

// ---- soft shapes: how far a point is from the skin, less than 0 inside

export const ball = (x: number, y: number, z: number, cx: number, cy: number, cz: number, rx: number, ry = rx, rz = rx): number => {
  const a = (x - cx) / rx;
  const b = (y - cy) / ry;
  const c = (z - cz) / rz;
  const k = Math.sqrt(a * a + b * b + c * c);
  const l = Math.sqrt((a * a) / (rx * rx) + (b * b) / (ry * ry) + (c * c) / (rz * rz));
  return l < 1e-6 ? -Math.min(rx, ry, rz) : (k * (k - 1)) / l;
};
/** A stick from one point to another, as thick at each end as is said. */
export function stick(x: number, y: number, z: number, a: P, b: P, ra: number, rb = ra): number {
  const bx = b[0] - a[0];
  const by = b[1] - a[1];
  const bz = b[2] - a[2];
  const px = x - a[0];
  const py = y - a[1];
  const pz = z - a[2];
  const t = clamp((px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz));
  const dx = px - bx * t;
  const dy = py - by * t;
  const dz = pz - bz * t;
  return Math.sqrt(dx * dx + dy * dy + dz * dz) - (ra + (rb - ra) * t);
}
/** Both together, run into each other over `k`. */
export function join(a: number, b: number, k: number): number {
  const h = clamp(0.5 + (0.5 * (b - a)) / k);
  return mix(b, a, h) - k * h * (1 - h);
}
/** The first with the second taken out of it. */
export const carve = (a: number, b: number, k: number): number => -join(-a, b, k);

// ---- bones and meshes

/** Which bones a point follows: the first by `share`, the second by the rest. */
export type Hold = number | ((x: number, y: number, z: number) => readonly [number, number, number]);

interface Heap { position: number[]; normal: number[]; uv: number[]; bone: number[]; weight: number[]; index: number[] }

/** Collects shapes by material, and makes one mesh of each. */
export class Heaps<K extends string> {
  private readonly heaps = new Map<K, Heap>();

  add(key: K, g: THREE.BufferGeometry, hold: Hold): void {
    let heap = this.heaps.get(key);
    if (!heap) this.heaps.set(key, (heap = { position: [], normal: [], uv: [], bone: [], weight: [], index: [] }));
    const [p, n, uv] = [g.getAttribute('position'), g.getAttribute('normal'), g.getAttribute('uv')];
    const from = heap.position.length / 3;
    for (let i = 0; i < p.count; i++) {
      const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
      heap.position.push(x, y, z);
      heap.normal.push(n.getX(i), n.getY(i), n.getZ(i));
      heap.uv.push(uv.getX(i), uv.getY(i));
      const [a, b, share] = typeof hold === 'number' ? [hold, 0, 1] : hold(x, y, z);
      heap.bone.push(a, b, 0, 0);
      heap.weight.push(share, 1 - share, 0, 0);
    }
    if (g.index) for (let i = 0; i < g.index.count; i++) heap.index.push(from + g.index.getX(i));
    else for (let i = 0; i < p.count; i++) heap.index.push(from + i);
    g.dispose();
  }

  meshes(materials: Record<K, THREE.Material>, skeleton: THREE.Skeleton): THREE.SkinnedMesh[] {
    return [...this.heaps].map(([key, heap]) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(heap.position, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(heap.normal, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(heap.uv, 2));
      g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(heap.bone, 4));
      g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(heap.weight, 4));
      g.setIndex(heap.index);
      const mesh = new THREE.SkinnedMesh(g, materials[key]);
      // Round the whole person in any pose: worked out anew it would cost more than it saves.
      mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.95, 0), 1.3);
      mesh.bind(skeleton, new THREE.Matrix4());
      return mesh;
    });
  }
}
