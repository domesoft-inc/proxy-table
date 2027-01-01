// The games of a steady hand and a quick one: Jenga, Break the Ice, Operation and the hippos.
import * as THREE from 'three';
import { AILMENTS, BEAR, ICE, hippoAt, jengaFree, type IceState, type JengaState, type OperationState } from '@proxytable/shared/tables';
import { button, make } from '../../progress/ui.js';
import { CHROME, GOLD, WOOD, paint, stool } from '../floor/kit.js';
import { fitText, painted } from '../floor/paint.js';
import { clack, clink, count, deny, plop, register, rise, strike, tick, womp } from '../sound.js';
import type { Thing, V3 } from './pieces.js';
import { around, box3, fromAbove, fromSeat, onLevel, ring, tag, type Seen, type TableSet } from './set.js';
import { TOP, group3, halo, laid, printed, rounded, roundTable, squareTable, twoSided } from './wares.js';

// ---- Jenga ---------------------------------------------------------------------------------------

const LOW = 0.56;
const LONG = 0.24;
const THICK = 0.046;
const BROAD = LONG / 3;
/** Where a block is: every other layer lies across. */
function blockAt(layer: number, place: number, off: number, lean: number): V3 {
  const side = (place - 1) * BROAD;
  const tip = lean * lean * (layer * THICK) * 0.16;
  const [x, z] = layer % 2 ? [off * 0.1, side] : [side, off * 0.1];
  return [x + tip, LOW + 0.012 + (layer + 0.5) * THICK, z + tip * 0.6];
}
const wood = ['#d9a866', '#cf9a58', '#e0b478', '#c98f4c'];
let blockNames = new Map<string, string>();
let blockMoves = -1;
function namesOf(v: JengaState): Map<string, string> {
  const all = v.layers.flatMap((l, layer) => l.flatMap((b, place) => (b === null ? [] : [`${layer},${place}`])));
  // Another game may have come as far: then other blocks are in the tower.
  const known = all.every((k) => blockNames.has(k));
  if (v.moves === blockMoves && known) return blockNames;
  const { last } = v;
  if (v.moves === blockMoves + 1 && last && !last.fell) {
    const was = `${last.layer},${last.place}`;
    const now = all.find((k) => !blockNames.has(k));
    if (now) blockNames.set(now, blockNames.get(was) ?? was);
    blockNames.delete(was);
  } else if (!last?.fell || !known) blockNames = new Map(all.map((k) => [k, k]));
  blockMoves = v.moves;
  return blockNames;
}
interface Pull { layer: number; place: number; from: THREE.Vector3; /** Out of the tower, and off the straight way. */ out: number; side: number; seenOut: number; seenSide: number; shake: number }
/** At first the tower is seen over one of its corners, so that both ends of a block can be had. */
const cornerYaw = (s: Seen): number => Math.round(around(1)(s.seat ?? 0, s.n || 1).yaw / (Math.PI / 2)) * (Math.PI / 2) + Math.PI / 4;
/** Which way a block goes out towards you; the other way it can be pushed. */
const axisOf = (s: Seen, layer: number): THREE.Vector3 => {
  const yaw = cornerYaw(s) + s.turned;
  return layer % 2 ? new THREE.Vector3(Math.sin(yaw) < 0 ? -1 : 1, 0, 0) : new THREE.Vector3(0, 0, Math.cos(yaw) < 0 ? -1 : 1);
};
function pullPoint(s: Seen, ray: THREE.Ray, layer: number, through: THREE.Vector3): THREE.Vector3 | null {
  const a = axisOf(s, layer);
  const yaw = cornerYaw(s) + s.turned;
  const way = new THREE.Vector3(Math.sin(yaw), 0.4, Math.cos(yaw));
  const normal = way.addScaledVector(a, -way.dot(a)).normalize();
  return ray.intersectPlane(new THREE.Plane().setFromNormalAndCoplanarPoint(normal, through), new THREE.Vector3());
}
export const JENGA_SET: TableSet<JengaState> = {
  kind: 'jenga',
  build(kit) {
    kit.cylinder(0.62, 0.62, 0.05, WOOD, 0, LOW - 0.025, 0, 44);
    kit.cylinder(0.64, 0.64, 0.02, GOLD, 0, LOW - 0.03, 0, 44);
    kit.cylinder(0.2, 0.34, LOW - 0.05, WOOD, 0, LOW / 2 - 0.025, 0, 24);
    kit.box(0.36, 0.012, 0.36, paint('#2c1a12', 0.5), 0, LOW + 0.006, 0);
    for (let i = 0; i < 6; i++) {
      const { x, z } = ring((i / 6) * Math.PI * 2, 1.15);
      stool(kit, x, z, paint('#b5651d', 0.6));
    }
  },
  make(shape) {
    if (!shape.startsWith('block')) return tag(shape);
    const block = new THREE.Mesh(new THREE.BoxGeometry(LONG - 0.002, THICK - 0.0015, BROAD - 0.002), paint(wood[Number(shape.slice(5))]!, 0.75, 0));
    block.castShadow = true;
    return block;
  },
  things(s) {
    const v: Pick<JengaState, 'layers' | 'lean' | 'fell'> = s?.v ?? { layers: Array.from({ length: 18 }, () => [0, 0, 0]), lean: 0, fell: null };
    const names = s ? namesOf(s.v) : null;
    const pull = s?.ui.pull as Pull | undefined;
    const out: Thing[] = [];
    v.layers.forEach((l, layer) => l.forEach((off, place) => {
      if (off === null) return;
      const id = names?.get(`${layer},${place}`) ?? `${layer},${place}`;
      const shape = `block${(layer * 7 + place * 3) % 4}`;
      const turn: V3 = [0, layer % 2 ? 0 : Math.PI / 2, 0];
      if (v.fell !== null) {
        // All of it lies about.
        const a = layer * 2.4 + place * 2.1;
        const r = 0.12 + ((layer * 31 + place * 17) % 40) / 90;
        return void out.push({ id, shape: shape, at: [Math.sin(a) * r, LOW + 0.03 + ((layer + place) % 3) * 0.045, Math.cos(a) * r], turn: [0, a * 3, ((layer + place) % 4) * 0.25], slow: 0.5 + layer * 0.02, hop: 0.05 });
      }
      let at = blockAt(layer, place, off, v.lean);
      const held = pull && pull.layer === layer && pull.place === place;
      if (held) {
        const a = axisOf(s!, layer);
        at = [at[0] + a.x * pull.out, at[1] + pull.side * 0.3, at[2] + a.z * pull.out];
      } else if (pull) {
        // The tower feels the hand.
        const tremble = pull.shake * 0.006 * (layer / 18);
        at = [at[0] + Math.sin(performance.now() / 31) * tremble, at[1], at[2] + Math.cos(performance.now() / 27) * tremble];
      }
      const over = s?.ui.over === `${layer},${place}` && !pull;
      out.push({ id, shape, at: over ? [at[0] + axisOf(s!, layer).x * 0.012, at[1], at[2] + axisOf(s!, layer).z * 0.012] : at, turn, quick: !!pull, slow: over ? 0.1 : 0.8, hop: over ? 0 : 0.18 });
    }));
    return out;
  },
  hit(s, ray) {
    if (!s.mine || s.ui.pull) return null;
    const b = blockUnder(s, ray);
    return b && { key: `${b.layer},${b.place}`, act: () => {} };
  },
  hand(s, ray, what) {
    const pull = s.ui.pull as Pull | undefined;
    if (what === 'down' && s.mine && !pull) {
      const b = blockUnder(s, ray);
      if (!b) return;
      const from = pullPoint(s, ray, b.layer, b.at);
      if (!from) return;
      s.ui.pull = { layer: b.layer, place: b.place, from, out: 0, side: 0, seenOut: 0, seenSide: 0, shake: 0 } satisfies Pull;
      return true;
    }
    if (!pull) return;
    if (what === 'up') {
      // Let go before it was out: it slides back.
      s.ui.pull = undefined;
      s.again();
      return true;
    }
    const p = pullPoint(s, ray, pull.layer, pull.from);
    if (p) {
      const d = p.sub(pull.from);
      pull.out = d.dot(axisOf(s, pull.layer));
      pull.side = d.y;
    }
    return true;
  },
  frame(s, dt) {
    const pull = s.ui.pull as Pull | undefined;
    if (!pull || !dt) return;
    const fast = Math.abs(pull.out - pull.seenOut) / dt;
    // Too fast, or up and down: that is what shakes the tower.
    pull.shake = Math.min(1, pull.shake + Math.max(0, fast - 0.3) * dt * 1.6 + Math.abs(pull.side - pull.seenSide) * 5);
    pull.seenOut = pull.out;
    pull.seenSide = pull.side;
    if (Math.abs(pull.out) > LONG * 0.95) {
      const { layer, place, shake } = pull;
      s.ui.pull = undefined;
      s.play({ layer, place, shake: Math.round(shake * 100) / 100 });
    } else s.again();
  },
  bar: (s) => (s.mine ? [make('span', 'ct-note', 'Hold the left button on a block and draw it out, slowly and straight. Hold the right button to look all around the tower.')] : []),
  score: (s, i) => (s.v.fell === i ? 'knocked it over' : ''),
  words: (s) => (s.v.fell !== null ? '' : `${s.v.moves} block${s.v.moves === 1 ? '' : 's'} moved · ${s.mine ? 'your turn' : `${s.name(s.v.turn)} to play`}`),
  view(s) {
    const yaw = cornerYaw(s);
    const top = LOW + Math.max(18, s.v?.layers.length ?? 18) * THICK + 0.05;
    return { points: box3(-0.3, 0.3, LOW, top, -0.3, 0.3), way: new THREE.Vector3(Math.sin(yaw), 0.4, Math.cos(yaw)) };
  },
  orbit: true,
  place: around(1.18),
  rules: ['Take a block from anywhere below the top and it goes on top. Draw it out slowly and straight: a jerk shakes the whole tower, and it never quite stops leaning.', 'Blocks that carry a lot of weight are risky, and a layer with one block on the side cannot hold. Whoever brings it down loses.'],
  sound(before, now) {
    now.ui.pull = undefined;
    if (now.v.fell !== null && before.v.fell === null) for (let i = 0; i < 9; i++) setTimeout(() => strike(1), i * 70);
    else if (now.v.moves !== before.v.moves) clack();
  },
};
function blockUnder(s: Seen<JengaState>, ray: THREE.Ray): { layer: number; place: number; at: THREE.Vector3 } | null {
  let best: { layer: number; place: number; at: THREE.Vector3 } | null = null;
  let near = Infinity;
  const free = new Set(jengaFree(s.v).map((b) => `${b.layer},${b.place}`));
  s.v.layers.forEach((l, layer) => l.forEach((off, place) => {
    if (off === null) return;
    const at = new THREE.Vector3(...blockAt(layer, place, off, s.v.lean));
    const size = layer % 2 ? new THREE.Vector3(LONG, THICK, BROAD) : new THREE.Vector3(BROAD, THICK, LONG);
    const p = ray.intersectBox(new THREE.Box3().setFromCenterAndSize(at, size), new THREE.Vector3());
    if (!p || p.distanceTo(ray.origin) >= near) return;
    near = p.distanceTo(ray.origin);
    best = free.has(`${layer},${place}`) ? { layer, place, at } : null;
  }));
  return best;
}

