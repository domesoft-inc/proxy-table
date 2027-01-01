// Fortune's Road: a road that winds through little hills, a car for each player that fills up on the way,
// and a wheel to spin.
import * as THREE from 'three';
import { GOALS, LIVES, ROADS, STOPS, has, type LifeId, type LifeView, type Place, type Road } from '@proxytable/shared/tables';
import { button, make } from '../../progress/ui.js';
import { GOLD, WOOD, glow, paint } from '../floor/kit.js';
import { fitText, painted } from '../floor/paint.js';
import { clack, deny, flip, plop, register, rise, tick, uncover } from '../sound.js';
import { lines, paper, parchment } from './paper.js';
import type { Thing, V3 } from './pieces.js';
import { COLOURS, around, boxFrom, fromAbove, fromSeat, ring, tag, type Part, type Seen, type TableSet } from './set.js';
import { TOP, group3, laid, rounded, roundTable } from './wares.js';

/** One step of the board's field, 100 by 60 of them. */
const U = 0.0166;
const [W, H] = [100 * U, 60 * U];
const DECK = TOP + 0.02;
const PX = 26;
const R = 1.27;
const place = around(1.76);
const [LEFT, RIGHT] = [-W / 2 - 0.185, W / 2 + 0.185];
const WAYS: Record<Road, readonly (readonly [number, number])[]> = {
  school: [[4, 56], [4, 45], [13, 39.5], [25, 43]],
  work: [[9, 57], [20, 57], [30, 53], [28, 45]],
  first: [[27, 40], [22, 33], [11, 32], [4, 25], [5, 13], [12, 6], [22, 8.5]],
  family: [[25, 7], [31, 4], [42, 3.5], [54, 4], [63, 7.5]],
  open: [[25, 11.5], [34, 17.5], [47, 17], [57, 14], [64, 10]],
  middle: [[67, 8], [82, 4.5], [94.5, 7.5], [94.5, 18], [84, 21.5], [71, 20], [58, 25], [45, 25], [35.5, 31]],
  calm: [[35, 35], [36.5, 42], [41, 50], [52, 56], [68, 55]],
  wild: [[38, 34], [47, 36], [55, 42], [61, 48], [69, 51]],
  last: [[73, 53], [85, 56], [95, 51], [94, 42], [83, 42], [71, 41], [64, 34], [74, 30], [85, 31.5], [95, 28]],
};
interface Spot { x: number; y: number; /** The way on, as an angle on the field. */ a: number }
const spots = new Map<Road, Spot[]>();
function road(name: Road): Spot[] {
  let out = spots.get(name);
  if (!out) {
    const curve = new THREE.CatmullRomCurve3(WAYS[name].map(([x, y]) => new THREE.Vector3(x, 0, y)), false, 'centripetal');
    const n = ROADS[name].length;
    // The first is the place before the first space.
    out = Array.from({ length: n + 1 }, (_, i) => {
      const t = i ? (i - 0.5) / n : 0;
      const [p, d] = [curve.getPointAt(t), curve.getTangentAt(t)];
      return { x: p.x, y: p.z, a: Math.atan2(d.z, d.x) };
    });
    spots.set(name, out);
  }
  return out;
}
const spotOf = (p: Place): Spot => road(p.road)[p.i + 1]!;
const LOOK: Record<string, readonly [colour: string, sign: string]> = {
  P: ['#3dae5a', '💰'], E: ['#4a90e2', '📜'], K: ['#ff9ac2', '🍼'], W: ['#ff7ab0', '👶'], L: ['#9a5be0', '🎲'], D: ['#e0503c', '⚔️'], T: ['#8a8f9c', '🏛️'], H: ['#2fc0c0', '🌴'], S: ['#7cc642', '🍀'], R: ['#f0b52c', '📈'], F: ['#b0734a', '📦'], A: ['#f08a3c', '🐾'],
  G: ['#ffd84a', '⭐'], X: ['#3a2a5c', '⚡'], J: ['#d8302c', '🎓'], M: ['#d8302c', '💍'], C: ['#d8302c', '🔀'], B: ['#d8302c', '🏠'], Z: ['#d8302c', '🏁'],
};
const EMOJI = '"Segoe UI Emoji", "Noto Color Emoji", "Apple Color Emoji", sans-serif';
interface Style { ground: [string, string]; water: string; road: string; tree: [string, string]; walls: string[]; roofs: string[]; hill: string; cap: string; wood: string }
const STYLE: Record<LifeId, Style> = {
  town: { ground: ['#9fd36a', '#5fa84a'], water: '#5ab4e0', road: '#4a4a55', tree: ['#3f9a44', '#6cc04a'], walls: ['#fff2d8', '#ffd9c8', '#d8ecff', '#fff0a8'], roofs: ['#c8503c', '#3d6fb0', '#7a4a8a', '#4a8a5c'], hill: '#7cbc54', cap: '#a8dc7c', wood: '#8a5a34' },
  realm: { ground: ['#a8b88a', '#6c8468'], water: '#4a86a8', road: '#6a5a48', tree: ['#2c5a48', '#41765a'], walls: ['#b8b0a4', '#a89c8c', '#c8bca4'], roofs: ['#5a4434', '#46505c', '#6a3a30'], hill: '#7c8a84', cap: '#f4f8ff', wood: '#5a3c28' },
  league: { ground: ['#e8b070', '#b87440'], water: '#3a78b8', road: '#2c2c38', tree: ['#3a8a58', '#58a868'], walls: ['#f4f4f8', '#ffd8a0', '#c8d4ec'], roofs: ['#d8502c', '#2c50a8', '#6a2c90', '#1c1c28'], hill: '#c88850', cap: '#f0c890', wood: '#6a4428' },
};
const NAMES: readonly [x: number, y: number, which: number][] = [[12.5, 44, 0], [18, 52.7, 1], [44, 8.4, 2], [45, 12.9, 3], [51.5, 50.6, 4], [49, 31.4, 5]];
const throws = (seed: number) => (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
type G = CanvasRenderingContext2D;
function drawBoard(g: G, id: LifeId): void {
  const style = STYLE[id];
  const [w, h] = [100 * PX, 60 * PX];
  const ground = g.createRadialGradient(w * 0.5, h * 0.45, h * 0.1, w * 0.5, h * 0.5, w * 0.62);
  ground.addColorStop(0, style.ground[0]);
  ground.addColorStop(1, style.ground[1]);
  g.fillStyle = ground;
  g.fillRect(0, 0, w, h);
  const random = throws(31);
  for (let i = 0; i < 700; i++) {
    g.fillStyle = random() < 0.5 ? 'rgba(255, 255, 255, 0.07)' : 'rgba(0, 30, 0, 0.06)';
    g.beginPath();
    g.ellipse(random() * w, random() * h, 10 + random() * 60, 6 + random() * 24, random() * 3, 0, 7);
    g.fill();
  }
  // A lake in the middle of it all.
  g.beginPath();
  g.ellipse(30 * PX, 25 * PX, 6.5 * PX, 4 * PX, -0.3, 0, 7);
  g.fillStyle = style.water;
  g.fill();
  g.strokeStyle = 'rgba(255, 255, 255, 0.55)';
  g.lineWidth = 8;
  g.stroke();
  const along = (name: Road, width: number, colour: string): void => {
    g.strokeStyle = colour;
    g.lineWidth = width * PX;
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.beginPath();
    const curve = new THREE.CatmullRomCurve3(WAYS[name].map(([x, y]) => new THREE.Vector3(x, 0, y)), false, 'centripetal');
    for (const p of curve.getSpacedPoints(90)) g.lineTo(p.x * PX, p.z * PX);
    g.stroke();
  };
  const joins: readonly (readonly [Road, Road])[] = [['school', 'first'], ['work', 'first'], ['first', 'family'], ['first', 'open'], ['family', 'middle'], ['open', 'middle'], ['middle', 'calm'], ['middle', 'wild'], ['calm', 'last'], ['wild', 'last']];
  for (const [width, colour] of [[6.4, 'rgba(0, 0, 0, 0.16)'], [5.6, '#fff6e0'], [5, style.road]] as const) {
    for (const [a, b] of joins) {
      const [p, q] = [WAYS[a].at(-1)!, WAYS[b][0]!];
      g.strokeStyle = colour;
      g.lineWidth = width * PX;
      g.beginPath();
      g.moveTo(p[0] * PX, p[1] * PX);
      g.lineTo(q[0] * PX, q[1] * PX);
      g.stroke();
    }
    for (const name of Object.keys(ROADS) as Road[]) along(name, width, colour);
  }
  for (const name of Object.keys(ROADS) as Road[]) [...ROADS[name]].forEach((what, i) => {
    const { x, y, a } = road(name)[i + 1]!;
    const [colour, sign] = LOOK[what]!;
    const stop = STOPS.includes(what);
    g.save();
    g.translate(x * PX, y * PX);
    g.rotate(a);
    const d = stop ? 4.7 : 3.9;
    rounded(g, (-d / 2) * PX, -2.1 * PX, d * PX, 4.2 * PX, 16, colour);
    g.strokeStyle = stop ? '#fff' : 'rgba(255, 255, 255, 0.65)';
    g.lineWidth = stop ? 9 : 4;
    g.beginPath();
    g.roundRect((-d / 2) * PX, -2.1 * PX, d * PX, 4.2 * PX, 16);
    g.stroke();
    g.rotate(-a);
    g.font = `${(stop ? 2.5 : 2.3) * PX}px ${EMOJI}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = '#fff';
    g.fillText(sign, 0, 3);
    g.restore();
  });
  for (const [x, y, which] of NAMES) {
    g.font = `800 ${1.75 * PX}px Georgia, serif`;
    const words = LIVES[id].ways[which]!;
    const wide = Math.min(g.measureText(words).width + 40, 15 * PX);
    rounded(g, x * PX - wide / 2, (y - 1.35) * PX, wide, 2.7 * PX, 14, 'rgba(24, 14, 10, 0.78)');
    g.fillStyle = '#ffe9b0';
    fitText(g, words, x * PX, y * PX + 2, wide - 24, 1.75 * PX);
  }
}
/** The same small thing in many places. */
function many(geometry: THREE.BufferGeometry, at: readonly { x: number; y: number; z: number; s?: readonly [number, number, number]; r?: number; c: string }[], rough = 0.9): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(geometry, new THREE.MeshStandardMaterial({ roughness: rough, metalness: 0 }), at.length);
  const [m, q, p, k] = [new THREE.Matrix4(), new THREE.Quaternion(), new THREE.Vector3(), new THREE.Vector3()];
  at.forEach((it, i) => {
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), it.r ?? 0);
    mesh.setMatrixAt(i, m.compose(p.set(it.x, it.y, it.z), q, k.set(...(it.s ?? [1, 1, 1]))));
    mesh.setColorAt(i, new THREE.Color(it.c));
  });
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}
function scenery(id: LifeId): THREE.Object3D {
  const style = STYLE[id];
  const random = throws(id.length * 97 + 5);
  const all = (Object.keys(ROADS) as Road[]).flatMap((name) => road(name));
  const taken: { x: number; y: number; r: number }[] = [...all.map((p) => ({ ...p, r: 3.5 })), ...NAMES.map(([x, y]) => ({ x: x - 4, y, r: 3 })), ...NAMES.map(([x, y]) => ({ x: x + 4, y, r: 3 })), { x: 30, y: 25, r: 7 }, { x: 14, y: 47, r: 5 }, { x: 89.5, y: 36.5, r: 4 }];
  const free = (r: number): { x: number; y: number } | null => {
    for (let k = 0; k < 60; k++) {
      const [x, y] = [1.5 + random() * 97, 1.5 + random() * 57];
      if (taken.every((t) => Math.hypot(t.x - x, t.y - y) > t.r + r)) {
        taken.push({ x, y, r });
        return { x, y };
      }
    }
    return null;
  };
  const world = (p: { x: number; y: number }): { x: number; z: number } => ({ x: (p.x - 50) * U, z: (p.y - 30) * U });
  const pick = (from: readonly string[]): string => from[Math.floor(random() * from.length)]!;
  const out = new THREE.Group();
  type Lot = Parameters<typeof many>[1][number];
  const [hills, caps, walls, roofs, trunks, crowns]: Lot[][] = [[], [], [], [], [], []];
  for (let i = 0; i < 9; i++) {
    const p = free(3.2);
    if (!p) continue;
    const { x, z } = world(p);
    const s = 0.7 + random() * 0.5;
    const r = random() * 6;
    hills!.push({ x, y: 0.024 * s, z, s: [s, s, s], r, c: style.hill });
    caps!.push({ x, y: 0.0402 * s, z, s: [s, s, s], r, c: style.cap });
  }
  for (let i = 0; i < 24; i++) {
    const p = free(1.7);
    if (!p) continue;
    const { x, z } = world(p);
    const r = Math.floor(random() * 4) * 1.5708 + 0.2;
    const tall = 0.7 + random() * (id === 'league' ? 1.8 : 0.5);
    walls!.push({ x, y: 0.011 * tall, z, s: [1, tall, 1], r, c: pick(style.walls) });
    roofs!.push({ x, y: 0.022 * tall + 0.0068, z, r: r + Math.PI / 4, c: pick(style.roofs) });
  }
  for (let i = 0; i < 130; i++) {
    const p = free(0.7);
    if (!p) continue;
    const { x, z } = world(p);
    const s = 0.7 + random() * 0.6;
    trunks!.push({ x, y: 0.004, z, c: style.wood });
    crowns!.push({ x, y: 0.007 + 0.014 * s, z, s: [s, s, s], c: pick(style.tree) });
  }
  out.add(many(new THREE.ConeGeometry(0.052, 0.048, 7), hills!), many(new THREE.ConeGeometry(0.0185, 0.0175, 7), caps!), many(new THREE.BoxGeometry(0.03, 0.022, 0.026), walls!), many(new THREE.ConeGeometry(0.0245, 0.0136, 4), roofs!));
  out.add(many(new THREE.CylinderGeometry(0.0022, 0.0028, 0.009, 6), trunks!), many(id === 'realm' ? new THREE.ConeGeometry(0.0105, 0.03, 8) : new THREE.IcosahedronGeometry(0.0115, 1), crowns!));
  // What waits at the end of the road.
  out.add(group3((kit) => {
    const at = world({ x: 89.5, y: 36.5 });
    const [wall, roof] = [paint(style.walls[0]!, 0.8, 0), paint(style.roofs[0]!, 0.7, 0)];
    if (id === 'league') {
      kit.cylinder(0.06, 0.052, 0.034, wall, at.x, 0.017, at.z, 28);
      kit.cylinder(0.064, 0.06, 0.008, roof, at.x, 0.038, at.z, 28);
      const dome = kit.ball(0.056, paint('#f4f4f8', 0.6, 0), at.x, 0.036, at.z);
      dome.scale.y = 0.42;
    } else {
      kit.box(0.085, 0.036, 0.05, wall, at.x, 0.018, at.z);
      const top = kit.mesh(new THREE.ConeGeometry(0.058, 0.03, 4), roof, at.x, 0.051, at.z);
      top.rotation.y = Math.PI / 4;
      top.scale.set(1.15, 1, 0.72);
      for (const side of [-1, 1]) {
        kit.cylinder(0.014, 0.014, id === 'realm' ? 0.07 : 0.048, wall, at.x + side * 0.044, id === 'realm' ? 0.035 : 0.024, at.z + 0.012, 14);
        kit.mesh(new THREE.ConeGeometry(0.0175, 0.03, 14), roof, at.x + side * 0.044, id === 'realm' ? 0.085 : 0.063, at.z + 0.012);
      }
      kit.box(0.014, 0.02, 0.002, paint('#5a3418', 0.9, 0), at.x, 0.01, at.z + 0.026);
    }
    for (let i = 0; i < 4; i++) kit.ball(0.0035, glow('#ffdf7a', 1.2), at.x - 0.045 + i * 0.03, 0.02, at.z + 0.03);
  }));
  return out;
}
/** Each car carries who is in it: the driver, a partner, and as many children as there are seats. */
function car(seat: number, partner: boolean, kids: number, id: LifeId): THREE.Object3D {
  return group3((kit) => {
    const colour = paint(COLOURS[seat]!, 0.35, 0.1);
    const dark = paint('#1e1e26', 0.7, 0);
    const wheel = id === 'realm' ? paint('#6a4428', 0.8, 0) : dark;
    if (id === 'realm') {
      kit.box(0.062, 0.012, 0.031, colour, 0, 0.013, 0);
      for (const side of [-1, 1]) kit.box(0.062, 0.011, 0.003, colour, 0, 0.0225, side * 0.0155);
      kit.box(0.003, 0.014, 0.031, colour, -0.031, 0.024, 0);
      for (const side of [-1, 1]) kit.cylinder(0.0016, 0.0016, 0.024, paint('#6a4428', 0.8, 0), 0.042, 0.011, side * 0.007, 8).rotation.z = Math.PI / 2;
    } else {
      kit.box(0.068, 0.0115, 0.032, colour, 0, 0.0115, 0);
      const nose = kit.cylinder(0.016, 0.016, 0.0115, colour, 0.033, 0.0115, 0, 18);
      nose.scale.x = 0.6;
      for (const side of [-1, 1]) {
        kit.box(0.046, 0.0055, 0.003, colour, -0.011, 0.0195, side * 0.0145);
        kit.ball(0.0034, glow('#fff4c0', 1), 0.041, 0.013, side * 0.009);
      }
      const glass = kit.box(0.0018, 0.011, 0.027, paint('#cfeaff', 0.2, 0.1), 0.0165, 0.022, 0);
      glass.rotation.z = 0.35;
    }
    for (const x of [-0.02, 0.021]) for (const side of [-1, 1]) {
      kit.cylinder(id === 'realm' ? 0.0098 : 0.0074, id === 'realm' ? 0.0098 : 0.0074, 0.005, wheel, x, id === 'realm' ? 0.0098 : 0.0074, side * 0.0165, 16).rotation.x = Math.PI / 2;
      kit.cylinder(0.003, 0.003, 0.0056, GOLD, x, id === 'realm' ? 0.0098 : 0.0074, side * 0.0165, 10).rotation.x = Math.PI / 2;
    }
    const peg = (x: number, z: number, high: number, shirt: string, skin: string): void => {
      const body = paint(shirt, 0.7, 0);
      kit.cylinder(0.0035, 0.0052, high, body, x, 0.017 + high / 2, z, 12);
      kit.ball(0.0054, paint(skin, 0.7, 0), x, 0.0205 + high, z);
    };
    peg(0.007, -0.0068, 0.013, '#fff8ec', '#f0c8a0');
    if (partner) peg(0.007, 0.0068, 0.013, '#ffc2dc', '#c98e62');
    for (let i = 0; i < Math.min(4, kids); i++) peg(-0.009 - Math.floor(i / 2) * 0.0135, i % 2 ? 0.0068 : -0.0068, 0.0075, ['#7ad0ff', '#ffd84a', '#a8f08a', '#ff9a7a'][i]!, ['#f0c8a0', '#c98e62', '#e8b888', '#a8704a'][i]!);
  });
}
const WEDGES = ['#e0503c', '#f08a2c', '#f4cc2c', '#7cc642', '#2fae6a', '#2fc0c0', '#3d8bff', '#6a5be0', '#b05be0', '#ff6bb0'];
const wheelFace = (g: G): void => {
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 - Math.PI / 2;
    g.fillStyle = WEDGES[i]!;
    g.beginPath();
    g.moveTo(300, 300);
    g.arc(300, 300, 296, a - Math.PI / 10, a + Math.PI / 10);
    g.fill();
    g.strokeStyle = '#fff6e0';
    g.lineWidth = 5;
    g.stroke();
    g.save();
    g.translate(300, 300);
    g.rotate(a + Math.PI / 2);
    g.fillStyle = '#fff';
    g.strokeStyle = '#2b1a10';
    g.font = '900 84px system-ui, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineWidth = 10;
    g.strokeText(String(i + 1), 0, -214);
    g.fillText(String(i + 1), 0, -214);
    g.restore();
  }
};
const money = (n: number): string => `${n < 0 ? '−' : ''}$${Math.abs(n)}K`;
/** What a player has, a line for each: shown as their sheet, or added up at the end. */
function sheet(s: Seen<LifeView>, seat: number): [string, string][] {
  const d = s.v.drivers[seat]!;
  if (s.v.ends) return [...s.v.ends[seat]!.parts.map(([what, n]): [string, string] => [what, money(n)]), ['all together', money(s.v.ends[seat]!.total)]];
  const out: [string, string][] = [['💵', `${money(d.cash)}${d.loans ? `, owes ${d.loans} ${d.loans > 1 ? 'loans' : 'loan'}` : ''}`], ['💼', d.job ? `${d.job.name}, ${money(d.job.salary)}` : 'No job yet']];
  if (d.job) out.push(['🎯', `${money(20)} when you spin ${d.job.lucky}`]);
  if (d.home) out.push(['🏠', d.home.name]);
  if (d.partner || d.kids) out.push(['👪', [d.partner ? 'Partner' : '', d.kids ? `${d.kids} ${d.kids > 1 ? 'children' : 'child'}` : ''].filter(Boolean).join(', ')]);
  if (d.numbers.length) out.push(['🍀', `Lucky ${d.numbers.join(', ')}`]);
  if (d.memories.length) out.push(['🌴', `${d.memories.length} ${d.memories.length > 1 ? 'memories' : 'memory'}`]);
  if (d.pets.length) out.push(['🐾', d.pets.join(', ')]);
  if (has(s.v, 'fame')) out.push(['⭐', `${d.stars} of 5 stars`]);
  for (const g of d.goals) if (g >= 0) out.push(['🏆', `${GOALS[g]!.name}: ${money(GOALS[g]!.worth)}`]);
  return out;
}
const onBoard = (yaw: number, x: number, y: number, up = 0): V3 => {
  const p = ring(yaw, (y - 30) * U, (x - 50) * U);
  return [p.x, DECK + up, p.z];
};

export const LIFE_SET: TableSet<LifeView> = {
  kind: 'life',
  colours: COLOURS,
  build: (kit) => roundTable(kit, R, '#3a2a5a', 6),
  make(shape) {
    if (shape.startsWith('tag:')) return tag(shape);
    const cut = shape.indexOf(':');
    const [what, rest] = [shape.slice(0, cut), shape.slice(cut + 1)];
    if (what === 'board') return group3((kit) => {
      kit.box(W + 0.05, 0.018, H + 0.05, WOOD, 0, -0.011, 0);
      for (const x of [-1, 1]) for (const z of [-1, 1]) kit.cylinder(0.022, 0.022, 0.022, GOLD, x * (W / 2 + 0.014), -0.008, z * (H / 2 + 0.014), 18);
      laid(kit, painted(100 * PX, 60 * PX, (g) => drawBoard(g, rest as LifeId)), W, H, 0, 0, 0, 0.1);
      kit.to.add(scenery(rest as LifeId));
    });
    if (what === 'car') {
      const [seat, partner, kids, id] = rest.split(':');
      return car(Number(seat), partner === '1', Number(kids), id as LifeId);
    }
    if (what === 'wheel') return group3((kit) => {
      const face = new THREE.MeshStandardMaterial({ map: painted(600, 600, wheelFace), roughness: 0.6, metalness: 0, emissive: '#ffffff', emissiveIntensity: 0.12 });
      face.emissiveMap = face.map;
      kit.mesh(new THREE.CircleGeometry(0.148, 60), face, 0, 0.0135, 0).rotation.x = -Math.PI / 2;
      kit.cylinder(0.151, 0.151, 0.011, paint('#fff6e0', 0.6, 0), 0, 0.0055, 0, 48);
      for (let i = 0; i < 10; i++) kit.cylinder(0.0035, 0.0035, 0.014, GOLD, Math.sin(((i + 0.5) * Math.PI) / 5) * 0.143, 0.018, Math.cos(((i + 0.5) * Math.PI) / 5) * 0.143, 8);
      kit.cylinder(0.022, 0.028, 0.02, GOLD, 0, 0.022, 0, 24);
    });
    if (what === 'stand') return group3((kit) => {
      kit.cylinder(0.172, 0.182, 0.016, WOOD, 0, 0.008, 0, 48);
      const arrow = kit.mesh(new THREE.ConeGeometry(0.017, 0.045, 4), paint('#e0302c', 0.4, 0), 0, 0.036, -0.157);
      arrow.rotation.x = Math.PI / 2;
      kit.box(0.014, 0.03, 0.014, GOLD, 0, 0.022, -0.17);
    });
    if (what === '~sheet') {
      const { title, rows } = JSON.parse(rest) as { title: string; rows: [string, string][] };
      return paper(0.33, 0.72, 528, (g, w, h) => {
        parchment(g, w, h, 30);
        g.fillStyle = '#7a2030';
        fitText(g, title, w / 2, 62, w - 60, 52);
        const high = Math.min(92, (h - 130) / rows.length);
        rows.forEach(([sign, words], i) => {
          const y = 126 + (i + 0.5) * high;
          const last = sign === 'all together';
          if (/[a-z]/.test(sign)) {
            g.fillStyle = last ? '#7a2030' : '#2b1a10';
            g.textAlign = 'left';
            const size = Math.min(last ? 42 : 34, high * 0.72);
            g.font = `${last ? 800 : 600} ${size}px system-ui, sans-serif`;
            g.textBaseline = 'middle';
            g.fillText(sign, 34, y, w - 200);
            g.textAlign = 'right';
            g.fillText(words, w - 34, y);
            return;
          }
          g.font = `${Math.min(46, high * 0.56)}px ${EMOJI}`;
          g.textAlign = 'center';
          g.textBaseline = 'middle';
          g.fillStyle = '#2b1a10';
          g.fillText(sign, 54, y);
          lines(g, words, w / 2 + 40, y, w - 140, Math.min(38, high * 0.46), 2, 'system-ui, sans-serif', 700);
          g.fillStyle = 'rgba(122, 74, 28, 0.25)';
          g.fillRect(30, y + high / 2 - 1, w - 60, 2);
        });
      });
    }
    if (what === '~title') return paper(1.1, 0.13, 1210, (g, w, h) => {
      rounded(g, 4, 4, w - 8, h - 8, 50, '#7a2030');
      g.strokeStyle = '#ffd97a';
      g.lineWidth = 7;
      g.stroke();
      g.fillStyle = '#fff4d6';
      lines(g, rest, w / 2, h / 2 + 2, w - 90, 62, 2, 'Georgia, serif', 800);
    });
    if (what === '~pick') {
      const [label, small, wide] = JSON.parse(rest) as [string, string, number];
      return paper(wide, 0.17, Math.round(wide * 1400), (g, w, h) => {
        parchment(g, w, h, 26);
        g.fillStyle = '#2b1a10';
        lines(g, label, w / 2, h * 0.36, w - 44, 52, 2, 'Georgia, serif', 800);
        g.fillStyle = '#7a4a1c';
        lines(g, small, w / 2, h * 0.76, w - 40, 31, 2, 'system-ui, sans-serif', 700);
      });
    }
    const { title, words, good } = JSON.parse(rest) as { title: string; words: string; good: boolean };
    return paper(0.86, 0.34, 1118, (g, w, h) => {
      parchment(g, w, h, 40);
      rounded(g, 26, h - 138, w - 52, 108, 30, good ? '#2f9a50' : '#c0392f');
      g.fillStyle = '#2b1a10';
      lines(g, title, w / 2, (h - 138) / 2 + 12, w - 110, 76, 3, 'Georgia, serif', 800);
      g.fillStyle = '#fff8e8';
      lines(g, words, w / 2, h - 82, w - 110, 52, 1, 'system-ui, sans-serif', 800);
    });
  },
  things(s) {
    const v = s?.v ?? null;
    const id: LifeId = v?.life ?? 'town';
    const yaw = s ? place(s.seat ?? 0, s.n || 2).yaw : 0;
    const turn: V3 = [0, yaw, 0];
    const dial = ring(yaw, H / 2 - 0.2, RIGHT);
    const spun = v?.spun ?? 10;
    const out: Thing[] = [
      { id: 'board', shape: `board:${id}`, at: [0, DECK, 0], turn }, { id: 'stand', shape: 'stand:', at: [dial.x, TOP, dial.z], turn },
      // The smallest of differences, so that the same number twice is spun too.
      { id: 'wheel', shape: 'wheel:', at: [dial.x, TOP + 0.017, dial.z], turn: [0, yaw + ((spun - 1) / 10) * Math.PI * 2 + ((v?.spins ?? 0) % 2) * 0.004, 0], whirl: 5, slow: 2.1, hop: 0, ...(s?.mine && v?.phase === 'spin' ? { press: () => s.play({ do: 'spin' }) } : {}) },
    ];
    const drivers = v?.drivers ?? [0, 1, 2, 3].map(() => ({ at: null, partner: false, kids: 0 }));
    const where = (at: Place | null, seat: number): Spot => (at ? spotOf(at) : { x: 9.8 + (seat % 3) * 4.9, y: 47 + Math.floor(seat / 3) * 2.7, a: 0 });
    drivers.forEach((d, i) => {
      const spot = where(d.at, i);
      const here = drivers.flatMap((o, k) => (o.at && d.at && o.at.road === d.at.road && o.at.i === d.at.i ? [k] : []));
      const k = here.indexOf(i) - (here.length - 1) / 2;
      const off = here.length > 1 ? k * Math.min(2, 5 / here.length) : 0;
      const to = (p: Spot, side: number): V3 => onBoard(yaw, p.x - Math.sin(p.a) * side, p.y + Math.cos(p.a) * side, 0.0015);
      const moving = v?.phase === 'move' && v.turn === i && v.path.length > 0;
      out.push({
        id: `car${i}`, shape: `car:${i}:${d.partner ? 1 : 0}:${Math.min(4, d.kids)}:${id}`, at: to(spot, off), turn: [0, yaw - spot.a, 0], hop: 0.012,
        ...(moving ? { by: v.path.slice(0, -1).map((p) => to(spotOf(p), 0)), slow: 0.3 + v.path.length * 0.28 } : {}),
      });
    });
    if (!s || !v) return out;
    const others = s.seat === null ? s.n : s.n - 1;
    for (let i = 0; i < s.n; i++) if (i !== s.seat) {
      const k = s.seat === null ? i : (i - s.seat - 1 + s.n) % s.n;
      const p = ring(yaw, -H / 2 - 0.075, ((others - 1) / 2 - k) * 0.35);
      const now = v.turn === i && v.phase !== 'over';
      const d = v.drivers[i]!;
      out.push({ id: `n${i}`, shape: `tag:${s.name(i)}|${v.ends ? money(v.ends[i]!.total) : d.place !== null ? 'has arrived' : d.job?.name ?? 'learning'}|${now ? '#ffd23f' : COLOURS[i]}|0.32${now ? '|now' : ''}`, at: [p.x, TOP + 0.05, p.z] });
    }
    const mine = s.seat ?? v.turn;
    const left = ring(yaw, 0.02, LEFT);
    out.push({ id: `sheet`, shape: `~sheet:${JSON.stringify({ title: s.name(mine), rows: sheet(s, mine) })}`, at: [left.x, TOP + 0.006, left.z], turn });
    // What is asked or told lies over the board, tipped towards whoever sits at it.
    const tip: V3 = [s.angle === 'top' ? 0.08 : 0.62, yaw, 0];
    const over = (r: number, side: number, up: number): V3 => {
      const p = ring(yaw, r, side);
      return [p.x, DECK + up, p.z];
    };
    const named = (text: string): string => text.replace(/\{(\d)\}/g, (_, n) => s.name(Number(n)));
    if (v.ask) {
      const { picks } = v.ask;
      const wide = Math.min(0.36, 1.5 / picks.length - 0.02);
      out.push({ id: `title${v.n}`, shape: `~title:${named(v.ask.title)}`, at: over(0.05, 0, 0.17), turn: tip });
      picks.forEach((p, i) => out.push({
        id: `pick${v.n}-${i}`, shape: `~pick:${JSON.stringify([named(p.label), named(p.small), wide])}`, at: over(0.215, (i - (picks.length - 1) / 2) * (wide + 0.02), 0.125), turn: tip,
        ...(s.mine && v.phase === 'choose' ? { press: () => s.play({ do: 'pick', i }) } : {}),
      }));
    } else if (v.card) out.push({ id: `card${v.n}`, shape: `~card:${JSON.stringify({ ...v.card, title: named(v.card.title), words: named(v.card.words) })}`, at: over(0.12, 0, 0.16), turn: tip, from: over(-0.3, 0, 0.05) });
    return out;
  },
  bar: (s) => (s.mine && s.v.phase === 'spin' ? [button('ct-go', 'Spin', () => s.play({ do: 'spin' }))] : s.v.ends ? [make('span', 'ct-note', `Children 30 each, a partner 50, pets 30. Each loan costs 60.`)] : []) as Part[],
  score: (s, i) => money(s.v.ends ? s.v.ends[i]!.total : s.v.drivers[i]!.cash),
  words(s) {
    const { v } = s;
    if (v.phase === 'over') return '';
    if (!s.mine) return v.phase === 'spin' ? `${s.name(v.turn)} to spin` : v.phase === 'choose' ? `${s.name(v.turn)} is thinking` : '';
    return v.phase === 'spin' ? 'Your turn: spin the wheel' : 'Pick one';
  },
  view(s) {
    const yaw = place(s.seat ?? 0, s.n || 2).yaw;
    const points = boxFrom(yaw, LEFT - 0.17, RIGHT + 0.19, TOP, DECK, -H / 2 - 0.08, H / 2 + 0.02);
    return s.angle === 'top' ? fromAbove(yaw, points, 0.22) : fromSeat(yaw, 1.55, points, 2.1);
  },
  angles: ['top', 'seat'],
  keys: ['Space', 'Enter'],
  key(s, code) {
    if (s.mine && s.v.phase === 'spin' && (code === 'Space' || code === 'Enter')) s.play({ do: 'spin' });
  },
  place,
  rules: [
    'Spin and drive. Begin with school, which costs 100 and brings better jobs, or go straight to work. You get your pay each time you pass a payday, and 20 more when you stop on one.',
    'Red places stop everybody: a job, a wedding, a change of heart half way, a home. At each you choose, and then the road may part.',
    'The family lane brings children, the open one trips, bets and lucky numbers. Later, one road is calm and the other brings a fortune or the ditch.',
    'A lucky number you own pays 10 whenever anybody spins it. Your job has one too, which pays you 20 when you spin it yourself. If you run out of money the bank lends you 50, and wants 60 at the end.',
    'The first at the end gets 100, then 60, 40 and 20. Then all is added up: cash, what the house sells for, 50 for a partner, 30 for each child, and what your memories were worth. Who has the most wins.',
    'Add-ons: pets with their shows, fame that raises your pay and counts at the end, and two secret goals for everyone.',
    'Three lives to lead: in town, in a realm of magic, and in the basketball league.',
  ],
  sound(was, now) {
    const { v } = now;
    if (v.phase === 'over') return register();
    if (v.spins !== was.v.spins) {
      for (let i = 0; i < 16; i++) setTimeout(tick, 1900 * (1 - (1 - i / 16) ** 2.2));
      if (v.phase === 'roll') return;
    }
    if (v.phase === 'move') v.path.forEach((_, i) => setTimeout(clack, 200 + i * 290));
    else if (v.phase === 'card') {
      const { good } = v.card!;
      flip();
      setTimeout(() => (good ? rise(4) : deny()), 250);
      if (v.drivers.some((d, i) => d.kids > was.v.drivers[i]!.kids)) setTimeout(() => uncover(2), 500);
    } else if (v.phase === 'choose') plop();
    else clack();
  },
};
