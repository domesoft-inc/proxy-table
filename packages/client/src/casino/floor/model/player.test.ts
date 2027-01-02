import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { numberOf } from '../human/look.js';
import { Crowd } from '../people.js';
import { BUILDS, COLOURS, MAKES, type Make } from './models.js';
import { JOINTS, painting, Plates } from './plates.js';
import { player, modelOf } from './player.js';

const numberFor = (make: Make): number => {
  for (let n = 1; ; n++) if (modelOf(n).make === make) return n;
};
/** Every point of it as it stands now. */
function points(group: THREE.Object3D): THREE.Vector3[] {
  group.updateMatrixWorld(true);
  const out: THREE.Vector3[] = [];
  group.traverse((o) => {
    if (!(o instanceof THREE.SkinnedMesh)) return;
    o.skeleton.update();
    for (let i = 0; i < o.geometry.getAttribute('position').count; i++) out.push(o.localToWorld(o.getVertexPosition(i, new THREE.Vector3())));
  });
  return out;
}
const boxOf = (group: THREE.Object3D): THREE.Box3 => new THREE.Box3().setFromPoints(points(group));
const where = (joint: THREE.Object3D): THREE.Vector3 => joint.getWorldPosition(new THREE.Vector3());

describe('which player a player is', () => {
  it('is the same each time for the same name', () => {
    expect(modelOf(numberOf('Ann'))).toEqual(modelOf(numberOf('Ann')));
  });

  it('differs between most players, and every make and colour is somebody', () => {
    const seen = new Map<string, number>();
    const people = 2400;
    for (let i = 0; i < people; i++) {
      const { make, colours } = modelOf(numberOf(`Player ${i}`));
      const key = `${make} ${colours[0]}`;
      seen.set(key, (seen.get(key) ?? 0) + 1);
    }
    expect(seen.size).toBe(MAKES.reduce((sum, make) => sum + COLOURS[make].length, 0));
    expect(Math.max(...seen.values()) / people).toBeLessThan(0.08);
  });
});

describe('the blocks they are made of', () => {
  it('have every side facing out, on both sides of the body', () => {
    const plates = new Plates();
    const paint = painting('plate', '#ffffff');
    plates.block({ both: 'hips' }, paint, [0.4, 0.6, 0.8], [2, 0, 0], { top: [0.7, 1.2], plain: true });
    plates.slab({ both: 'hips' }, paint, [[-0.01, -0.01], [0.01, -0.01], [0.01, 0.01], [-0.01, 0.01]], 0.01, [2, 0, 0], [0.3, 0.2, 0]);
    plates.rod({ both: 'hips' }, paint, 0.1, 0.2, 0.3, [2, 0, 0]);
    const stuff = new THREE.MeshBasicMaterial();
    const [mesh] = plates.meshes({ plate: stuff, steel: stuff, glow: stuff }, new THREE.Skeleton([new THREE.Bone()]));
    const [at, normal] = [mesh!.geometry.getAttribute('position'), mesh!.geometry.getAttribute('normal')];
    for (let i = 0; i < at.count; i += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => new THREE.Vector3().fromBufferAttribute(at, i + k)) as [THREE.Vector3, THREE.Vector3, THREE.Vector3];
      const out = a.clone().sub(new THREE.Vector3(Math.sign(a.x) * 2, 0, 0));
      const facing = b.clone().sub(a).cross(c.clone().sub(a));
      expect(facing.dot(out)).toBeGreaterThan(0);
      expect(new THREE.Vector3().fromBufferAttribute(normal, i).dot(facing)).toBeGreaterThan(0);
    }
  });
});