// ---- Break the Ice -------------------------------------------------------------------------------

const CUBE = 0.135;
const FLOE = TOP + 0.3;
const ice = (i: number, y = FLOE): V3 => [((i % ICE) - 3) * CUBE, y, (Math.floor(i / ICE) - 3) * CUBE];
export const ICEBREAK_SET: TableSet<IceState> = {
  kind: 'icebreak',
  build(kit) {
    squareTable(kit, 1.5, 1.5, '#1c4a7a', [[0, 1.05], [0, -1.05], [1.05, 0], [-1.05, 0]]);
    kit.box(1.16, 0.02, 1.16, paint('#1565b8', 0.6, 0), 0, TOP + 0.014, 0);
    const half = CUBE * 3.5 + 0.025;
    const white = paint('#b9cad8', 0.9, 0);
    for (const way of [-1, 1]) {
      kit.box(half * 2 + 0.05, 0.1, 0.05, white, 0, FLOE, way * half);
      kit.box(0.05, 0.1, half * 2 - 0.05, white, way * half, FLOE, 0);
      for (const z of [-1, 1]) kit.cylinder(0.025, 0.03, FLOE - TOP, white, way * half, TOP + (FLOE - TOP) / 2, z * half, 16);
    }
  },
  make(shape) {
    const [what, arg] = shape.split(':');
    if (what === 'ice') return group3(({ box }) => {
      const look = new THREE.MeshStandardMaterial({ color: arg === 'mid' ? '#5fb0ea' : '#a3cfe6', transparent: true, opacity: 0.86, roughness: 0.55, metalness: 0, emissive: '#2a6fa8', emissiveIntensity: 0.16 });
      box(CUBE - 0.006, 0.08, CUBE - 0.006, look, 0, 0, 0);
      if (arg === 'cracked') for (const [x, z, turn, w] of [[0, 0, 0.5, 0.11], [0.02, 0.02, -0.7, 0.08], [-0.025, -0.01, 1.5, 0.07], [0.01, -0.03, 2.2, 0.06]] as const) box(w, 0.003, 0.006, paint('#2a5f8a'), x, 0.041, z).rotation.y = turn;
    });
    if (what === 'bear') return group3(({ ball, cylinder, box }) => {
      const fur = paint('#dcdcd6', 0.95, 0);
      const dark = paint('#1a1a22', 0.4);
      ball(0.1, fur, 0, 0.13, 0).scale.set(1, 1.15, 0.9);
      ball(0.07, fur, 0, 0.285, 0.02);
      for (const x of [-1, 1]) {
        ball(0.022, fur, x * 0.05, 0.345, 0.01);
        ball(0.008, dark, x * 0.025, 0.3, 0.083);
        cylinder(0.028, 0.034, 0.08, fur, x * 0.06, 0.04, 0.03, 16);
        ball(0.036, fur, x * 0.06, 0.018, 0.06).scale.set(1, 0.6, 1.4);
        const arm = cylinder(0.024, 0.028, 0.12, fur, x * 0.1, 0.17, 0.03, 16);
        arm.rotation.z = x * 0.7;
      }
      ball(0.032, fur, 0, 0.272, 0.078).scale.set(1, 0.75, 1);
      ball(0.011, dark, 0, 0.284, 0.108);
      box(0.15, 0.03, 0.14, paint('#d5202e', 0.8, 0), 0, 0.228, 0.01);
      box(0.03, 0.09, 0.014, paint('#d5202e', 0.8, 0), 0.04, 0.18, 0.09);
    });
    if (what === 'hammer') return group3(({ cylinder }) => {
      cylinder(0.012, 0.014, 0.26, WOOD, 0, 0, 0.1, 12).rotation.x = Math.PI / 2;
      cylinder(0.034, 0.034, 0.1, paint('#d5202e', 0.4), 0, 0, -0.03, 20);
    });
    return what === 'pick' ? halo(CUBE * 0.45, '#ffffff') : tag(shape);
  },
  things(s) {
    const v = s?.v;
    const out: Thing[] = [];
    for (let i = 0; i < ICE * ICE; i++) {
      const on = v ? v.ice[i]! : true;
      const mid = BEAR.includes(i);
      const may = s?.mine && on && !mid;
      const gone = v?.last?.gone.indexOf(i) ?? -1;
      out.push({
        id: `i${i}`, shape: `ice:${mid ? 'mid' : on && v && v.cracks[i] ? 'cracked' : 'whole'}`, hop: 0, at: on ? ice(i) : [ice(i)[0] * 1.06 + Math.sin(i * 5) * 0.02, TOP + 0.05 + (i % 3) * 0.012, ice(i)[2] * 1.06 + Math.cos(i * 3) * 0.02], turn: on ? [0, 0, 0] : [0.15 * Math.sin(i), i, 0.15 * Math.cos(i)],
        slow: 0.3, wait: gone > 0 ? 0.1 + gone * 0.035 : 0,
        press: may ? () => s.play({ at: i }) : undefined,
      });
      if (may && s.ui.over === i) out.push({ id: 'pick', shape: 'pick', at: ice(i, FLOE + 0.045), quick: true });
    }
    const down = v?.fell !== null && v?.fell !== undefined;
    out.push({ id: 'bear', shape: 'bear', at: down ? [0, TOP + 0.02, 0] : [0, FLOE + 0.04, 0], turn: down ? [0.5, 0.4, 0.5] : [0, 0, 0], slow: 0.4, wait: down ? 0.25 : 0, hop: 0 });
    const tap = v?.last ? ice(v.last.at, FLOE + 0.09) : undefined;
    out.push({ id: `hammer${v?.taps ?? 0}`, shape: 'hammer', at: [0.64, TOP + 0.05, 0.56], turn: [0, 0.5, 0], ...(tap ? { from: tap } : {}), slow: 0.5, wait: 0.15 });
    return out;
  },
  bar: (s) => (s.mine ? [make('span', 'ct-note', 'Click a block of ice to tap it out.')] : []),
  score: (s, i) => (s.v.fell === i ? 'dropped the bear' : ''),
  view(s) {
    const yaw = (([0, 2, 1, 3][s.seat ?? 0] ?? 0) * Math.PI) / 2;
    const points = box3(-0.55, 0.55, FLOE - 0.05, FLOE + 0.25, -0.55, 0.55);
    return s.angle === 'top' ? fromAbove(yaw, points, 0.35) : fromSeat(yaw, 1.05, points, 2);
  },
  angles: ['seat', 'top'],
  place(seat) {
    const yaw = (([0, 2, 1, 3][seat] ?? 0) * Math.PI) / 2;
    return { ...ring(yaw, 1.08), yaw };
  },
  rules: ['Take turns tapping out a block of ice, but never one the bear stands on. A block stays up as long as it is held from both sides, left and right or front and back.', 'What nothing holds any more falls too. Whoever drops the bear loses.'],
  sound(before, now) {
    strike(0.8);
    const many = now.v.last?.gone.length ?? 0;
    for (let i = 0; i < Math.min(8, many); i++) setTimeout(i % 2 ? clink : clack, 120 + i * 45);
    if (now.v.fell !== null && before.v.fell === null) setTimeout(plop, 500);
  },
};

