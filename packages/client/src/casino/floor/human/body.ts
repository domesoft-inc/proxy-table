// The body under the head: neck, clothes, hands and shoes, in metres, standing at 0 with the arms down
// and the front towards +z. What is cut and sewn on the front of the clothes is painted on.
import * as THREE from 'three';
import { clamp, ease, grid, loft, mix, noise, tube, type Heaps, type Hold, type P, type Ring } from './sculpt.js';
import type { Part } from './head.js';
import type { Look } from './look.js';

/** The bones by number; of a pair the first is at -x. */
export const BONE = {
  hips: 0, spine: 1, chest: 2, neck: 3, head: 4, eyes: [5, 6], lids: [7, 8],
  shoulder: [9, 12], elbow: [10, 13], hand: [11, 14], hip: [15, 18], knee: [16, 19], foot: [17, 20],
} as const;
export const JOINT = { hips: 0.92, spine: 1.05, chest: 1.24, neck: 1.48, head: 1.55, shoulder: 1.415, elbow: 1.135, hand: 0.885, hip: 0.92, knee: 0.5, foot: 0.09 };
export const armAt = (look: Look): number => 0.189 - look.fem * 0.026 + look.heavy * 0.008;
export const LEG = 0.09;

/** Low on the picture is a strip of plain cloth for sleeves and the like. */
const STRIP = 0.1;
const FOOT = 0.8;
const TOP = 1.52;

function plain(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const uv = g.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i), 0.01 + uv.getY(i) * (STRIP - 0.02));
  return g;
}