describe.each(MAKES)('the %s', (make) => {
  const made = () => player(numberFor(make));

  it('stands on the floor, under its name, and goes through a door', () => {
    const { group } = made();
    for (const mesh of group.children[0]!.children) {
      if (mesh instanceof THREE.SkinnedMesh) for (const name of ['position', 'normal', 'color']) expect(mesh.geometry.getAttribute(name).array.every(Number.isFinite)).toBe(true);
    }
    const box = boxOf(group);
    expect(Math.abs(box.min.y)).toBeLessThan(0.03);
    expect(box.max.y).toBeGreaterThan(1.65);
    expect(box.max.y).toBeLessThan(1.94);
    expect(box.max.x - box.min.x).toBeLessThan(1.2);
  });

  it('is drawn in few parts, and shares its materials with the others', () => {
    const parts = (r: ReturnType<typeof player>): THREE.Mesh[] => {
      const out: THREE.Mesh[] = [];
      r.group.traverse((o) => void (o instanceof THREE.Mesh && out.push(o)));
      return out;
    };
    const mine = parts(made());
    expect(mine.length).toBeLessThanOrEqual(4);
    const others = new Set(parts(player(numberFor('ram'))).map((m) => m.material));
    expect(mine.every((m) => others.has(m.material))).toBe(true);
  });

  it('walks with a foot on the floor that stays where it is put', () => {
    const { group, joints, move } = made();
    const feet = JOINTS.foot.map((i) => joints[i]!);
    const ankle = BUILDS[make].foot * group.children[0]!.scale.x;
    const [dt, pace] = [1 / 120, 1.5];
    for (let i = 0; i < 360; i++) move(dt, pace);
    let before: THREE.Vector3[] | null = null;
    let most = 0;
    for (let i = 0; i < 240; i++) {
      move(dt, pace);
      // It looks along -z, and so goes that way.
      group.position.z -= pace * dt;
      group.updateMatrixWorld(true);
      const now = feet.map(where);
      const low = Math.min(...now.map((f) => f.y));
      expect(Math.abs(low - ankle)).toBeLessThan(0.02);
      most = Math.max(most, ...now.map((f) => f.y));
      if (before) {
        const slid = Math.min(...now.map((f, k) => (Math.max(f.y, before![k]!.y) < ankle + 0.002 ? Math.abs(f.z - before![k]!.z) : Infinity)));
        if (Number.isFinite(slid)) expect(slid).toBeLessThan(0.004);
      }
      before = now;
    }
    expect(most).toBeGreaterThan(ankle + 0.06);
  });

  it('sits on a stool with the knees in front and the hands before it', () => {
    const { group, joints, move } = made();
    for (let i = 0; i < 180; i++) move(1 / 60, 0, true);
    group.updateMatrixWorld(true);
    const hips = where(joints[JOINTS.hips]!);
    expect(hips.y).toBeCloseTo(0.835, 2);
    for (const i of [0, 1] as const) {
      const [knee, foot, hand] = [JOINTS.knee[i], JOINTS.foot[i], JOINTS.hand[i]].map((j) => where(joints[j]!)) as [THREE.Vector3, THREE.Vector3, THREE.Vector3];
      expect(knee.z).toBeLessThan(hips.z - 0.3);
      expect(Math.abs(knee.y - hips.y)).toBeLessThan(0.12);
      expect(foot.y).toBeLessThan(knee.y - 0.3);
      expect(hand.z).toBeLessThan(hips.z - 0.25);
      expect(hand.y).toBeGreaterThan(knee.y);
    }
    expect(boxOf(group).min.y).toBeGreaterThan(0.05);
  });

  it('stands still on its feet when nobody moves it', () => {
    const { group, joints, move } = made();
    group.updateMatrixWorld(true);
    const from = where(joints[JOINTS.foot[0]]!);
    for (let i = 0; i < 600; i++) {
      move(1 / 60, 0);
      group.updateMatrixWorld(true);
      expect(where(joints[JOINTS.foot[0]]!).distanceTo(from)).toBeLessThan(0.02);
    }
  });
});

it('a figure stays with the profile, whatever the name; without one it goes by the name', () => {
  const crowd = new Crowd(() => undefined, () => false);
  const looks = (w: object): number => (crowd as unknown as { looks(w: object): number }).looks(w);
  expect(looks({ id: 1, name: 'Ann', look: 77 })).toBe(77);
  expect(looks({ id: 2, name: 'Bo', look: 77 })).toBe(77);
  expect(looks({ id: 3, name: 'Ann' })).toBe(numberOf('Ann'));
});

it('a player who leaves takes nothing from the players that stay', () => {
  const { group } = player(1);
  const lost: unknown[] = [];
  group.traverse((o) => {
    if (o instanceof THREE.Mesh) (o.material as THREE.Material).addEventListener('dispose', (e) => lost.push(e.target));
  });
  const crowd = new Crowd(() => undefined, () => false);
  const people = (crowd as unknown as { people: Map<number, unknown> }).people;
  people.set(5, { figure: { group, move: () => {} }, tag: new THREE.Sprite(), now: {} });
  crowd.drop(5);
  expect(crowd.size).toBe(0);
  expect(lost).toEqual([]);
});