// ---- Operation -----------------------------------------------------------------------------------

const BODY = 0.62;
const SKIN = TOP + 0.07;
const spotOf = (i: number, y = SKIN): V3 => [AILMENTS[i]!.x * BODY, y, AILMENTS[i]!.y * BODY];
/** How far the tweezers may stray from the middle of an opening: the tighter, the harder. */
const room = (i: number): [number, number] => {
  const { w, h, hard } = AILMENTS[i]!;
  const k = (BODY / 2) * (0.95 - hard * 0.5);
  return [w * k, h * k];
};
interface Grip { what: number; x: number; z: number; up: number; seed: number; gone: number }
const liftTime = (i: number): number => 1.1 + AILMENTS[i]!.hard * 1.3;
function patient(): THREE.Texture {
  return painted(1000, 1500, (g) => {
    const at = (x: number, y: number): [number, number] => [500 + x * 620, 750 + y * 680];
    rounded(g, 0, 0, 1000, 1500, 0, '#dfeee0');
    // The sheet he lies on.
    for (let i = 0; i < 24; i++) rounded(g, 0, i * 64, 1000, 30, 0, 'rgba(120, 190, 200, 0.18)');
    const limb = (points: readonly (readonly [number, number])[], width: number, ink: string): void => {
      g.strokeStyle = ink;
      g.lineWidth = width;
      g.lineCap = g.lineJoin = 'round';
      g.beginPath();
      points.forEach(([x, y], i) => (i ? g.lineTo(...at(x, y)) : g.moveTo(...at(x, y))));
      g.stroke();
    };
    const body = (grow: number, ink: string): void => {
      limb([[-0.22, -0.28], [-0.46, -0.06], [-0.5, 0.2]], 92 + grow, ink);
      limb([[0.22, -0.28], [0.42, -0.1], [0.5, 0.16]], 92 + grow, ink);
      limb([[-0.14, 0.3], [-0.17, 0.6], [-0.18, 0.95]], 128 + grow, ink);
      limb([[0.14, 0.3], [0.17, 0.6], [0.18, 0.95]], 128 + grow, ink);
      limb([[0, -0.45], [0, -0.35]], 110 + grow, ink);
      g.fillStyle = ink;
      g.beginPath();
      g.ellipse(...at(0, 0), 205 + grow / 2, 290 + grow / 2, 0, 0, 7);
      g.fill();
      g.beginPath();
      g.ellipse(...at(0, -0.7), 130 + grow / 2, 150 + grow / 2, 0, 0, 7);
      g.fill();
      for (const [x, y] of [[-0.5, 0.25], [0.5, 0.21]] as const) {
        g.beginPath();
        g.arc(...at(x, y), 46 + grow / 2, 0, 7);
        g.fill();
      }
      for (const way of [-1, 1]) {
        g.beginPath();
        g.ellipse(...at(way * 0.21, 1), 78 + grow / 2, 48 + grow / 2, 0, 0, 7);
        g.fill();
      }
    };
    body(14, '#7a4a30');
    body(0, '#f4c49e');
    g.fillStyle = 'rgba(214, 120, 90, 0.35)';
    for (const x of [-0.13, 0.13]) {
      g.beginPath();
      g.arc(...at(x, -0.62), 26, 0, 7);
      g.fill();
    }
    // Striped shorts.
    g.save();
    g.beginPath();
    g.ellipse(...at(0, 0.3), 196, 76, 0, 0, 7);
    g.clip();
    for (let i = 0; i < 12; i++) rounded(g, 300 + i * 36, 850, 18, 220, 0, '#2f6fe0');
    g.restore();
    const line = (points: readonly (readonly [number, number])[], width: number): void => limb(points, width, '#4a2a1a');
    for (const x of [-0.08, 0.08]) {
      g.fillStyle = '#ffffff';
      g.beginPath();
      g.ellipse(...at(x, -0.69), 30, 36, 0, 0, 7);
      g.fill();
      g.fillStyle = '#1a1420';
      g.beginPath();
      g.arc(at(x, -0.69)[0] + 7, at(x, -0.69)[1] + 9, 13, 0, 7);
      g.fill();
    }
    line([[-0.13, -0.76], [-0.04, -0.735]], 9);
    line([[0.13, -0.76], [0.04, -0.735]], 9);
    line([[-0.09, -0.56], [-0.04, -0.545], [0, -0.56], [0.05, -0.545], [0.09, -0.56]], 8);
    for (let i = -3; i < 4; i++) line([[i * 0.04, -0.9], [i * 0.055, -0.97 + Math.abs(i) * 0.012]], 12);
    AILMENTS.forEach((it) => {
      const [x, y] = at(it.x, it.y);
      const [w, h] = [it.w * 620 + 20, it.h * 620 + 20];
      rounded(g, x - w / 2 - 8, y - h / 2 - 8, w + 16, h + 16, 22, '#c9ced8');
      rounded(g, x - w / 2, y - h / 2, w, h, 16, '#8a1420');
      rounded(g, x - w / 2 + 7, y - h / 2 + 12, w - 14, h - 18, 12, '#4a0a12');
      g.font = '700 21px system-ui, sans-serif';
      g.textAlign = 'center';
      g.lineWidth = 6;
      g.strokeStyle = '#ffffff';
      g.fillStyle = '#7a1420';
      const ty = y + h / 2 + 30;
      const tx = Math.min(880, Math.max(120, x));
      g.strokeText(it.name, tx, ty);
      g.fillText(it.name, tx, ty);
    });
  });
}
/** What ails him, in white plastic. */
const PARTS: readonly string[] = ['🧊', '🍎', '💔', '🦋', '🍖', '✏️', '🦴', '🍗', '🍞', '💧', '🔧', '🐴'];
const gripOf = (s: Seen | null): Grip | undefined => s?.ui.grip as Grip | undefined;
/** The hand is never quite still. */
const tremor = (g: Grip): [number, number] => {
  const [a, b] = room(g.what);
  const t = g.gone;
  const k = Math.min(1, t * 1.4) * (0.55 + AILMENTS[g.what]!.hard * 0.75);
  return [Math.sin(t * 3.1 + g.seed) * a * k * 0.7 + Math.sin(t * 7.3 + g.seed * 2) * a * k * 0.3, Math.cos(t * 2.7 + g.seed * 3) * b * k * 0.7 + Math.sin(t * 6.1 + g.seed) * b * k * 0.3];
};
export const OPERATION_SET: TableSet<OperationState> = {
  kind: 'operation',
  build(kit) {
    roundTable(kit, 1.2, '#2a6f7a', 6);
    kit.box(1.02, 0.06, 1.5, paint('#c3122f', 0.5), 0, TOP + 0.03, 0);
    // The picture is as long as he is, head to toe.
    laid(kit, patient(), 1, 1.48, TOP + 0.062, 0, 0, 0.18);
  },
  make(shape) {
    const [what, arg = '0'] = shape.split(':');
    if (what === 'part') return group3(({ to, box }) => {
      const it = AILMENTS[Number(arg)]!;
      const [w, h] = [it.w * BODY * 0.72, it.h * BODY * 0.72];
      box(w, 0.014, h, paint('#c9c6ba', 0.9, 0), 0, 0, 0);
      const top = new THREE.Mesh(new THREE.PlaneGeometry(Math.min(w, h), Math.min(w, h)), new THREE.MeshStandardMaterial({ transparent: true, map: painted(128, 128, (g) => {
        g.font = '92px "Segoe UI Emoji", "Noto Color Emoji", sans-serif';
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillText(PARTS[Number(arg)]!, 64, 70);
      }) }));
      top.rotation.x = -Math.PI / 2;
      top.position.y = 0.009;
      to.add(top);
    });
    if (what === 'nose') return new THREE.Mesh(new THREE.SphereGeometry(0.03, 20, 14), arg === '1' ? new THREE.MeshBasicMaterial({ color: '#ff2a2a' }) : paint('#a01420', 0.2));
    if (what === 'tweezers') return group3(({ box }) => {
      for (const way of [-1, 1]) {
        const arm = box(0.006, 0.006, 0.26, CHROME, way * 0.011, 0.012, 0.125);
        arm.rotation.y = -way * 0.07;
        arm.rotation.x = -0.18;
      }
    });
    if (what === 'card') return twoSided(printed(painted(300, 420, (g) => {
      const it = AILMENTS[Number(arg)]!;
      rounded(g, 0, 0, 300, 420, 0, '#fffdf5');
      rounded(g, 12, 12, 276, 66, 8, '#c3122f');
      g.fillStyle = '#ffffff';
      fitText(g, 'DOCTOR!', 150, 46, 240, 42);
      g.font = '120px "Segoe UI Emoji", "Noto Color Emoji", sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(PARTS[Number(arg)]!, 150, 180);
      g.fillStyle = '#1a1420';
      fitText(g, it.name, 150, 296, 268, 36);
      fitText(g, `$${it.pays}`, 150, 362, 200, 58);
    }), 0.3), paint('#c3122f', 0.5), 0.22, 0.31);
    return what === 'pick' ? halo(1, '#ffe58a') : tag(shape);
  },
  things(s) {
    const v = s?.v;
    const grip = gripOf(s);
    const out: Thing[] = [{ id: 'nose', shape: `nose:${v?.last?.buzz ? 1 : 0}`, at: [0, SKIN + 0.006, -0.645 * BODY - 0.005] }];
    for (const i of v?.left ?? AILMENTS.keys()) {
      const held = grip?.what === i;
      const at = spotOf(i, TOP + 0.066);
      const t = held ? tremor(grip) : [0, 0];
      out.push({ id: `p${i}`, shape: `part:${i}`, at: held ? [grip.x + t[0]!, at[1] + grip.up * 0.1, grip.z + t[1]!] : at, quick: held });
    }
    if (v?.card !== null && v?.card !== undefined) {
      out.push({ id: `c${v.count}`, shape: `card:${v.card}`, at: [0.72, TOP + 0.1, 0.2], turn: [0.5, 0.2, 0], from: [0.9, TOP + 0.1, -0.4] });
      const it = AILMENTS[v.card]!;
      if (!grip) out.push({ id: 'pick', shape: 'pick', at: spotOf(v.card, SKIN + 0.004), size: Math.max(it.w, it.h) * BODY * 0.72 });
    }
    const t = grip ? tremor(grip) : [0, 0];
    out.push({ id: 'tweezers', shape: 'tweezers', at: grip ? [grip.x + t[0]!, SKIN + 0.01 + grip.up * 0.1, grip.z + t[1]!] : [0.66, TOP + 0.02, 0.55], turn: [0, grip ? 0.5 : 0.2, 0], quick: !!grip });
    return out;
  },
  hit(s, ray) {
    if (!s.mine || s.v.card === null || gripOf(s)) return null;
    const p = onLevel(ray, SKIN);
    const it = AILMENTS[s.v.card]!;
    return p && Math.abs(p.x - it.x * BODY) < (it.w * BODY) / 2 + 0.01 && Math.abs(p.z - it.y * BODY) < (it.h * BODY) / 2 + 0.01 ? { key: 'part', act: () => {} } : null;
  },
  hand(s, ray, what) {
    const grip = gripOf(s);
    const p = onLevel(ray, SKIN);
    if (what === 'down') {
      if (grip || !p || !OPERATION_SET.hit!(s, ray)) return;
      s.ui.grip = { what: s.v.card!, x: p.x, z: p.z, up: 0, seed: Math.random() * 6, gone: 0 } satisfies Grip;
      // Grabbed at the side is touched at the side: it starts from the middle.
      [s.ui.grip.x, , s.ui.grip.z] = spotOf(s.v.card!);
      s.ui.start = { x: p.x, z: p.z };
      return true;
    }
    if (!grip) return;
    if (what === 'up') {
      s.ui.grip = undefined;
      s.again();
      s.tell('It slipped back. Hold the button until it is out.');
      return true;
    }
    if (p) {
      const at = spotOf(grip.what);
      grip.x = at[0] + p.x - s.ui.start.x;
      grip.z = at[2] + p.z - s.ui.start.z;
    }
    return true;
  },
  frame(s, dt) {
    const grip = gripOf(s);
    if (!grip) return;
    grip.gone += dt;
    grip.up = Math.min(1, grip.gone / liftTime(grip.what));
    const [x, , z] = spotOf(grip.what);
    const [a, b] = room(grip.what);
    const t = tremor(grip);
    const buzz = Math.abs(grip.x + t[0] - x) > a || Math.abs(grip.z + t[1] - z) > b;
    if (buzz || grip.up === 1) {
      s.ui.grip = undefined;
      s.play({ do: buzz ? 'buzz' : 'out' });
    }
    s.again();
  },
  bar(s) {
    if (!s.mine) return [];
    return s.v.card === null ? [button('ct-go', 'Draw a card', () => s.play({ do: 'draw' }))] : [make('span', 'ct-note', `Hold the mouse button on the ${AILMENTS[s.v.card]!.name} and keep your hand steady until it is out. It shakes: move against it.`)];
  },
  score: (s, i) => `$${s.v.cash[i]!.toLocaleString('en-US')}`,
  view(s) {
    const points = box3(-0.52, 0.86, TOP, TOP + 0.12, -0.72, 0.72);
    return s.angle === 'top' ? fromAbove(0, points) : fromSeat(0, 1.2, points, 2, 0.17);
  },
  angles: ['seat', 'top'],
  place: around(1.68),
  rules: ['Draw a card to see what has to come out. Then pick it up with the tweezers: hold the mouse button and keep it in the middle of the opening until it is out. Your hand shakes, and the tight ones shake more.', 'Touch the side and his nose lights up: you get nothing and the next one has a go. The most money when everything is out wins.'],
  sound(before, now) {
    now.ui.grip = undefined;
    if (now.v.count === before.v.count) return clink();
    if (now.v.last?.buzz) {
      deny();
      setTimeout(womp, 250);
    } else register();
  },
};