export function buildBody(look: Look, heaps: Heaps<Part>): void {
  const { fem, heavy, outfit } = look;
  const loose = outfit === 'hoodie' || outfit === 'jumper' ? 1 : outfit === 'blazer' || outfit === 'leather' ? 0.6 : outfit === 'dealer' ? 0.1 : 0.3;
  const odd = look.seed % 71;
  const arm = armAt(look);

  // ---- the neck, and the chest seen in the collar
  heaps.add('skin', loft([
    { at: [0, 1.4, 0.012], side: 0.1, front: 0.062, back: 0.07 }, { at: [0, 1.45, 0], side: 0.075 - fem * 0.01, front: 0.056, back: 0.062 },
    { at: [0, 1.5, -0.006], side: 0.056 - fem * 0.008, front: 0.052, back: 0.058 }, { at: [0, 1.56, 0.002], side: 0.053 - fem * 0.008, front: 0.052, back: 0.058 },
    { at: [0, 1.63, 0.012], side: 0.054 - fem * 0.006, front: 0.05, back: 0.066 },
  ], { across: 28, each: 3, bend: ([x, y, z], u) => [x, y, z + (fem ? 0 : 0.007 * Math.exp(-(((y - 1.545) / 0.012) ** 2) - (((u - 0.5) / 0.045) ** 2)))] }), (_x, y) => (y > 1.52 ? [BONE.head, BONE.neck, ease(1.53, 1.6, y)] : [BONE.neck, BONE.chest, ease(1.43, 1.5, y)]));

  // ---- the top
  const belly = Math.max(0, heavy) * 0.035;
  const w = (v: number): number => v + heavy * 0.012;
  const puff = loose * 0.012;
  const hem = outfit === 'blazer' || outfit === 'tee' || outfit === 'jumper' || outfit === 'hoodie' ? 0.85 : outfit === 'dealer' ? 0.93 : 0.91;
  // A long top hangs outside the trousers.
  const over = hem < 0.9 ? 0.013 : 0;
  const body: Ring[] = [
    { at: [0, hem - 0.004, 0], side: w(0.158) + fem * 0.006 + puff + over, front: 0.108 + puff + over, back: 0.112 + puff + over, square: 2.2 },
    { at: [0, hem + 0.004, 0], side: w(0.167) + fem * 0.006 + puff + over, front: 0.115 + puff + belly * 0.6 + over, back: 0.12 + puff + over, square: 2.2 },
    { at: [0, 0.97, 0], side: w(0.164) + fem * 0.002 + puff, front: 0.116 + puff + belly, back: 0.118 + puff, square: 2.2 },
    { at: [0, 1.07, 0.004], side: w(0.153) - fem * 0.022 + puff * 1.2, front: 0.108 + puff + belly, back: 0.1 + puff, square: 2.2 },
    { at: [0, 1.18, 0.004], side: w(0.163) - fem * 0.02 + puff, front: 0.115 + puff * 0.7 + belly * 0.6, back: 0.105 + puff, square: 2.25 },
    { at: [0, 1.29, 0], side: w(0.18) - fem * 0.022 + puff * 0.6, front: 0.125 + puff * 0.5, back: 0.112 + puff * 0.5, square: 2.35 },
    { at: [0, 1.37, -0.004], side: w(0.188) - fem * 0.024, front: 0.11, back: 0.108, square: 2.45 },
    { at: [0, 1.42, -0.008], side: 0.183 - fem * 0.022, front: 0.088, back: 0.094, square: 2.4 },
    { at: [0, 1.452, -0.01], side: 0.146 - fem * 0.016, front: 0.07, back: 0.08, square: 2.2 },
    { at: [0, 1.474, -0.01], side: 0.098 - fem * 0.006, front: 0.062, back: 0.068 },
    { at: [0, 1.49, -0.008], side: 0.071 - fem * 0.005, front: 0.058, back: 0.063 },
  ];
  const torso = loft(body, {
    across: 56, each: 5, bend: ([x, y, z], u) => {
      const face = Math.cos((u - 0.5) * Math.PI * 2);
      let out = 0;
      if (fem) for (const s of [-1, 1]) out += face > 0 ? 0.034 * Math.exp(-(((x - s * 0.072) / 0.052) ** 2) - ((y - 1.275) / 0.05) ** 2) : 0;
      else if (face > 0) for (const s of [-1, 1]) out += 0.008 * Math.exp(-(((x - s * 0.075) / 0.06) ** 2) - ((y - 1.315) / 0.045) ** 2);
      // The backbone's hollow, and cloth that gathers at the waist and hangs from the chest.
      if (face < 0) out += 0.01 * Math.exp(-((x / 0.025) ** 2)) * ease(1.0, 1.1, y) * ease(1.42, 1.3, y);
      const slack = (0.35 + loose) * ease(1.4, 1.2, y);
      const fold = (noise(u * 9 + odd, y * 26 + Math.sin(u * 12) * 2) - 0.5) * 0.013 * Math.exp(-(((y - 1.03) / 0.09) ** 2)) + (noise(u * 16, y * 5 + odd) - 0.5) * 0.008;
      const k = 1 + (fold * slack) / 0.14;
      return [x * k, y, z * k + (face > 0 ? out : out)];
    },
  });
  const uv = torso.getAttribute('uv');
  const at = torso.getAttribute('position');
  for (let i = 0; i < uv.count; i++) uv.setY(i, mix(STRIP, 1, (at.getY(i) - FOOT) / (TOP - FOOT)));
  heaps.add('top', torso, (_x, y) => (y > 1.17 ? [BONE.chest, BONE.spine, ease(1.17, 1.28, y)] : [BONE.spine, BONE.hips, ease(0.96, 1.1, y)]));

  // ---- the arms
  const bare = outfit === 'tee' ? 1.2 : outfit === 'shirt' ? 1.1 : 0;
  const thin = fem * 0.007;
  const big = heavy * 0.004 - thin;
  for (const [i, s] of [-1, 1].entries()) {
    const x = s * arm;
    const [shoulder, elbow, hand] = [BONE.shoulder[i]!, BONE.elbow[i]!, BONE.hand[i]!];
    const hold: Hold = (_x, y) => (y > 1.36 ? [shoulder, BONE.chest, 1 - 0.55 * ease(1.39, 1.475, y)] : y > 0.95 ? [shoulder, elbow, ease(1.085, 1.185, y)] : [elbow, hand, ease(0.87, 0.9, y)]);
    if (bare) {
      heaps.add('skin', loft([
        { at: [x, 1.3, -0.005], side: 0.043 + big, front: 0.047 + big }, { at: [x, 1.2, -0.006], side: 0.04 + big, front: 0.043 + big },
        { at: [x, 1.135, -0.006], side: 0.036 + big, front: 0.036 + big, back: 0.04 + big }, { at: [x, 1.075, -0.003], side: 0.039 + big, front: 0.041 + big },
        { at: [x, 0.98, 0], side: 0.031 + big, front: 0.033 + big }, { at: [x, 0.905, 0], side: 0.022 + big * 0.4, front: 0.028 + big * 0.4 }, { at: [x, 0.88, 0], side: 0.02, front: 0.028 },
      ], { across: 16 }), hold);
    }
    const p = puff + (outfit === 'dealer' ? 0.006 : 0.002);
    const inn = -s * 0.012;
    const sleeve: Ring[] = [
      { at: [x + inn * 3, 1.45, -0.008], side: 0.006, front: 0.006 }, { at: [x + inn * 2.4, 1.445, -0.008], side: 0.03, front: 0.034 }, { at: [x + inn * 0.9, 1.426, -0.008], side: 0.046 + big, front: 0.052 + big },
      { at: [x, 1.385, -0.006], side: 0.051 + big + p * 0.5, front: 0.058 + big + p * 0.4 }, { at: [x, 1.32, -0.005], side: 0.047 + big + p * 0.6, front: 0.054 + big + p * 0.8 },
      { at: [x, 1.23, -0.005], side: 0.043 + big + p * 0.8, front: 0.048 + big + p * 0.8 }, ...(bare > 1.15 ? [{ at: [x, bare, -0.005] as P, side: 0.049 + big + p, front: 0.053 + big + p }, { at: [x, bare + 0.004, -0.005] as P, side: 0.04, front: 0.043 }] : [
        { at: [x, 1.135, -0.006] as P, side: 0.04 + big + p * 0.8, front: 0.04 + big + p * 0.8, back: 0.044 + big + p },
        ...(bare ? [{ at: [x, bare, -0.004] as P, side: 0.049 + big + p, front: 0.05 + big + p }, { at: [x, bare - 0.022, -0.004] as P, side: 0.05 + big + p, front: 0.051 + big + p }, { at: [x, bare - 0.018, -0.004] as P, side: 0.037, front: 0.038 }] : [
          { at: [x, 1.06, -0.002] as P, side: 0.043 + big + p, front: 0.045 + big + p }, { at: [x, 0.97, 0] as P, side: 0.036 + big + p, front: 0.038 + big + p },
          { at: [x, 0.9, 0] as P, side: 0.029 + p * 0.8, front: 0.034 + p * 0.8 }, { at: [x, 0.878, 0] as P, side: 0.028 + p * 0.3, front: 0.033 + p * 0.3 }, { at: [x, 0.884, 0] as P, side: 0.02, front: 0.024 },
        ]),
      ]),
    ];
    heaps.add('top', plain(loft(sleeve, {
      across: 20, each: 5, bend: ([px, y, z], u) => {
        const near = Math.exp(-(((y - 1.135) / 0.075) ** 2)) + 0.8 * Math.exp(-(((y - 0.93) / 0.05) ** 2)) + 0.4;
        // The shoulder falls away outwards.
        const fall = Math.max(0, (px - x) * s + 0.035) ** 2 * 5 * ease(1.34, 1.43, y);
        const k = 1 + (noise(u * 5 + odd + i * 9, y * 42 + Math.sin(u * 6.3) * 1.6) - 0.5) * 0.17 * near * (0.45 + loose);
        return [x + (px - x) * k, y - fall, z * k];
      },
    })), hold);
    if (outfit === 'blazer') heaps.add('sole', loft([{ at: [x, 0.89, 0], side: 0.027, front: 0.032 }, { at: [x, 0.866, 0], side: 0.026, front: 0.031 }, { at: [x, 0.868, 0], side: 0.02, front: 0.026 }], { across: 16, each: 2 }), elbow);
    if (outfit === 'dealer') heaps.add('trim', loft([{ at: [x, 1.245, -0.005], side: 0.062 + big, front: 0.066 + big }, { at: [x, 1.225, -0.005], side: 0.062 + big, front: 0.066 + big }], { across: 18, each: 2 }), shoulder);
    buildHand(heaps, x, s, hand, 1 - fem * 0.1);
  }

  // ---- the trousers
  const seat = fem * 0.008;
  heaps.add('trousers', loft([
    { at: [0, 0.825, -0.004], side: 0.015, front: 0.02 }, { at: [0, 0.83, -0.004], side: 0.06, front: 0.05, back: 0.07 }, { at: [0, 0.848, -0.004], side: w(0.14) + seat, front: 0.086, back: 0.108 },
    { at: [0, 0.87, -0.003], side: w(0.165) + seat, front: 0.105 + belly * 0.4, back: 0.122 }, { at: [0, 0.95, 0], side: w(0.157), front: 0.107 + belly * 0.7, back: 0.11 }, { at: [0, 1.0, 0], side: w(0.148) - fem * 0.01, front: 0.1 + belly * 0.7, back: 0.098 },
  ], { across: 40, each: 4 }), BONE.hips);
  const slim = fem * 0.006;
  for (const [i, s] of [-1, 1].entries()) {
    const x = s * LEG;
    const [hip, knee] = [BONE.hip[i]!, BONE.knee[i]!];
    const h = heavy * 0.006;
    heaps.add('trousers', loft([
      { at: [x, 0.95, 0], side: 0.066 + h, front: 0.08 + h, back: 0.09 }, { at: [x, 0.87, 0], side: 0.09 + h, front: 0.096 + h, back: 0.108 + h }, { at: [x, 0.78, 0], side: 0.09 + h, front: 0.087 + h, back: 0.092 + h },
      { at: [x, 0.65, 0.002], side: 0.073 + h - slim, front: 0.077 + h - slim, back: 0.077 + h }, { at: [x, 0.5, 0.004], side: 0.06 - slim, front: 0.064 - slim, back: 0.06 - slim }, { at: [x, 0.38, -0.004], side: 0.057 - slim, front: 0.056 - slim, back: 0.066 - slim },
      { at: [x, 0.23, -0.006], side: 0.05 - slim, front: 0.052 - slim, back: 0.056 - slim }, { at: [x, 0.1, 0], side: 0.049 - slim, front: 0.055 - slim, back: 0.053 }, { at: [x, 0.062, 0.002], side: 0.05 - slim, front: 0.058 - slim, back: 0.054 }, { at: [x, 0.066, 0.002], side: 0.035, front: 0.04 },
    ], {
      across: 24, each: 5, bend: ([px, y, z], u) => {
        const near = 0.8 * Math.exp(-(((y - 0.5) / 0.07) ** 2)) + 1.1 * Math.exp(-(((y - 0.12) / 0.06) ** 2)) + 0.6 * Math.exp(-(((y - 0.83) / 0.06) ** 2)) + 0.25;
        const k = 1 + (noise(u * 5 + odd + i * 5, y * 36 + Math.sin(u * 6.3) * 1.4) - 0.5) * 0.15 * near;
        return [x + (px - x) * k, y, z * k];
      },
    }), (_x, y) => (y > 0.66 ? [hip, BONE.hips, 1 - 0.6 * ease(0.86, 0.95, y)] : [hip, knee, ease(0.43, 0.57, y)]));
    buildShoe(heaps, x, s, BONE.foot[i]!, 1 - fem * 0.1);
  }

  dress(look, heaps);
}

