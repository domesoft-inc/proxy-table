// How the isles look: six-sided lands with small scenery on them, the houses, ships and people, and the
// pictures on the cards. Everything here is measured in sides of a land; the table makes it small.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { COST, DEEDS, GOODS, PIPS, WORKS, shapeOf, type Deed, type IslesMap } from '@proxytable/shared/tables';
import { GOLD, glow, paint, type Kit } from '../floor/kit.js';
import { fitText, painted } from '../floor/paint.js';
import { lines, paper, parchment } from './paper.js';
import { group3, printed, rounded } from './wares.js';

type G = CanvasRenderingContext2D;
type V = readonly [number, number, number];
export const TILE = 0.17;
export const PATH = 0.15;
export const SEA = 0.02;
const throws = (seed: number) => (): number => (seed = (seed * 48271) % 2147483647) / 2147483647;
const darker = (colour: string, by = 0.55): string => `#${new THREE.Color(colour).multiplyScalar(by).getHexString()}`;

// ---- pictures
export const GOOD_COLOURS = ['#2f7a3a', '#c2572c', '#8fce5a', '#e8b530', '#7d8794', '#c05aa8', '#e0a020', '#4a8ad0'] as const;
/** The sign of a good, about 100 wide round the middle. */
export function goodSign(g: G, i: number, x: number, y: number, k: number): void {
  g.save();
  g.translate(x, y);
  g.scale(k, k);
  g.lineJoin = g.lineCap = 'round';
  g.lineWidth = 5;
  g.strokeStyle = '#24140c';
  const shape = (fill: string, draw: () => void): void => {
    g.fillStyle = fill;
    g.beginPath();
    draw();
    g.fill();
    g.stroke();
  };
  const poly = (...p: number[]): void => {
    for (let n = 0; n < p.length; n += 2) g.lineTo(p[n]!, p[n + 1]!);
    g.closePath();
  };
  if (i === 0) for (const [lx, ly] of [[-4, 14], [6, -16]] as const) {
    shape('#8a5228', () => g.roundRect(lx - 40, ly - 14, 76, 28, 14));
    shape('#e8bd7c', () => g.ellipse(lx + 26, ly, 11, 14, 0, 0, 7));
    shape('#b87a3c', () => g.ellipse(lx + 26, ly, 4, 6, 0, 0, 7));
  } else if (i === 1) for (const [bx, by] of [[-24, 20], [22, 20], [-1, -4], [-1, -28]] as const) shape(by > 0 ? '#c2502a' : '#dc6a3c', () => g.roundRect(bx - 22, by - 11, 44, 22, 4));
  else if (i === 2) {
    shape('#3a2c2c', () => g.roundRect(-22, 18, 9, 22, 4));
    shape('#3a2c2c', () => g.roundRect(12, 18, 9, 22, 4));
    shape('#fffaf0', () => {
      for (const [cx, cy, r] of [[-24, 6, 17], [-10, -14, 18], [12, -14, 18], [26, 4, 17], [8, 16, 18], [-10, 16, 18]] as const) {
        g.moveTo(cx + r, cy);
        g.arc(cx, cy, r, 0, 7);
      }
    });
    g.fillStyle = '#fffaf0';
    g.beginPath();
    g.ellipse(0, 1, 30, 20, 0, 0, 7);
    g.fill();
    shape('#4a3a3a', () => g.ellipse(-36, -8, 11, 15, 0.3, 0, 7));
  } else if (i === 3) {
    g.strokeStyle = '#a8741a';
    g.lineWidth = 7;
    for (const lean of [-1, 0, 1]) {
      g.beginPath();
      g.moveTo(0, 44);
      g.quadraticCurveTo(lean * 6, 10, lean * 26, -16);
      g.stroke();
    }
    g.strokeStyle = '#7a4a08';
    g.lineWidth = 3;
    for (const lean of [-1, 0, 1]) for (let n = 0; n < 4; n++) for (const side of [-1, 1]) shape('#f6c838', () => g.ellipse(lean * (16 + n * 5) + side * 6, 2 - n * 13, 5.5, 9, side * 0.5 + lean * 0.3, 0, 7));
  } else if (i === 4) {
    shape('#8a94a2', () => poly(-40, 30, -30, -8, -6, -32, 20, -24, 40, 6, 34, 32));
    shape('#b8c2ce', () => poly(-30, -8, -6, -32, 4, -6, -14, 10));
    shape('#5f6874', () => poly(4, -6, 20, -24, 40, 6, 34, 32, 8, 30));
  } else if (i === 5) {
    shape('#d868b8', () => poly(-36, -18, 24, -30, 38, 24, -24, 36));
    shape('#f29ad8', () => g.roundRect(-40, -30, 68, 17, 8));
    g.strokeStyle = '#ffe0f4';
    g.beginPath();
    g.moveTo(-22, 8);
    g.lineTo(26, -2);
    g.moveTo(-20, 22);
    g.lineTo(30, 12);
    g.stroke();
  } else if (i === 6) {
    for (const [cx, cy] of [[10, 12], [-8, -8]] as const) {
      shape('#f2b824', () => g.arc(cx, cy, 27, 0, 7));
      g.strokeStyle = '#a8700a';
      g.beginPath();
      g.arc(cx, cy, 18, 0, 7);
      g.stroke();
      g.strokeStyle = '#24140c';
    }
    shape('#fff0a8', () => poly(-8, -20, 0, -8, -8, 4, -16, -8));
  } else {
    shape('#fdf3d8', () => poly(-26, -32, 28, -32, 28, 30, -26, 30));
    shape('#e0c890', () => g.roundRect(-36, -40, 70, 15, 7));
    shape('#e0c890', () => g.roundRect(-34, 24, 70, 15, 7));
    g.strokeStyle = '#4a78b0';
    g.beginPath();
    for (const ly of [-12, 0, 12]) {
      g.moveTo(-14, ly);
      g.lineTo(16, ly);
    }
    g.stroke();
  }
  g.restore();
}
let dressed = false;
/** The same signs for the buttons: a class for each, made once from the drawings above. */
export function signs(): void {
  if (dressed) return;
  dressed = true;
  const rules = GOODS.map((_, i) => {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d');
    if (!g || typeof c.toDataURL !== 'function') return '';
    goodSign(g, i, 32, 32, 0.66);
    return `.ct-g${i} { background-image: url(${c.toDataURL()}); }`;
  });
  const style = document.createElement('style');
  style.textContent = rules.join('\n');
  document.head?.append(style);
}
const cached = new Map<string, THREE.Material>();
function look(key: string, make: () => THREE.Material): THREE.Material {
  let m = cached.get(key);
  if (!m) cached.set(key, (m = make()));
  return m;
}
const GROUND: Record<string, [light: string, dark: string]> = {
  T: ['#3f8a42', '#1f5a2c'], C: ['#d2703e', '#93401f'], W: ['#a5dc62', '#6bb03c'], G: ['#f2cb52', '#cf9426'], O: ['#a8b0ba', '#6c747e'], D: ['#f0dca0', '#d2b06a'], L: ['#6cc8e6', '#2f86b8'], $: ['#e8d08a', '#b98a2e'], '?': ['#6a5a9a', '#3a2c66'],
};
/** The ground of a land, seen from above; the number's place in the middle stays plain. */
const ground = (t: string): THREE.Material => look(`ground ${t}`, () => printed(painted(320, 320, (g) => {
  const [light, dark] = GROUND[t]!;
  const random = throws(t.charCodeAt(0) * 31 + 7);
  const fill = g.createRadialGradient(160, 160, 30, 160, 160, 165);
  fill.addColorStop(0, light);
  fill.addColorStop(1, dark);
  g.fillStyle = fill;
  g.fillRect(0, 0, 320, 320);
  g.lineCap = 'round';
  if (t === 'G') {
    g.lineWidth = 5;
    for (let i = -4; i < 42; i++) {
      g.strokeStyle = i % 2 ? 'rgba(150, 96, 16, 0.5)' : 'rgba(255, 240, 160, 0.5)';
      g.beginPath();
      g.moveTo(i * 9 - 30, 320);
      g.quadraticCurveTo(i * 9 + 30, 160, i * 9 - 10, 0);
      g.stroke();
    }
  } else if (t === 'L') {
    g.strokeStyle = 'rgba(255, 255, 255, 0.45)';
    g.lineWidth = 3;
    for (let i = 0; i < 34; i++) {
      const [x, y] = [random() * 320, random() * 320];
      g.beginPath();
      g.moveTo(x - 14, y);
      g.quadraticCurveTo(x, y - 8, x + 14, y);
      g.stroke();
    }
  } else if (t === '$') {
    g.strokeStyle = '#4fb4d8';
    g.lineWidth = 46;
    g.beginPath();
    g.moveTo(-10, 90);
    g.bezierCurveTo(120, 20, 190, 300, 330, 220);
    g.stroke();
    g.strokeStyle = 'rgba(255, 255, 255, 0.5)';
    g.lineWidth = 4;
    g.stroke();
  }
  for (let i = 0; i < (t === 'L' ? 0 : 420); i++) {
    g.fillStyle = random() < 0.5 ? 'rgba(255, 255, 230, 0.16)' : 'rgba(20, 20, 0, 0.14)';
    g.beginPath();
    g.arc(random() * 320, random() * 320, 1 + random() * (t === 'T' || t === 'O' ? 9 : 4), 0, 7);
    g.fill();
  }
  g.strokeStyle = 'rgba(40, 20, 0, 0.28)';
  g.lineWidth = 9;
  g.beginPath();
  for (let i = 0; i < 6; i++) g.lineTo(160 + Math.sin(i * 1.0472) * 157, 160 + Math.cos(i * 1.0472) * 157);
  g.closePath();
  g.stroke();
}), 0.1));
const token = (n: number): THREE.Material => look(`number ${n}`, () => printed(painted(160, 160, (g) => {
  g.clearRect(0, 0, 160, 160);
  rounded(g, 0, 0, 160, 160, 80, '#8a5a24');
  rounded(g, 6, 6, 148, 148, 74, '#fff4d4');
  const best = PIPS[n] === 5;
  g.fillStyle = best ? '#c8141c' : '#26160c';
  fitText(g, String(n), 80, 70, 120, best ? 92 : 78);
  const p = PIPS[n]!;
  for (let i = 0; i < p; i++) {
    g.beginPath();
    g.arc(80 + (i - (p - 1) / 2) * 15, 124, 5.6, 0, 7);
    g.fill();
  }
}), 0.5));
const harbour = (kind: number): THREE.Material => look(`harbour ${kind}`, () => printed(painted(200, 200, (g) => {
  rounded(g, 0, 0, 200, 200, 100, '#5a3214');
  rounded(g, 9, 9, 182, 182, 91, kind === 5 ? '#f4e6c0' : '#fffaf0');
  if (kind < 5) goodSign(g, kind, 100, 76, 1.05);
  g.fillStyle = '#26160c';
  fitText(g, kind === 5 ? '3:1' : '2:1', 100, kind === 5 ? 104 : 148, 150, kind === 5 ? 92 : 58);
}), 0.4));
const shoal = (n: number): THREE.Material => look(`shoal ${n}`, () => printed(painted(180, 180, (g) => {
  rounded(g, 0, 0, 180, 180, 90, '#1c5f86');
  rounded(g, 8, 8, 164, 164, 82, '#bfe9f6');
  fishSign(g, 90, 62, 1.1);
  g.fillStyle = PIPS[n] === 5 ? '#c8141c' : '#0c2c40';
  fitText(g, String(n), 90, 128, 110, 64);
}), 0.4));
export function fishSign(g: G, x: number, y: number, k: number): void {
  g.save();
  g.translate(x, y);
  g.scale(k, k);
  g.fillStyle = '#f08a3c';
  g.strokeStyle = '#3a1c08';
  g.lineWidth = 4;
  g.lineJoin = 'round';
  g.beginPath();
  g.moveTo(22, 0);
  g.lineTo(44, -18);
  g.lineTo(44, 18);
  g.closePath();
  g.fill();
  g.stroke();
  g.beginPath();
  g.ellipse(-6, 0, 34, 19, 0, 0, 7);
  g.fill();
  g.stroke();
  g.fillStyle = '#fff';
  g.beginPath();
  g.arc(-24, -4, 6, 0, 7);
  g.fill();
  g.fillStyle = '#000';
  g.beginPath();
  g.arc(-25, -4, 3, 0, 7);
  g.fill();
  g.restore();
}

