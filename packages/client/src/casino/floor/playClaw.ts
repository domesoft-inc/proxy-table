// The claw machine: a glass cabinet full of capsules, each in the colour of what is in it.
import * as THREE from 'three';
import { TIERS } from '@proxytable/shared';
import { CAPSULE_R, CHUTE, PIT, capsLook, fillPit, openClaw, type ClawLook } from '../claw.js';
import { flat } from './flat.js';
import { CHASE, CHROME, DARK, GOLD, glow, lit, make3d, paint, type Kit } from './kit.js';
import { neon } from './paint.js';
import { corners, frame, isNumbers, live, type Offer } from './play.js';

/** The height of the pit's floor. */
const FLOOR = 0.95;
const MOST = 40;

function readLook(raw: object | null): ClawLook | null {
  const it = raw as Partial<ClawLook> | null;
  if (!it || !isNumbers(it.claw, 3) || !Array.isArray(it.caps)) return null;
  return { claw: it.claw, grip: Math.max(0, Math.min(1, Number(it.grip) || 0)), caps: it.caps.filter((c) => isNumbers(c, 4)).slice(0, MOST), aim: Number(it.aim ?? -1), won: Number(it.won) || 0 };
}

export function clawMachine(kit: Kit, group: THREE.Group, offer: Offer): (t: number) => void {
  const [w, d, h] = [PIT.x * 2 + 0.16, PIT.z * 2 + 0.16, 1.95];
  const body = paint('#d3186d', 0.3, 0.15);
  kit.box(w + 0.1, FLOOR, d + 0.1, body, 0, FLOOR / 2, 0);
  kit.box(w + 0.14, 0.05, d + 0.14, GOLD, 0, FLOOR - 0.02, 0);
  kit.box(w - 0.02, 0.02, d - 0.02, paint('#3a1b7a', 0.8, 0), 0, FLOOR + 0.01, 0);
  kit.box(w + 0.1, 0.5, d + 0.1, body, 0, FLOOR + h + 0.25, 0);
  kit.box(w + 0.14, 0.05, d + 0.14, GOLD, 0, FLOOR + h, 0);
  kit.plane(w * 0.92, 0.4, lit(neon('CAPSULE CLAW', '#ff9de0', (w * 0.92) / 0.4), 0.95), 0, FLOOR + h + 0.25, d / 2 + 0.056);
  kit.box(w, h, 0.03, paint('#4a1470', 0.6), 0, FLOOR + h / 2, -d / 2 + 0.01);
  for (const x of [-1, 1]) for (const z of [-1, 1]) kit.box(0.06, h, 0.06, CHROME, (x * w) / 2, FLOOR + h / 2, (z * d) / 2);
  const strip = glow('#ff7ad1', 1.6);
  for (const x of [-1, 1]) kit.box(0.02, h - 0.1, 0.02, strip, x * (w / 2 - 0.05), FLOOR + h / 2, -d / 2 + 0.05);
  for (let i = 0; i < 9; i++) kit.ball(0.035, CHASE[i % 3]!, (i / 8 - 0.5) * w, FLOOR + h + 0.52, d / 2);
  const glass = new THREE.MeshStandardMaterial({ color: '#dff4ff', transparent: true, opacity: 0.07, roughness: 0.05, metalness: 0.1, depthWrite: false });
  const pane = (pw: number, x: number, z: number, turn: number): void => {
    const p = live(kit.plane(pw, h, glass, x, FLOOR + h / 2, z));
    p.rotation.y = turn;
    p.castShadow = false;
  };
  pane(w, 0, d / 2, 0);
  pane(d, w / 2, 0, Math.PI / 2);
  pane(d, -w / 2, 0, -Math.PI / 2);
  // The chute, and the door the capsules come out of.
  const hole = kit.cylinder(CHUTE.r, CHUTE.r, 0.012, paint('#05020a', 1, 0), CHUTE.x, FLOOR + 0.022, CHUTE.z, 32);
  hole.castShadow = false;
  const ring = kit.mesh(new THREE.TorusGeometry(CHUTE.r, 0.02, 10, 36), glow('#ffd23f', 1.1), CHUTE.x, FLOOR + 0.03, CHUTE.z);
  ring.rotation.x = Math.PI / 2;
  kit.box(0.5, 0.36, 0.05, GOLD, CHUTE.x + 0.05, 0.38, d / 2 + 0.05);
  kit.box(0.42, 0.28, 0.05, DARK, CHUTE.x + 0.05, 0.38, d / 2 + 0.06);
  // The desk with the stick and the button.
  kit.box(0.9, 0.1, 0.26, DARK, 0.3, FLOOR - 0.12, d / 2 + 0.15);
  const stick = live(new THREE.Group());
  stick.position.set(0.12, FLOOR - 0.07, d / 2 + 0.16);
  group.add(stick);
  const on = make3d(stick);
  live(on.cylinder(0.014, 0.014, 0.17, CHROME, 0, 0.085, 0, 10));
  live(on.ball(0.045, paint('#ff2d3d', 0.2), 0, 0.18, 0));
  kit.cylinder(0.06, 0.065, 0.05, glow('#46ff88', 1.1), 0.5, FLOOR - 0.05, d / 2 + 0.16);

  // ---- what moves
  const pit = live(new THREE.Group());
  pit.position.y = FLOOR + 0.02;
  group.add(pit);
  const half = (from: number): THREE.BufferGeometry => new THREE.SphereGeometry(CAPSULE_R, 20, 10, 0, Math.PI * 2, from, Math.PI / 2);
  const shells = new THREE.InstancedMesh(half(Math.PI / 2), new THREE.MeshStandardMaterial({ roughness: 0.25, side: THREE.DoubleSide }), MOST);
  const domes = new THREE.InstancedMesh(half(0), new THREE.MeshStandardMaterial({ color: '#ffffff', transparent: true, opacity: 0.28, roughness: 0.05, depthWrite: false }), MOST);
  const seams = new THREE.InstancedMesh(new THREE.TorusGeometry(CAPSULE_R, 0.008, 6, 28).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.3 }), MOST);
  /** What is inside: a gem of the same colour, shining. */
  const gems = new THREE.InstancedMesh(new THREE.OctahedronGeometry(CAPSULE_R * 0.5), new THREE.MeshBasicMaterial(), MOST);
  const parts = [shells, seams, gems, domes];
  for (const part of parts) {
    part.frustumCulled = false;
    pit.add(live(part));
  }
  const hand = new THREE.Group();
  pit.add(hand);
  const head = make3d(hand);
  const cable = head.cylinder(0.012, 0.012, 1, CHROME, 0, 0, 0, 8);
  head.cylinder(0.06, 0.08, 0.1, GOLD, 0, 0.13, 0);
  head.ball(0.055, CHROME, 0, 0.07, 0);
  const fingers = [0, 1, 2].map((i) => {
    const turn = new THREE.Group();
    turn.rotation.y = (i * Math.PI * 2) / 3 + 0.5;
    const finger = new THREE.Group();
    finger.position.set(0, 0.08, 0.03);
    turn.add(finger);
    hand.add(turn);
    const f = make3d(finger);
    f.cylinder(0.013, 0.013, 0.17, CHROME, 0, -0.055, 0.07, 8).rotation.x = -0.95;
    f.cylinder(0.013, 0.008, 0.17, CHROME, 0, -0.17, 0.115, 8).rotation.x = 0.35;
    return finger;
  });
  const gantry = make3d(pit);
  const rail = gantry.box(0.05, 0.04, d - 0.1, CHROME, 0, h - 0.12, 0);
  const cart = gantry.box(0.16, 0.08, 0.16, DARK, 0, h - 0.14, 0);
  live(hand);
  live(rail);
  live(cart);
  const ringLight = live(new THREE.Mesh(new THREE.TorusGeometry(CAPSULE_R * 1.08, 0.012, 8, 32).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#fff35c' })));
  ringLight.visible = false;
  pit.add(ringLight);

  // A pit to look at before anyone plays.
  const idle: ClawLook = { claw: [0, PIT.top, 0], grip: 0, aim: -1, won: 0, caps: capsLook(fillPit()) };
  let look: ClawLook | null = null;
  let last = { x: 0, z: 0 };
  const claw = new THREE.Vector3(0, PIT.top, 0);
  let grip = 0;
  const places: THREE.Vector3[] = [];
  const matrix = new THREE.Matrix4();
  const colour = new THREE.Color();
  const draw = (now: ClawLook, near: number, t: number): void => {
    claw.lerp(new THREE.Vector3(...now.claw), near);
    grip += (now.grip - grip) * near;
    hand.position.copy(claw);
    cable.scale.y = Math.max(0.05, h - 0.3 - claw.y);
    cable.position.y = 0.16 + cable.scale.y / 2;
    rail.position.x = claw.x;
    cart.position.set(claw.x, h - 0.14, claw.z);
    for (const finger of fingers) finger.rotation.x = -0.62 + grip * 0.62;
    now.caps.forEach(([x, y, z, tier], i) => {
      const want = new THREE.Vector3(x, y, z);
      const at = (places[i] ??= want.clone());
      if (at.distanceTo(want) > 0.8) at.copy(want);
      else at.lerp(want, near);
      matrix.makeRotationFromEuler(new THREE.Euler(Math.sin(i * 5) * 0.5, i * 1.7, Math.cos(i * 3) * 0.5)).setPosition(at);
      shells.setMatrixAt(i, matrix);
      domes.setMatrixAt(i, matrix);
      seams.setMatrixAt(i, matrix);
      gems.setMatrixAt(i, matrix.makeRotationY(t + i).setPosition(at.x, at.y + 0.02, at.z));
      colour.set(TIERS[tier!]?.color ?? '#ffffff');
      shells.setColorAt(i, colour);
      gems.setColorAt(i, colour);
    });
    for (const part of parts) {
      part.count = now.caps.length;
      part.instanceMatrix.needsUpdate = true;
      if (part.instanceColor) part.instanceColor.needsUpdate = true;
    }
    const aimed = places[now.aim];
    ringLight.visible = !!aimed && now.aim >= 0;
    if (aimed) ringLight.position.copy(aimed);
  };
  draw(idle, 1, 0);
  offer({
    show(raw) {
      look = readLook(raw);
      if (!look) draw(idle, 1, 0);
    },
    move(dt) {
      if (!look) return;
      draw(look, 1 - Math.exp(-dt * 24), performance.now() / 1000);
      // The stick leans the way the claw goes.
      const lean = (v: number): number => Math.max(-0.4, Math.min(0.4, (v / Math.max(dt, 0.001)) * 0.6));
      stick.rotation.z += (-lean(claw.x - last.x) - stick.rotation.z) * 0.2;
      stick.rotation.x += (lean(claw.z - last.z) - stick.rotation.x) * 0.2;
      last = { x: claw.x, z: claw.z };
    },
    sit: (host) => flat(host, openClaw, () => ({
      view: () => frame(corners(-PIT.x, PIT.x, FLOOR, FLOOR + 1.72, -PIT.z, PIT.z), new THREE.Vector3(0.12, 0.42, 1), host.aspect(), host.below()),
      stand: () => ({ x: 0.3, z: d / 2 + 0.6, yaw: 0 }),
    })),
  });
  return (t) => {
    if (look) return;
    draw({ ...idle, claw: [Math.sin(t * 0.5) * 0.7, PIT.top, Math.cos(t * 0.37) * 0.35] }, 1, t);
  };
}
