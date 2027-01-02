// A head: a skull, a jaw, a nose and lips run into one another, looked at from its middle to find the
// skin in every direction; painted by where on the face each dot is; and hair standing out from it.
// Worked out in centimetres, with the eyes at height 0 and the face towards +z.
import * as THREE from 'three';
import { ball, carve, clamp, ease, grid, join, mix, noise, stick, tube, type Heaps, type P } from './sculpt.js';
import type { Look } from './look.js';

export type Part = 'face' | 'skin' | 'hair' | 'eyes' | 'lash' | 'top' | 'trousers' | 'shoes' | 'sole' | 'trim' | 'metal';
/** Where the head's middle is, in metres. */
export const HEAD: P = [0, 1.648, 0.02];
/** A centimetre of what follows, in metres: heads came out a little small. */
export const CM = 0.0105;
const FROM: P = [0, -1, 0.6];
export const EYE = { x: 3.15, y: 0, z: 7.0, r: 1.24 };

const place = (p: P): P => [HEAD[0] + p[0] * CM, HEAD[1] + p[1] * CM, HEAD[2] + p[2] * CM];

function skull(look: Look): (x: number, y: number, z: number) => number {
  const { jaw, nose, bridge, brow, lips, cheeks, long } = look.face;
  const { fem, heavy } = look;
  const chin = -9.7 - long * 0.7 + fem * 0.5;
  const wide = 5.65 + jaw * 0.55 + heavy * 0.35 - fem * 0.35;
  const tip = 11.05 + nose * 0.45;
  const full = 0.44 + lips * 0.1;
  const a1: P = [wide - 0.5, -5.6, 0.2];
  const b1: P = [1.2, chin + 0.7, 6.3];
  const a2: P = [0.7, 1.75, 8.05 + brow * 0.25];
  const b2: P = [4.9, 1.9, 5.7 + brow * 0.2];
  const a3: P = [0, 1.3, 7.75 + bridge * 0.3];
  const b3: P = [0, -2.9, 10.2 + nose * 0.3];
  const a4: P = [0, -4.75, 9.6];
  const b4: P = [0, -5.5, 9.75];
  const a5: P = [0.45, -5.98, 8.72];
  const b5: P = [2.15, -6.3, 7.7];
  const a6: P = [0, -7.0, 8.52];
  const b6: P = [1.8, -6.72, 7.75];
  const a7: P = [0, -6.47, 9.32];
  const b7: P = [2.5, -6.5, 8.05];
  return (sx, y, z) => {
    const x = Math.abs(sx);
    let d = ball(x, y, z, 0, 3.0, -1.5, 7.6, 8.3, 9.4);
    d = join(d, ball(x, y, z, 0, -2.4, 2.3, 6.6, 8.3, 6.6), 2.5);
    // The jaw, from under the ear to the chin.
    d = join(d, ball(x, y, z, 0, -6.2, 2.6, wide, 4.2, 5.7), 2);
    d = join(d, stick(x, y, z, a1, b1, 1.3, 1.45), 2);
    d = join(d, ball(x, y, z, 0, chin, 6.6, 1.75 - fem * 0.25, 1.45, 1.6), 1.7);
    if (heavy > 0) d = join(d, ball(x, y, z, 3.3, -5.4, 4.6, 2.6, 2.6, 2.6 + heavy * 0.6), 2);
    d = join(d, ball(x, y, z, 4.55, -2.5, 5.0, 1.9, 1.3, 1.75 + cheeks * 0.35), 2);
    // The forehead over the eyes, and the hollows they lie in.
    d = join(d, stick(x, y, z, a2, b2, 0.95 + brow * 0.16, 0.8), 1.3);
    d = carve(d, ball(x, y, z, 3.1, -0.15, 9.5, 2.35, 1.6, 2.1), 1.1);
    // The nose: its back, its tip, its wings and the holes.
    d = join(d, stick(x, y, z, a3, b3, 0.72, 0.8), 0.9);
    d = join(d, ball(x, y, z, 0, -3.35, tip - 1.1, 1.05 + nose * 0.12, 0.92, 1.1), 0.7);
    d = join(d, ball(x, y, z, 1.18 + nose * 0.15, -3.75, 9.05, 0.72, 0.72, 0.95), 0.55);
    d = carve(d, ball(x, y, z, 0.62, -4.5, 9.65, 0.26, 0.3, 0.42), 0.2);
    // The mouth.
    d = join(d, ball(x, y, z, 0, -6.1, 6.5, 3.1, 2.3, 2.45), 1.5);
    d = carve(d, stick(x, y, z, a4, b4, 0.22, 0.26), 0.45);
    d = join(d, stick(x, y, z, a5, b5, full, 0.22), 0.38);
    d = join(d, stick(x, y, z, a6, b6, full + 0.12, 0.26), 0.42);
    d = carve(d, stick(x, y, z, a7, b7, 0.12, 0.12), 0.22);
    d = carve(d, ball(x, y, z, 0, -8.2, 9.15, 1.5, 0.5, 0.6), 0.8);
    return d;
  };
}

