// A player's figure, and how it moves: each joint on its own motor, which starts hard and stops hard. The
// feet stay where they are put down; the knees and hips are worked out from that.
import * as THREE from 'three';
import { clamp, ease, mix, noise, numbers } from '../human/sculpt.js';
import { BUILDS, COLOURS, dress, MAKES, places, type Colours, type Make } from './models.js';
import { JOINT_COUNT, JOINTS, Plates, type Stuff } from './plates.js';

export interface Choice { make: Make; colours: Colours; tall: number }

/** Which figure a number is: the same one each time, for whoever asks. A change to the lists it picks from gives players another one. */
export function modelOf(number: number): Choice {
  const r = numbers(number);
  const pick = <T>(list: readonly T[]): T => list[Math.floor(r() * list.length)]!;
  const make = pick(MAKES);
  return { make, colours: pick(COLOURS[make]), tall: mix(0.97, 1.02, r()) };
}

/** A square picture, four numbers from 0 to 1 for each point of it. */
function speckled(size: number, at: (i: number, x: number, y: number) => readonly [number, number, number, number]): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) data.set(at(i, i % size, Math.floor(i / size)).map((v) => clamp(v) * 255), i * 4);
  const map = new THREE.DataTexture(data, size, size);
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = 8;
  map.needsUpdate = true;
  return map;
}

/** Old metal: grime, chips and scratches down to the bare steel, and fine lines where plates meet. */
function wear(): { map: THREE.Texture; rough: THREE.Texture; bump: THREE.Texture } {
  const size = 512;
  const [light, bare, height] = [new Float32Array(size * size), new Float32Array(size * size), new Float32Array(size * size).fill(0.6)];
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    // Meets itself at the edges, as the picture repeats.
    const edge = ease(0, 40, Math.min(x, y, size - 1 - x, size - 1 - y));
    const cloud = noise(x / 52, y / 52);
    const grain = noise(x / 7, y / 7, 3.5);
    light[y * size + x] = 0.8 + edge * (0.34 * (cloud - 0.5) + 0.14 * (grain - 0.5));
    if (edge * (cloud * 0.55 + grain * 0.45) > 0.74) bare[y * size + x] = 0.8;
  }
  const r = numbers(7);
  const mark = (x: number, y: number, to: (i: number) => void): void => to(((Math.floor(y) + size) % size) * size + ((Math.floor(x) + size) % size));
  for (let i = 0; i < 260; i++) {
    let [x, y] = [r() * size, r() * size];
    const turn = r() * Math.PI * 2;
    const shine = r() < 0.6;
    for (let n = 6 + r() ** 2 * 70; n > 0; n--) {
      mark(x, y, (at) => {
        if (shine) bare[at] = 0.9;
        else light[at] = light[at]! * 0.55;
        height[at] = 0.4;
      });
      [x, y] = [x + Math.cos(turn), y + Math.sin(turn)];
    }
  }
  const split = (x: number, y: number, w: number, h: number, deep: number): void => {
    if (deep === 0 || Math.min(w, h) < 40) return;
    const across = w > h;
    const at = Math.round((across ? w : h) * (0.3 + 0.4 * r()));
    for (let i = 0; i < (across ? h : w); i++) for (const side of [0, 1]) mark(across ? x + at + side : x + i, across ? y + i : y + at + side, (k) => {
      light[k] = 0.3;
      height[k] = 0;
      bare[k] = 0;
    });
    split(x, y, across ? at : w, across ? h : at, deep - 1);
    split(across ? x + at : x, across ? y : y + at, across ? w - at : w, across ? h : h - at, deep - 1);
  };
  split(0, 0, size, size, 5);
  return {
    map: speckled(size, (i) => [mix(light[i]!, 1, bare[i]! * 0.8), mix(light[i]!, 1, bare[i]! * 0.8), mix(light[i]!, 1, bare[i]! * 0.8), 1]),
    // Green is how rough it is, blue how much of a metal.
    rough: speckled(size, (i) => [1, mix(1.3 - light[i]! * 0.6, 0.45, bare[i]!), mix(0.75, 1, bare[i]!), 1]),
    bump: speckled(size, (i) => [height[i]!, height[i]!, height[i]!, 1]),
  };
}