function buildHand(heaps: Heaps<Part>, x: number, s: number, bone: number, size: number): void {
  const wrist = 0.89;
  // Measured from the wrist: out from the body, down, forward.
  const p = (out: number, down: number, fore: number): P => [x + s * out * size, wrist - down * size, fore * size];
  const ring = (out: number, down: number, fore: number, side: number, front: number): Ring => ({ at: p(out, down, fore), side: side * size, front: front * size, square: 2.5 });
  heaps.add('skin', loft([ring(0, -0.02, 0, 0.0185, 0.026), ring(0, 0.012, 0, 0.0185, 0.028), ring(0, 0.045, 0.001, 0.0175, 0.038), ring(0, 0.08, 0, 0.0145, 0.042), ring(-0.001, 0.098, -0.001, 0.011, 0.04), ring(-0.001, 0.104, -0.001, 0.004, 0.034)], { across: 18, each: 3 }), bone);
  // Four fingers, a little curled towards the thigh, and the thumb before them.
  for (const [fore, long, curl] of [[0.031, 0.07, 0.75], [0.0105, 0.079, 0.9], [-0.0105, 0.074, 1.05], [-0.0305, 0.058, 1.2]] as const) {
    const r = long > 0.06 ? 0.0092 : 0.0079;
    heaps.add('skin', tube([p(0, 0.088, fore), p(-0.001, 0.1 + long * 0.2, fore * 1.03), p(-0.009 * curl, 0.1 + long * 0.58, fore * 1.02), p(-0.026 * curl, 0.1 + long * 0.92, fore * 0.98), p(-0.03 * curl, 0.1 + long * 0.98, fore * 0.98)],
      (v) => size * r * (1 - 0.18 * v + 0.07 * Math.exp(-(((v - 0.42) / 0.06) ** 2))) * Math.sqrt(clamp((1 - v) * 9 + 0.01)), 9, 14), bone);
  }
  heaps.add('skin', tube([p(-0.004, 0.022, 0.018), p(-0.012, 0.045, 0.04), p(-0.018, 0.074, 0.052), p(-0.021, 0.099, 0.053), p(-0.021, 0.106, 0.052)], (v) => size * mix(0.0165, 0.0098, Math.sqrt(v)) * Math.sqrt(clamp((1 - v) * 9 + 0.01)), 10, 14), bone);
}