/** From a place on the picture to a direction: the face gets more than its share. */
const lon = (u: number): number => {
  const s = u * 2 - 1;
  return Math.PI * (0.42 * s + 0.58 * s * s * s);
};
const lat = (v: number): number => {
  const t = v * 2 - 1;
  return (Math.PI / 2) * (0.62 * t + 0.38 * t * t * t);
};

const ACROSS = 112;
const ROWS = 100;
/** How far the skin is from the middle, for every place on the picture. */
class Skin {
  private readonly far = new Float32Array((ACROSS + 1) * (ROWS + 1));

  constructor(look: Look) {
    const d = skull(look);
    for (let j = 0; j <= ROWS; j++) for (let i = 0; i <= ACROSS / 2; i++) {
      const [x, y, z] = Skin.way(i / ACROSS, j / ROWS);
      let r = 16;
      for (let k = 0; k < 26; k++) {
        const step = d(FROM[0] + x * r, FROM[1] + y * r, FROM[2] + z * r);
        r -= step * 0.85;
        if (Math.abs(step) < 0.004) break;
      }
      // Both sides are alike.
      this.far[j * (ACROSS + 1) + i] = this.far[j * (ACROSS + 1) + ACROSS - i] = r;
    }
  }

  static way(u: number, v: number): P {
    const [a, b] = [lon(u), lat(v)];
    return [Math.sin(a) * Math.cos(b), Math.sin(b), Math.cos(a) * Math.cos(b)];
  }

  /** The place on the skin, or `out` centimetres off it. */
  at(u: number, v: number, out = 0): P {
    const [fx, fy] = [clamp(u) * ACROSS, clamp(v) * ROWS];
    const [i, j] = [Math.min(ACROSS - 1, Math.floor(fx)), Math.min(ROWS - 1, Math.floor(fy))];
    const k = j * (ACROSS + 1) + i;
    const f = this.far;
    const r = mix(mix(f[k]!, f[k + 1]!, fx - i), mix(f[k + ACROSS + 1]!, f[k + ACROSS + 2]!, fx - i), fy - j) + out;
    const [x, y, z] = Skin.way(u, v);
    return [FROM[0] + x * r, FROM[1] + y * r, FROM[2] + z * r];
  }
}

const rgb = (hex: string): [number, number, number] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];