// ---- the board
interface Lot { at: V; s?: V; r?: number; c?: string }
/** The same small thing in many places, drawn at one go. */
function many(geometry: THREE.BufferGeometry, material: THREE.Material | THREE.Material[], at: readonly Lot[], shade = true): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(geometry, material, at.length);
  const [m, q, p, k, up] = [new THREE.Matrix4(), new THREE.Quaternion(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(0, 1, 0)];
  at.forEach((it, i) => {
    q.setFromAxisAngle(up, it.r ?? 0);
    mesh.setMatrixAt(i, m.compose(p.set(...it.at), q, k.set(...(it.s ?? [1, 1, 1]))));
    if (it.c) mesh.setColorAt(i, new THREE.Color(it.c));
  });
  mesh.castShadow = shade;
  mesh.receiveShadow = true;
  return mesh;
}
const plain = (key: string, colour = '#ffffff', rough = 0.9): THREE.Material => look(`plain ${key}`, () => new THREE.MeshStandardMaterial({ color: colour, roughness: rough, metalness: 0 }));
const shapes = new Map<string, THREE.BufferGeometry>();
function solid(key: string, make: () => THREE.BufferGeometry): THREE.BufferGeometry {
  let g = shapes.get(key);
  if (!g) shapes.set(key, (g = make()));
  return g;
}
const cone = (r: number, h: number, sides: number): THREE.BufferGeometry => solid(`cone ${r} ${h} ${sides}`, () => new THREE.ConeGeometry(r, h, sides).translate(0, h / 2, 0));
const ball = (): THREE.BufferGeometry => solid('ball', () => new THREE.SphereGeometry(1, 12, 9));
const block = (): THREE.BufferGeometry => solid('block', () => new THREE.BoxGeometry(1, 1, 1));