function buildShoe(heaps: Heaps<Part>, x: number, s: number, bone: number, size: number): void {
  const ring = (z: number, side: number, top: number, turn = 0): Ring => ({ at: [x + s * turn, 0.03, z * size], side: side * size, front: top * size, back: 0.026, square: 2.4 });
  const shoe = [ring(-0.088, 0.008, 0.01), ring(-0.084, 0.026, 0.05), ring(-0.065, 0.034, 0.072), ring(-0.02, 0.036, 0.078), ring(0.03, 0.037, 0.066), ring(0.075, 0.042, 0.043, 0.003), ring(0.12, 0.045, 0.029, 0.005), ring(0.155, 0.039, 0.022, 0.004), ring(0.178, 0.022, 0.014, 0.001), ring(0.184, 0.006, 0.005)];
  heaps.add('shoes', loft(shoe, { across: 22, each: 3, along: 'z' }), bone);
  heaps.add('sole', loft(shoe.map((r, i) => ({ ...r, side: i === shoe.length - 1 ? 0.0005 : r.side + 0.004, front: Math.min(r.front, 0.0), back: 0.029, at: [r.at[0], 0.03, r.at[2] * 1.05] as P, square: 3.2 })), { across: 22, each: 3, along: 'z' }), bone);
  // Laces.
  for (let i = 0; i < 4; i++) {
    const z = (0.03 + i * 0.014) * size;
    const y = 0.031 + mix(0.066, 0.049, i / 3) * size;
    heaps.add('sole', tube([[x - 0.017, y - 0.006, z], [x, y + 0.0015, z + 0.002], [x + 0.017, y - 0.006, z]], () => 0.0021, 5, 6), bone);
  }
}

