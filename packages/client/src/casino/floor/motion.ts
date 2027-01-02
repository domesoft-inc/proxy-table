// How things move on the machines: easing, and pizza rolls flying out of one that has been won at.
import * as THREE from 'three';
import { motionLevel } from '../../ui/motion.js';
import { live } from './play.js';

/** The easing CSS calls cubic-bezier, so that a machine and its game's own screen run alike. */
export function bezier(x1: number, y1: number, x2: number, y2: number): (t: number) => number {
  const at = (a: number, b: number, s: number): number => 3 * a * s * (1 - s) ** 2 + 3 * b * s * s * (1 - s) + s ** 3;
  return (t) => {
    if (t <= 0) return 0;
    if (t >= 1) return 1;
    let low = 0;
    let high = 1;
    for (let i = 0; i < 22; i++) {
      const mid = (low + high) / 2;
      if (at(x1, x2, mid) < t) low = mid;
      else high = mid;
    }
    return at(y1, y2, (low + high) / 2);
  };
}

const MOST = 90;
export const CRUST = new THREE.MeshStandardMaterial({ color: '#f0a63a', metalness: 0.4, roughness: 0.4 });

export interface Spray {
  /** Throws `count` pizza rolls up and out towards +z. */
  go(count: number): void;
  move(dt: number): void;
}

/** Pizza rolls thrown from `from`, in the space of `to`. */
export function spray(to: THREE.Object3D, from: THREE.Vector3, power = 1): Spray {
  let mesh: THREE.InstancedMesh | null = null;
  const bits = Array.from({ length: MOST }, () => ({ at: new THREE.Vector3(), way: new THREE.Vector3(), turn: new THREE.Euler(), spin: 0, wait: 0, life: 0 }));
  const matrix = new THREE.Matrix4();
  const size = new THREE.Vector3();
  const facing = new THREE.Quaternion();
  let busy = false;
  return {
    go(count) {
      if (motionLevel() !== 'full') return;
      if (!mesh) {
        mesh = live(new THREE.InstancedMesh(new THREE.CapsuleGeometry(0.03, 0.05, 4, 10), CRUST, MOST));
        mesh.frustumCulled = false;
        to.add(mesh);
      }
      mesh.visible = busy = true;
      bits.forEach((b, i) => {
        b.life = i < count ? 2.4 : 0;
        b.wait = (i / count) * 1.1;
        b.at.copy(from);
        b.way.set((Math.random() - 0.5) * 2.4, 1.6 + Math.random() * 2, 0.4 + Math.random() * 1.3).multiplyScalar(power);
        b.spin = (Math.random() - 0.5) * 18;
      });
    },
    move(dt) {
      if (!mesh || !busy) return;
      busy = false;
      bits.forEach((b, i) => {
        if (b.life > 0) busy = true;
        if (b.wait > 0) b.wait -= dt;
        else if (b.life > 0) {
          b.life -= dt;
          b.way.y -= 6 * dt;
          b.at.addScaledVector(b.way, dt);
          if (b.at.y < 0.04) {
            b.at.y = 0.04;
            b.way.set(b.way.x * 0.5, Math.abs(b.way.y) * 0.3, b.way.z * 0.5);
          }
          b.turn.x += b.spin * dt;
          b.turn.z += b.spin * 0.7 * dt;
        }
        mesh!.setMatrixAt(i, matrix.compose(b.at, facing.setFromEuler(b.turn), size.setScalar(b.life > 0 && b.wait <= 0 ? Math.min(1, b.life * 2) : 0)));
      });
      mesh.instanceMatrix.needsUpdate = true;
      mesh.visible = busy;
    },
  };
}
