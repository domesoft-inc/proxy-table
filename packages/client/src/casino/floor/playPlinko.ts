// The Plinko board: its pegs stand where the game's own are, and every ball falls on it.
import * as THREE from 'three';
import { PEGS, PLINKO, PLINKO_PAYS } from '@proxytable/shared';
import { openPlinko, type PlinkoLook } from '../plinko.js';
import { flat } from './flat.js';
import { BULB, glow, type Kit } from './kit.js';
import { fitText, painted } from './paint.js';
import { isNumbers, live, straightOn, type Offer } from './play.js';

const MOST = 100;
/** Metres to one of the game's own measure, and the height of its floor. */
const M = 0.0385;
const FLOOR = 0.98;
const at = (x: number, y: number): [number, number] => [(x - PLINKO.width / 2) * M, FLOOR + (PLINKO.height - y) * M];

export function plinkoStand(kit: Kit, group: THREE.Group, offer: Offer): (t: number) => void {
  const pins = new THREE.InstancedMesh(new THREE.SphereGeometry(PLINKO.pegR * M, 12, 8), BULB, PEGS.length);
  PEGS.forEach(({ x, y }, i) => pins.setMatrixAt(i, new THREE.Matrix4().makeTranslation(...at(x, y), 0)));
  group.add(pins);
  const colours = ['#ff4a4a', '#ff9d3a', '#ffd23f', '#8be05a', '#5ccf6e'];
  const wide = (PLINKO.width / PLINKO_PAYS.length) * M;
  const slots = PLINKO_PAYS.map((pays, i) => {
    const [x] = at(((i + 0.5) * PLINKO.width) / PLINKO_PAYS.length, 0);
    const colour = colours[Math.min(i, PLINKO_PAYS.length - 1 - i)]!;
    const map = painted(256, 160, (g) => {
      g.fillStyle = colour;
      g.fillRect(0, 0, 256, 160);
      g.fillStyle = '#1a0a18';
      fitText(g, `${pays}×`, 128, 86, 230, 92);
    });
    const face = new THREE.MeshStandardMaterial({ map, emissive: '#ffffff', emissiveMap: map, emissiveIntensity: 0.4 });
    live(kit.plane(wide * 0.92, wide * 0.58, face, x, FLOOR + 0.1, 0.02));
    if (i) kit.box(0.02, 0.3, 0.12, glow('#ffd23f', 0.5), x - wide / 2, FLOOR + 0.13, -0.01);
    return face;
  });
  const balls = live(new THREE.InstancedMesh(new THREE.SphereGeometry(PLINKO.ballR * M, 16, 12), glow('#ff8a1e', 0.75), MOST));
  balls.count = 0;
  balls.frustumCulled = false;
  balls.castShadow = true;
  group.add(balls);
  /** The whole board, for the eyes. */
  const board = live(new THREE.Mesh(new THREE.PlaneGeometry(PLINKO.width * M, PLINKO.height * M + 0.2), new THREE.MeshBasicMaterial({ visible: false })));
  board.position.set(0, FLOOR + (PLINKO.height * M) / 2 + 0.05, 0);
  group.add(board);

  let look: PlinkoLook | null = null;
  let hit = 0;
  const places = new Map<number, THREE.Vector2>();
  const lit = slots.map(() => 0);
  const matrix = new THREE.Matrix4();
  offer({
    show(raw) {
      const it = raw as Partial<PlinkoLook> | null;
      look = it && Array.isArray(it.balls) ? { balls: it.balls.filter((b) => isNumbers(b, 3)).slice(0, MOST), hits: isNumbers(it.hits, 2) ? it.hits : [0, 0] } : null;
      if (!look) return;
      if (look.hits[0]! > hit && look.hits[1]! in lit) lit[look.hits[1]!] = 1;
      hit = look.hits[0]!;
    },
    move(dt) {
      lit.forEach((v, i) => {
        if (v <= 0) return;
        lit[i] = Math.max(0, v - dt * 1.6);
        slots[i]!.emissiveIntensity = 0.4 + lit[i]! * 0.9;
      });
      if (!look) return;
      const near = 1 - Math.exp(-dt * 38);
      const here = new Set<number>();
      look.balls.forEach(([id, x, y], i) => {
        const [px, py] = at(x!, y!);
        const place = places.get(id!) ?? new THREE.Vector2(px, py);
        places.set(id!, place);
        here.add(id!);
        place.x += (px - place.x) * near;
        place.y += (py - place.y) * near;
        balls.setMatrixAt(i, matrix.makeTranslation(place.x, place.y, 0.03));
      });
      for (const id of places.keys()) if (!here.has(id)) places.delete(id);
      balls.count = look.balls.length;
      balls.instanceMatrix.needsUpdate = true;
    },
    sit: (host) => flat(host, openPlinko, () => ({
      view: () => straightOn(board, PLINKO.width * M, PLINKO.height * M + 0.2, host.aspect(), host.below()),
      stand: () => ({ x: 0, z: 1.3, yaw: 0 }),
    })),
  });
  // Left to itself, a ball now and then: from peg to peg, a hop at each.
  const rows = 8;
  return (t) => {
    if (look) return;
    const each = 0.34;
    const run = t / each / (rows + 2);
    const down = (run % 1) * (rows + 2);
    const seed = Math.floor(run) * 7919 + 13;
    const row = Math.min(rows, Math.floor(down));
    let x = PLINKO.width / 2;
    for (let r = 0; r < row; r++) x += (seed >> r) & 1 ? 5 : -5;
    const part = Math.min(1, down - row);
    const [px, py] = at(row < rows ? x + ((seed >> row) & 1 ? 5 : -5) * part : x, row < rows ? 7.5 + (row + part) * 10 : Math.min(PLINKO.height - 3, 87.5 + part * 10));
    balls.count = 1;
    balls.setMatrixAt(0, matrix.makeTranslation(px, py + (row < rows ? Math.sin(part * Math.PI) * 0.1 : 0), 0.03));
    balls.instanceMatrix.needsUpdate = true;
  };
}
