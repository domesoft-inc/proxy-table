// Puts together what does not move: hundreds of small shapes drawn one by one are slow, however simple.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { isPlain } from './kit.js';

/** Times at which every machine on the floor is somewhere else in what it does. */
const LOOKS = [0.31, 1.77, 4.13, 8.59, 13.27];

/**
 * What plain materials (kit.ts) become when they are joined: one material for all of them, with the
 * colour, the glow and the polish of each kept in the corners of its own shapes.
 */
const PLAIN = new THREE.MeshStandardMaterial({ vertexColors: true, emissive: '#ffffff', roughness: 1, metalness: 1 });
PLAIN.onBeforeCompile = (shader) => {
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nattribute vec3 glowing;\nattribute vec2 polish;\nvarying vec3 vGlowing;\nvarying vec2 vPolish;')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGlowing = glowing;\nvPolish = polish;');
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vGlowing;\nvarying vec2 vPolish;')
    .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor *= vPolish.x;')
    .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor *= vPolish.y;')
    .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance *= vGlowing;');
};
PLAIN.customProgramCacheKey = () => 'plain';

/** The same numbers at every corner. */
const all = (count: number, ...values: number[]): THREE.BufferAttribute => {
  const array = new Float32Array(count * values.length);
  for (let i = 0; i < array.length; i++) array[i] = values[i % values.length]!;
  return new THREE.BufferAttribute(array, values.length);
};

/** A mesh's shape as it stands at `place`, ready to be joined with others. */
function partOf(mesh: THREE.Mesh, place: THREE.Matrix4): THREE.BufferGeometry {
  const from = mesh.geometry;
  const material = mesh.material as THREE.MeshStandardMaterial;
  const plain = isPlain(material);
  const part = new THREE.BufferGeometry();
  for (const name of plain ? ['position', 'normal'] : ['position', 'normal', 'uv', 'color']) {
    const had = from.getAttribute(name);
    if (had && (name !== 'color' || material.vertexColors)) part.setAttribute(name, (had as THREE.BufferAttribute).clone());
  }
  const count = part.getAttribute('position').count;
  // Some shapes come with an index and some without: all with.
  const index = from.index ? Array.from(from.index.array) : Array.from({ length: count }, (_, i) => i);
  // A mirrored shape is inside out, unless its corners are gone round the other way.
  if (place.determinant() < 0) for (let i = 0; i + 2 < index.length; i += 3) [index[i], index[i + 1]] = [index[i + 1]!, index[i]!];
  part.setIndex(index);
  if (plain) {
    const { color, emissive, emissiveIntensity: power, roughness, metalness } = material;
    part.setAttribute('color', all(count, color.r, color.g, color.b));
    part.setAttribute('glowing', all(count, emissive.r * power, emissive.g * power, emissive.b * power));
    part.setAttribute('polish', all(count, roughness, metalness));
  }
  return part.applyMatrix4(place);
}

/** The joined meshes of those that look alike, with what went into each; what has no match stays out. */
function join(meshes: readonly THREE.Mesh[], place: (mesh: THREE.Mesh) => THREE.Matrix4): { whole: THREE.Mesh; of: THREE.Mesh[] }[] {
  const groups = new Map<string, THREE.Mesh[]>();
  for (const mesh of meshes) {
    const material = mesh.material as THREE.Material;
    const key = `${isPlain(material) ? 'plain' : material.uuid} ${mesh.castShadow} ${mesh.receiveShadow} ${mesh.renderOrder}`;
    const group = groups.get(key);
    if (group) group.push(mesh);
    else groups.set(key, [mesh]);
  }
  return [...groups.values()].flatMap((of) => {
    if (of.length < 2) return [];
    const parts = of.map((mesh) => partOf(mesh, place(mesh)));
    const geometry = mergeGeometries(parts);
    for (const part of parts) part.dispose();
    if (!geometry) return [];
    const material = of[0]!.material as THREE.Material;
    const whole = new THREE.Mesh(geometry, isPlain(material) ? PLAIN : material);
    whole.castShadow = of[0]!.castShadow;
    whole.receiveShadow = of[0]!.receiveShadow;
    whole.renderOrder = of[0]!.renderOrder;
    // It stands where its corners are.
    whole.matrixAutoUpdate = false;
    return [{ whole, of }];
  });
}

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

  // What hangs on something moving moves with it, so only true leaves of the building are joined.
  const still = meshes.filter((mesh) => !moved.has(mesh) && !mesh.children.length);
  for (const { whole, of } of join(still, (mesh) => mesh.matrixWorld)) {
    for (const mesh of of) {
      mesh.removeFromParent();
      mesh.geometry.dispose();
    }
    scene.add(whole);
  }
}

/**
 * The picture of everything under `root` as it lies there now, in a few meshes, in the space `root` is in.
 * Null where something in it changes as it is drawn. Its `done` lets go of what was made for it.
 */
export function pictureOf(root: THREE.Object3D): { group: THREE.Group; done(): void } | null {
  root.updateWorldMatrix(true, true);
  const back = (root.parent?.matrixWorld ?? new THREE.Matrix4()).clone().invert();
  const place = (o: THREE.Object3D): THREE.Matrix4 => back.clone().multiply(o.matrixWorld);
  const joinable: THREE.Mesh[] = [];
  const alone: THREE.Object3D[] = [];
  let whole = true;
  root.traverseVisible((o) => {
    const { isMesh, isSprite, isInstancedMesh, isSkinnedMesh, material } = o as THREE.Mesh & { isSprite?: boolean; isInstancedMesh?: boolean; isSkinnedMesh?: boolean };
    if (!isMesh && !isSprite) return;
    if (isSkinnedMesh || o.onBeforeRender !== THREE.Object3D.prototype.onBeforeRender) whole = false;
    // What is seen through is put in order by how far off it is, each thing by itself.
    else if (isSprite || isInstancedMesh || Array.isArray(material) || material.transparent) alone.push(o);
    else joinable.push(o as THREE.Mesh);
  });
  if (!whole) return null;
  const group = new THREE.Group();
  const joined = join(joinable, place);
  const in_ = new Set<THREE.Object3D>(joined.flatMap(({ of }) => of));
  for (const o of [...alone, ...joinable.filter((m) => !in_.has(m))]) {
    const copy = o.clone(false);
    copy.matrixAutoUpdate = false;
    copy.matrix.copy(place(o));
    group.add(copy);
  }
  for (const { whole: one } of joined) group.add(one);
  return { group, done: () => joined.forEach((j) => j.whole.geometry.dispose()) };
}