export interface Plan { map: IslesMap; large: boolean; land: readonly string[]; num: readonly number[]; harbours: readonly { edge: number; kind: number }[]; shoals: readonly { edge: number; num: number }[] }
/** How big a side of a land is on the table, and how far the sea goes each way. */
export function measure(map: IslesMap, large: boolean): { u: number; w: number; h: number } {
  const { hexes } = shapeOf(map, large);
  const w = Math.max(...hexes.map((x) => x.x)) + 0.5;
  const h = Math.max(...hexes.map((x) => x.y)) + 0.32;
  const u = Math.min(0.83 / w, 0.53 / h);
  return { u, w: w * u, h: h * u };
}
function scenery(plan: Plan): THREE.Object3D[] {
  const { hexes } = shapeOf(plan.map, plan.large);
  const lots: Record<string, Lot[]> = {};
  const put = (kind: string, at: V, s: V, r = 0, c?: string): void => void (lots[kind] ??= []).push({ at, s, r, ...(c ? { c } : {}) });
  plan.land.forEach((t, i) => {
    if (t === '.') return;
    const random = throws(i * 977 + t.charCodeAt(0) * 13 + 5);
    const { x, y } = hexes[i]!;
    /** Places round the number, apart from each other, clear of the corners and the edges. */
    const places = (n: number, apart: number, near = 0.4, far = 0.74): [number, number][] => {
      const out: [number, number][] = [];
      for (let k = 0; k < n * 14 && out.length < n; k++) {
        const [a, r] = [random() * Math.PI * 2, near + random() * (far - near)];
        const [px, pz] = [Math.sin(a) * r, Math.cos(a) * r];
        if (Math.abs(px) < 0.7 && out.every(([ox, oz]) => Math.hypot(ox - px, oz - pz) > apart)) out.push([px, pz]);
      }
      return out.map(([px, pz]) => [x + px, y + pz]);
    };
    const grow = (a = 0.8, b = 0.45): number => a + random() * b;
    if (t === 'T') for (const [px, pz] of places(19, 0.15)) {
      const k = grow(0.75, 0.55);
      const c = ['#2c7a3c', '#226a34', '#3a8c44', '#1c5a30'][Math.floor(random() * 4)]!;
      put('pine', [px, TILE + 0.05, pz], [k, k, k], random() * 6, c);
      put('tip', [px, TILE + 0.05 + 0.19 * k, pz], [k, k, k], random() * 6, `#${new THREE.Color(c).lerp(new THREE.Color('#bfe89a'), 0.22).getHexString()}`);
    } else if (t === 'G') for (const [px, pz] of places(64, 0.085, 0.36, 0.8)) put('ear', [px, TILE, pz], [1, grow(0.8, 0.6), 1], random() * 6, ['#f6cf4a', '#e8b42e', '#ffdf74'][Math.floor(random() * 3)]!);
    else if (t === 'W') {
      for (const [px, pz] of places(5, 0.34, 0.46, 0.7)) {
        const [k, r] = [grow(0.9, 0.3), random() * 6];
        put('fleece', [px, TILE + 0.085 * k, pz], [0.105 * k, 0.075 * k, 0.07 * k], r);
        put('face', [px + Math.cos(r) * 0.105 * k, TILE + 0.1 * k, pz - Math.sin(r) * 0.105 * k], [0.038 * k, 0.042 * k, 0.034 * k], r);
      }
      for (const [px, pz] of places(5, 0.3, 0.62, 0.8)) put('bush', [px, TILE + 0.02, pz], [0.08, 0.07, 0.08], 0, '#4f9a3a');
    } else if (t === 'C') {
      for (const [px, pz] of places(5, 0.34, 0.5, 0.68)) put('mound', [px, TILE - 0.02, pz], [0.19 * grow(), 0.15 * grow(), 0.16 * grow()], random() * 6, ['#c8632f', '#b4522a', '#dc7c46'][Math.floor(random() * 3)]!);
      for (const [px, pz] of places(7, 0.24, 0.44, 0.76)) {
        const r = random() * 6;
        for (let n = 0; n < 3; n++) put('brick', [px, TILE + 0.022 + n * 0.042, pz], [0.13 - n * 0.02, 0.038, 0.07], r + n * 0.35, n % 2 ? '#e07c4c' : '#a84422');
      }
    } else if (t === 'O') for (const [px, pz] of places(8, 0.27, 0.48, 0.68)) {
      const k = grow(0.7, 0.75);
      const r = random() * 6;
      put('peak', [px, TILE - 0.01, pz], [k, k, k], r, ['#7f8893', '#6a737e', '#939ca6'][Math.floor(random() * 3)]!);
      put('snow', [px, TILE - 0.01 + 0.262 * k, pz], [k, k, k], r);
    } else if (t === 'D') {
      for (const [px, pz] of places(5, 0.35, 0.48, 0.68)) put('mound', [px, TILE - 0.03, pz], [0.24 * grow(), 0.09 * grow(), 0.15], random() * 6, '#e6cb88');
      for (const [px, pz] of places(4, 0.4, 0.5, 0.72)) {
        put('post', [px, TILE + 0.1, pz], [0.045, 0.22, 0.045], 0, '#4f8a4a');
        put('post', [px + 0.05, TILE + 0.13, pz], [0.085, 0.032, 0.032], 0, '#4f8a4a');
        put('post', [px + 0.085, TILE + 0.16, pz], [0.032, 0.075, 0.032], 0, '#4f8a4a');
      }
    } else if (t === 'L') for (const [px, pz] of places(16, 0.12, 0.6, 0.84)) put('ear', [px, TILE, pz], [0.8, grow(0.9, 0.5), 0.8], 0, random() < 0.3 ? '#8a5a2a' : '#4f9a4a');
    else if (t === '$') for (const [px, pz] of places(13, 0.17, 0.4, 0.76)) put(random() < 0.7 ? 'nugget' : 'rock', [px, TILE + 0.03, pz], [0.07 * grow(), 0.06 * grow(), 0.065 * grow()], random() * 6);
    else if (t === '?') for (const [px, pz] of [...places(11, 0.2, 0.3, 0.72), [x, y] as [number, number]]) put('cloud', [px, TILE + 0.09, pz], [0.24 * grow(), 0.13 * grow(), 0.2 * grow()], random() * 6, ['#e4dcff', '#cfc2f6', '#f4f0ff'][Math.floor(random() * 3)]!);
  });
  const kinds: Record<string, [THREE.BufferGeometry, THREE.Material]> = {
    pine: [cone(0.105, 0.3, 7), plain('leaf')], tip: [cone(0.075, 0.23, 7), plain('leaf')], ear: [cone(0.034, 0.2, 5), plain('leaf')], bush: [ball(), plain('leaf')], mound: [ball(), plain('leaf')], brick: [block(), plain('leaf')], post: [block(), plain('leaf')],
    fleece: [ball(), plain('fleece', '#fffaf0')], face: [ball(), plain('face', '#3a2e30')], peak: [cone(0.2, 0.42, 6), plain('leaf')], snow: [cone(0.0765, 0.162, 6), plain('snow', '#ffffff')],
    nugget: [solid('nugget', () => new THREE.IcosahedronGeometry(1, 0)), look('nugget', () => new THREE.MeshStandardMaterial({ color: '#ffc62e', roughness: 0.45, metalness: 0.35, emissive: '#a86a00', emissiveIntensity: 0.5 }))], rock: [solid('nugget', () => new THREE.IcosahedronGeometry(1, 0)), plain('rock', '#9a8a70')],
    cloud: [ball(), look('cloud', () => new THREE.MeshLambertMaterial({ color: '#ffffff', emissive: '#6a5aa0', emissiveIntensity: 0.35 }))],
  };
  return Object.entries(lots).map(([kind, at]) => many(...kinds[kind]!, at, kind !== 'ear'));
}
/** Sea, lands, numbers and harbours: all that lies still. */
export function board(plan: Plan): THREE.Object3D {
  const { hexes, edges, corners } = shapeOf(plan.map, plan.large);
  const { u, w, h } = measure(plan.map, plan.large);
  return group3((kit) => {
    const [W, H] = [(w * 2) / u, (h * 2) / u];
    const sea = kit.plane(W, H, look('sea', () => printed(painted(1024, 640, (g) => {
      const fill = g.createRadialGradient(512, 320, 60, 512, 320, 620);
      fill.addColorStop(0, '#3fa0c4');
      fill.addColorStop(1, '#1b5f92');
      g.fillStyle = fill;
      g.fillRect(0, 0, 1024, 640);
      const random = throws(99);
      g.lineWidth = 2;
      for (let i = 0; i < 900; i++) {
        g.strokeStyle = `rgba(${random() < 0.6 ? '255, 255, 255' : '0, 40, 80'}, ${0.06 + random() * 0.14})`;
        const [x, y] = [random() * 1024, random() * 640];
        g.beginPath();
        g.moveTo(x, y);
        g.quadraticCurveTo(x + 9, y - 6, x + 18, y);
        g.quadraticCurveTo(x + 27, y + 5, x + 36, y);
        g.stroke();
      }
    }), 0.1)), 0, 0, 0);
    sea.rotation.x = -Math.PI / 2;
    sea.castShadow = false;
    const frame = paint('#6a3c1c', 0.6, 0);
    for (const s of [-1, 1]) {
      kit.box(W + 0.5, 0.34, 0.25, frame, 0, -0.03, s * (H / 2 + 0.12));
      kit.box(0.25, 0.34, H, frame, s * (W / 2 + 0.12), -0.03, 0);
      for (const t of [-1, 1]) kit.cylinder(0.2, 0.2, 0.38, GOLD, s * (W / 2 + 0.12), -0.02, t * (H / 2 + 0.12), 20);
    }
    const isLand = (i: number): boolean => plan.land[i] !== '.';
    const all = hexes.flatMap(({ x, y }, i) => (isLand(i) ? [{ x, y, i }] : []));
    const disc = (r1: number, r2: number, height: number): THREE.BufferGeometry => solid(`hex ${r1} ${r2} ${height}`, () => new THREE.CylinderGeometry(r1, r2, height, 6).translate(0, height / 2, 0));
    kit.to.add(many(disc(1.36, 1.36, 0.008), look('shallows', () => new THREE.MeshLambertMaterial({ color: '#58bcd0', emissive: '#58bcd0', emissiveIntensity: 0.3 })), all.map(({ x, y }) => ({ at: [x, 0.002, y] })), false));
    kit.to.add(many(disc(1.08, 1.2, PATH), plain('sand', '#ecd49a', 1), all.map(({ x, y }) => ({ at: [x, 0, y] }))));
    const side = plain('soil', '#a8783e', 1);
    for (const t of new Set(all.map(({ i }) => plan.land[i]!))) kit.to.add(many(disc(0.91, 0.95, TILE), [side, ground(t), side], all.filter(({ i }) => plan.land[i] === t).map(({ x, y, i }) => ({ at: [x, 0, y], r: (t === '$' || t === 'G' ? (i % 2) * 3 : i % 6) * (Math.PI / 3) })), false));
    kit.to.add(...scenery(plan));
    const coin = solid('coin', () => new THREE.CylinderGeometry(0.3, 0.31, 0.05, 30));
    const face = solid('coin face', () => new THREE.CircleGeometry(0.3, 30).rotateX(-Math.PI / 2));
    const numbered = all.filter(({ i }) => plan.num[i]! > 0);
    if (numbered.length) kit.to.add(many(coin, plain('coin', '#b98a4a'), numbered.map(({ x, y }) => ({ at: [x, TILE + 0.025, y] }))));
    for (const n of new Set(numbered.map(({ i }) => plan.num[i]!))) kit.to.add(many(face, token(n), numbered.filter(({ i }) => plan.num[i] === n).map(({ x, y }) => ({ at: [x, TILE + 0.052, y] })), false));
    // Harbours and shoals lie off the coast, harbours with a jetty to each of their two corners.
    const off = (edge: number, by: number): { x: number; y: number } => {
      const e = edges[edge]!;
      const [a, b] = [corners[e.a]!, corners[e.b]!];
      const shore = hexes[e.hexes.find(isLand) ?? e.hexes[0]!]!;
      const [x, y] = [(a.x + b.x) / 2, (a.y + b.y) / 2];
      const far = Math.hypot(x - shore.x, y - shore.y);
      return { x: x + ((x - shore.x) / far) * by, y: y + ((y - shore.y) / far) * by };
    };
    const planks: Lot[] = [];
    for (const { edge, kind } of plan.harbours) {
      const p = off(edge, 0.58);
      for (const v of [edges[edge]!.a, edges[edge]!.b]) {
        const c = corners[v]!;
        const [dx, dy] = [p.x - c.x, p.y - c.y];
        const long = Math.hypot(dx, dy);
        planks.push({ at: [c.x + dx * 0.5, 0.075, c.y + dy * 0.5], s: [long * 0.92, 0.03, 0.1], r: -Math.atan2(dy, dx) });
        for (const k of [0.35, 0.7]) planks.push({ at: [c.x + dx * k, 0.05, c.y + dy * k], s: [0.04, 0.12, 0.17], r: -Math.atan2(dy, dx) });
      }
      kit.cylinder(0.27, 0.29, 0.1, plain('pier', '#6a3c1c'), p.x, 0.06, p.y, 26);
      const top = kit.mesh(solid('sign', () => new THREE.CircleGeometry(0.28, 30).rotateX(-Math.PI / 2)), harbour(kind), p.x, 0.115, p.y);
      top.castShadow = false;
    }
    if (planks.length) kit.to.add(many(block(), plain('plank', '#9a6a38'), planks));
    for (const { edge, num } of plan.shoals) {
      const p = off(edge, 0.46);
      kit.cylinder(0.24, 0.24, 0.03, plain('buoy', '#1c5f86'), p.x, 0.02, p.y, 26);
      kit.mesh(solid('shoal', () => new THREE.CircleGeometry(0.25, 30).rotateX(-Math.PI / 2)), shoal(num), p.x, 0.038, p.y).castShadow = false;
    }
  });
}

