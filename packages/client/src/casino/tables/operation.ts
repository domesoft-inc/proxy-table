// Operation: the patient on his table, the charts to choose from, and the cut as it is seen through the
// surgeon's glass, where the part is drawn out. What the hand does is in cuts.ts.
import * as THREE from 'three';
import { AILMENTS, TOUCHES, feeOf, type OperationState, type Trick } from '@proxytable/shared/tables';
import { make } from '../../progress/ui.js';
import { CHROME, DARK, GOLD, glow, paint, type Kit } from '../floor/kit.js';
import { fitText, painted } from '../floor/paint.js';
import { clink, count as beep, deny, flip, plop, register, tick, womp, zing } from '../sound.js';
import { BEATS, PART, STEPS, TALL, fastOf, flies, gripOn, kickIn, locked, pull, roomOf, shake, squeeze, timeOf, wayOf, type Grip } from './cuts.js';
import type { Thing, V3 } from './pieces.js';
import { lines } from './paper.js';
import { around, box3, fromAbove, fromSeat, onTilted, tag, tilted, type Seen, type TableSet } from './set.js';
import { TOP, group3, printed, rounded, roundTable } from './wares.js';

const ICONS: readonly string[] = ['🧊', '🍎', '💔', '🦋', '🍖', '✏️', '🦴', '🍗', '🍞', '💧', '🔧', '🐴'];
const WARNS: Record<Trick, string> = {
  none: 'No tricks',
  shiver: 'Your hand shakes',
  beat: 'The walls beat: wait for a wide moment',
  flutter: 'Dodge the butterflies',
  cramp: 'Your hand locks now and then',
  dark: 'The lamp is out',
  slip: 'Slippery: it slides on',
  kick: 'The leg kicks: hold still in the middle',
};

// ---- the patient ---------------------------------------------------------------------------------

