// The neon of the hall: lines of light along every wall, and great rings overhead.
import * as THREE from 'three';
import { DARK, glow, make3d } from './kit.js';
import { HALL } from './plan.js';

export function neonLines(scene: THREE.Scene, moving: ((t: number) => void)[]): void {
  const { box, mesh } = make3d(scene);
  const { width: W, depth: D, height: H } = HALL;
  const pink = glow('#ff4fd8', 1.8);
  const blue = glow('#39d5ff', 1.6);
  const violet = glow('#8f6bff', 1.4);

  // At the foot of the walls, and over the machines in a line that steps up and down.
  for (const [long, turn, away] of [[W, 0, D / 2], [D, 1, W / 2]] as const) {
    for (const side of [-1, 1]) {
      const line = (at: number, y: number, w: number, h: number, material: THREE.Material): void => {
        const off = side * (away - 0.04);
        if (turn) box(0.04, h, w, material, off, y, at);
        else box(w, h, 0.04, material, at, y, off);
      };
      line(0, 0.12, long, 0.06, blue);
      const parts = Math.round(long / 4);
      for (let i = 0; i < parts; i++) {
        line((i + 0.5) * (long / parts) - long / 2, i % 2 ? 6.9 : 6.55, long / parts, 0.05, i % 2 ? pink : blue);
        if (i) line(i * (long / parts) - long / 2, 6.725, 0.05, 0.4, violet);
      }
    }
  }

  // Overhead, great rings of light.
  const rings: THREE.Mesh[] = [];
  for (const [x, z, r, colour] of [[-14, -6, 2.1, '#39d5ff'], [14, -6, 2.1, '#ff4fd8'], [-14, 5.5, 2.1, '#ffd23f'], [14, 5.5, 2.1, '#8f6bff'], [-36, -6, 2.1, '#ff4fd8'], [36, -6, 2.1, '#39d5ff'], [-36, 7, 2.1, '#8f6bff'], [36, 7, 2.1, '#ffd23f']] as const) {
    const material = glow(colour, 1.5).clone();
    const ring = mesh(new THREE.TorusGeometry(r, 0.06, 10, 72), material, x, 6.6, z);
    ring.rotation.x = Math.PI / 2;
    ring.castShadow = false;
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      box(0.015, H - 6.6, 0.015, DARK, x + Math.cos(a) * r, (H + 6.6) / 2, z + Math.sin(a) * r).castShadow = false;
    }
    rings.push(ring);
  }
  moving.push((t) => rings.forEach((r, i) => void ((r.material as THREE.MeshStandardMaterial).emissiveIntensity = 1.2 + 0.6 * Math.sin(t * 1.4 + i * 1.3))));
}
