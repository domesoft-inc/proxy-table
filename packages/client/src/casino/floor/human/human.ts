// A whole person, and how they move: walking and running with the feet on the floor, standing at ease,
// sitting on a stool, and dealing.
import * as THREE from 'three';
import { BONE, JOINT, LEG, armAt, buildBody, paintTop } from './body.js';
import { CM, EYE, HEAD, buildHead, type Part } from './head.js';
import { lookOf } from './look.js';
import { Heaps, clamp, ease, mix, noise } from './sculpt.js';

export interface Human {
  /** Stands at 0 and looks along -z. */
  group: THREE.Group;
  /** `pace` in metres a second. */
  move(dt: number, pace: number, sitting?: boolean): void;
}

const THIGH = JOINT.hip - JOINT.knee;
const SHIN = JOINT.knee - JOINT.foot;
/** How high the hips are on a stool. */
const SEAT = 0.835;

export function human(seed: number, dealer = false): Human {
  const look = lookOf(seed, dealer);
  if (dealer) look.glasses = false;
  const heaps = new Heaps<Part>();
  const maps = buildHead(look, heaps, { head: BONE.head, eyes: BONE.eyes, lids: BONE.lids });
  buildBody(look, heaps);

  // ---- the bones
  const bones: THREE.Bone[] = [];
  const bone = (at: number, parent: number | null, x: number, y: number, z: number): void => {
    const b = new THREE.Bone();
    const from = parent === null ? new THREE.Vector3() : whole[parent]!;
    whole[at] = new THREE.Vector3(x, y, z);
    b.position.set(x - from.x, y - from.y, z - from.z);
    bones[at] = b;
    if (parent !== null) bones[parent]!.add(b);
  };
  const whole: THREE.Vector3[] = [];
  bone(BONE.hips, null, 0, JOINT.hips, 0);
  bone(BONE.spine, BONE.hips, 0, JOINT.spine, 0);
  bone(BONE.chest, BONE.spine, 0, JOINT.chest, -0.01);
  bone(BONE.neck, BONE.chest, 0, JOINT.neck, -0.01);
  bone(BONE.head, BONE.neck, 0, JOINT.head, -0.002);
  for (const [i, s] of [-1, 1].entries()) {
    const eye = [HEAD[0] + s * EYE.x * CM, HEAD[1] + EYE.y * CM, HEAD[2] + EYE.z * CM] as const;
    bone(BONE.eyes[i]!, BONE.head, ...eye);
    bone(BONE.lids[i]!, BONE.head, ...eye);
    bone(BONE.shoulder[i]!, BONE.chest, s * armAt(look), JOINT.shoulder, -0.006);
    bone(BONE.elbow[i]!, BONE.shoulder[i]!, s * armAt(look), JOINT.elbow, -0.004);
    bone(BONE.hand[i]!, BONE.elbow[i]!, s * armAt(look), JOINT.hand, 0);
    bone(BONE.hip[i]!, BONE.hips, s * LEG, JOINT.hip, 0);
    bone(BONE.knee[i]!, BONE.hip[i]!, s * LEG, JOINT.knee, 0);
    bone(BONE.foot[i]!, BONE.knee[i]!, s * LEG, JOINT.foot, 0);
  }
  const group = new THREE.Group();
  /** They are made looking along +z. */
  const inner = new THREE.Group();
  inner.rotation.y = Math.PI;
  inner.scale.setScalar(look.tall);
  group.add(inner);
  inner.add(bones[BONE.hips]!);
  inner.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(bones, bones.map((_, i) => new THREE.Matrix4().makeTranslation(-whole[i]!.x, -whole[i]!.y, -whole[i]!.z)));

  // ---- what they are made of
  const cloth = paintTop(look);
  const std = (o: THREE.MeshStandardMaterialParameters): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0, ...o });
  const leather = look.outfit === 'leather';
  const smart = dealer || look.outfit === 'blazer';
  const meshes = heaps.meshes({
    face: std({ map: maps.face, roughness: 0.52 }),
    skin: std({ color: look.skin, roughness: 0.55 }),
    hair: std({ map: maps.hair, bumpMap: maps.hair, bumpScale: 1.5, roughness: 0.5, side: THREE.DoubleSide }),
    eyes: std({ map: maps.eye, roughness: 0.08 }),
    lash: std({ color: '#120c0a', side: THREE.DoubleSide }),
    top: std({ map: cloth.map, bumpMap: cloth.bump, bumpScale: 2, roughness: leather ? 0.38 : 0.88, side: THREE.DoubleSide }),
    trousers: std({ color: look.trousers, roughness: 0.92 }),
    shoes: std({ color: look.shoes, roughness: smart ? 0.22 : 0.6 }),
    sole: std({ color: smart ? '#efece6' : '#ece8df', roughness: 0.7, side: THREE.DoubleSide }),
    trim: std({ color: dealer ? '#7d0f20' : '#16141a', roughness: 0.4 }),
    metal: std({ color: '#e8b64a', metalness: 0.9, roughness: 0.3 }),
  }, skeleton);
  inner.add(...meshes);

  // The soft dark under someone who stands on a floor.
  const spot = document.createElement('canvas');
  spot.width = spot.height = 64;
  const g = spot.getContext('2d')!;
  const dark = g.createRadialGradient(32, 32, 2, 32, 32, 32);
  dark.addColorStop(0, 'rgba(0,0,0,0.75)');
  dark.addColorStop(0.45, 'rgba(0,0,0,0.38)');
  dark.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = dark;
  g.fillRect(0, 0, 64, 64);
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 0.75).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(spot), transparent: true, depthWrite: false }));
  shadow.position.y = 0.012;
  group.add(shadow);

  // ---- moving
  let t = (seed % 977) * 0.37;
  let step = 0;
  let going = 0;
  let speed = 0;
  let down = 0;
  let blink = 1 + (seed % 5) * 0.6;
  const b = (i: number): THREE.Euler => bones[i]!.rotation;
  const move = (dt: number, pace: number, sitting = false): void => {
    t += dt;
    speed += (pace - speed) * Math.min(1, dt * 8);
    going += ((pace > 0.15 && !sitting ? 1 : 0) - going) * Math.min(1, dt * 7);
    down += ((sitting ? 1 : 0) - down) * Math.min(1, dt * 6);
    const run = ease(2.6, 5.2, speed);
    step = (step + dt * (0.35 + speed / (0.95 + speed * 0.27)) * going) % 1;
    const round = step * Math.PI * 2;
    const idle = (1 - going) * (1 - down);
    const calm = Math.sin(t * 0.55 + seed);
    const breath = Math.sin(t * 1.7);

    // The legs, and the hips as high as the leg that stands holds them.
    let high = 0;
    const reach = mix(0.44, 0.78, run) * going * Math.min(1, 0.5 + speed * 0.35);
    for (const [i, s] of [-1, 1].entries()) {
      const at = round + (s > 0 ? Math.PI : 0);
      const [sin, cos] = [Math.sin(at), Math.cos(at)];
      const bent = going * (0.1 + mix(0.95, 1.65, run) * Math.max(0, Math.cos(at + 0.45)) ** 1.6) + idle * (0.05 + 0.05 * Math.max(0, calm * s));
      const swing = reach * sin + going * (0.05 + 0.12 * run) + bent * 0.32;
      const hip = mix(swing + idle * 0.0, 1.42, down);
      const knee = mix(bent, 1.38 + 0.12 * s * Math.sin(seed), down);
      // Off the toes behind, onto the heel in front.
      const toes = going * 0.62 * Math.max(0, -sin) ** 2 * (cos < 0.45 ? 1 : 0.6);
      const heel = going * 0.26 * Math.max(0, sin) ** 4;
      b(BONE.hip[i]!).set(-hip, s * mix(0.06, 0.02, going) + down * s * 0.14, s * mix(0.025, 0, going));
      b(BONE.knee[i]!).x = knee;
      b(BONE.foot[i]!).x = hip - knee + toes - heel;
      high = Math.max(high, THIGH * Math.cos(hip) + SHIN * Math.cos(hip - knee) + JOINT.foot * Math.cos(toes - heel) + 0.12 * Math.sin(toes) + 0.05 * Math.sin(heel));
    }
    const hips = bones[BONE.hips]!;
    hips.position.y = mix(high + 0.035 * run * going * Math.abs(Math.sin(round)), SEAT / look.tall, down);
    hips.position.x = 0.018 * idle * calm + 0.016 * going * Math.cos(round) * (1 - run);
    const twist = Math.sin(round) * going;
    b(BONE.hips).set(0.03 * going, twist * 0.13, 0.02 * idle * calm + 0.03 * going * Math.cos(round));
    b(BONE.spine).set(mix(0.02 * going + 0.11 * run * going, 0.06, down) + (dealer ? 0.03 : 0), -twist * 0.12, -0.022 * idle * calm - 0.025 * going * Math.cos(round));
    b(BONE.chest).set(mix(0.005, 0.02, down) + breath * 0.008, -twist * 0.14, -0.012 * idle * calm);
    // The room is worth a look now and then.
    const turn = (noise(t * 0.22, seed % 89) - 0.5) * (going > 0.5 ? 0.5 : 1.3);
    const nod = (noise(t * 0.31, seed % 83, 7) - 0.5) * 0.22 + (dealer ? 0.12 : 0) + down * 0.14;
    b(BONE.neck).set(nod * 0.4 - 0.02, turn * 0.35, 0);
    b(BONE.head).set(nod * 0.6 - 0.03 * run, turn * 0.5, 0.05 * (noise(t * 0.4, seed % 79, 3) - 0.5));
    const dart = Math.floor(t * 0.9);
    const [ex, ey] = [(noise(dart * 3.7, seed % 61) - 0.5) * 0.35 + turn * 0.2, (noise(dart * 5.1, seed % 59, 2) - 0.5) * 0.14];
    blink -= dt;
    if (blink < -0.16) blink = 1.6 + 4.2 * noise(t * 7.3, seed % 31);
    const shut = blink < 0 ? Math.sin((clamp(-blink / 0.16)) * Math.PI) : 0;
    for (const i of [0, 1]) {
      b(BONE.eyes[i]!).set(ey, ex, 0);
      b(BONE.lids[i]!).x = shut * 0.82 + ey * 0.5;
    }

    // The arms.
    for (const [i, s] of [-1, 1].entries()) {
      const swing = Math.sin(round + (s > 0 ? 0 : Math.PI)) * going * mix(0.42, 0.85, run) * Math.min(1, 0.4 + speed * 0.4);
      let [lift, out, bend, roll] = [swing + 0.05 * idle + breath * 0.012, 0.085 + 0.05 * run, 0.2 + going * mix(0.16, 1.25, run) + Math.max(0, swing) * 0.35, 0.12];
      if (dealer) {
        // Over the table, and one hand laying out a card now and then.
        const deal = s > 0 ? Math.max(0, Math.sin(t * 0.9 + seed)) ** 6 : 0;
        [lift, out, bend, roll] = [0.42 + deal * 0.4 + breath * 0.01, 0.1, 1.12 - deal * 0.55, -0.42 + deal * 0.35];
      }
      lift = mix(lift, 0.62, down);
      out = mix(out, 0.12, down);
      bend = mix(bend, 1.02, down);
      roll = mix(roll, -0.38, down);
      b(BONE.shoulder[i]!).set(-lift, s * roll, s * out);
      b(BONE.elbow[i]!).set(-bend, 0, 0);
      b(BONE.hand[i]!).set(mix(-0.08, 0.12, down), s * mix(dealer ? -1.1 : 0.1, -1.1, down), 0);
    }
  };
  move(0, 0);
  return { group, move };
}