/** Where hair grows on the skin: over 0 inside the hairline. */
function scalp(look: Look, [sx, y, z]: P): number {
  const x = Math.abs(sx);
  // Over the forehead, back at the temples, down before the ear and round behind it to the nape.
  const front = 6.7 - (look.fem ? 0.3 : 0) + 0.8 * ease(2.0, 4.4, x) - ease(4.3, 7.2, x) * 7.6;
  const nape = -5.6;
  // Clear of the ear.
  const line = z > 0.6 ? front : mix(Math.max(0.9, front), nape, ease(-3.6, -5.2, z));
  return (y - line) / 1.6 + (noise(sx * 3.1, y * 2.2, z * 3.1) - 0.5) * 0.55;
}
function whiskers([sx, y, z]: P): number {
  const x = Math.abs(sx);
  // The cheeks above, and the lips, are bare.
  const cheek = -4.3 - ease(5.2, 2.2, x) * 1.3 + ease(5.2, 6.4, x) * 3.6;
  const lip = Math.min(1, Math.hypot(x / 2.5, (y + 6.55) / 1.0) - 1) * 2;
  const over = y > -5.55 && x < 3 ? 1 - Math.abs(y + 5.1) * 1.9 : -9;
  return Math.min(lip, Math.max(over, (cheek - y) * 0.9), (z + 1) * 0.9) + (noise(sx * 4, y * 4, z * 4) - 0.5) * 0.5;
}

/** Rows of the picture painted at a time: all at once would hold up the game when someone comes in. */
const ROWS_AT_ONCE = 26;
function paintFace(look: Look, skin: Skin): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d')!;
  g.fillStyle = look.skin;
  g.fillRect(0, 0, size, size);
  const image = g.createImageData(size, ROWS_AT_ONCE);
  const base = rgb(look.skin);
  const lips = rgb(look.lips);
  const hair = rgb(look.hairColour);
  const pale = (base[0] + base[1] + base[2]) / 765;
  const covered = look.hair !== 'bald';
  const rows = (first: number): void => {
    for (let j = first; j < Math.min(size, first + ROWS_AT_ONCE); j++) for (let i = 0; i < size; i++) {
      const [u, v] = [(i + 0.5) / size, 1 - (j + 0.5) / size];
      const p = skin.at(u, v);
      const [sx, y, z] = p;
      const x = Math.abs(sx);
      const front = z > 3;
      // The back of the head is under the hair, and need not be so fine.
      if (z < -2 && i % 2) {
        const k = ((j - first) * size + i) * 4;
        image.data.copyWithin(k, k - 4, k);
        continue;
      }
      let [r, gg, b] = base;
      const tint = (to: readonly [number, number, number], by: number): void => {
        r = mix(r, to[0], by);
        gg = mix(gg, to[1], by);
        b = mix(b, to[2], by);
      };
      const shade = (by: number): void => {
        r *= by;
        gg *= by * 0.985;
        b *= by * 0.97;
      };
      // Skin is never one colour: pores, blotches, blood nearer the surface here and there.
      shade(0.965 + 0.05 * noise(sx * 1.1, y * 1.1, z * 1.1) + 0.045 * noise(sx * 9, y * 9, z * 9));
      if (front) {
        const near = (cx: number, cy: number, rx: number, ry = rx): number => Math.exp(-(((x - cx) / rx) ** 2) - ((y - cy) / ry) ** 2);
        const blood: [number, number, number] = [base[0] * 0.98, base[1] * 0.72, base[2] * 0.7];
        tint(blood, 0.42 * pale * near(4.4, -3.2, 1.9, 1.7) + 0.4 * pale * near(0, -3.5, 1.3, 1) + 0.18 * near(0, chinAt, 1.6, 1.2));
        // The hollows round the eyes, beside the nose, under the lip.
        shade(1 - 0.13 * near(3.1, -0.9, 1.9, 0.8) - 0.16 * near(2.6, 0.95, 1.9, 0.6) - 0.12 * near(1.75, -4.1, 0.35, 0.8) - 0.12 * near(0, -7.95, 1.6, 0.35));
        if (look.fem) tint([base[0] * 0.62, base[1] * 0.45, base[2] * 0.45], 0.3 * near(3.3, 0.85, 1.6, 0.55));
        // The holes of the nose.
        shade(1 - 0.45 * ease(0.36, 0.2, Math.hypot((x - 0.64) * 1.0, (y + 4.38) * 1.35)));
        // The lips, with their bow above and the dark line between.
        const top = -5.62 - 0.12 * Math.exp(-((x / 0.35) ** 2)) - 0.055 * x * x * x * 0.55 + look.face.lips * 0.08;
        const foot = -7.5 + 0.17 * x * x - look.face.lips * 0.12;
        const on = ease(0, 0.22, Math.min(top - y, y - foot)) * ease(2.5, 2.2, x);
        tint(lips, on * (look.fem ? 0.9 : 0.6));
        if (on > 0) shade(1 - 0.12 * noise(sx * 14, y * 2) * on);
        shade(1 - 0.72 * ease(0.16, 0.03, Math.abs(y + 6.47 + 0.03 * x * x)) * ease(2.55, 2.1, x));
        // The brows: short strokes leaning outwards.
        const along = (x - 1.25) / 3.75;
        if (along > -0.05 && along < 1.05) {
          const middle = 2.12 + look.face.brow * -0.12 + 0.62 * Math.sin(clamp(along) * 2.2) - along * 0.2;
          const thick = mix(0.42, 0.14, clamp(along)) * (look.fem ? 0.68 : 1.12);
          const stroke = noise(sx * 9 - y * 7 * Math.sign(sx), y * 3 + 40, 3);
          const dark = ease(thick, thick * 0.45, Math.abs(y - middle)) * ease(-0.05, 0.1, along) * ease(1.05, 0.9, along);
          tint([hair[0] * 0.62, hair[1] * 0.6, hair[2] * 0.6], dark * (0.45 + 0.55 * stroke));
        }
      }
      if (look.beard && z > -1.5) {
        const grows = ease(-0.1, 0.8, whiskers(p));
        tint([hair[0] * 0.75, hair[1] * 0.75, hair[2] * 0.75], grows * (look.beard === 2 ? 0.8 : 0.22 + 0.34 * noise(sx * 16, y * 16, z * 16)));
      }
      if (covered) tint([hair[0] * 0.7, hair[1] * 0.7, hair[2] * 0.7], ease(-0.25, 0.7, scalp(look, p)) * (look.hair === 'buzz' ? 0.7 : 0.92));
      const k = ((j - first) * size + i) * 4;
      image.data[k] = r;
      image.data[k + 1] = gg;
      image.data[k + 2] = b;
      image.data[k + 3] = 255;
    }
    g.putImageData(image, 0, first);
  };
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  let gone = false;
  map.addEventListener('dispose', () => void (gone = true));
  const next = (first: number): void => {
    if (gone) return;
    rows(first);
    // Shown when it is whole.
    if (first + ROWS_AT_ONCE >= size) map.needsUpdate = true;
    else setTimeout(next, 0, first + ROWS_AT_ONCE);
  };
  setTimeout(next, 0, 0);
  return map;
}
const chinAt = -9.8;

