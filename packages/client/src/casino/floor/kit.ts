// What the things on the casino floor are made of: the shared materials, and short ways to put shapes together.
import * as THREE from 'three';

export const GOLD = new THREE.MeshStandardMaterial({ color: '#d29a3a', metalness: 0.92, roughness: 0.38 });
export const BULB = new THREE.MeshStandardMaterial({ color: '#fff0c0', emissive: '#ffc864', emissiveIntensity: 1.5 });
/** Every third bulb of a row is one of these: they light in turn, so the light runs along the row. */
export const CHASE = [0, 1, 2].map(() => BULB.clone());
export const chase = (t: number): void => CHASE.forEach((bulb, i) => void (bulb.emissiveIntensity = (i + Math.floor(t * 5)) % 3 ? 0.35 : 2.4));
export const DARK = new THREE.MeshStandardMaterial({ color: '#17121c', roughness: 0.45 });
export const CHROME = new THREE.MeshStandardMaterial({ color: '#dfe5ee', metalness: 1, roughness: 0.16 });
/** The foot of a stool: brushed, or a lamp above shines back out of it at whoever looks down. */
const FOOT = new THREE.MeshStandardMaterial({ color: '#8d939d', metalness: 0.6, roughness: 0.6 });
export const WOOD = new THREE.MeshStandardMaterial({ color: '#5a2814', roughness: 0.4 });
export const FELT = new THREE.MeshStandardMaterial({ color: '#12703f', roughness: 0.95 });
/**
 * Plain colours, without a picture and the same for good: what is made of them can all be drawn at once
 * (still.ts). So never change one of these; take a `clone()`, which is not plain, and change that.
 */
const plain = new WeakSet<THREE.Material>([GOLD, DARK, CHROME, FOOT, WOOD, FELT]);
export const isPlain = (material: THREE.Material): boolean => plain.has(material);
/** One material for each look. */
const mixed = new Map<string, THREE.MeshStandardMaterial>();
function mix(key: string, make: () => THREE.MeshStandardMaterial): THREE.MeshStandardMaterial {
  let material = mixed.get(key);
  if (!material) {
    mixed.set(key, (material = make()));
    plain.add(material);
  }
  return material;
}
export const paint = (color: string, roughness = 0.3, metalness = 0.1): THREE.MeshStandardMaterial => mix(`${color} ${roughness} ${metalness}`, () => new THREE.MeshStandardMaterial({ color, roughness, metalness }));
export const lit = (map: THREE.Texture, power = 1): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial({ color: '#000000', emissive: '#ffffff', emissiveMap: map, emissiveIntensity: power, roughness: 0.25 });
export const glow = (color: string, power = 2): THREE.MeshStandardMaterial => mix(`${color} lit ${power}`, () => new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: power }));

/** Short ways to put shapes into `to`. */
export function make3d(to: THREE.Object3D) {
  const mesh = (geometry: THREE.BufferGeometry, material: THREE.Material, x: number, y: number, z: number): THREE.Mesh => {
    const m = new THREE.Mesh(geometry, material);
    m.position.set(x, y, z);
    m.castShadow = true;
    m.receiveShadow = true;
    to.add(m);
    return m;
  };
  return {
    to,
    mesh,
    box: (w: number, h: number, d: number, material: THREE.Material, x: number, y: number, z: number) => mesh(new THREE.BoxGeometry(w, h, d), material, x, y, z),
    cylinder: (top: number, bottom: number, h: number, material: THREE.Material, x: number, y: number, z: number, sides = 24) => mesh(new THREE.CylinderGeometry(top, bottom, h, sides), material, x, y, z),
    ball: (r: number, material: THREE.Material, x: number, y: number, z: number) => mesh(new THREE.SphereGeometry(r, 20, 14), material, x, y, z),
    plane: (w: number, h: number, material: THREE.Material, x: number, y: number, z: number) => mesh(new THREE.PlaneGeometry(w, h), material, x, y, z),
  };
}
export type Kit = ReturnType<typeof make3d>;

export function stool(kit: Kit, x: number, z: number, material: THREE.Material): void {
  kit.cylinder(0.2, 0.2, 0.09, material, x, 0.68, z);
  kit.cylinder(0.21, 0.21, 0.03, GOLD, x, 0.63, z);
  kit.cylinder(0.035, 0.035, 0.6, CHROME, x, 0.32, z, 12);
  kit.cylinder(0.18, 0.2, 0.03, FOOT, x, 0.015, z);
}