interface Shared { stuff: Record<Stuff, THREE.Material>; shadow: THREE.Material; floor: THREE.BufferGeometry }
let shared: Shared | undefined;
/** One set for all players. They outlive each of them: see `clear` in people.ts. */
function materials(): Shared {
  if (shared) return shared;
  const { map, rough, bump } = wear();
  const metal = (metalness: number, roughness: number): THREE.Material => new THREE.MeshStandardMaterial({ map, roughnessMap: rough, metalnessMap: rough, bumpMap: bump, bumpScale: 1.2, vertexColors: true, metalness, roughness });
  shared = {
    stuff: {
      plate: metal(0.62, 0.5),
      steel: metal(0.95, 0.42),
      glow: new THREE.MeshBasicMaterial({ vertexColors: true, color: new THREE.Color(1.7, 0.4, 0.4) }),
    },
    shadow: new THREE.MeshBasicMaterial({ color: '#000000', map: speckled(64, (_, x, y) => [1, 1, 1, 0.75 * (1 - clamp(Math.hypot(x - 31.5, y - 31.5) / 32)) ** 1.6]), transparent: true, depthWrite: false }),
    floor: new THREE.PlaneGeometry(1.1, 0.9).rotateX(-Math.PI / 2),
  };
  for (const thing of [...Object.values(shared.stuff), shared.shadow, shared.floor]) thing.userData.shared = true;
  return shared;
}

/** How high the hips are on a stool. */
const SEAT = 0.835;
/** How long it looks one way before the head turns. */
const LOOK = 2.3;
/** A motor's way from 0 to 1: off at once, and a little past its mark before it stands. */
const servo = (v: number): number => {
  const t = clamp(v);
  return t < 0.7 ? 1.06 * Math.sin((t / 0.7) * (Math.PI / 2)) : mix(1.06, 1, ease(0.7, 1, t));
};
/** A swing that stops at both ends. */
const clipped = (v: number): number => clamp(v * 1.4, -1, 1);

export interface Player {
  /** Stands at 0 and looks along -z. */
  group: THREE.Group;
  /** By the numbers of `JOINTS`. */
  joints: readonly THREE.Bone[];
  /** `pace` in metres a second. */
  move(dt: number, pace: number, sitting?: boolean): void;
}