/** The white, the ring of colour with its spokes, and the hole; the middle of the picture looks ahead. */
function paintEye(look: Look): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const g = canvas.getContext('2d')!;
  const white = g.createRadialGradient(128, 128, 30, 128, 128, 128);
  white.addColorStop(0, '#f2ebe4');
  white.addColorStop(0.55, '#e6dad2');
  white.addColorStop(1, '#c79a90');
  g.fillStyle = white;
  g.fillRect(0, 0, 256, 256);
  const [r, gg, b] = rgb(look.eyes);
  const R = 47;
  g.fillStyle = `rgb(${r * 0.35},${gg * 0.35},${b * 0.35})`;
  g.beginPath();
  g.arc(128, 128, R, 0, 7);
  g.fill();
  for (let i = 0; i < 150; i++) {
    const a = (i / 150) * Math.PI * 2;
    const by = 0.75 + 0.7 * noise(i * 0.9, 5);
    g.strokeStyle = `rgba(${r * by},${gg * by},${b * by},0.85)`;
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(128 + Math.cos(a) * 16, 128 + Math.sin(a) * 16);
    g.lineTo(128 + Math.cos(a) * (R - 5), 128 + Math.sin(a) * (R - 5));
    g.stroke();
  }
  g.fillStyle = '#060505';
  g.beginPath();
  g.arc(128, 128, 20, 0, 7);
  g.fill();
  // The light of the room in it.
  g.fillStyle = 'rgba(255,250,240,0.95)';
  g.beginPath();
  g.arc(142, 110, 7, 0, 7);
  g.fill();
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  return map;
}

