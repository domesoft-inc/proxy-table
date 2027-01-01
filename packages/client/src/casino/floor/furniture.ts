// What stands on the plots kept for games to come: somewhere to sit, a palm, a machine under its cloth.
import * as THREE from 'three';
import { GOLD, make3d } from './kit.js';
import { neon } from './paint.js';
import type { Plot } from './plan.js';

const VELVET = new THREE.MeshStandardMaterial({ color: '#8d1430', roughness: 0.75 });
const CLOTH = new THREE.MeshStandardMaterial({ color: '#5a1a86', roughness: 0.7, side: THREE.DoubleSide });
const LEAF = new THREE.MeshStandardMaterial({ color: '#2f8a45', roughness: 0.7, side: THREE.DoubleSide });
const TRUNK = new THREE.MeshStandardMaterial({ color: '#6b4426', roughness: 0.9 });
const POT = new THREE.MeshStandardMaterial({ color: '#241420', roughness: 0.35 });

function palm(to: THREE.Object3D, y: number, tall: number): void {
  const { mesh, cylinder } = make3d(to);
  cylinder(0.05, 0.08, tall, TRUNK, 0, y + tall / 2, 0, 10);
  for (let i = 0; i < 11; i++) {
    const a = i * 2.4;
    const long = 0.95 - (i % 3) * 0.14;
    const droop = 0.35 + (i % 4) * 0.12;
    const curve = new THREE.QuadraticBezierCurve(new THREE.Vector2(0, 0), new THREE.Vector2(long * 0.5, 0.42), new THREE.Vector2(long, 0.3 - droop));
    const points = curve.getPoints(8);
    const at: number[] = [];
    const index: number[] = [];
    points.forEach((p, k) => {
      const wide = Math.sin((k / 8) * Math.PI * 0.9 + 0.2) * 0.11;
      for (const side of [-1, 1]) at.push(Math.cos(a) * p.x - Math.sin(a) * wide * side, p.y, Math.sin(a) * p.x + Math.cos(a) * wide * side);
      if (k) index.push(k * 2 - 2, k * 2 - 1, k * 2, k * 2 - 1, k * 2 + 1, k * 2);
    });
    const leaf = new THREE.BufferGeometry();
    leaf.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
    // Laid out only to match the other shapes it is joined with.
    leaf.setAttribute('uv', new THREE.Float32BufferAttribute(new Array(points.length * 4).fill(0), 2));
    leaf.setIndex(index);
    leaf.computeVertexNormals();
    mesh(leaf, LEAF, 0, y + tall, 0);
  }
}

export function furnish(plot: Plot, to: THREE.Object3D): void {
  const { mesh, box, cylinder, ball, plane } = make3d(to);
  if (plot.kind === 'seat') {
    // A round seat about a palm.
    cylinder(1.2, 1.2, 0.12, POT, 0, 0.06, 0, 40);
    cylinder(1.25, 1.25, 0.3, VELVET, 0, 0.3, 0, 40);
    const edge = mesh(new THREE.TorusGeometry(1.17, 0.09, 10, 48), VELVET, 0, 0.45, 0);
    edge.rotation.x = Math.PI / 2;
    cylinder(0.5, 0.68, 0.62, VELVET, 0, 0.75, 0, 32);
    cylinder(0.53, 0.53, 0.07, GOLD, 0, 1.08, 0, 32);
    palm(to, 1.08, 0.85);
    return;
  }
  if (plot.kind === 'palm') {
    cylinder(0.42, 0.3, 0.62, POT, 0, 0.31, 0, 28);
    cylinder(0.44, 0.44, 0.06, GOLD, 0, 0.62, 0, 28);
    palm(to, 0.6, 1.5);
    return;
  }
  // A machine nobody may see yet: a cloth over it, ropes about it.
  const cloth = new THREE.CylinderGeometry(0.55, 0.95, 2.1, 72, 12, true);
  const p = cloth.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const a = Math.atan2(p.getZ(i), p.getX(i));
    const low = (1.05 - p.getY(i)) / 2.1;
    const fold = 1 + Math.sin(a * 11) * 0.09 * low + Math.sin(a * 5 + 1) * 0.05 * low;
    // Squarish, as from what is under it.
    const square = 1 / Math.max(Math.abs(Math.cos(a)), Math.abs(Math.sin(a))) ** 0.6;
    p.setXYZ(i, p.getX(i) * fold * square, p.getY(i), p.getZ(i) * fold * square);
  }
  cloth.computeVertexNormals();
  mesh(cloth, CLOTH, 0, 1.06, 0);
  const crown = ball(0.62, CLOTH, 0, 2.08, 0);
  crown.scale.set(1.16, 0.4, 1.16);
  const w = plot.w / 2 - 0.12;
  const d = plot.d / 2 - 0.12;
  for (const [x, z] of [[-w, -d], [w, -d], [-w, d], [w, d]] as const) {
    cylinder(0.04, 0.04, 0.95, GOLD, x, 0.48, z, 12);
    cylinder(0.16, 0.18, 0.05, GOLD, x, 0.03, z, 20);
    ball(0.07, GOLD, x, 0.98, z);
  }
  for (const [x1, z1, x2, z2] of [[-w, d, w, d], [-w, -d, -w, d], [w, -d, w, d]] as const) {
    const rope = new THREE.QuadraticBezierCurve3(new THREE.Vector3(x1, 0.88, z1), new THREE.Vector3((x1 + x2) / 2, 0.45, (z1 + z2) / 2), new THREE.Vector3(x2, 0.88, z2));
    mesh(new THREE.TubeGeometry(rope, 18, 0.035, 8), VELVET, 0, 0, 0);
  }
  box(1.7, 0.46, 0.06, GOLD, 0, 1.25, d - 0.25);
  const map = neon('COMING SOON', '#ff8ad0', 1.6 / 0.38);
  plane(1.6, 0.38, new THREE.MeshStandardMaterial({ color: '#000000', emissive: '#ffffff', emissiveMap: map, emissiveIntensity: 0.9 }), 0, 1.25, d - 0.215);
  cylinder(0.025, 0.025, 1.05, GOLD, 0, 0.52, d - 0.27, 8);
}
