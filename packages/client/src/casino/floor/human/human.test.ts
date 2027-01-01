import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { buildBody } from './body.js';
import type { Part } from './head.js';
import { lookOf, numberOf } from './look.js';
import { Heaps } from './sculpt.js';

describe('the people', () => {
  it('look the same each time for the same name', () => {
    expect(lookOf(numberOf('Ann'), false)).toEqual(lookOf(numberOf('Ann'), false));
    expect(numberOf('Ann')).not.toBe(numberOf('Bo'));
    expect(lookOf(numberOf('Ann'), true).outfit).toBe('dealer');
  });

  it('are whole, whatever they wear: every point is somewhere, and the feet are on the floor', () => {
    const none = new THREE.MeshBasicMaterial();
    const materials = Object.fromEntries((['face', 'skin', 'hair', 'eyes', 'lash', 'top', 'trousers', 'shoes', 'sole', 'trim', 'metal'] as const).map((k) => [k, none])) as unknown as Record<Part, THREE.Material>;
    const worn = new Set<string>();
    for (let seed = 1; seed <= 24; seed++) {
      const look = lookOf(seed, seed % 8 === 0);
      worn.add(look.outfit);
      const heaps = new Heaps<Part>();
      buildBody(look, heaps);
      const bones = Array.from({ length: 21 }, () => new THREE.Bone());
      const box = new THREE.Box3();
      for (const mesh of heaps.meshes(materials, new THREE.Skeleton(bones))) {
        for (const name of ['position', 'normal', 'skinWeight']) expect(mesh.geometry.getAttribute(name).array.every(Number.isFinite), `${look.outfit} ${name}`).toBe(true);
        box.expandByObject(new THREE.Mesh(mesh.geometry));
      }
      expect(Math.abs(box.min.y)).toBeLessThan(0.01);
      expect(box.max.y).toBeGreaterThan(1.5);
      expect(box.max.y).toBeLessThan(1.75);
    }
    expect(worn.size).toBe(7);
  });
});