/** Strands: light and dark streaks from root to end. */
function paintHair(look: Look): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const g = canvas.getContext('2d')!;
  const [r, gg, b] = rgb(look.hairColour);
  g.fillStyle = look.hairColour;
  g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 700; i++) {
    const by = 0.5 + 1.0 * noise(i * 1.7, look.seed % 97);
    g.strokeStyle = `rgba(${Math.min(255, r * by + 6)},${Math.min(255, gg * by + 5)},${Math.min(255, b * by + 4)},0.55)`;
    g.lineWidth = 0.6 + 1.6 * noise(i * 3.3, 9);
    const x = noise(i * 7.7, 1.5) * 300 - 22;
    g.beginPath();
    g.moveTo(x, -4);
    g.bezierCurveTo(x + 8 * noise(i, 2), 80, x - 8 * noise(i, 3), 170, x + 6 * noise(i, 4), 260);
    g.stroke();
  }
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  return map;
}

export interface HeadMaps { face: THREE.CanvasTexture; eye: THREE.CanvasTexture; hair: THREE.CanvasTexture }
export interface HeadBones { head: number; eyes: readonly [number, number]; lids: readonly [number, number] }

export function buildHead(look: Look, heaps: Heaps<Part>, bones: HeadBones): HeadMaps {
  const skin = new Skin(look);
  heaps.add('face', grid(ACROSS, ROWS, (u, v) => place(skin.at(u, v)), false, true), bones.head);

  // ---- the ears: a rim, a hollow, and a lobe
  for (const s of [-1, 1]) {
    const ear = grid(28, 9, (u, v) => {
      const a = u * Math.PI * 2;
      const r = v;
      const long = Math.sin(a) > 0 ? 3.1 : 3.3;
      const wide = (1.75 + 0.35 * Math.sin(a)) * (Math.cos(a) < 0 ? 1.12 : 0.9);
      const rim = Math.exp(-(((r - 0.84) / 0.14) ** 2)) * (Math.cos(a) < 0.55 ? 0.62 : 0.2);
      const hollow = Math.exp(-(((r - 0.35) / 0.3) ** 2)) * 0.5;
      const up = 0.75 + rim - hollow + (r > 0.97 ? -0.75 : 0);
      const [px, py] = [Math.cos(a) * r * wide, Math.sin(a) * r * long];
      // Standing off the head at the back.
      return place([s * (6.2 + up * 0.85 + Math.max(0, -px) * 0.42), py - 1.7, px - 1.35 - py * 0.12]);
    }, s < 0, true);
    heaps.add('skin', ear, bones.head);
  }

  // ---- the eyes, with lids that close
  const [ex, ey, ez, er] = [EYE.x, EYE.y, EYE.z, EYE.r];
  const open = 0.3 + look.face.eyes * 0.06;
  for (const [i, s] of [-1, 1].entries()) {
    const middle = place([s * ex, ey, ez]);
    const eyeball = grid(20, 14, (u, v) => {
      const a = u * Math.PI * 2;
      const b = v * Math.PI * 0.62;
      return [Math.cos(a) * Math.sin(b) * er * CM + middle[0], Math.sin(a) * Math.sin(b) * er * CM + middle[1], Math.cos(b) * er * CM + middle[2]];
    }, true, true);
    const uv = eyeball.getAttribute('uv');
    for (let k = 0; k < uv.count; k++) {
      const [a, b] = [uv.getX(k) * Math.PI * 2, uv.getY(k)];
      uv.setXY(k, 0.5 + Math.cos(a) * b * 0.5, 0.5 + Math.sin(a) * b * 0.5);
    }
    heaps.add('eyes', eyeball, bones.eyes[i]!);
    // Each lid is a piece of a shell round the eye, from corner to corner.
    const lid = (from: number, to: number, r: number, bone: number, part: Part, rows: number): void => {
      heaps.add(part, grid(18, rows, (u, v) => {
        const across = (u - 0.5) * Math.PI;
        const tilt = mix(from, to, v);
        const [x, c] = [Math.sin(across), Math.cos(across)];
        return [middle[0] + x * r * CM * 1.04, middle[1] + (Math.sin(tilt) * c * r + s * x * 0.13) * CM, middle[2] + Math.cos(tilt) * c * r * CM];
      }, to < from, false), bone);
    };
    lid(open, 1.75, er + 0.13, bones.lids[i]!, 'skin', 6);
    lid(-1.6, -0.3 - look.face.eyes * 0.04, er + 0.06, bones.head, 'skin', 5);
    lid(open - 0.09, open + 0.02, er + 0.19 + look.fem * 0.05, bones.lids[i]!, 'lash', 1);
  }

  hair(look, skin, heaps, bones.head);
  if (look.glasses) {
    for (const s of [-1, 1]) {
      heaps.add('trim', tube(Array.from({ length: 13 }, (_, k): P => {
        const a = (k / 12) * Math.PI * 2;
        return place([s * 3.2 + Math.sign(Math.cos(a)) * Math.abs(Math.cos(a)) ** 0.75 * 2.35, -0.25 + Math.sign(Math.sin(a)) * Math.abs(Math.sin(a)) ** 0.8 * 1.75, 9.1 - Math.abs(Math.cos(a) * s + 1) * 0.2]);
      }), () => 0.0014, 6, 36), bones.head);
      heaps.add('trim', tube([place([s * 5.5, 0.4, 8.6]), place([s * 7.3, 0.4, 5]), place([s * 7.5, 0.2, -0.5]), place([s * 7.3, -1.2, -2.6])], () => 0.0013, 6, 10), bones.head);
    }
    heaps.add('trim', tube([place([-0.95, 0.3, 9.15]), place([0, 0.65, 9.45]), place([0.95, 0.3, 9.15])], () => 0.0014, 6, 6), bones.head);
  }
  return { face: paintFace(look, skin), eye: paintEye(look), hair: paintHair(look) };
}

