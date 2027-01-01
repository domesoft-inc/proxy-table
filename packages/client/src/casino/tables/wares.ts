// What several open tables are made of: the tables themselves, cards with two sides, chips and dice.
import * as THREE from 'three';
import { DARK, GOLD, WOOD, make3d, paint, stool, type Kit } from '../floor/kit.js';
import { painted } from '../floor/paint.js';
import { ring } from './set.js';

export const TOP = 0.92;
const EDGE = paint('#fffdf5', 0.5, 0);

export function roundTable(kit: Kit, r: number, felt: string, seats: number, out = 0.48): void {
  kit.cylinder(r, r, 0.1, WOOD, 0, TOP - 0.06, 0, 56);
  kit.cylinder(r + 0.025, r + 0.025, 0.03, GOLD, 0, TOP - 0.05, 0, 56);
  kit.cylinder(r - 0.08, r - 0.08, 0.02, paint(felt, 0.9, 0), 0, TOP - 0.01, 0, 56);
  kit.cylinder(0.16, 0.24, TOP - 0.1, WOOD, 0, (TOP - 0.1) / 2, 0, 20);
  kit.cylinder(0.5, 0.56, 0.05, GOLD, 0, 0.03, 0, 32);
  for (let i = 0; i < seats; i++) {
    const { x, z } = ring((i / seats) * Math.PI * 2, r + out);
    stool(kit, x, z, paint(felt, 0.6));
  }
}
export function squareTable(kit: Kit, w: number, d: number, felt: string, stools: readonly (readonly [number, number])[]): void {
  kit.box(w, 0.1, d, WOOD, 0, TOP - 0.06, 0);
  kit.box(w + 0.04, 0.03, d + 0.04, GOLD, 0, TOP - 0.05, 0);
  kit.box(w - 0.12, 0.02, d - 0.12, paint(felt, 0.9, 0), 0, TOP - 0.01, 0);
  for (const x of [-1, 1]) for (const z of [-1, 1]) kit.cylinder(0.05, 0.035, TOP - 0.1, WOOD, x * (w / 2 - 0.1), (TOP - 0.1) / 2, z * (d / 2 - 0.1), 12);
  for (const [x, z] of stools) stool(kit, x, z, paint(felt, 0.6));
}
/** A picture that is to be read: lit mostly by itself and never shining, so that no lamp washes it out. */
export const printed = (map: THREE.Texture, glow = 0.2): THREE.MeshLambertMaterial => new THREE.MeshLambertMaterial({ map, color: '#9a9a9a', emissive: '#ffffff', emissiveMap: map, emissiveIntensity: 0.36 + glow * 0.5 });

const blanks = new Map<string, THREE.BufferGeometry>();
/** A card lying face up, its head away from you. */
export function twoSided(front: THREE.Material, back: THREE.Material, w = 0.25, h = 0.35): THREE.Mesh {
  const key = `${w} ${h}`;
  let blank = blanks.get(key);
  if (!blank) blanks.set(key, (blank = new THREE.BoxGeometry(w, 0.004, h)));
  const mesh = new THREE.Mesh(blank, [EDGE, EDGE, front, back, EDGE, EDGE]);
  mesh.castShadow = false;
  return mesh;
}
/** A flat picture laid on the table. */
export function laid(kit: Kit, map: THREE.Texture, w: number, d: number, y = TOP + 0.004, x = 0, z = 0, glow = 0.2): THREE.Mesh {
  const mesh = kit.plane(w, d, printed(map, glow), x, y, z);
  mesh.rotation.x = -Math.PI / 2;
  mesh.castShadow = false;
  return mesh;
}
export const rounded = (g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number, fill: string): void => {
  g.fillStyle = fill;
  g.beginPath();
  g.roundRect(x, y, w, h, r);
  g.fill();
};

const CHIPS: readonly (readonly [number, string])[] = [[1000, '#e0a11b'], [500, '#7a2bc0'], [100, '#1a1a22'], [25, '#1d8f4d'], [5, '#c3122f'], [1, '#e8e4da']];
const chip = new THREE.CylinderGeometry(0.045, 0.045, 0.014, 18);
/** An amount in chips, in columns by what they are worth. */
export function chipStack(amount: number): THREE.Object3D {
  const group = new THREE.Group();
  let left = Math.max(0, Math.floor(amount));
  let column = 0;
  for (const [worth, colour] of CHIPS) {
    const many = Math.min(12, Math.floor(left / worth));
    left %= worth;
    if (!many) continue;
    const x = (column % 3) * 0.1 - 0.1;
    const z = Math.floor(column / 3) * 0.1;
    for (let i = 0; i < many; i++) {
      const it = new THREE.Mesh(chip, i % 3 === 2 ? paint('#fff6e0', 0.5, 0) : paint(colour, 0.4, 0));
      it.position.set(x + Math.sin(i * 7 + worth) * 0.003, 0.007 + i * 0.0145, z);
      group.add(it);
    }
    column++;
  }
  return group;
}

/** Where the pips of a die's sides are, in quarters of it. */
export const PIPS: readonly (readonly (readonly [number, number])[])[] = [[], [[0, 0]], [[-1, -1], [1, 1]], [[-1, -1], [0, 0], [1, 1]], [[-1, -1], [1, -1], [-1, 1], [1, 1]], [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]], [[-1, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]]];
const sides = new Map<string, THREE.Material[]>();
/** A die whose six is on top until `dieTurn` turns it. */
export function die(size = 0.1, colour = '#fffdf5', ink = '#1a1420'): THREE.Mesh {
  const key = `${colour} ${ink}`;
  let faces = sides.get(key);
  if (!faces) {
    // right, left, top, bottom, front, back
    faces = [4, 3, 6, 1, 2, 5].map((v) => printed(painted(96, 96, (g) => {
      g.fillStyle = colour;
      g.fillRect(0, 0, 96, 96);
      g.fillStyle = ink;
      for (const [x, y] of PIPS[v]!) {
        g.beginPath();
        g.arc(48 + x * 26, 48 + y * 26, 10, 0, 7);
        g.fill();
      }
    }), 0.12));
    sides.set(key, faces);
  }
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(size, size, size), faces);
  mesh.castShadow = true;
  return mesh;
}
const Q = Math.PI / 2;
/** How a die lies that shows `v`, as a Thing's `turn`. */
export const dieTurn = (v: number, yaw = 0): [number, number, number] => ([[0, 0, 0], [Math.PI, 0, 0], [-Q, 0, 0], [0, 0, -Q], [0, 0, Q], [Q, 0, 0], [0, 0, 0]][v]!.map((a, i) => (i === 1 ? a + yaw : a)) as [number, number, number]);

/** A ring of light on the table round what can be picked. */
export function halo(r: number, colour: string): THREE.Object3D {
  const mesh = new THREE.Mesh(new THREE.TorusGeometry(r, r * 0.09, 8, 36), new THREE.MeshBasicMaterial({ color: colour }));
  mesh.rotation.x = Math.PI / 2;
  const group = new THREE.Group();
  group.add(mesh);
  return group;
}
/** A spot on a place one can go to. */
export function spot(r: number, colour: string, open = 0.75): THREE.Object3D {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.006, 24), new THREE.MeshBasicMaterial({ color: colour, transparent: true, opacity: open }));
  const group = new THREE.Group();
  group.add(mesh);
  return group;
}
export const group3 = (build: (kit: Kit) => void): THREE.Group => {
  const group = new THREE.Group();
  build(make3d(group));
  return group;
};
export { DARK };