// ---- the hippos ----------------------------------------------------------------------------------

interface HippoView { balls: [x: number, y: number, gold: number, n: number][]; ate: number[]; chomp: number[]; ready: number; gold: number }
const WATER = 0.52;
const HIDES = ['#ff5a4a', '#3d8bff', '#ffd23f', '#5cf08a'];
const hippoYaw = (seat: number): number => {
  const { x, y } = hippoAt(seat);
  return Math.atan2(x, y);
};
function chomp(s: Seen<HippoView>): void {
  if (s.seat === null || s.phase !== 'playing' || s.v.ready) return;
  s.ui.bite = performance.now();
  s.play({ do: 'chomp' });
  tick();
  s.again();
  setTimeout(() => s.again(), 170);
}
export const HIPPOS_SET: TableSet<HippoView> = {
  kind: 'hippos',
  colours: HIDES,
  build(kit) {
    squareTable(kit, 1.66, 1.66, '#1f5a3c', [[0, 1.14], [0, -1.14], [1.14, 0], [-1.14, 0]]);
    kit.cylinder(WATER + 0.05, WATER + 0.07, 0.05, paint('#1f8a4a', 0.5), 0, TOP + 0.025, 0, 56);
    kit.cylinder(WATER, WATER, 0.052, paint('#35b6ee', 0.5, 0), 0, TOP + 0.026, 0, 56);
    for (let i = 0; i < 4; i++) {
      const { x, z } = ring(i * (Math.PI / 2) + Math.PI / 4, WATER + 0.11);
      for (let k = 0; k < 5; k++) kit.mesh(new THREE.ConeGeometry(0.008, 0.12 + (k % 3) * 0.04, 6), paint('#2fa858', 0.7), x + Math.sin(k * 2.2) * 0.05, TOP + 0.07, z + Math.cos(k * 1.9) * 0.05);
    }
  },
  make(shape) {
    const [what, arg = '0', open] = shape.split(':');
    if (what === 'ball') {
      const ball = new THREE.Mesh(new THREE.SphereGeometry(0.021, 18, 12), arg === '1' ? GOLD : paint('#ffffff', 0.15, 0.05));
      return new THREE.Group().add(ball);
    }
    if (what === 'body') return group3(({ ball, cylinder, mesh }) => {
      const hide = paint(HIDES[Number(arg)]!, 0.4, 0);
      ball(0.13, hide, 0, 0.1, 0.12).scale.set(1, 0.8, 1.25);
      for (const x of [-1, 1]) for (const z of [0.02, 0.22]) cylinder(0.034, 0.038, 0.08, hide, x * 0.085, 0.04, z, 16);
      const tail = mesh(new THREE.TorusGeometry(0.02, 0.006, 8, 16, 4), hide, 0, 0.15, 0.285);
      tail.rotation.y = Math.PI / 2;
    });
    if (what === 'head') return group3(({ ball, cylinder }) => {
      const hide = paint(HIDES[Number(arg)]!, 0.4, 0);
      const pink = paint('#ff8fa8', 0.6, 0);
      const up = open ? 0.5 : 0.04;
      const top = group3((kit) => {
        kit.ball(0.085, hide, 0, 0.02, -0.08).scale.set(1.05, 0.5, 1.25);
        kit.ball(0.07, pink, 0, 0.002, -0.08).scale.set(1, 0.18, 1.2);
        for (const x of [-1, 1]) {
          kit.ball(0.021, paint('#ffffff'), x * 0.042, 0.062, -0.035);
          kit.ball(0.011, paint('#17121c'), x * 0.042, 0.068, -0.05);
          kit.ball(0.012, hide, x * 0.03, 0.05, -0.165);
          kit.ball(0.017, hide, x * 0.07, 0.066, 0.01);
          kit.cylinder(0.008, 0.01, 0.022, paint('#ffffff'), x * 0.04, -0.01, -0.15, 10);
        }
      });
      top.rotation.x = up;
      const low = group3((kit) => {
        kit.ball(0.085, hide, 0, -0.025, -0.075).scale.set(1, 0.36, 1.15);
        kit.ball(0.068, pink, 0, -0.008, -0.075).scale.set(1, 0.16, 1.1);
      });
      low.rotation.x = open ? -0.16 : 0;
      const neck = cylinder(0.055, 0.07, 0.17, hide, 0, 0, 0.07, 18);
      neck.rotation.x = Math.PI / 2;
      ball(0.06, hide, 0, 0.01, 0);
      neck.parent!.add(top, low);
    });
    return tag(shape);
  },
  things(s) {
    const v = s?.v;
    const out: Thing[] = [];
    const n = s?.n || 4;
    for (let i = 0; i < Math.max(n, s ? 0 : 4); i++) {
      const yaw = hippoYaw(i);
      const bite = s && i === s.seat && performance.now() - (s.ui.bite ?? -999) < 160;
      const open = bite || (v && v.chomp[i]! < 0.18);
      const body = ring(yaw, WATER + 0.1);
      const head = ring(yaw, open ? WATER - 0.14 : WATER + 0.06);
      out.push({ id: `body${i}`, shape: `body:${i}`, at: [body.x, TOP + 0.02, body.z], turn: [0, yaw, 0] });
      out.push({ id: `head${i}`, shape: `head:${i}${open ? ':open' : ''}`, at: [head.x, TOP + 0.125 - (open ? 0.03 : 0), head.z], turn: [0, yaw, 0], quick: true });
      if (s && i !== s.seat) {
        const p = ring(yaw, WATER + 0.36);
        out.push({ id: `n${i}`, shape: `tag:${s.name(i)}|${v!.ate[i]}|${HIDES[i]}|0.3`, at: [p.x, TOP + 0.4, p.z] });
      }
    }
    const balls = v?.balls ?? Array.from({ length: 24 }, (_, i): [number, number, number, number] => [Math.sin(i * 2.4) * 0.16 * Math.sqrt(i), Math.cos(i * 2.4) * 0.16 * Math.sqrt(i), i ? 0 : 1, i]);
    for (const [x, y, gold, k] of balls) out.push({ id: `b${k}`, shape: `ball:${gold}`, at: [x * WATER, TOP + 0.072, y * WATER], quick: true });
    return out;
  },
  hand(s, _ray, what) {
    if (what !== 'down') return;
    chomp(s);
    return true;
  },
  keys: ['Space'],
  key: (s) => chomp(s),
  bar: (s) => (s.phase === 'playing' && s.seat !== null ? [make('span', 'ct-note', 'Click, or press the space bar, to chomp.')] : []),
  score: (s, i) => `${s.v.ate[i]}`,
  words: (s) => (s.v.ready ? `${s.v.ready}…` : s.v.balls.length ? `${s.v.balls.length} left in the pond` : ''),
  view(s) {
    const yaw = hippoYaw(s.seat ?? 0);
    const points = box3(-0.66, 0.66, TOP, TOP + 0.3, -0.66, 0.66);
    return s.angle === 'top' ? fromAbove(yaw, points) : fromSeat(yaw, 1.3, points, 1.9);
  },
  angles: ['seat', 'top'],
  place(seat) {
    const yaw = hippoYaw(seat);
    return { ...ring(yaw, 1.18), yaw };
  },
  rules: ['Everyone at once: chomp when a marble comes near your hippo’s mouth. The golden one counts five. Whoever has eaten the most when the pond is empty wins.'],
  sound(before, now) {
    if (now.v.ready !== before.v.ready) return count(!now.v.ready);
    const me = now.seat ?? -1;
    if (now.v.ate[me]! > (before.v.ate[me] ?? 0)) now.v.ate[me]! - before.v.ate[me]! > 4 ? rise(4) : plop();
  },
};
