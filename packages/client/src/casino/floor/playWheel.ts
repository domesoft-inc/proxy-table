// The Wheel of Fortune: the great wheel at the end of the hall is the one that is spun.
import * as THREE from 'three';
import { WHEEL_PRIZES } from '@proxytable/shared';
import { motionLevel } from '../../ui/motion.js';
import { pictureUrl } from '../pictures.js';
import { SPIN_MS, openWheel } from '../wheel.js';
import { flat } from './flat.js';
import { CHASE, CHROME, GOLD, glow, lit, make3d, paint, type Kit } from './kit.js';
import { bezier, spray } from './motion.js';
import { fitText, neon, painted } from './paint.js';
import type { Station } from './plan.js';
import type { Offer } from './play.js';
import { prizeCase } from './prizeCase.js';
import { art } from './screen.js';

const COUNT = WHEEL_PRIZES.length;
const STEP = (Math.PI * 2) / COUNT;
const HIGH = 3.75;
const ease = bezier(0.15, 0.8, 0.2, 1);

/** The prizes, the first to the right of the top and on round as a clock goes. */
function wheelFace(): THREE.CanvasTexture {
  const texture = painted(1536, 1536, () => {});
  const g = (texture.image as HTMLCanvasElement).getContext('2d')!;
  const draw = (): void => {
    let ready = true;
    g.setTransform(1, 0, 0, 1, 768, 768);
    WHEEL_PRIZES.forEach((prize, i) => {
      g.beginPath();
      g.moveTo(0, 0);
      g.arc(0, 0, 768, i * STEP - Math.PI / 2, (i + 1) * STEP - Math.PI / 2);
      g.closePath();
      g.fillStyle = prize === 'featured' ? '#f2b41c' : i % 2 ? '#3a1b7a' : '#b4122b';
      g.fill();
      g.strokeStyle = '#ffdf8a';
      g.lineWidth = 6;
      g.stroke();
      g.save();
      g.rotate((i + 0.5) * STEP);
      g.fillStyle = prize === 'featured' ? '#3a1600' : '#fffbe8';
      if (prize === 'chest') ready = art(g, pictureUrl('🎁'), -62, -690, 124, 124) && ready;
      else fitText(g, prize === 'featured' ? '★' : prize === 0.5 ? '½×' : `${prize}×`, 0, -625, 150, prize === 'featured' ? 130 : 88);
      g.restore();
    });
    texture.needsUpdate = true;
    if (!ready) setTimeout(draw, 150);
  };
  draw();
  return texture;
}

export function wheel(kit: Kit, s: Station, group: THREE.Group, offer: Offer): (t: number) => void {
  kit.box(s.w, 0.35, s.d, paint('#3a0d22', 0.4), 0, 0.175, 0);
  kit.box(s.w + 0.06, 0.06, s.d + 0.06, GOLD, 0, 0.36, 0);
  for (const side of [-1, 1]) {
    const leg = kit.box(0.28, 3.4, 0.28, GOLD, side * 1.1, 1.9, -0.5);
    leg.rotation.z = side * 0.32;
  }
  const disc = new THREE.Group();
  disc.position.set(0, HIGH, 0);
  group.add(disc);
  const on = make3d(disc);
  const back = on.cylinder(2.45, 2.45, 0.2, paint('#5a0f22', 0.4), 0, 0, 0, 64);
  back.rotation.x = Math.PI / 2;
  on.mesh(new THREE.CircleGeometry(2.36, 64), new THREE.MeshStandardMaterial({ map: wheelFace(), roughness: 0.3 }), 0, 0, 0.11);
  on.mesh(new THREE.TorusGeometry(2.42, 0.1, 14, 72), GOLD, 0, 0, 0.1);
  for (let i = 0; i < COUNT; i++) on.ball(0.05, CHROME, Math.sin(i * STEP) * 2.28, Math.cos(i * STEP) * 2.28, 0.2);
  const hub = on.ball(0.34, GOLD, 0, 0, 0.12);
  hub.scale.z = 0.7;
  for (let i = 0; i < 39; i++) {
    const a = (i / 39) * Math.PI * 2;
    kit.mesh(new THREE.SphereGeometry(0.065, 8, 6), CHASE[i % 3]!, Math.cos(a) * 2.68, HIGH + Math.sin(a) * 2.68, 0);
  }
  kit.mesh(new THREE.TorusGeometry(2.68, 0.07, 10, 72), GOLD, 0, HIGH, -0.08);
  const pointer = kit.mesh(new THREE.ConeGeometry(0.17, 0.5, 4), glow('#ff2d4d', 0.9), 0, 6.12, 0.28);
  pointer.rotation.x = Math.PI;
  kit.box(5, 0.86, 0.1, GOLD, 0, 7.05, 0);
  kit.plane(4.86, 0.76, lit(neon('WHEEL OF FORTUNE', '#ffb52e', 6.4), 0.95), 0, 7.05, 0.06);

  const prize = prizeCase();
  prize.group.position.set(3.9, 0.38, 0.55);
  prize.group.scale.setScalar(1.25);
  prize.group.rotation.y = -0.22;
  group.add(prize.group);

  // ---- being played
  const rolls = spray(group, new THREE.Vector3(0, HIGH, 0.4), 1.8);
  let look: { spin: number; times: number } | null = null;
  let from = 0;
  let to = 0;
  let into = 99;
  offer({
    show(raw) {
      const { turned, spin, times } = (raw ?? {}) as { turned?: unknown; spin?: unknown; times?: unknown };
      const before = look;
      if (typeof turned !== 'number' || !Number.isFinite(turned)) return void (look = null);
      look = { spin: Number(spin) || 0, times: Number(times) || 0 };
      const end = (turned * Math.PI) / 180;
      if (before && before.spin !== look.spin && motionLevel() === 'full') {
        // On from where it stands, however it came to stand there, and five turns at the least.
        const round = Math.PI * 2;
        from = -disc.rotation.z % round;
        to = from + round * 5 + ((((end - from) % round) + round) % round);
        into = 0;
      } else if (!before || before.spin !== look.spin) {
        from = to = end;
        into = 99;
      }
      if (look.times > 1 && !before?.times) rolls.go(look.times * 18);
    },
    move(dt, away) {
      prize.move(dt, away, into * 1000 < SPIN_MS);
      rolls.move(dt);
      if (!look) return;
      into += dt;
      disc.rotation.z = -(from + (to - from) * ease((into * 1000) / SPIN_MS));
    },
    sit: (host) => flat(host, openWheel, () => ({
      view() {
        const high = Math.max(6.2 / (1 - host.below()), 10.2 / host.aspect());
        const away = high / 2 / Math.tan(Math.PI / 8);
        return { from: new THREE.Vector3(0, HIGH - 0.6, away), to: new THREE.Vector3(0, HIGH - (high * host.below()) / 2, 0) };
      },
      stand: () => ({ x: -1.6, z: 2.4, yaw: -0.4 }),
    })),
  });
  return (t) => {
    if (!look) disc.rotation.z = -t * 0.22;
  };
}