const BODY = 0.6;
const BED = TOP + 0.1;
const SKIN = paint('#f0b68c', 0.62, 0);
function limb(kit: Kit, r1: number, r2: number, from: V3, to: V3, material: THREE.Material): void {
  const [a, b] = [new THREE.Vector3(...from), new THREE.Vector3(...to)];
  const way = b.clone().sub(a);
  const mesh = kit.cylinder(r2, r1, way.length(), material, 0, 0, 0, 22);
  mesh.position.copy(a).addScaledVector(way, 0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), way.normalize());
  kit.ball(r1, material, ...from);
  kit.ball(r2, material, ...to);
}
const blob = (kit: Kit, material: THREE.Material, x: number, y: number, z: number, w: number, h: number, d: number): THREE.Mesh => {
  const mesh = kit.mesh(new THREE.SphereGeometry(1, 36, 24), material, x, y, z);
  mesh.scale.set(w, h, d);
  return mesh;
};
/** Where his skin is over a place on the table: he is asked himself. */
function patient(): THREE.Group {
  return group3((kit) => {
    const y = BED + 0.055;
    blob(kit, SKIN, 0, y + 0.03, -0.1, 0.2, 0.11, 0.25);
    blob(kit, SKIN, 0, y + 0.035, 0.06, 0.185, 0.115, 0.17);
    limb(kit, 0.05, 0.045, [0, y + 0.02, -0.27], [0, y + 0.02, -0.38], SKIN);
    blob(kit, SKIN, 0, y + 0.035, -0.46, 0.115, 0.105, 0.125);
    limb(kit, 0.055, 0.045, [-0.15, y + 0.02, -0.2], [-0.27, y + 0.01, -0.06], SKIN);
    limb(kit, 0.045, 0.036, [-0.27, y + 0.01, -0.06], [-0.285, y, 0.13], SKIN);
    limb(kit, 0.055, 0.045, [0.15, y + 0.02, -0.2], [0.26, y + 0.01, -0.06], SKIN);
    limb(kit, 0.045, 0.036, [0.26, y + 0.01, -0.06], [0.285, y, 0.13], SKIN);
    for (const way of [-1, 1]) {
      limb(kit, 0.08, 0.06, [way * 0.09, y + 0.01, 0.18], [way * 0.105, y + 0.015, 0.36], SKIN);
      limb(kit, 0.058, 0.042, [way * 0.105, y + 0.012, 0.36], [way * 0.108, y, 0.55], SKIN);
    }
  });
}
let spots: { at: V3; turn: V3 }[] | null = null;
/** Each ailment's place on his skin, and how the skin lies there. */
function spotOf(i: number): { at: V3; turn: V3 } {
  if (!spots) {
    const body = patient();
    body.updateMatrixWorld(true);
    spots = AILMENTS.map((it) => {
      const [x, z] = [it.x * BODY, it.y * BODY];
      const hit = new THREE.Raycaster(new THREE.Vector3(x, 3, z), new THREE.Vector3(0, -1, 0)).intersectObject(body)[0];
      if (!hit) return { at: [x, BED, z], turn: [0, 0, 0] };
      const up = hit.face!.normal.clone().transformDirection(hit.object.matrixWorld);
      return { at: [x, hit.point.y, z], turn: [Math.atan2(up.z, up.y), 0, -Math.asin(up.x)] };
    });
  }
  return spots[i]!;
}
function face(kit: Kit): void {
  const y = BED + 0.055;
  const on = (x: number, z: number): number => y + 0.035 + 0.105 * Math.sqrt(Math.max(0, 1 - (x / 0.115) ** 2 - ((z + 0.46) / 0.125) ** 2));
  const white = paint('#ffffff', 0.25, 0);
  const hair = paint('#6b3a1c', 0.8, 0);
  for (const x of [-0.037, 0.037]) {
    blob(kit, white, x, on(x, -0.452) - 0.004, -0.452, 0.025, 0.016, 0.028);
    kit.ball(0.0105, DARK, x + 0.004, on(x, -0.446) + 0.008, -0.445);
    const brow = kit.box(0.04, 0.01, 0.01, hair, x, on(x, -0.49) + 0.006, -0.492);
    brow.rotation.y = x > 0 ? -0.35 : 0.35;
    blob(kit, paint('#e88a70', 0.7, 0), x * 1.8, on(x * 1.8, -0.415) - 0.001, -0.415, 0.016, 0.004, 0.014);
    // Ears.
    blob(kit, SKIN, x * 3.1, y + 0.03, -0.45, 0.02, 0.026, 0.028);
  }
  // A worried mouth, a few hairs on end.
  for (let i = -3; i <= 3; i++) kit.ball(0.0065, paint('#7a2a22', 0.6, 0), i * 0.0105, on(i * 0.0105, -0.392) + 0.001, -0.392 + (i % 2 ? 0.004 : -0.002));
  for (let i = -3; i <= 3; i++) {
    const it = kit.mesh(new THREE.ConeGeometry(0.009, 0.06, 7), hair, i * 0.022, y + 0.07, -0.586 + Math.abs(i) * 0.008);
    it.rotation.set(-1.3, 0, -i * 0.16);
  }
  // Striped shorts.
  const [blue, pale] = [paint('#2f6fe0', 0.8, 0), paint('#f4f6ff', 0.8, 0)];
  for (let i = -4; i <= 4; i++) {
    const w = Math.sqrt(1 - (i / 5) ** 2);
    blob(kit, i % 2 ? pale : blue, i * 0.041, y + 0.028, 0.165, 0.024, 0.104 * w, 0.082 * w + 0.014);
  }
  kit.mesh(new THREE.TorusGeometry(0.0001 + 0.006, 0.003, 8, 16).rotateX(Math.PI / 2), paint('#c98660', 0.7, 0), 0, y + 0.149, 0.07);
  for (const way of [-1, 1]) {
    // Hands with fingers, feet with toes.
    blob(kit, SKIN, way * 0.287, y, 0.165, 0.032, 0.02, 0.036);
    for (let f = -1; f <= 1; f++) limb(kit, 0.0105, 0.009, [way * 0.287 + f * 0.019, y, 0.19], [way * 0.287 + f * 0.026, y + 0.002, 0.226], SKIN);
    limb(kit, 0.01, 0.009, [way * 0.262, y, 0.155], [way * 0.24, y + 0.004, 0.18], SKIN);
    blob(kit, SKIN, way * 0.112, y + 0.032, 0.583, 0.038, 0.068, 0.03);
    for (let t = 0; t < 4; t++) kit.ball(0.0125 - t * 0.0012, SKIN, way * (0.092 + t * 0.015), y + 0.1 - t * 0.007, 0.584);
    kit.ball(0.0125, paint('#d8d4c8', 0.8, 0), way * 0.112, y + 0.022, 0.55);
  }
}
function theatre(kit: Kit): void {
  const [steel, sheet] = [paint('#b9c4cc', 0.35, 0.5), paint('#8fd0cf', 0.9, 0)];
  kit.box(0.82, 0.05, 1.38, steel, 0, TOP + 0.03, 0);
  kit.box(0.76, 0.05, 1.32, sheet, 0, TOP + 0.072, 0);
  blob(kit, paint('#c9d6dc', 0.95, 0), 0, BED + 0.01, -0.47, 0.25, 0.05, 0.15);
  for (const x of [-0.39, 0.39]) for (const z of [-0.66, 0.66]) kit.ball(0.03, GOLD, x, TOP + 0.05, z);
  // A trolley with what doctors need.
  kit.box(0.26, 0.012, 0.42, CHROME, 0.66, TOP + 0.012, 0.2);
  for (const x of [0.535, 0.785]) kit.box(0.01, 0.03, 0.42, CHROME, x, TOP + 0.02, 0.2);
  for (const [x, z, long] of [[0.6, 0.16, 0.2], [0.645, 0.2, 0.26]] as const) {
    kit.box(0.012, 0.007, long, GOLD, x, TOP + 0.022, z);
    kit.ball(0.014, CHROME, x, TOP + 0.024, z - long / 2);
  }
  kit.cylinder(0.035, 0.035, 0.09, paint('#ffffff', 0.4, 0), 0.72, TOP + 0.06, 0.34, 20);
  kit.cylinder(0.036, 0.036, 0.03, paint('#d8263a', 0.5, 0), 0.72, TOP + 0.06, 0.34, 20);
  kit.cylinder(0.027, 0.027, 0.02, paint('#d8263a', 0.5, 0), 0.72, TOP + 0.113, 0.34, 20);
  // The heart machine.
  kit.box(0.3, 0.24, 0.16, paint('#aab4ac', 0.7, 0), -0.68, TOP + 0.14, -0.3).rotation.y = 0.5;
  const screen = kit.plane(0.25, 0.17, new THREE.MeshBasicMaterial({ map: painted(300, 204, (g) => {
    g.fillStyle = '#04140c';
    g.fillRect(0, 0, 300, 204);
    g.strokeStyle = '#0f4a2c';
    for (let i = 1; i < 12; i++) g.strokeRect(i * 25, -2, 0.1, 210), g.strokeRect(-2, i * 25, 310, 0.1);
    g.strokeStyle = g.shadowColor = '#5cff9a';
    g.shadowBlur = 12;
    g.lineWidth = 5;
    g.lineJoin = 'round';
    g.beginPath();
    for (const [x, y] of [[0, 120], [70, 120], [84, 100], [98, 120], [112, 120], [126, 40], [142, 176], [156, 120], [210, 120], [224, 100], [238, 120], [300, 120]] as const) g.lineTo(x, y);
    g.stroke();
  }) }), -0.68 + Math.sin(0.5) * 0.082, TOP + 0.15, -0.3 + Math.cos(0.5) * 0.082);
  screen.rotation.y = 0.5;
  for (let i = 0; i < 3; i++) kit.ball(0.012, glow(['#ff4a4a', '#ffd23f', '#5cff9a'][i]!, 1.2), -0.74 + i * 0.05, TOP + 0.265, -0.28 - i * 0.027);
}

