// Air hockey on its own table: each player at an end, their mallet following the pointer.
import * as THREE from 'three';
import { RINK } from '@proxytable/shared';
import { openAirHockey } from '../airHockey.js';
import { flat } from './flat.js';
import { DARK, glow, lit, make3d, paint, type Kit } from './kit.js';
import { label } from './label.js';
import { figure } from './people.js';
import { painted } from './paint.js';
import type { Station } from './plan.js';
import { corners, frame, isNumbers, live, type Offer } from './play.js';

const ICE = 0.875;

export function airHockey(kit: Kit, s: Station, group: THREE.Group, offer: Offer): (t: number) => void {
  const w = s.w - 0.5;
  /** Metres to one of the game's own measure. */
  const M = (w - 0.24) / RINK.width;
  const d = RINK.height * M + 0.24;
  for (const z of [-1, 1]) kit.box(w * 0.7, 0.6, 0.4, DARK, 0, 0.3, z * (d / 2 - 0.5));
  kit.box(w, 0.3, d, paint('#1b2a6b', 0.25, 0.3), 0, 0.72, 0);
  const ice = lit(painted(800, 1400, (g) => {
    g.fillStyle = '#dff4ff';
    g.fillRect(0, 0, 800, 1400);
    g.fillStyle = 'rgba(40, 90, 150, 0.28)';
    for (let y = 25; y < 1400; y += 50) for (let x = 25; x < 800; x += 50) g.fillRect(x - 2, y - 2, 4, 4);
    g.strokeStyle = '#2f7dff';
    g.lineWidth = 12;
    g.beginPath();
    g.moveTo(0, 700);
    g.lineTo(800, 700);
    g.moveTo(524, 700);
    g.arc(400, 700, 124, 0, Math.PI * 2);
    g.stroke();
    g.strokeStyle = '#ff3d5e';
    for (const y of [0, 1400]) {
      g.beginPath();
      g.arc(400, y, 200, 0, Math.PI * 2);
      g.stroke();
      g.fillStyle = '#05070d';
      g.fillRect(400 - RINK.goal, y ? 1378 : 0, RINK.goal * 2, 22);
    }
  }), 0.62);
  // Its lamp is not to shine back at you out of the ice.
  ice.roughness = 0.9;
  const top = kit.plane(w - 0.24, d - 0.24, ice, 0, ICE, 0);
  top.rotation.x = -Math.PI / 2;
  const rim = glow('#39d5ff', 1.7);
  for (const side of [-1, 1]) {
    kit.box(0.1, 0.14, d, DARK, side * (w / 2 - 0.05), 0.92, 0);
    kit.box(0.04, 0.025, d, rim, side * (w / 2 - 0.05), 1, 0);
    // The ends, open where the goals are.
    for (const x of [-1, 1]) {
      const wide = (w - RINK.goal * M) / 2;
      kit.box(wide, 0.14, 0.1, DARK, x * (w / 2 - wide / 2), 0.92, side * (d / 2 - 0.05));
      kit.box(wide, 0.025, 0.04, rim, x * (w / 2 - wide / 2), 1, side * (d / 2 - 0.05));
    }
  }
  const mallet = (c: string): THREE.Mesh => {
    const base = kit.cylinder(RINK.mallet * M * 0.93, RINK.mallet * M, 0.05, paint(c, 0.25), 0, ICE + 0.03, 0, 32);
    make3d(base).cylinder(0.045, 0.055, 0.1, paint(c, 0.25), 0, 0.07, 0);
    return live(base);
  };
  // Seat 0 is at the front end.
  const mallets = [mallet('#ffc21a'), mallet('#ff3d4d')];
  const puck = live(kit.cylinder(RINK.puck * M, RINK.puck * M, 0.025, glow('#ff5f2e', 0.8), 0, ICE + 0.015, 0, 32));
  const parts = [puck, ...mallets];
  // The score, over the middle of the table, readable from either end.
  const board = new THREE.Group();
  board.position.set(-w / 2 - 0.1, 1.5, 0);
  group.add(board);
  const post = make3d(board);
  post.box(0.06, 1.4, 0.06, DARK, 0, -0.75, 0);
  const scores = [0, 1].map((end) => {
    const l = label(board, 0.62, 0.34, '#05070d');
    l.mesh.rotation.y = end * Math.PI + (end ? -0.5 : 0.5);
    l.mesh.position.set(0.1, 0, end ? -0.12 : 0.12);
    return l;
  });
  const foe = figure(43);
  foe.group.position.set(0, 0, -d / 2 - 0.45);
  foe.group.rotation.y = Math.PI;
  group.add(live(foe.group));
  foe.group.visible = false;

  let look: { rink: number[]; seat: 0 | 1 } | null = null;
  const at = (x: number, y: number): [number, number] => [(x - RINK.width / 2) * M, (y - RINK.height / 2) * M];
  offer({
    show(raw) {
      const { rink, seat, score, foe: bot } = (raw ?? {}) as { rink?: unknown; seat?: unknown; score?: unknown; foe?: unknown };
      const good = isNumbers(rink, 6);
      foe.group.visible = good && !!bot;
      if (!good) {
        look = null;
        for (const l of scores) l.say('');
        return;
      }
      const first = !look;
      look = { rink, seat: seat === 1 ? 1 : 0 };
      const [a, b] = isNumbers(score, 2) ? score : [0, 0];
      scores[0]!.say(`${a} – ${b}`);
      scores[1]!.say(`${b} – ${a}`);
      parts.forEach((part, i) => {
        const [x, z] = at(rink[i * 2]!, rink[i * 2 + 1]!);
        // Set down anew, as after a goal, rather than slid there.
        if (first || Math.hypot(part.position.x - x, part.position.z - z) > 0.9) part.position.set(x, part.position.y, z);
      });
    },
    move(dt) {
      if (foe.group.visible) foe.move(dt, 0);
      if (!look) return;
      const near = 1 - Math.exp(-dt * 32);
      parts.forEach((part, i) => {
        const [x, z] = at(look!.rink[i * 2]!, look!.rink[i * 2 + 1]!);
        part.position.x += (x - part.position.x) * near;
        part.position.z += (z - part.position.z) * near;
      });
    },
    sit: (host) => flat(host, openAirHockey, (machine) => ({
      view() {
        const end = look?.seat === 1 ? -1 : 1;
        return frame(corners(-w / 2, w / 2, ICE, ICE, -d / 2, d / 2), new THREE.Vector3(0, 1.3, end), host.aspect(), host.below());
      },
      stand: () => ({ x: 0, z: (look?.seat === 1 ? -1 : 1) * (d / 2 + 0.45), yaw: look?.seat === 1 ? Math.PI : 0 }),
      point() {
        const sight = host.sight();
        if (sight.direction.y > -0.01) return;
        const hit = sight.at((ICE + 0.03 - sight.origin.y) / sight.direction.y, new THREE.Vector3());
        machine.to?.(hit.x / M + RINK.width / 2, hit.z / M + RINK.height / 2);
      },
    })),
  });
  // Left to itself the puck goes on drifting.
  const bounce = (v: number): number => 1 - Math.abs((((v % 4) + 4) % 4) - 2);
  return (t) => {
    if (look) return;
    puck.position.x = bounce(t * 1.13) * (w / 2 - 0.25);
    puck.position.z = bounce(t * 0.9) * (d / 2 - 0.6);
    mallets.forEach((m, i) => {
      m.position.z = (i ? -1 : 1) * (d / 2 - 0.45);
      m.position.x += (puck.position.x * 0.8 - m.position.x) * 0.08;
    });
  };
}
