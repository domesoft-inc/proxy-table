// Puts together what never moves: hundreds of small shapes drawn one by one are slow, however simple.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** Times at which every machine on the floor is somewhere else in what it does. */
const LOOKS = [0.31, 1.77, 4.13, 8.59, 13.27];

/** Joins the meshes under `scene` that `move` leaves alone, one for each material and way of casting shadows. */
export function joinStill(scene: THREE.Scene, move: (t: number) => void): void {
  const meshes: THREE.Mesh[] = [];
  // What is `live` keeps everything that hangs on it apart too.
  const gather = (o: THREE.Object3D): void => {
    if (o.userData.live) return;
    if (o instanceof THREE.Mesh && !(o instanceof THREE.InstancedMesh) && !Array.isArray(o.material)) meshes.push(o);
    for (const child of o.children) gather(child);
  };
  gather(scene);
  const look = (t: number): THREE.Matrix4[] => {
    move(t);
    scene.updateMatrixWorld(true);
    return meshes.map((m) => m.matrixWorld.clone());
  };
  const first = look(0);
  const moved = new Set<THREE.Mesh>();
  for (const t of LOOKS) look(t).forEach((m, i) => void (m.equals(first[i]!) || moved.add(meshes[i]!)));

  const groups = new Map<string, THREE.Mesh[]>();
  meshes.forEach((mesh) => {
    // What hangs on something moving moves with it, so only true leaves of the building get here.
    if (moved.has(mesh) || mesh.children.length) return;
    const key = `${(mesh.material as THREE.Material).uuid} ${mesh.castShadow} ${mesh.receiveShadow}`;
    groups.set(key, [...(groups.get(key) ?? []), mesh]);
  });
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    const parts = group.map((mesh) => {
      // Some shapes come with an index and some without: all without.
      const part = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
      return part.applyMatrix4(mesh.matrixWorld);
    });
    const whole = mergeGeometries(parts);
    for (const part of parts) part.dispose();
    if (!whole) continue;
    const joined = new THREE.Mesh(whole, group[0]!.material);
    joined.castShadow = group[0]!.castShadow;
    joined.receiveShadow = group[0]!.receiveShadow;
    for (const mesh of group) {
      mesh.removeFromParent();
      mesh.geometry.dispose();
    }
    scene.add(joined);
  }
}