// ---- through the glass ---------------------------------------------------------------------------

/** Half the plate's width on the table, where it hangs, and how it leans. */
const K = 0.5;
const PLATE: V3 = [0, TOP + 0.62, 0.1];
const LEAN: V3 = [1.12, 0, 0];
const on = (x: number, y: number, up = 0): V3 => tilted(PLATE, LEAN, x * K, up, y * K);
const [PW, PH] = [1280, Math.round(1280 * TALL)];
function cut(g: CanvasRenderingContext2D, what: number, beat: number): void {
  const px = (v: number): number => (v * PW) / 2;
  const grad = g.createRadialGradient(PW / 2, PH / 2, 60, PW / 2, PH / 2, PW * 0.6);
  grad.addColorStop(0, '#f6bd97');
  grad.addColorStop(1, '#d98a68');
  g.fillStyle = grad;
  g.fillRect(0, 0, PW, PH);
  // Pores, and the picture of what is the matter, large and faint.
  g.fillStyle = 'rgba(150, 70, 50, 0.16)';
  for (let i = 0; i < 260; i++) g.fillRect((i * 373) % PW, (i * 211) % PH, 3, 3);
  const way = wayOf(what);
  const line = (width: number, ink: string): void => {
    g.strokeStyle = ink;
    g.lineWidth = px(width);
    g.lineCap = g.lineJoin = 'round';
    g.beginPath();
    // A little past the end, so that it runs out over the edge.
    way.forEach((p, i) => (i ? g.lineTo(px(p.x + 1), px(p.y + TALL)) : g.moveTo(px(p.x + 1), px(p.y + TALL))));
    const [a, b] = [way.at(-2)!, way.at(-1)!];
    g.lineTo(px(b.x + 1 + (b.x - a.x) * 20), px(b.y + TALL + (b.y - a.y) * 20));
    g.stroke();
  };
  const full = (PART + roomOf(what)) * 2;
  const now = (PART + roomOf(what) * (1 - 0.5 * beat)) * 2;
  g.save();
  g.shadowColor = 'rgba(60, 10, 10, 0.7)';
  g.shadowBlur = 24;
  line(full + 0.062, '#8f98a6');
  g.restore();
  line(full + 0.052, '#eef2f7');
  line(full + 0.026, '#a7b0bd');
  line(full, '#d8323f');
  if (beat) line((full + now) / 2, '#b81f30');
  line(now, '#7c0f1e');
  line(now * 0.82, '#5c0a16');
  g.setLineDash([2, 26]);
  line(0.012, 'rgba(255, 200, 190, 0.55)');
  g.setLineDash([]);
  // The way out.
  const end = way.at(-1)!;
  const left = end.x < 0;
  const [x, y] = [px(end.x + 1) + (left ? 54 : -54), px(end.y + TALL)];
  g.save();
  g.fillStyle = g.shadowColor = '#7dffb0';
  g.shadowBlur = 16;
  g.beginPath();
  for (const [dx, dy] of [[-26, -14], [4, -14], [4, -32], [34, 0], [4, 32], [4, 14], [-26, 14]] as const) g.lineTo(x + (left ? -dx : dx), y + dy);
  g.fill();
  g.restore();
}
let hole: THREE.Texture | null = null;
/** Darkness with a small light in it, wherever the part is. */
function darkness(): THREE.Texture {
  if (hole) return hole;
  hole = painted(512, 512, (g) => {
    g.clearRect(0, 0, 512, 512);
    const light = g.createRadialGradient(256, 256, 24, 256, 256, 78);
    light.addColorStop(0, 'rgba(6, 3, 12, 0)');
    light.addColorStop(0.6, 'rgba(6, 3, 12, 0.35)');
    light.addColorStop(1, 'rgba(6, 3, 12, 0.975)');
    g.fillStyle = light;
    g.fillRect(0, 0, 512, 512);
  });
  hole.repeat.set(0.5, 0.5 * TALL);
  return hole;
}
const flat = (w: number, h: number, material: THREE.Material): THREE.Mesh => new THREE.Mesh(new THREE.PlaneGeometry(w, h).rotateX(-Math.PI / 2), material);
const icon = (what: number, size: number): THREE.Mesh => flat(size, size, new THREE.MeshBasicMaterial({ transparent: true, map: painted(128, 128, (g) => {
  g.font = '96px "Segoe UI Emoji", "Noto Color Emoji", sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(ICONS[what]!, 64, 70);
}) }));
const stars = (hard: number): number => (hard < 0.33 ? 1 : hard < 0.5 ? 2 : 3);
/** A chart to choose from: what is to be done, how hard, and for how much. */
function chart(what: number, pays: number, double: boolean): THREE.Object3D {
  return group3((kit) => {
    const it = AILMENTS[what]!;
    kit.box(0.4, 0.008, 0.5, paint('#8a5a34', 0.7, 0), 0, -0.006, 0);
    kit.box(0.13, 0.016, 0.03, CHROME, 0, 0.004, -0.238);
    const page = flat(0.37, 0.46, printed(painted(518, 644, (g) => {
      rounded(g, 0, 0, 518, 644, 0, '#fffdf4');
      rounded(g, 0, 0, 518, 96, 0, double ? '#e0a11b' : '#c3122f');
      g.fillStyle = '#ffffff';
      fitText(g, double ? 'PAYS DOUBLE!' : 'PATIENT CHART', 259, 54, 460, 48);
      g.font = '150px "Segoe UI Emoji", "Noto Color Emoji", sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(ICONS[what]!, 259, 196);
      g.fillStyle = '#1a1420';
      lines(g, it.name, 259, 326, 470, 52, 2);
      g.fillStyle = '#c3122f';
      fitText(g, '●'.repeat(stars(it.hard)) + '○'.repeat(3 - stars(it.hard)), 259, 406, 200, 40);
      g.fillStyle = '#5a4a50';
      lines(g, WARNS[it.trick], 259, 474, 470, 34, 2, undefined, 600);
      g.fillStyle = '#137a3c';
      fitText(g, `$${pays}`, 259, 582, 400, 96);
    }), 0.3));
    page.position.set(0, 0.0005, 0.012);
    kit.to.add(page);
  });
}
function tweezers(): THREE.Object3D {
  return group3(({ box, ball }) => {
    for (const way of [-1, 1]) {
      const arm = box(0.009, 0.007, 0.36, CHROME, way * 0.022, 0.03, 0.2);
      arm.rotation.set(-0.16, way * -0.045, 0);
    }
    ball(0.02, GOLD, 0, 0.062, 0.385);
  });
}