// ---- what the players build
/** One shape of many: a late game has a hundred of these on the table, so each is drawn in one or two goes. */
function fused(build: (kit: Kit) => void): THREE.Object3D {
  const parts = group3(build);
  const by = new Map<THREE.Material, THREE.BufferGeometry[]>();
  const dull = look('dull', () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.65, metalness: 0 }));
  parts.updateMatrixWorld(true);
  parts.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const own = o.material as THREE.MeshStandardMaterial;
    const plainly = own instanceof THREE.MeshStandardMaterial && own.metalness < 0.5 && own.emissive.getHex() === 0;
    const g = (o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone()).applyMatrix4(o.matrixWorld) as THREE.BufferGeometry;
    for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(name)) g.deleteAttribute(name);
    g.clearGroups();
    if (plainly) g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(Array.from({ length: g.attributes.position!.count }, () => own.color.toArray()).flat()), 3));
    const to = plainly ? dull : own;
    by.set(to, [...(by.get(to) ?? []), g]);
  });
  const out = new THREE.Group();
  for (const [material, list] of by) {
    const mesh = new THREE.Mesh(mergeGeometries(list), material);
    mesh.castShadow = mesh.receiveShadow = material === dull;
    out.add(mesh);
  }
  return out;
}
const roof = (kit: Kit, w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number): void => {
  const gable = solid(`roof ${w} ${h} ${d}`, () => {
    const s = new THREE.Shape([new THREE.Vector2(-w / 2, 0), new THREE.Vector2(w / 2, 0), new THREE.Vector2(0, h)]);
    return new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: false }).translate(0, 0, -d / 2);
  });
  kit.mesh(gable, m, x, y, z);
};
const STONE = '#e9e2d0';
/** The beam along the top of a roof: from above it is what makes a house of a box. */
const ridge = (kit: Kit, d: number, colour: string, x: number, y: number, z: number): void => void kit.box(0.045, 0.03, d, paint(colour, 0.8, 0), x, y, z);
export function house(colour: string): THREE.Object3D {
  return fused((kit) => {
    const [main, dark] = [paint(colour, 0.55, 0), paint(darker(colour), 0.7, 0)];
    kit.box(0.34, 0.2, 0.29, main, 0, 0.1, 0);
    roof(kit, 0.44, 0.19, 0.37, dark, 0, 0.19, 0);
    roof(kit, 0.4, 0.172, 0.38, main, 0, 0.212, 0);
    ridge(kit, 0.39, STONE, 0, 0.385, 0);
    for (const x of [-0.19, 0.19]) ridge(kit, 0.39, darker(colour), x, 0.215, 0);
    kit.box(0.06, 0.15, 0.06, paint(STONE, 0.9, 0), 0.1, 0.33, -0.08);
    kit.box(0.08, 0.13, 0.01, paint('#3a2010', 0.9, 0), 0, 0.065, 0.147);
    for (const x of [-0.11, 0.11]) kit.box(0.055, 0.055, 0.01, glow('#ffd98a', 0.8), x, 0.11, 0.147);
  });
}
export function city(colour: string, wall: boolean, great: number): THREE.Object3D {
  return fused((kit) => {
    const [main, dark, stone] = [paint(colour, 0.55, 0), paint(darker(colour), 0.7, 0), paint(STONE, 0.9, 0)];
    kit.cylinder(0.37, 0.4, 0.05, paint('#b8a888', 0.95, 0), 0, 0.025, 0, 8);
    kit.box(0.36, 0.26, 0.3, main, 0.07, 0.16, 0.04);
    roof(kit, 0.42, 0.2, 0.36, dark, 0.07, 0.28, 0.04);
    roof(kit, 0.37, 0.176, 0.37, main, 0.07, 0.305, 0.04);
    ridge(kit, 0.38, STONE, 0.07, 0.482, 0.04);
    kit.cylinder(0.095, 0.11, 0.5, stone, -0.19, 0.27, -0.06, 14);
    kit.cylinder(0.005, 0.145, 0.22, main, -0.19, 0.62, -0.06, 14);
    kit.box(0.13, 0.18, 0.12, stone, 0.12, 0.12, -0.2);
    roof(kit, 0.17, 0.1, 0.15, dark, 0.12, 0.2, -0.2);
    for (const x of [0, 0.14]) kit.box(0.055, 0.075, 0.01, glow('#ffd98a', 0.8), x, 0.17, 0.196);
    if (wall) for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const it = kit.box(0.235, 0.13, 0.07, stone, Math.sin(a) * 0.43, 0.065, Math.cos(a) * 0.43);
      it.rotation.y = a;
      kit.box(0.08, 0.05, 0.072, stone, Math.sin(a) * 0.43, 0.15, Math.cos(a) * 0.43).rotation.y = a;
    }
    if (great >= 0) {
      const of = paint(WORKS[great]!.colour, 0.45, 0.1);
      kit.cylinder(0.15, 0.17, 0.42, GOLD, 0.1, 0.5, 0.02, 20);
      const dome = kit.ball(0.17, of, 0.1, 0.71, 0.02);
      dome.scale.y = 0.8;
      kit.cylinder(0.008, 0.03, 0.2, GOLD, 0.1, 0.93, 0.02, 10);
      kit.ball(0.035, glow('#ffe08a', 1.2), 0.1, 1.04, 0.02);
    }
  });
}
export function road(colour: string): THREE.Object3D {
  return fused((kit) => {
    kit.box(0.7, 0.05, 0.17, paint(darker(colour, 0.42), 0.8, 0), 0, 0.025, 0);
    kit.box(0.68, 0.05, 0.125, paint(colour, 0.5, 0), 0, 0.055, 0);
    for (let i = -2; i <= 2; i++) kit.box(0.018, 0.01, 0.126, paint(darker(colour, 0.6), 0.8, 0), i * 0.13, 0.081, 0);
  });
}
function hull(long: number, wide: number, high: number): THREE.BufferGeometry {
  return solid(`hull ${long} ${wide} ${high}`, () => {
    const g = new THREE.SphereGeometry(0.5, 18, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2).scale(long, high * 2, wide);
    return g.translate(0, high, 0);
  });
}
function sail(kit: Kit, w: number, h: number, m: THREE.Material, x: number, y: number): void {
  const cloth = solid(`sail ${w} ${h}`, () => new THREE.CylinderGeometry(w * 0.62, w * 0.62, h, 12, 1, true, Math.PI / 2 - 0.93, 1.86).translate(-w * 0.4, 0, 0));
  kit.mesh(cloth, m, x, y, 0);
}
const SAIL = (colour: string): THREE.Material => look(`sail ${colour}`, () => new THREE.MeshLambertMaterial({ color: colour, side: THREE.DoubleSide, emissive: colour, emissiveIntensity: 0.25 }));
export function ship(colour: string, black = false): THREE.Object3D {
  return fused((kit) => {
    kit.mesh(hull(0.66, 0.25, 0.15), paint(black ? '#1c1820' : colour, 0.6, 0), 0, 0, 0);
    const deck = kit.cylinder(0.5, 0.5, 0.012, paint(black ? '#3a3038' : '#b98a4e', 0.8, 0), 0, 0.148, 0, 20);
    deck.scale.set(0.62, 1, 0.225);
    kit.cylinder(0.014, 0.018, 0.5, paint('#5a3a1c', 0.8, 0), 0.02, 0.38, 0, 8);
    sail(kit, 0.34, 0.3, SAIL(black ? '#2a2430' : '#fff6e0'), 0.05, 0.42);
    sail(kit, 0.24, 0.1, SAIL(colour), 0.06, 0.63);
    kit.box(0.14, 0.05, 0.16, paint(black ? '#1c1820' : darker(colour, 0.7), 0.6, 0), -0.22, 0.175, 0);
    if (black) for (const s of [-1, 1]) kit.ball(0.022, glow('#ff3a2a', 1.6), -0.3, 0.22, s * 0.05);
  });
}
/** A guard: bright with a raised sword when awake, grey and bowed when asleep; gold studs for the rank. */
export function guard(colour: string, rank: number, awake: boolean): THREE.Object3D {
  return fused((kit) => {
    const [main, steel] = [paint(colour, 0.5, 0), awake ? GOLD : paint('#7c8088', 0.7, 0.1)];
    kit.cylinder(0.2, 0.22, 0.05, paint(darker(colour), 0.7, 0), 0, 0.025, 0, 24);
    if (awake) kit.mesh(solid('wake', () => new THREE.TorusGeometry(0.205, 0.018, 8, 28).rotateX(Math.PI / 2)), glow('#ffe58a', 1.2), 0, 0.055, 0);
    kit.cylinder(0.075, 0.13, 0.26, main, 0, 0.18, 0, 14);
    kit.ball(0.085, steel, 0, 0.37, 0);
    kit.cylinder(0.01, 0.05, 0.1, main, 0, 0.47, 0, 10);
    const shield = kit.cylinder(0.1, 0.1, 0.025, main, -0.08, 0.2, 0.12, 20);
    shield.rotation.x = Math.PI / 2;
    for (let i = 0; i < rank; i++) kit.ball(0.03, GOLD, -0.08 + (i - (rank - 1) / 2) * 0.062, 0.2, 0.135);
    if (awake) {
      kit.box(0.022, 0.34, 0.012, paint('#eef4fa', 0.4, 0.2), 0.13, 0.42, 0.04);
      kit.box(0.1, 0.02, 0.02, GOLD, 0.13, 0.27, 0.04);
    }
  });
}
export function robber(): THREE.Object3D {
  return fused((kit) => {
    const cloak = paint('#2a2230', 0.9, 0);
    kit.cylinder(0.19, 0.2, 0.04, paint('#120e16', 0.8, 0), 0, 0.02, 0, 24);
    kit.cylinder(0.07, 0.17, 0.4, cloak, 0, 0.23, 0, 16);
    kit.ball(0.105, cloak, 0, 0.48, 0);
    kit.cylinder(0.005, 0.085, 0.14, cloak, 0, 0.58, -0.015, 14);
    kit.ball(0.062, paint('#08060a', 1, 0), 0, 0.475, 0.055);
    for (const s of [-1, 1]) kit.ball(0.014, glow('#ffb02e', 2), s * 0.027, 0.485, 0.11);
    kit.ball(0.07, paint('#a8783e', 0.9, 0), -0.13, 0.3, -0.06);
  });
}
export function stall(): THREE.Object3D {
  return fused((kit) => {
    kit.box(0.26, 0.12, 0.18, paint('#8a5228', 0.8, 0), 0, 0.1, 0);
    for (const x of [-0.12, 0.12]) kit.box(0.02, 0.3, 0.02, paint('#5a3418', 0.8, 0), x, 0.2, 0);
    for (let i = 0; i < 5; i++) kit.box(0.066, 0.02, 0.27, paint(i % 2 ? '#fff6e0' : '#e8b92c', 0.7, 0), -0.132 + i * 0.066, 0.36, 0).rotation.x = 0.2;
    for (const [x, c] of [[-0.07, '#d8343c'], [0, '#f4d02c'], [0.07, '#3da351']] as const) kit.ball(0.035, paint(c, 0.6, 0), x, 0.18, 0.04);
  });
}

