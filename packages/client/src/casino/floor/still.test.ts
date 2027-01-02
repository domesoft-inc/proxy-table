// What does not move is drawn as a few shapes, and looks and stands as it did in many.
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Pieces } from '../tables/pieces.js';
import { GOLD, glow, isPlain, make3d, paint } from './kit.js';
import { live } from './play.js';
import { joinStill, pictureOf } from './still.js';

const meshes = (root: THREE.Object3D): THREE.Mesh[] => {
  const all: THREE.Mesh[] = [];
  root.traverse((o) => void (o instanceof THREE.Mesh && all.push(o)));
  return all;
};
const boxOf = (o: THREE.Object3D): number[] => {
  o.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(o);
  return [...box.min.toArray(), ...box.max.toArray()].map((v) => Math.round(v * 1000) / 1000);
};

describe('joining what stands still', () => {
  it('draws all plain colours at once, each in its own', () => {
    const scene = new THREE.Scene();
    const kit = make3d(scene);
    kit.box(1, 1, 1, paint('#ff0000', 0.3, 0.1), 0, 0, 0);
    kit.ball(1, glow('#00ff00', 2), 5, 0, 0);
    kit.box(1, 1, 1, GOLD, 9, 0, 0);
    const before = boxOf(scene);
    joinStill(scene, () => {});
    const all = meshes(scene);
    expect(all).toHaveLength(1);
    expect(boxOf(scene)).toEqual(before);
    const { color, glowing, polish } = all[0]!.geometry.attributes as Record<string, THREE.BufferAttribute>;
    expect([color!.getX(0), color!.getY(0), glowing!.getX(0)]).toEqual([1, 0, 0]);
    expect(polish!.getX(0)).toBeCloseTo(0.3);
    expect([color!.getY(24), glowing!.getY(24)]).toEqual([1, 2]);
  });
  it('leaves alone what moves, what is played with, and what changes its colour', () => {
    const scene = new THREE.Scene();
    const kit = make3d(scene);
    const turning = kit.box(1, 1, 1, GOLD, 0, 0, 0);
    const played = live(kit.box(1, 1, 1, GOLD, 2, 0, 0));
    const own = glow('#ffffff', 1).clone();
    expect(isPlain(own)).toBe(false);
    const lamp = kit.box(1, 1, 1, own, 4, 0, 0);
    kit.box(1, 1, 1, GOLD, 6, 0, 0);
    kit.box(1, 1, 1, GOLD, 8, 0, 0);
    joinStill(scene, (t) => void (turning.rotation.y = t));
    expect(meshes(scene)).toHaveLength(4);
    for (const mesh of [turning, played, lamp]) expect(mesh.parent).toBe(scene);
  });
  it('keeps a mirrored shape the right way out', () => {
    const scene = new THREE.Scene();
    const kit = make3d(scene);
    kit.plane(1, 1, GOLD, 0, 0, 0).scale.x = -1;
    kit.plane(1, 1, GOLD, 3, 0, 0);
    joinStill(scene, () => {});
    const { geometry } = meshes(scene)[0]!;
    const [a, b, c] = [0, 1, 2].map((i) => new THREE.Vector3().fromBufferAttribute(geometry.attributes.position as THREE.BufferAttribute, geometry.index!.getX(i)));
    expect(new THREE.Triangle(a, b, c).getNormal(new THREE.Vector3()).z).toBeCloseTo(1);
  });
});

describe('a table nobody plays at', () => {
  const table = (): { kit: THREE.Group; root: THREE.Group; pieces: Pieces } => {
    const kit = new THREE.Group();
    kit.position.set(20, 0, -11);
    kit.rotation.y = Math.PI / 2;
    const root = live(new THREE.Group());
    kit.add(root);
    const pieces = new Pieces(root, () => new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.1), paint('#123456')));
    pieces.show(Array.from({ length: 32 }, (_, i) => ({ id: `p${i}`, shape: 'pawn', at: [i, 1, 0] as const })));
    return { kit, root, pieces };
  };
  it('is one shape in the same place, until something happens on it', () => {
    const { kit, root, pieces } = table();
    const before = boxOf(kit);
    pieces.rest();
    expect(meshes(kit)).toHaveLength(1);
    expect(boxOf(kit)).toEqual(before);
    pieces.show([{ id: 'p0', shape: 'pawn', at: [0, 1, 0], press: () => {} }]);
    expect(root.parent).toBe(kit);
    expect(pieces.targets()).toHaveLength(1);
    expect(pieces.of(pieces.targets()[0]!)?.id).toBe('p0');
  });
  it('comes apart when somebody sits down', () => {
    const { kit, root, pieces } = table();
    pieces.rest();
    pieces.wake();
    expect(kit.children).toEqual([root]);
    expect(meshes(kit)).toHaveLength(32);
  });
  it('is left as it is while something in it changes as it is drawn', () => {
    const { root } = table();
    root.children[0]!.onBeforeRender = () => {};
    expect(pictureOf(root)).toBeNull();
  });
});