// ---- the table -----------------------------------------------------------------------------------

const gripOf = (s: Seen<OperationState> | null): Grip | null => {
  const grip = s?.ui.grip as Grip | undefined;
  return grip && s!.mine && s!.v.card === grip.what && s!.v.count === grip.count ? grip : null;
};
const pointAt = (ray: THREE.Ray): THREE.Vector2 | null => {
  const p = onTilted(ray, PLATE, LEAN);
  return p && new THREE.Vector2(p.x / K, p.z / K);
};
/** How near the part it has to be taken hold of. */
const REACH = 0.17;
/** How often the others are told how far it is. */
const TELLS = 14;

export const OPERATION_SET: TableSet<OperationState> = {
  kind: 'operation',
  build(kit) {
    roundTable(kit, 1.2, '#1f6b78', 6);
    theatre(kit);
    kit.to.add(patient());
    face(kit);
    AILMENTS.forEach((_, i) => {
      const { at, turn } = spotOf(i);
      const ring = new THREE.Group();
      ring.position.set(...at);
      ring.rotation.set(turn[0], turn[1], turn[2], 'YXZ');
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.031, 0.0055, 10, 28).rotateX(Math.PI / 2), CHROME);
      const deep = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.004, 28), paint('#7c0f1e', 0.6, 0));
      ring.add(rim, deep);
      kit.to.add(ring);
    });
  },
  make(shape) {
    const [what, a = '0', b = '0', c = ''] = shape.split(':');
    const i = Number(a);
    if (what === 'part') return icon(i, 0.05);
    if (what === 'nose') return new THREE.Mesh(new THREE.SphereGeometry(0.023, 20, 14), a === '1' ? glow('#ff2020', 3) : paint('#c8202c', 0.25, 0));
    if (what === 'chart') return chart(i, Number(b), c === '2');
    if (what === 'tweezers') return tweezers();
    if (what === 'plate') return group3((kit) => {
      kit.box(K * 2 + 0.05, 0.02, K * 2 * TALL + 0.05, paint('#3a4a58', 0.4, 0.3), 0, -0.014, 0);
      kit.to.add(flat(K * 2, K * 2 * TALL, printed(painted(PW, PH, (g) => cut(g, i, Number(b) / (BEATS - 1))), 0.5)));
    });
    if (what === 'rim') return group3((kit) => {
      const light = a === '1' ? glow('#ff2020', 2.6) : GOLD;
      for (const way of [-1, 1]) {
        kit.box(K * 2 + 0.07, 0.022, 0.018, light, 0, 0.002, way * (K * TALL + 0.017));
        kit.box(0.018, 0.022, K * 2 * TALL + 0.05, light, way * (K + 0.026), 0.002, 0);
      }
    });
    if (what === 'token') return group3((kit) => {
      kit.cylinder(PART * K, PART * K, 0.01, paint('#d6cfc0', 0.6, 0), 0, 0.005, 0, 32);
      const top = icon(i, PART * K * 1.7);
      top.position.y = 0.0108;
      kit.to.add(top);
    });
    if (what === 'fly') return icon(3, 0.075);
    if (what === 'dark') return flat(K * 2, K * 2 * TALL, new THREE.MeshBasicMaterial({ map: darkness(), transparent: true, depthWrite: false }));
    if (what === 'time') return flat(1, 0.026, new THREE.MeshBasicMaterial({ color: ['#ff4a3a', '#ffd23f', '#5cff9a'][i]! }));
    return tag(shape);
  },
  things(s) {
    const v = s?.v;
    const out: Thing[] = [];
    const nose = spotNose();
    out.push({ id: 'nose', shape: `nose:${v && ((v.card === null && v.last && !v.last.out) || v.touched) ? 1 : 0}`, at: nose });
    for (const i of v?.left ?? AILMENTS.keys()) {
      if (i === v?.card) continue;
      const { at, turn } = spotOf(i);
      const up = tilted(at, turn, 0, 0.006, 0);
      out.push({ id: `p${i}`, shape: `part:${i}`, at: up, turn });
    }
    if (!s || !v) return [...out, { id: 'tweezers', shape: 'tweezers', at: [0.72, TOP + 0.03, 0.02] }];
    const playing = s.phase === 'playing';
    if (playing) out.push({ id: 'calm', shape: `tag:${v.calm > 6 ? `❤ × ${v.calm}` : '❤'.repeat(v.calm)}|botches he will still take|#ff8a94|0.36`, at: [-0.68, TOP + 0.4, -0.3] });
    if (v.card === null) {
      out.push({ id: 'tweezers', shape: 'tweezers', at: [0.72, TOP + 0.03, 0.02] });
      if (playing) v.offer.forEach((what, k) => {
        out.push({ id: `c${v.count}-${what}`, shape: `chart:${what}:${feeOf(v, what)}:${v.double === what ? 2 : 1}`, at: [(k - (v.offer.length - 1) / 2) * 0.46, TOP + 0.3, 0.84], turn: [0.95, 0, 0], from: [0.9, TOP + 0.1, 0.5], press: s.mine ? () => s.play({ do: 'pick', what }) : undefined });
      });
      return out;
    }
    // The operation itself, as its doctor does it or as the others see it go.
    const what = v.card;
    const grip = gripOf(s);
    const t = grip?.time ?? 0;
    const step = grip?.step ?? Math.round(v.part * STEPS);
    const p = grip ? grip.at.clone().add(shake(grip)) : wayOf(what)[step]!;
    const beat = Math.round(((1 - squeeze(what, t)) / 0.5) * (BEATS - 1));
    const quick = !!grip;
    // Between two words of the doctor it goes along the cut, not across it.
    const was = Math.min(step, s.ui.shown?.count === v.count ? s.ui.shown.step : 0);
    const by = quick ? [] : Array.from({ length: 5 }, (_, k) => wayOf(what)[Math.round(was + ((step - was) * (k + 1)) / 6)]!);
    if (!quick && s.ui.shown?.step !== step) s.ui.shown = { count: v.count, step };
    const along = (up: number): Partial<Thing> => (quick ? { quick } : { by: by.map((q) => on(q.x, q.y, up)), slow: 1.1, hop: 0 });
    out.push({ id: 'plate', shape: `plate:${what}:${beat}`, at: PLATE, turn: LEAN, from: [0, TOP + 0.2, 0] });
    out.push({ id: 'rim', shape: `rim:${grip ? (grip.touched && grip.safe > 0.75 ? 1 : 0) : v.touched ? 1 : 0}`, at: PLATE, turn: LEAN, from: [0, TOP + 0.2, 0] });
    flies(what, t).forEach((f, k) => out.push({ id: `fly${k}`, shape: 'fly', at: on(f.x, f.y, 0.03), turn: [LEAN[0], 0, Math.sin(t * 20 + k) * 0.5], quick: true }));
    if (AILMENTS[what]!.trick === 'dark') {
      darkness().offset.set(0.25 + (-p.x * 0.5) / 2, 0.5 - 0.25 * TALL + (p.y * 0.5) / 2);
      out.push({ id: 'dark', shape: 'dark', at: on(0, 0, 0.004), turn: LEAN, quick: true });
    }
    out.push({ id: 'token', shape: `token:${what}`, at: on(p.x, p.y, grip?.held ? 0.016 : 0.006), turn: LEAN, ...along(0.006) });
    const open = grip && !grip.held;
    out.push({ id: 'tweezers', shape: 'tweezers', at: on(p.x + (open ? 0.05 : 0), p.y + (open ? 0.1 : 0), open ? 0.05 : 0.02), turn: [0.5, 0.55, 0], size: 0.8, ...along(0.02) });
    const left = grip ? Math.max(0, 1 - t / timeOf(what)) : 1;
    if (grip) {
      const fast = t < fastOf(what) && !grip.touched;
      out.push({ id: 'time', shape: `time:${fast ? 2 : left > 0.25 ? 1 : 0}`, at: on(-(1 - left), TALL + 0.1, 0.006), turn: LEAN, size: [Math.max(0.001, left * K * 2), 1, 1], quick: true });
    }
    const near = AILMENTS[what]!.trick === 'kick' && grip ? kickIn(t) : 9;
    const words = near < 0.7 ? 'HOLD STILL!' : grip && locked(grip) ? 'CRAMP!' : AILMENTS[what]!.name;
    const worth = feeOf(v, what) * (v.touched || grip?.touched ? 0.5 : 1);
    out.push({ id: 'title', shape: `tag:${words}|$${worth}${v.touched ? ', one touch already' : ''}|${words === AILMENTS[what]!.name ? '#ffe58a' : '#ff5a4a'}|0.5`, at: on(0, -TALL - 0.21, 0.01) });
    return out;
  },
  hit(s, ray) {
    const grip = gripOf(s);
    if (!grip || grip.held) return null;
    const p = pointAt(ray);
    return p && p.distanceTo(grip.at) < REACH ? { key: 'part', act: () => {} } : null;
  },
  hand(s, ray, what) {
    const grip = gripOf(s);
    if (!grip) return;
    const p = pointAt(ray);
    if (what === 'down') {
      if (p && p.distanceTo(grip.at) < REACH) {
        grip.held = true;
        grip.off.copy(grip.at).sub(p);
        grip.to.copy(grip.at);
        clink();
      }
      return true;
    }
    if (what === 'up') {
      if (grip.held) grip.held = false;
      return true;
    }
    if (p && grip.held) grip.to.copy(p).add(grip.off);
    return true;
  },
  frame(s, dt) {
    if (!s.mine || s.phase !== 'playing' || s.v.card === null) {
      s.ui.grip = undefined;
      return;
    }
    let grip = gripOf(s);
    if (!grip) s.ui.grip = grip = gripOn(s.v.card, s.v.count, s.v.part, s.v.touched);
    if (grip.done) return;
    const before = grip.time;
    // In short steps, however slowly the page is drawn.
    for (let left = Math.min(0.25, dt); left > 1e-6 && !grip.done; left -= 0.016) {
      const came = pull(grip, Math.min(0.016, left));
      if (!came) continue;
      if (came === 'touch') {
        zing();
        deny();
        grip.done = grip.touched >= TOUCHES;
        s.play({ do: 'touch' });
      } else {
        grip.done = true;
        s.play(came === 'out' ? { do: 'out', fast: grip.time < fastOf(grip.what) } : { do: 'late' });
      }
    }
    // His heart beats faster as the time runs out.
    const pulse = (t: number): number => Math.floor(t + (t / timeOf(grip.what)) ** 2 * t * 0.9);
    if (pulse(grip.time) !== pulse(before)) tick();
    const told = Math.floor((grip.step / STEPS) * TELLS);
    if (!grip.done && told > (s.ui.told?.count === grip.count ? s.ui.told.at : 0)) {
      s.ui.told = { count: grip.count, at: told };
      s.play({ do: 'at', part: Math.min(0.99, grip.step / STEPS) });
    }
    s.again();
  },
  bar(s) {
    if (!s.mine || s.phase !== 'playing') return [];
    if (s.v.card === null) return [make('span', 'ct-note', 'Choose a chart: more dots are harder and pay more.')];
    return [make('span', 'ct-note', `Hold the mouse button on the part and draw it out to the green arrow, without touching the sides. ${WARNS[AILMENTS[s.v.card]!.trick]}.`)];
  },
  score: (s, i) => `$${s.v.cash[i]!.toLocaleString('en-US')}`,
  view(s) {
    if (s.v.card !== null && s.phase === 'playing') {
      const points = [[-1.06, -TALL - 0.34], [1.06, -TALL - 0.34], [-1.06, TALL + 0.14], [1.06, TALL + 0.14]].map(([x, y]) => new THREE.Vector3(...on(x!, y!)));
      return { points, way: new THREE.Vector3(0, Math.cos(LEAN[0]), Math.sin(LEAN[0])) };
    }
    if (s.angle === 'top') return fromAbove(0, box3(-0.6, 0.6, TOP, TOP + 0.12, -0.72, 0.9));
    return fromSeat(0, 1.75, box3(-0.72, 0.72, TOP, TOP + 0.36, -0.5, 0.86), 2.15);
  },
  angles: ['seat', 'top'],
  place: around(1.68),
  rules: [
    'Choose one of three charts. Hold the mouse button on the part and draw it through the cut to the green arrow. You may let go and take hold again, but the time runs on.',
    'Touch the side once and you get half the pay. Touch it twice, or run out of time, and the operation is botched: the next doctor can do it for double.',
    'Finish clean while the bar is green and you get half as much again. Most ailments have a trick of their own: it is on the chart.',
    'The hearts show how many botched operations the patient will take before he walks out. When he does, or when everything is out, the most money wins.',
  ],
  sound(before, now) {
    const [a, b] = [before.v, now.v];
    if (b.card !== null && a.card === null) return flip();
    if (b.count !== a.count) {
      if (b.last?.out) {
        plop();
        setTimeout(register, 160);
      } else {
        if (!before.mine) deny();
        setTimeout(womp, 250);
      }
      return;
    }
    if (b.touched > a.touched && !now.mine) deny();
    else if (b.card !== null && !now.mine) beep(false);
  },
};
/** The tip of his nose. */
function spotNose(): V3 {
  return [0, BED + 0.2, -0.425];
}