// ---- cards and papers
/** A card of goods with how many there are of it. */
export function goodCard(i: number, n: number): THREE.Object3D {
  return paper(0.14, 0.092, 330, (g, w, h) => {
    const c = GOOD_COLOURS[i]!;
    const back = g.createLinearGradient(0, 0, 0, h);
    back.addColorStop(0, '#fff8e4');
    back.addColorStop(1, c);
    g.fillStyle = back;
    g.beginPath();
    g.roundRect(3, 3, w - 6, h - 6, 20);
    g.fill();
    g.strokeStyle = i > 4 ? '#d8a83a' : darker(c, 0.75);
    g.lineWidth = 9;
    g.stroke();
    goodSign(g, i, w * 0.64, h * 0.52, 1.75);
    if (n < 1) return;
    g.fillStyle = '#1a1014';
    g.beginPath();
    g.arc(54, h / 2, 42, 0, 7);
    g.fill();
    g.fillStyle = '#ffe9b0';
    fitText(g, String(n), 54, h / 2 + 3, 64, 66);
  });
}
/** What the last roll brought somebody. */
export function gain(goods: readonly number[], fish: number): THREE.Object3D {
  const list = goods.flatMap((n, i) => (n ? [[i, n] as const] : []));
  const all = list.length + (fish ? 1 : 0);
  return paper(0.07 * all, 0.05, 100 * all, (g, _, h) => {
    rounded(g, 1, 1, 100 * all - 2, h - 2, 26, 'rgba(255, 246, 220, 0.94)');
    list.forEach(([i, n], k) => {
      goodSign(g, i, k * 100 + 34, h / 2, 0.58);
      g.fillStyle = '#26160c';
      fitText(g, `${n}`, k * 100 + 78, h / 2 + 2, 30, 46);
    });
  });
}
export const DECKS = ['#e8b92c', '#3d7fe0', '#3fae5a'] as const;
/** A card with a name on it, and how many of them. */
export function nameCard(words: string, colour: string, n: number, on: boolean): THREE.Object3D {
  return paper(0.16, 0.084, 400, (g, w, h) => {
    parchment(g, w, h, 18);
    rounded(g, 8, 8, w - 16, 30, 12, colour);
    if (on) {
      g.strokeStyle = '#1f8fff';
      g.lineWidth = 14;
      g.beginPath();
      g.roundRect(7, 7, w - 14, h - 14, 18);
      g.stroke();
    }
    g.fillStyle = '#2b1a10';
    lines(g, n > 1 ? `${words} ×${n}` : words, w / 2, h * 0.58, w - 40, 52, 2, 'Georgia, serif');
  });
}
export const deedColour = (kind: Deed): string => DECKS[DEEDS[kind].deck]!;
/** What everything costs. */
export function costs(cities: boolean, sea: boolean, fish: boolean): THREE.Object3D {
  const rows: [string, readonly number[]][] = [['Road', COST.road], ...(sea ? [['Ship', COST.ship] as [string, readonly number[]]] : []), ['House', COST.house], ['City', COST.city], ...(cities ? ([['Wall', COST.wall], ['Guard', COST.guard], ['Wake guard', COST.wake], ['Raise guard', COST.raise]] as [string, readonly number[]][]) : [['Card', COST.card] as [string, readonly number[]]])];
  const tail = fish ? 1 : 0;
  const step = 62;
  return paper(0.24, (0.24 * (70 + (rows.length + tail) * step)) / 480, 480, (g, w, h) => {
    parchment(g, w, h, 20);
    g.fillStyle = '#7a1420';
    fitText(g, 'WHAT IT COSTS', w / 2, 38, w - 60, 40);
    rows.forEach(([name, cost], r) => {
      const y = 92 + r * step;
      g.fillStyle = '#2b1a10';
      g.font = '800 33px Georgia, serif';
      g.textAlign = 'left';
      g.textBaseline = 'middle';
      g.fillText(name, 26, y);
      const list = cost.flatMap((n, i) => Array<number>(n).fill(i));
      list.forEach((i, k) => goodSign(g, i, w - 36 - (list.length - 1 - k) * 47, y, 0.47));
    });
    if (fish) {
      const y = 92 + rows.length * step;
      fishSign(g, 46, y, 0.6);
      g.fillStyle = '#2b1a10';
      g.textAlign = 'left';
      g.font = '800 26px Georgia, serif';
      g.fillText('2 chase · 3 steal · 4 good', 82, y - 13);
      g.fillText('5 road · 7 card', 82, y + 15);
    }
  });
}
/** The three works of a player's cities, and which die brings cards. */
export function worksSheet(at: readonly number[]): THREE.Object3D {
  return paper(0.24, 0.17, 480, (g, w, h) => {
    parchment(g, w, h, 20);
    WORKS.forEach((work, r) => {
      const y = 12 + r * ((h - 20) / 3);
      const high = (h - 20) / 3 - 8;
      rounded(g, 12, y, 104, high, 12, work.colour);
      goodSign(g, work.good, 64, y + high * 0.38, 0.72);
      g.fillStyle = '#fff';
      fitText(g, work.name, 64, y + high * 0.84, 92, 24);
      for (let k = 0; k < 5; k++) {
        const x = 124 + k * 68;
        rounded(g, x, y, 62, high, 10, k < at[r]! ? work.colour : 'rgba(90, 60, 30, 0.16)');
        g.fillStyle = k < at[r]! ? '#ffffff' : 'rgba(60, 36, 12, 0.75)';
        fitText(g, k < at[r]! ? '✓' : String(k + 1), x + 31, y + high / 2 + 2, 50, 44);
        if (k === 2 || k === 3) {
          g.fillStyle = '#7a1420';
          fitText(g, k === 2 ? 'gift' : '+2', x + 31, y + high - 12, 54, 21);
        }
      }
    });
  });
}
/** The raiders' way to the isles. */
export function raidStrip(at: number, raiders: number, guards: number): THREE.Object3D {
  return paper(0.24, 0.085, 480, (g, w, h) => {
    rounded(g, 2, 2, w - 4, h - 4, 20, '#173e5e');
    for (let i = 0; i <= 7; i++) {
      g.fillStyle = i === 7 ? '#c8242c' : i <= at ? '#ffd23f' : 'rgba(255, 255, 255, 0.25)';
      g.beginPath();
      g.arc(38 + i * 57, 50, i === 7 ? 24 : 15, 0, 7);
      g.fill();
    }
    g.fillStyle = guards >= raiders ? '#8dffa8' : '#ffb0a0';
    fitText(g, `Raiders ${raiders} · Guards ${guards}`, w / 2, 128, w - 40, 42);
  });
}
/** The third die: what it shows is on top. */
export function gateDie(side: number): THREE.Object3D {
  const top = look(`gate ${side}`, () => printed(painted(128, 128, (g) => {
    g.fillStyle = side < 3 ? WORKS[side]!.colour : '#1c1a24';
    g.fillRect(0, 0, 128, 128);
    if (side < 3) goodSign(g, WORKS[side]!.good, 64, 64, 1);
    else {
      g.fillStyle = '#f2ecd8';
      g.beginPath();
      g.moveTo(18, 74);
      g.quadraticCurveTo(64, 122, 110, 74);
      g.closePath();
      g.fill();
      g.fillStyle = '#d8242c';
      g.fillRect(40, 22, 44, 42);
      g.fillStyle = '#f2ecd8';
      g.fillRect(60, 18, 6, 58);
    }
  }), 0.5));
  const rest = plain('gate', '#fff6e0', 0.5);
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.07, 0.07), [rest, rest, top, rest, rest, rest]);
  mesh.castShadow = true;
  return new THREE.Group().add(mesh);
}