/** What stands off the clothes: collars, hoods, ties. */
function dress(look: Look, heaps: Heaps<Part>): void {
  const { outfit } = look;
  /** A band round the neck, open in front by `gap`, falling outwards. */
  const collar = (part: Part, gap: number, high: number, out: number, tip: number): void => {
    for (const under of [false, true]) {
      const g = grid(40, 6, (u, v) => {
        const a = Math.PI + (u - 0.5) * 2 * (Math.PI - gap);
        const over = v > 0.35 ? (v - 0.35) / 0.65 : 0;
        const front = Math.abs(u - 0.5) * 2;
        const r = 0.06 + over * out + (under ? -0.0025 : 0);
        const y = 1.476 + high * Math.min(1, v / 0.35) - over * (high * 0.95 + tip * front ** 5) + 0.012 * (1 - front);
        return [Math.sin(a) * r * 1.08, y, Math.cos(a) * r * 0.98 - 0.006];
      }, !under, false);
      heaps.add(part, part === 'top' ? plain(g) : g, BONE.neck);
    }
  };
  if (outfit === 'shirt') collar('top', 0.34, 0.034, 0.022, 0.03);
  if (outfit === 'blazer' || outfit === 'dealer') collar('sole', 0.2, 0.036, 0.02, 0.022);
  if (outfit === 'leather') collar('top', 0.75, 0.045, 0.038, 0.012);
  if (outfit === 'jumper' || outfit === 'tee') {
    heaps.add('top', plain(tube(Array.from({ length: 17 }, (_, i): P => {
      const a = (i / 16) * Math.PI * 2;
      return [Math.sin(a) * (0.071 - look.fem * 0.005), 1.487 - 0.013 * Math.cos(a), Math.cos(a) * 0.061 - 0.006];
    }), () => (outfit === 'jumper' ? 0.0085 : 0.005), 8, 40)), BONE.chest);
  }
  if (outfit === 'hoodie') {
    // The hood, lying on the back.
    heaps.add('top', plain(tube([[-0.035, 1.452, 0.074], [-0.075, 1.485, 0.032], [-0.085, 1.502, -0.045], [-0.045, 1.49, -0.105], [0, 1.478, -0.12], [0.045, 1.49, -0.105], [0.085, 1.502, -0.045], [0.075, 1.485, 0.032], [0.035, 1.452, 0.074]], (v) => 0.013 + 0.027 * Math.sin(v * Math.PI) ** 1.4, 14, 40)), BONE.chest);
    for (const s of [-1, 1]) heaps.add('sole', tube([[s * 0.03, 1.452, 0.084], [s * 0.034, 1.4, 0.112], [s * 0.035, 1.33, 0.133]], () => 0.0028, 6, 10), BONE.chest);
  }
  if (outfit === 'dealer') {
    // The bow: two wings and a knot.
    for (const [x, wide, high] of [[-0.024, 0.021, 0.018], [0.024, 0.021, 0.018], [0, 0.009, 0.0095]] as const) {
      heaps.add('trim', grid(18, 12, (u, v) => {
        const [a, c] = [u * Math.PI * 2, (v - 0.5) * Math.PI];
        const out = Math.sin(a) * Math.cos(c);
        // Pinched towards the knot.
        const pinch = x ? 0.55 + 0.45 * clamp(0.5 + out * Math.sign(x) * 0.9) : 1;
        return [x + out * wide, 1.462 + Math.sin(c) * high * pinch, 0.068 + Math.cos(a) * Math.cos(c) * 0.0095 - Math.abs(x + out * wide) * 0.12];
      }, false, true), BONE.neck);
    }
    heaps.add('metal', grid(1, 1, (u, v) => [-0.115 + u * 0.05, 1.325 + v * 0.017, 0.113 + u * 0.012], false, false), BONE.chest);
  }
}