function hair(look: Look, skin: Skin, heaps: Heaps<Part>, bone: number): void {
  const { hair: style, seed } = look;
  const odd = seed % 53;
  /** A coat standing off the skin where `grows` is over 0, sunk into it elsewhere. */
  const coat = (grows: (p: P) => number, thick: (p: P, u: number, v: number) => number, across: number, rows: number): void => {
    const g = grid(across, rows, (u, v) => {
      const p = skin.at(u, v);
      // It rises from the skin little by little, or it looks like a cap.
      const g0 = grows(p);
      const on = ease(-0.2, 0.25, g0) * mix(0.3, 1, ease(0.1, 2, g0));
      return place(skin.at(u, v, on > 0 ? mix(-0.35, thick(p, u, v), on) : -0.9));
    }, false, true);
    const uv = g.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 4, uv.getY(i) * 1.6);
    heaps.add('hair', g, bone);
  };
  if (look.beard === 2) coat(whiskers, (p) => 0.35 + 0.5 * ease(-7, -10.5, p[1]) + 0.35 * noise(p[0] * 3, p[1] * 1.6, p[2] * 3), 80, 72);
  if (style === 'bald' || style === 'buzz') return;
  const side = seed % 2 ? 1 : -1;
  /** Locks: ridges along the way the hair is combed. */
  const locks = (a: number, b: number, much: number): number => (noise(a * 1.6 + odd, b * 0.35) - 0.4) * much + (noise(a * 5.5 + odd, b * 0.8) - 0.5) * much * 0.45;
  coat((p) => scalp(look, p), (p) => {
    const [x, y, z] = p;
    const up = ease(3.5, 10.5, y);
    if (style === 'short') return 0.45 + up * 1.25 + ease(3, 8, z) * up * 0.7 + locks(x, z, 0.75);
    if (style === 'swept') return 0.5 + up * 1.9 + ease(1, 7, z) * up * 1.3 * (1 + 0.45 * Math.tanh(x * side * 0.7)) - 0.9 * Math.exp(-(((x * side + 3.4) / 0.35) ** 2)) * up + locks(x * 0.5 + z * 0.8, x, 0.85);
    if (style === 'curls') return 1.5 + up * 1.7 + 2.1 * (noise(x * 0.75 + odd, y * 0.75, z * 0.75) - 0.35) + 0.9 * noise(x * 1.7, y * 1.7 + odd, z * 1.7);
    if (style === 'tail' || style === 'bun') return 0.45 + up * 0.35 + locks(x * 1.3, z, 0.3);
    // Long hair and a bob lie full, with a parting.
    return 0.8 + up * 0.75 - 0.6 * Math.exp(-(((x - side * 1.2) / 0.3) ** 2)) * up + locks(Math.atan2(x, y) * 7, z, 0.5);
  }, 100, 84);
  if (style === 'bun') {
    const b = grid(26, 18, (u, v) => {
      const [a, c] = [u * Math.PI * 2, (v - 0.5) * Math.PI];
      const r = 3.0 + 0.45 * (noise(u * 9 + v * 6, v * 2 + odd) - 0.5) * 2;
      return place([Math.sin(a) * Math.cos(c) * r, 6.6 + Math.sin(c) * r * 0.9, -11.6 + Math.cos(a) * Math.cos(c) * r * 0.85]);
    }, false, true);
    heaps.add('hair', b, bone);
  }
  if (style === 'tail') {
    heaps.add('hair', tube([place([0, 5.4, -10.2]), place([0, 6.2, -13]), place([0.3, 2, -14.6]), place([0.2, -6, -13.4]), place([0, -14, -11.6]), place([0, -18, -11])], (v) => 0.021 * Math.sin(Math.min(1, v * 2.2 + 0.3) * 1.57) * (1 - v ** 5) + 0.002, 14, 24), bone);
    heaps.add('trim', tube([place([0, 5.2, -10.3]), place([0, 5.7, -11.7])], () => 0.0155, 12, 3), bone);
  }
  if (style === 'long' || style === 'bob') {
    const end = style === 'long' ? -21 : -9.4;
    // A curtain from ear to ear round the back, thick enough to have an inside.
    for (const inside of [false, true]) {
      const g = grid(64, 18, (u, v) => {
        const a = (u - 0.5) * 2;
        const turn = Math.PI + a * (style === 'bob' ? 2.12 : 2.0);
        const edge = 1 - Math.abs(a) ** 8;
        const y = mix(5, end + 1.2 * noise(u * 14, odd) + Math.abs(a) * (style === 'long' ? 3 : -0.6), v);
        const out = (inside ? -0.9 : mix(-0.7, 0.5, ease(0, 0.3, v))) * edge + (inside ? 0 : (noise(u * 30 + odd, v * 1.3) - 0.5) * 1.1 + (noise(u * 80, v * 1.5) - 0.5) * 0.4);
        const flat = ease(-8, -17, y);
        const [rx, rz] = [8.35 + out - 0.8 * ease(0.65, 1, v) * (style === 'bob' ? 1 : 0) + flat * 0.6, 9.9 + out - flat * 0.3];
        return place([Math.sin(turn) * rx, y, Math.cos(turn) * rz - 1.7 - flat * 0.9 * -Math.cos(turn) + 0.9 * ease(-4, 3, y)]);
      }, !inside, false);
      heaps.add('hair', g, bone);
    }
  }
}