export function player(number: number): Player {
  const { make, colours, tall } = modelOf(number);
  const plan = BUILDS[make];
  const at = places(make);
  const joints = Array.from({ length: JOINT_COUNT }, () => new THREE.Bone());
  const hang = (joint: number, from: number): void => {
    joints[joint]!.position.set(...at[joint]!).sub(new THREE.Vector3(...at[from]!));
    joints[from]!.add(joints[joint]!);
  };
  joints[JOINTS.hips]!.position.set(...at[JOINTS.hips]!);
  hang(JOINTS.waist, JOINTS.hips);
  hang(JOINTS.chest, JOINTS.waist);
  hang(JOINTS.head, JOINTS.chest);
  for (const i of [0, 1] as const) {
    hang(JOINTS.shoulder[i], JOINTS.chest);
    hang(JOINTS.elbow[i], JOINTS.shoulder[i]);
    hang(JOINTS.hand[i], JOINTS.elbow[i]);
    hang(JOINTS.hip[i], JOINTS.hips);
    hang(JOINTS.knee[i], JOINTS.hip[i]);
    hang(JOINTS.foot[i], JOINTS.knee[i]);
  }
  const group = new THREE.Group();
  /** They are made looking along +z. */
  const inner = new THREE.Group();
  inner.rotation.y = Math.PI;
  inner.scale.setScalar(tall);
  inner.add(joints[JOINTS.hips]!);
  const { stuff, shadow, floor } = materials();
  const plates = new Plates();
  dress(plates, make, colours);
  const skeleton = new THREE.Skeleton(joints, at.map(([x, y, z]) => new THREE.Matrix4().makeTranslation(-x, -y, -z)));
  inner.add(...plates.meshes(stuff, skeleton));
  const dark = new THREE.Mesh(floor, shadow);
  dark.position.y = 0.012;
  group.add(inner, dark);

  // ---- moving
  const THIGH = plan.hip[1] - plan.knee;
  const SHIN = plan.knee - plan.foot;
  const LEG = THIGH + SHIN;
  let t = (number % 977) * 0.37;
  let step = 0;
  let going = 0;
  let speed = 0;
  let down = 0;
  const turn = (joint: number, x: number, y = 0, z = 0): void => void joints[joint]!.rotation.set(x, y, z);
  /** Where it looks in its `n`th stretch of time, from -1 to 1. */
  const glance = (n: number): number => noise(n * 3.7, number % 89) * 2 - 1;
  const move = (dt: number, pace: number, sitting = false): void => {
    t += dt;
    speed += (pace - speed) * Math.min(1, dt * 8);
    going += ((pace > 0.15 && !sitting ? 1 : 0) - going) * Math.min(1, dt * 8);
    down += ((sitting ? 1 : 0) - down) * Math.min(1, dt * 6);
    const run = ease(2.8, 5.6, speed);
    /** Steps with each foot in a second, and the part of that time a foot is on the floor. */
    const often = 0.4 + speed / (1 + speed * 0.27);
    const duty = mix(0.6, 0.42, run);
    step = (step + dt * often * going) % 1;
    const idle = (1 - going) * (1 - down);
    const hiss = Math.sin(t * 1.3);

    // The body comes down with each foot, and the motors take it up again.
    const fall = (step * 2) % 1;
    const jolt = going * (0.5 + run) * 0.03 * Math.exp(-fall * 5) * Math.sin(Math.min(1, fall * 6) * Math.PI * 0.5);
    const high = LEG * (0.992 - going * (0.035 + 0.05 * run)) - jolt - idle * 0.002 * (1 + hiss);
    /** How far a foot goes back while it is down: as far as the player comes forward. */
    const stride = Math.min(LEG * 1.25, (Math.min(speed, pace + 1) / tall) * (duty / often)) * going;
    for (const [i, s] of [-1, 1].entries()) {
      const phase = (step + (s > 0 ? 0.5 : 0)) % 1;
      const air = clamp((phase - duty) / (1 - duty));
      const ahead = phase < duty ? stride * (0.5 - phase / duty) : stride * (ease(0, 0.92, air) - 0.5);
      const lift = going * (0.1 + 0.14 * run) * Math.sin(Math.PI * air) ** 0.8;
      const far = Math.min(LEG * 0.9995, Math.hypot(ahead, high - lift));
      const bent = Math.PI - Math.acos(clamp((THIGH ** 2 + SHIN ** 2 - far ** 2) / (2 * THIGH * SHIN), -1, 1));
      const raised = Math.atan2(ahead, high - lift) + Math.acos(clamp((THIGH ** 2 + far ** 2 - SHIN ** 2) / (2 * THIGH * far), -1, 1));
      const toes = going * (0.55 * Math.sin(Math.PI * clamp(air * 2)) - 0.25 * Math.sin(Math.PI * clamp(air * 2 - 1)));
      const hip = mix(raised, 1.44, down);
      const knee = mix(bent, 1.42, down);
      turn(JOINTS.hip[i]!, -hip, s * down * 0.16, s * 0.02 * idle);
      turn(JOINTS.knee[i]!, knee);
      turn(JOINTS.foot[i]!, hip - knee + toes);
    }
    joints[JOINTS.hips]!.position.y = mix(high + plan.foot, SEAT / tall, down);

    // The trunk turns against the legs, in two stages.
    const round = step * Math.PI * 2;
    const swing = clipped(Math.sin(round)) * going;
    const part = t / LOOK;
    const n = Math.floor(part);
    const moved = servo((part - n) * LOOK * 3.2);
    const look = mix(glance(n - 1), glance(n), moved);
    turn(JOINTS.hips, 0);
    turn(JOINTS.waist, going * (0.03 + 0.14 * run) + down * 0.06, swing * 0.07 + idle * look * 0.06);
    turn(JOINTS.chest, going * 0.05 * run + 0.006 * hiss * (1 - going) + jolt * 1.5, swing * 0.11 + idle * look * 0.08);
    turn(JOINTS.head, down * 0.16 - going * 0.14 * run + 0.07 * glance(n + 400) * (1 - going), -swing * 0.18 + look * mix(0.5, 0.2, Math.max(going, down)));

    for (const [i, s] of [-1, 1].entries()) {
      const back = clipped(Math.sin(round + (s > 0 ? Math.PI : 0) + 0.25)) * going * mix(0.3, 0.72, run);
      // At ease a forearm comes up now and then, and the fist turns over.
      const mine = (k: number): number => (Math.floor(Math.abs(glance(k + 90 * s)) * 977) % 4 === 0 ? 1 : 0);
      const check = idle * mix(mine(n - 1), mine(n), moved);
      // On a stool the hands work what is in front of them, one after the other.
      const beat = (t * 0.55 + (s > 0 ? 0.5 : 0)) % 1;
      const press = down * (beat < 0.12 ? servo(beat / 0.12) : 1 - ease(0.16, 0.34, beat));
      const lift = mix(0.04 + back + check * 0.25, 0.6 + press * 0.14, down);
      const bend = mix(0.18 + going * mix(0.24, 1.2, run) + Math.max(0, back) * 0.3 + check * 0.95, 1.04 - press * 0.16, down);
      turn(JOINTS.shoulder[i]!, -lift, s * mix(0, -0.34, down), s * mix(0.09, 0.13, down));
      turn(JOINTS.elbow[i]!, -bend);
      turn(JOINTS.hand[i]!, mix(0, 0.1, down), s * mix(check * 1.5, -1.1, down));
    }
  };
  move(0, 0);
  return { group, joints, move };
}