/** Paints the top laid out flat: the front in the middle, the back at both ends. */
export function paintTop(look: Look): { map: THREE.CanvasTexture; bump: THREE.CanvasTexture } {
  const size = 1024;
  const make = (): [HTMLCanvasElement, CanvasRenderingContext2D] => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    return [canvas, canvas.getContext('2d')!];
  };
  const [canvas, g] = make();
  const [relief, b] = make();
  const X = (x: number): number => (0.5 + Math.asin(clamp(x / 0.182, -1, 1)) / (Math.PI * 2)) * size;
  const Y = (y: number): number => (1 - mix(STRIP, 1, (y - FOOT) / (TOP - FOOT))) * size;
  type Spot = readonly [number, number];
  const shape = (c: CanvasRenderingContext2D, points: readonly Spot[], close = true): void => {
    c.beginPath();
    points.forEach(([x, y], i) => (i ? c.lineTo(X(x), Y(y)) : c.moveTo(X(x), Y(y))));
    if (close) c.closePath();
  };
  const area = (points: readonly Spot[], colour: string, high = '#a0a0a0'): void => {
    shape(g, points);
    g.fillStyle = colour;
    g.fill();
    shape(b, points);
    b.fillStyle = high;
    b.fill();
  };
  const seam = (points: readonly Spot[], wide = 2, dark = 0.45): void => {
    shape(g, points, false);
    g.strokeStyle = `rgba(0,0,0,${dark})`;
    g.lineWidth = wide;
    g.stroke();
    shape(b, points, false);
    b.strokeStyle = '#202020';
    b.lineWidth = wide + 1;
    b.stroke();
  };
  const button = (x: number, y: number, r: number, colour: string): void => {
    for (const [c, fill] of [[g, colour], [b, '#ffffff']] as const) {
      c.fillStyle = fill;
      c.beginPath();
      c.ellipse(X(x), Y(y), r, r * 1.05, 0, 0, 7);
      c.fill();
    }
    g.strokeStyle = 'rgba(0,0,0,0.5)';
    g.lineWidth = 1;
    g.stroke();
  };
  const { outfit, top, under } = look;
  const vest = '#1b1a20';
  g.fillStyle = outfit === 'dealer' ? vest : top;
  g.fillRect(0, 0, size, size);
  b.fillStyle = '#808080';
  b.fillRect(0, 0, size, size);
  if (outfit === 'dealer') {
    area([[-0.09, 1.52], [0.09, 1.52], [0.052, 1.4], [0, 1.22], [-0.052, 1.4]], '#f3f1ec', '#606060');
    // Pleats, and the edge of the vest.
    for (let i = -3; i <= 3; i++) if (i) seam([[i * 0.011, 1.47], [i * 0.011, 1.27]], 1, 0.13);
    seam([[-0.09, 1.52], [-0.052, 1.4], [0, 1.22], [0.052, 1.4], [0.09, 1.52]], 4, 0.7);
    seam([[0, 1.22], [0.004, 0.8]], 2, 0.8);
    for (let i = 0; i < 4; i++) button(0.012, 1.19 - i * 0.062, 6, '#c79a3c');
    for (const s of [-1, 1]) seam([[s * 0.06, 1.06], [s * 0.115, 1.075]], 5, 0.8);
  } else if (outfit === 'blazer') {
    area([[-0.085, 1.52], [0.085, 1.52], [0.06, 1.38], [0.008, 1.12], [-0.008, 1.12], [-0.06, 1.38]], under, '#606060');
    seam([[0, 1.5], [0, 1.12]], 1.5, 0.2);
    for (let i = 0; i < 4; i++) button(0, 1.42 - i * 0.075, 4, '#e8e4da');
    for (const s of [-1, 1]) {
      area([[s * 0.085, 1.52], [s * 0.105, 1.43], [s * 0.082, 1.415], [s * 0.118, 1.39], [s * 0.07, 1.24], [s * 0.008, 1.12], [s * 0.05, 1.36]], top, '#c0c0c0');
      seam([[s * 0.1, 1.45], [s * 0.105, 1.43], [s * 0.082, 1.415], [s * 0.118, 1.39], [s * 0.07, 1.24], [s * 0.008, 1.12]], 2.5, 0.55);
      seam([[s * 0.05, 1.36], [s * 0.008, 1.12]], 2, 0.5);
      seam([[s * 0.06, 1.0], [s * 0.135, 1.0]], 6, 0.5);
    }
    seam([[0.008, 1.12], [0.012, 1.0], [0.03, 0.8]], 3, 0.6);
    button(0.0, 1.095, 7, '#1a1714');
    button(0.002, 1.015, 7, '#1a1714');
    area([[-0.115, 1.335], [-0.065, 1.33], [-0.066, 1.345], [-0.09, 1.358], [-0.112, 1.35]], '#e9e4da', '#b0b0b0');
  } else if (outfit === 'leather') {
    area([[-0.08, 1.52], [0.08, 1.52], [0.05, 1.3], [0.035, 0.8], [-0.035, 0.8], [-0.05, 1.3]], under, '#505050');
    for (const s of [-1, 1]) {
      area([[s * 0.08, 1.52], [s * 0.115, 1.44], [s * 0.1, 1.34], [s * 0.05, 1.3]], top, '#c8c8c8');
      seam([[s * 0.08, 1.52], [s * 0.05, 1.3], [s * 0.035, 0.8]], 4, 0.7);
      g.strokeStyle = '#b9b9bd';
      g.lineWidth = 2;
      shape(g, [[s * 0.054, 1.3], [s * 0.04, 0.8]], false);
      g.setLineDash([3, 3]);
      g.stroke();
      shape(g, [[s * 0.08, 1.08], [s * 0.125, 1.15]], false);
      g.stroke();
      g.setLineDash([]);
      seam([[s * 0.115, 1.44], [s * 0.1, 1.34], [s * 0.05, 1.3]], 2, 0.5);
      seam([[s * 0.13, 1.5], [s * 0.125, 1.32], [s * 0.13, 0.9]], 2, 0.4);
    }
  } else if (outfit === 'shirt') {
    const checks = look.seed % 3;
    if (checks) {
      for (let i = 0; i < 64; i++) {
        g.fillStyle = checks === 1 ? 'rgba(255,255,255,0.2)' : i % 2 ? 'rgba(0,0,0,0.22)' : 'rgba(255,255,255,0.16)';
        g.fillRect(i * 16, 0, checks === 1 ? 3 : 7, size);
        if (checks === 2) g.fillRect(0, i * 16, size, 7);
      }
    }
    seam([[0.014, 1.52], [0.014, 0.8]], 1.5, 0.3);
    seam([[-0.014, 1.52], [-0.014, 0.8]], 1.5, 0.3);
    for (let i = 0; i < 7; i++) button(0, 1.44 - i * 0.075, 5, '#efeae0');
    seam([[0.05, 1.33], [0.05, 1.26], [0.078, 1.245], [0.106, 1.26], [0.106, 1.33], [0.05, 1.33]], 1.5, 0.35);
    // The skin where the collar is open.
    area([[-0.03, 1.52], [0.03, 1.52], [0, 1.44]], look.skin, '#404040');
  } else if (outfit === 'hoodie') {
    seam([[-0.105, 0.93], [-0.075, 1.08], [0.075, 1.08], [0.105, 0.93]], 3, 0.45);
    seam([[-0.17, 0.885], [0.17, 0.885]], 3, 0.4);
  } else if (outfit === 'jumper') {
    // Knitted, with a band across the chest.
    g.fillStyle = 'rgba(255,255,255,0.75)';
    if (look.seed % 2) g.fillRect(0, Y(1.33), size, 26);
    if (look.seed % 2) g.fillRect(0, Y(1.26), size, 10);
    for (let i = 0; i < 128; i++) for (const c of [g, b]) {
      c.fillStyle = c === g ? 'rgba(0,0,0,0.13)' : '#5a5a5a';
      c.fillRect(i * 8, 0, 2, size);
    }
    seam([[-0.17, 0.895], [0.17, 0.895]], 3, 0.35);
  } else {
    // A T-shirt with a badge, a stripe or nothing on it.
    const kind = look.seed % 3;
    g.fillStyle = 'rgba(255,248,232,0.88)';
    g.strokeStyle = 'rgba(255,248,232,0.88)';
    if (kind === 0) {
      g.lineWidth = 7;
      g.beginPath();
      g.arc(X(0), Y(1.27), 40, 0, 7);
      g.stroke();
      g.beginPath();
      for (let i = 0; i < 10; i++) g.lineTo(X(0) + Math.sin((i * Math.PI) / 5) * (i % 2 ? 12 : 30), Y(1.27) - Math.cos((i * Math.PI) / 5) * (i % 2 ? 12 : 30));
      g.fill();
    } else if (kind === 1) for (const y of [1.33, 1.3]) g.fillRect(0, Y(y), size, 14);
    seam([[-0.17, 0.862], [0.17, 0.862]], 1.5, 0.3);
  }
  // The strip of plain cloth.
  const strip = Math.ceil(size * STRIP);
  g.fillStyle = outfit === 'dealer' ? '#f3f1ec' : top;
  g.fillRect(0, size - strip, size, strip);
  b.fillStyle = '#808080';
  b.fillRect(0, size - strip, size, strip);
  // The weave.
  const cell = document.createElement('canvas');
  cell.width = cell.height = 4;
  const weave = cell.getContext('2d')!;
  weave.fillStyle = 'rgba(0,0,0,0.09)';
  weave.fillRect(0, 0, 2, 2);
  weave.fillRect(2, 2, 2, 2);
  g.fillStyle = g.createPattern(cell, 'repeat')!;
  g.fillRect(0, 0, size, size);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  return { map, bump: new THREE.CanvasTexture(relief) };
}
