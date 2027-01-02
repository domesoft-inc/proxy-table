// The arcade's machines of wood and light: Goblin Bonk, Mana Halo (Magic's five colours), Ogre's Bell and Dragon's Hoard, the
// coin pusher.
import * as THREE from 'three';
import { bell, blip, chips, clink, deny, rise, strike, tick as tock, womp } from '../../sound.js';
import { CHROME, DARK, GOLD, WOOD, glow, make3d, paint, type Kit } from '../kit.js';
import { spray } from '../motion.js';
import { fitText, painted } from '../paint.js';
import { corners, frame, live, type Host, type Offer } from '../play.js';
import { arcadeStand, type Round } from './cabin.js';
import { TAU, bulbs, clamp, flatten, marquee } from './shell.js';

// ---- Goblin Bonk ----------------------------------------------------------------------------------

const PITS = Array.from({ length: 8 }, (_, i) => ({ x: ((i % 4) - 1.5) * 0.42 + (i > 3 ? 0.05 : 0), z: i < 4 ? -0.2 : 0.22 }));
interface Bonk extends Round {
  /** For each pit: kind (0 none, 1 goblin, 2 golden, 3 the cook), how far up, seconds left, hit. */
  up: number[][];
  mallet: number[];
  swing: number;
  streak: number;
}
export function bonk(kit: Kit, group: THREE.Group, offer: Offer): void {
  flatten(kit, [[-0.6, 0], [0.62, 0], [0.62, 0.82], [0.55, 0.9], [-0.5, 1.02], [-0.6, 1.02]], 1.9, paint('#3c6b2a', 0.5));
  kit.box(1.94, 0.06, 0.08, GOLD, 0, 0.88, 0.62);
  kit.box(1.9, 1.5, 0.1, paint('#2a4a1c', 0.6), 0, 1.7, -0.6);
  for (const s of [-1, 1]) kit.cylinder(0.07, 0.09, 2.5, WOOD, s * 0.95, 1.25, -0.52, 12);
  marquee(kit, 'GOBLIN BONK', '#8dff4a', 1.9, 0.42, 0, 2.62, -0.5);
  bulbs(kit, [-0.9, 2.36, -0.5], [0.9, 2.36, -0.5], 17);
  const score = painted(512, 160, () => {});
  live(kit.plane(1.1, 0.34, new THREE.MeshBasicMaterial({ map: score }), 0, 1.98, -0.54));
  const heads = PITS.map(({ x, z }) => {
    const y = 0.955 - z * 0.11;
    const rim = kit.mesh(new THREE.TorusGeometry(0.13, 0.025, 10, 28), paint('#6b4426', 0.8), x, y, z);
    rim.rotation.x = Math.PI / 2;
    kit.cylinder(0.125, 0.125, 0.01, paint('#050a03', 1), x, y - 0.005, z, 24);
    const g = new THREE.Group();
    const on = make3d(g);
    const skin = new THREE.MeshStandardMaterial({ color: '#7cc142', roughness: 0.6 });
    on.ball(0.1, skin, 0, 0.1, 0).scale.set(1, 1.15, 0.95);
    for (const s of [-1, 1]) {
      const ear = on.mesh(new THREE.ConeGeometry(0.035, 0.15, 10), skin, s * 0.13, 0.13, 0);
      ear.rotation.z = -s * 1.2;
      on.ball(0.024, glow('#fff3a0', 0.8), s * 0.037, 0.14, 0.083);
      on.ball(0.011, DARK, s * 0.037, 0.14, 0.104);
    }
    on.ball(0.024, skin, 0, 0.1, 0.1).scale.z = 1.7;
    on.box(0.08, 0.012, 0.01, DARK, 0, 0.055, 0.088);
    const hat = new THREE.Group();
    make3d(hat).cylinder(0.075, 0.065, 0.1, paint('#ffffff', 0.8), 0, 0.26, 0);
    make3d(hat).ball(0.09, paint('#ffffff', 0.8), 0, 0.32, 0).scale.y = 0.6;
    g.add(hat);
    live(g);
    g.position.set(x, y, z);
    group.add(g);
    return { g, skin, hat, y };
  });
  const mallet = new THREE.Group();
  const m = make3d(mallet);
  m.cylinder(0.018, 0.022, 0.5, WOOD, 0, 0, 0.25, 12).rotation.x = Math.PI / 2;
  const block = m.cylinder(0.085, 0.085, 0.22, paint('#e8364f', 0.5), 0, 0, 0, 24);
  for (const s of [-1, 1]) m.cylinder(0.09, 0.09, 0.03, GOLD, 0, s * 0.1, 0, 24);
  block.castShadow = false;
  live(mallet);
  group.add(mallet);
  // What the pointer is over: the table itself, unseen.
  const top = live(new THREE.Mesh(new THREE.PlaneGeometry(6, 5), new THREE.MeshBasicMaterial({ visible: false })));
  top.position.set(0, 1.02, 0);
  top.rotation.x = -Math.PI / 2 + 0.11;
  group.add(top);
  let t = 0;
  let was = '';
  offer(arcadeStand<Bonk>('bonk', 'Goblin Bonk', {
    how: 'Click the goblins as they pop up. Golden ones are worth 30. Leave the cook alone: the one with the white hat costs you 25.',
    whole: (s) => s.up.length === PITS.length,
    fresh: () => ({ score: 0, left: 40, over: false, say: 'Here they come', up: PITS.map(() => [0, 0, 0.5, 0]), mallet: [0, 0.3], swing: 0, streak: 0 }),
    place: { x: 0, z: 1.25, yaw: 0 },
    view: (host: Host) => frame(corners(-0.95, 0.95, 0.85, 1.35, -0.5, 0.55), new THREE.Vector3(0, 1.05, 1), host.aspect(), host.below()),
    tick(s, dt, hand) {
      const p = hand.at(top)?.point;
      if (p) {
        const q = group.worldToLocal(p.clone());
        s.mallet = [clamp(q.x, -1, 1), clamp(q.z, -0.6, 0.65)];
      }
      s.swing = Math.max(0, s.swing - dt * 5);
      const fast = 1 - s.left / 40;
      s.up.forEach((u) => {
        u[2]! -= dt;
        const out = u[0]! > 0 && u[2]! > 0.15;
        u[1]! += ((out ? 1 : 0) - u[1]!) * (1 - Math.exp(-dt * 16));
        if (u[2]! > 0) return;
        if (u[0]) {
          if (u[0] === 1 && !u[3]) s.streak = 0;
          u[0] = u[3] = 0;
          u[2] = 0.35 + Math.random() * (1.7 - fast);
          return;
        }
        const r = Math.random();
        u[0] = r < 0.09 ? 2 : r < 0.24 ? 3 : 1;
        u[2] = (u[0] === 2 ? 0.75 : 1.35) - fast * 0.5;
      });
      if (hand.press) {
        s.swing = 1;
        const [mx, mz] = s.mallet as [number, number];
        const at = PITS.findIndex((pit, i) => s.up[i]![1]! > 0.35 && !s.up[i]![3] && Math.hypot(pit.x - mx, (pit.z - mz) * 0.8 - 0.03) < 0.17);
        if (at < 0) tock();
        else {
          const u = s.up[at]!;
          u[3] = 1;
          u[2] = 0.14;
          strike(0.7);
          if (u[0] === 3) {
            s.score = Math.max(0, s.score - 25);
            s.streak = 0;
            s.say = 'Not the cook! −25';
            deny();
          } else {
            s.streak += 1;
            const worth = (u[0] === 2 ? 30 : 10) + Math.min(10, Math.floor(s.streak / 5) * 2);
            s.score += worth;
            s.say = s.streak > 4 ? `${s.streak} in a row, +${worth}` : `+${worth}`;
            if (u[0] === 2) rise(5);
          }
        }
      }
      if (s.left <= 0) s.over = true;
    },
    draw(s, dt) {
      t += dt;
      heads.forEach(({ g, skin, hat, y }, i) => {
        const [kind, up, , hit] = s?.up[i] ?? [1, Math.max(0, Math.sin(t * 1.4 + i * 2.3)) ** 2, 0, 0];
        g.visible = up! > 0.02;
        g.position.y = y - 0.32 * (1 - up!) - 0.02;
        g.scale.set(hit ? 1.25 : 1, hit ? 0.6 : 1, 1);
        g.rotation.y = Math.sin(t * 3 + i) * 0.2;
        skin.color.set(kind === 2 ? '#ffce3a' : kind === 3 ? '#e8b48a' : '#7cc142');
        hat.visible = kind === 3;
      });
      const [x, z] = s?.mallet ?? [0.7, 0.45];
      const swing = Math.sin((s?.swing ?? 0) * Math.PI);
      mallet.position.set(x!, 1.28 - swing * 0.17, z! + 0.03);
      mallet.rotation.x = 0.75 - swing * 0.75;
      const now = s ? `${s.score}   ${Math.ceil(s.left)}s` : 'BONK!';
      if (now === was) return;
      was = now;
      const c = (score.image as HTMLCanvasElement).getContext('2d')!;
      c.fillStyle = '#0b1406';
      c.fillRect(0, 0, 512, 160);
      c.fillStyle = '#b8ff6a';
      fitText(c, now, 256, 84, 470, 120);
      score.needsUpdate = true;
    },
  }));
}

// ---- Mana Halo --------------------------------------------------------------------------------------

const LAMPS = 48;
/** White, blue, black, red and green, as the lamps show them. */
const MANA = ['#fff3b8', '#3aa0ff', '#a05ad8', '#ff5a36', '#3fd06a'] as const;
/** The five signs, drawn our own way: a sun, a drop, a skull, a flame and a tree. */
function manaSign(g: CanvasRenderingContext2D, i: number): void {
  g.fillStyle = MANA[i]!;
  g.beginPath();
  g.arc(64, 64, 62, 0, TAU);
  g.fill();
  g.fillStyle = g.strokeStyle = '#17121c';
  g.lineWidth = 8;
  g.beginPath();
  if (i === 0) {
    g.arc(64, 64, 19, 0, TAU);
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * TAU;
      g.moveTo(64 + Math.cos(a) * 29, 64 + Math.sin(a) * 29);
      g.lineTo(64 + Math.cos(a) * 46, 64 + Math.sin(a) * 46);
    }
    g.stroke();
  } else if (i === 1) {
    g.moveTo(64, 18);
    g.bezierCurveTo(112, 80, 92, 108, 64, 108);
    g.bezierCurveTo(36, 108, 16, 80, 64, 18);
  } else if (i === 2) {
    g.arc(64, 54, 32, 0, TAU);
    g.rect(46, 78, 36, 24);
  } else if (i === 3) {
    g.moveTo(70, 14);
    g.bezierCurveTo(70, 48, 108, 58, 98, 90);
    g.bezierCurveTo(90, 114, 38, 114, 30, 88);
    g.bezierCurveTo(24, 66, 44, 60, 44, 40);
    g.bezierCurveTo(58, 48, 66, 34, 70, 14);
  } else {
    for (const [x, y] of [[64, 38], [42, 58], [86, 58]] as const) {
      g.moveTo(x + 22, y);
      g.arc(x, y, 22, 0, TAU);
    }
    g.rect(57, 60, 14, 46);
  }
  g.fill();
  if (i !== 2) return;
  g.fillStyle = MANA[2];
  g.beginPath();
  g.arc(52, 54, 8, 0, TAU);
  g.arc(76, 54, 8, 0, TAU);
  g.fill();
}
interface Halo extends Round { at: number; way: number; rest: number; tries: number; pot: number; goal: number; last: number }
export function halo(kit: Kit, group: THREE.Group, offer: Offer): void {
  // A dome over a ring of lamps, played from one side.
  kit.cylinder(1.05, 1.15, 0.8, paint('#2a1c4a', 0.35, 0.3), 0, 0.4, 0, 48);
  kit.cylinder(1.12, 1.12, 0.06, GOLD, 0, 0.82, 0, 48);
  kit.cylinder(1.02, 1.02, 0.04, paint('#0a0c22', 0.3), 0, 0.85, 0, 48);
  const lamps = Array.from({ length: LAMPS }, (_, i) => {
    const a = (i / LAMPS) * TAU;
    const material = new THREE.MeshStandardMaterial({ color: '#1a2a5a', emissive: '#39d5ff', emissiveIntensity: 0.05 });
    live(kit.mesh(new THREE.SphereGeometry(0.034, 12, 8), material, Math.sin(a) * 0.86, 0.885, Math.cos(a) * 0.86));
    return material;
  });
  const dome = kit.mesh(new THREE.SphereGeometry(0.66, 40, 20, 0, TAU, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#9fd8ff', transparent: true, opacity: 0.16, roughness: 0.05, metalness: 0.3 }), 0, 0.87, 0);
  dome.castShadow = false;
  // Under the glass, a black flower of a jewel in the middle of the five colours.
  const crown = new THREE.Group();
  const c = make3d(crown);
  for (let i = 0; i < 6; i++) {
    const petal = c.mesh(new THREE.OctahedronGeometry(0.1), paint('#17121c', 0.08, 0.6), Math.sin((i / 6) * TAU) * 0.09, 0.06, Math.cos((i / 6) * TAU) * 0.09);
    petal.scale.set(0.55, 1.3, 0.55);
    petal.rotation.set(Math.cos((i / 6) * TAU) * 0.6, 0, -Math.sin((i / 6) * TAU) * 0.6);
  }
  c.ball(0.05, GOLD, 0, 0.1, 0);
  MANA.forEach((colour, i) => {
    const a = (i / 5) * TAU;
    const map = painted(128, 128, (g) => manaSign(g, i));
    for (const back of [0, Math.PI]) {
      const disc = c.mesh(new THREE.CircleGeometry(0.1, 28), new THREE.MeshStandardMaterial({ map, emissive: '#ffffff', emissiveMap: map, emissiveIntensity: 0.55 }), Math.sin(a) * 0.38, 0.05, Math.cos(a) * 0.38);
      disc.rotation.y = a + back;
    }
    c.mesh(new THREE.TorusGeometry(0.103, 0.012, 8, 28), glow(colour, 0.8), Math.sin(a) * 0.38, 0.05, Math.cos(a) * 0.38).rotation.y = a;
  });
  crown.position.y = 1.12;
  live(crown);
  group.add(crown);
  const face = painted(512, 150, () => {});
  const sign = live(kit.plane(0.8, 0.235, new THREE.MeshBasicMaterial({ map: face }), 0, 0.62, 1.115));
  sign.rotation.x = -0.12;
  const button3d = live(kit.cylinder(0.1, 0.11, 0.06, glow('#ff3d4d', 1.4), 0, 0.9, 0.7, 28));
  kit.cylinder(0.05, 0.05, 1.3, GOLD, 0, 1.9, -0.75, 14);
  marquee(kit, 'MANA HALO', '#c9a0ff', 1.7, 0.4, 0, 2.5, -0.72);
  bulbs(kit, [-0.8, 2.25, -0.7], [0.8, 2.25, -0.7], 13);
  let t = 0;
  let was = '';
  offer(arcadeStand<Halo>('halo', 'Mana Halo', {
    how: 'A light races round the ring. Press Space or click to stop it on the great lamp in front of you. Dead on pays the pot, which grows with every try; close pays a little. Eight tries.',
    fresh: () => ({ score: 0, left: -1, over: false, say: '8 tries', at: 10, way: 1, rest: 0, tries: 8, pot: 40, goal: 0, last: -1 }),
    place: { x: 0, z: 1.7, yaw: 0 },
    view: (host: Host) => frame(corners(-0.95, 0.95, 0.6, 1.35, -0.85, 1.05), new THREE.Vector3(0, 1.1, 1), host.aspect(), host.below()),
    tick(s, dt, hand) {
      if (s.rest > 0) {
        s.rest -= dt;
        if (s.rest > 0) return;
        if (!s.tries) return void (s.over = true);
        s.way = -s.way;
        s.last = -1;
      }
      const before = Math.floor(s.at);
      s.at = (s.at + s.way * (30 + (8 - s.tries) * 4.5) * dt + LAMPS) % LAMPS;
      if (Math.floor(s.at) !== before && before % 6 === 0) tock();
      if (!hand.press && !hand.tapped('Space')) return;
      s.tries -= 1;
      s.rest = 1.3;
      const on = Math.floor(s.at);
      s.last = on;
      const off = Math.min(on, LAMPS - on);
      const won = off === 0 ? s.pot : off <= 1 ? 15 : off <= 3 ? 8 : off <= 6 ? 3 : 0;
      s.score += won;
      s.say = `${off === 0 ? `TAPPED OUT! +${won}` : off <= 1 ? `So close! +${won}` : won ? `+${won}` : 'Miles off'} · ${s.tries} left`;
      if (off === 0) {
        rise(8);
        s.pot = 40;
      } else {
        if (won) blip();
        else womp();
        s.pot += 10;
      }
    },
    draw(s, dt) {
      t += dt;
      const at = s ? Math.floor(s.at) : Math.floor(t * 18) % LAMPS;
      lamps.forEach((m, i) => {
        const off = Math.min(i, LAMPS - i);
        const mark = off === 0 ? '#ffffff' : off <= 1 ? '#ffb52e' : MANA[Math.floor((i / LAMPS) * 5)]!;
        m.emissive.set(mark);
        const trail = s && s.rest > 0 ? 99 : ((at - i) * (s?.way ?? 1) + LAMPS * 2) % LAMPS;
        m.emissiveIntensity = i === at ? 5 : trail < 4 ? 1.6 - trail * 0.4 : off === 0 ? 0.9 : 0.08;
        if (s && s.rest > 0 && s.last === 0 && t % 0.2 < 0.1) m.emissiveIntensity = 3;
      });
      crown.rotation.y = t * 0.8;
      crown.position.y = 1.12 + Math.sin(t * 2) * 0.03;
      button3d.position.y = 0.9 - (s && s.rest > 1.1 ? 0.03 : 0);
      const now = s ? `MANA POOL ${s.pot}` : 'STOP THE LIGHT!';
      if (now === was) return;
      was = now;
      const g = (face.image as HTMLCanvasElement).getContext('2d')!;
      g.fillStyle = '#070a1c';
      g.fillRect(0, 0, 512, 150);
      g.fillStyle = '#ffe58a';
      fitText(g, now, 256, 78, 460, 104);
      face.needsUpdate = true;
    },
  }));
}

// ---- Ogre's Bell -------------------------------------------------------------------------------------

interface Bell extends Round { power: number; /** Which way the power goes, how far up it gets this time, and how fast. */ way: number; peak: number; pace: number; tries: number; phase: number; high: number; to: number }
/** Seconds the power takes to fill, for the first, second and third swing. */
const FILL_S = [0.34, 0.26, 0.2];
/** How often the power turns back before it is full: you must watch it, not count. */
const FEINTS = [0, 0.3, 0.45];
/** The next time up: how far, and how fast. */
export const nextRise = (swing: number, random: () => number): { peak: number; pace: number } => ({
  peak: random() < (FEINTS[swing] ?? 0) ? 0.6 + random() * 0.28 : 1,
  pace: 0.82 + random() * 0.4,
});
/** How full the power is: up to the top and down again, in fills. */
export const powerAt = (fills: number): number => 1 - Math.abs(1 - (fills % 2));
/** How high a blow sends the puck: the power behind it, and a little luck. */
export const sent = (power: number, luck: number): number => clamp(power ** 1.7 * (0.985 + luck * 0.05), 0.05);
export function hammer(kit: Kit, group: THREE.Group, offer: Offer): void {
  const TOP = 3.7;
  kit.box(1.8, 0.16, 1.7, WOOD, 0, 0.08, 0.1);
  kit.box(1.86, 0.05, 1.76, GOLD, 0, 0.15, 0.1);
  kit.box(0.62, TOP - 0.3, 0.16, paint('#8d1430', 0.5), 0, (TOP + 0.2) / 2, -0.55);
  const scale = painted(256, 1400, (g) => {
    const fade = g.createLinearGradient(0, 1400, 0, 0);
    fade.addColorStop(0, '#2fc46b');
    fade.addColorStop(0.55, '#ffd23f');
    fade.addColorStop(1, '#e8364f');
    g.fillStyle = fade;
    g.fillRect(0, 0, 256, 1400);
    g.fillStyle = 'rgba(0, 0, 0, 0.35)';
    g.fillRect(104, 0, 48, 1400);
    ['OGRE', 'TROLL', 'KNIGHT', 'SQUIRE', 'GOBLIN', 'KITTEN'].forEach((name, i) => {
      g.save();
      g.translate(i % 2 ? 52 : 204, 130 + i * 225);
      g.rotate(-Math.PI / 2);
      g.fillStyle = '#2a0a10';
      fitText(g, name, 0, 0, 200, 56);
      g.restore();
      g.fillRect(0, 20 + i * 230, 256, 5);
    });
  });
  kit.plane(0.54, TOP - 0.55, new THREE.MeshStandardMaterial({ map: scale, roughness: 0.5 }), 0, (TOP + 0.2) / 2, -0.465);
  const chime = live(kit.mesh(new THREE.SphereGeometry(0.21, 28, 14, 0, TAU, 0, Math.PI / 2), GOLD, 0, TOP - 0.02, -0.42));
  kit.ball(0.04, CHROME, 0, TOP - 0.03, -0.42);
  marquee(kit, "OGRE'S BELL", '#ffb52e', 1.7, 0.4, 0, TOP + 0.42, -0.5);
  bulbs(kit, [-0.36, 0.4, -0.44], [-0.36, TOP - 0.3, -0.44], 18);
  bulbs(kit, [0.36, 0.4, -0.44], [0.36, TOP - 0.3, -0.44], 18);
  const puck = live(kit.box(0.15, 0.09, 0.08, CHROME, 0, 0.4, -0.42));
  kit.cylinder(0.24, 0.27, 0.16, paint('#2a2a34', 0.5, 0.5), 0, 0.24, 0.12, 28);
  const pad = live(kit.cylinder(0.2, 0.2, 0.06, paint('#e8364f', 0.5), 0, 0.35, 0.12, 28));
  const swing = new THREE.Group();
  const m = make3d(swing);
  m.cylinder(0.022, 0.026, 1.05, WOOD, 0, 0.5, 0, 12);
  m.cylinder(0.12, 0.12, 0.34, paint('#5a4632', 0.6), 0, 1.02, 0, 24).rotation.x = Math.PI / 2;
  for (const s of [-1, 1]) m.cylinder(0.128, 0.128, 0.04, GOLD, 0, 1.02, s * 0.14, 24).rotation.x = Math.PI / 2;
  live(swing);
  swing.position.set(0.66, 0.42, 0.85);
  group.add(swing);
  // The power, in a column of its own left of the tower. Nothing on it says when to strike.
  const LOW = 0.62;
  const TALL = 2.2;
  kit.cylinder(0.03, 0.03, LOW, GOLD, -0.64, LOW / 2, -0.42, 12);
  kit.box(0.24, TALL + 0.1, 0.06, GOLD, -0.64, LOW + TALL / 2, -0.44);
  kit.box(0.18, TALL + 0.04, 0.07, DARK, -0.64, LOW + TALL / 2, -0.43);
  const power = live(kit.box(0.13, TALL, 0.05, glow('#ffb52e', 1.5), -0.64, LOW + TALL / 2, -0.4));
  kit.plane(0.34, 0.11, new THREE.MeshBasicMaterial({ map: painted(256, 84, (g) => {
    g.fillStyle = '#1a0a10';
    g.fillRect(0, 0, 256, 84);
    g.fillStyle = '#ffd98a';
    fitText(g, 'POWER', 128, 45, 220, 62);
  }) }), -0.64, LOW + TALL + 0.13, -0.4);
  let t = 0;
  let rung = 0;
  const burst = spray(group, new THREE.Vector3(0, TOP, -0.2), 1.2);
  offer(arcadeStand<Bell>('hammer', "Ogre's Bell", {
    how: 'Three swings. The power fills and drains without a rest, never twice at the same pace. Press Space or click to strike: only a nearly full blow rings the bell. It is quicker for each swing, and from the second it may turn back before it is full, so watch it.',
    fresh: () => ({ score: 0, left: -1, over: false, say: '3 swings', power: 0, way: 1, peak: 1, pace: 1, tries: 3, phase: 0, high: 0, to: 0 }),
    place: { x: 0, z: 1.75, yaw: 0 },
    view: (host: Host) => frame(corners(-0.8, 0.8, 0.2, TOP + 0.3, -0.6, 0.4), new THREE.Vector3(0, 0.02, 1), host.aspect(), host.below()),
    tick(s, dt, hand) {
      // 0: waiting for you; up to 0.35: the blow; after it: the puck goes up and comes down.
      if (s.phase === 0) {
        const swing = 3 - s.tries;
        s.power += (s.way * dt * s.pace) / (FILL_S[swing] ?? 0.34);
        if (s.power >= s.peak) {
          s.power = 2 * s.peak - s.power;
          s.way = -1;
        } else if (s.power <= 0) {
          s.power = Math.max(0, -s.power);
          s.way = 1;
          Object.assign(s, nextRise(swing, Math.random));
        }
        if (!hand.press && !hand.tapped('Space')) return;
        s.to = sent(s.power, Math.random());
        s.tries -= 1;
        s.phase = 0.001;
        return;
      }
      const before = s.phase;
      s.phase += dt;
      if (before < 0.3 && s.phase >= 0.3) strike(1);
      const k = (s.phase - 0.3) / 0.75;
      s.high = k < 0 ? 0 : k < 1 ? s.to * (1 - (1 - k) ** 2) : Math.max(0, s.to - (k - 1) ** 2 * 1.4);
      if (before < 1.05 && s.phase >= 1.05) {
        const got = Math.round(s.to * 100);
        s.score += got;
        s.say = `${got >= 100 ? 'DING! ' : ''}+${got} · ${s.tries} left`;
        if (got >= 100) bell();
        else if (got > 70) blip();
        else womp();
      }
      if (s.phase < 2.3) return;
      s.phase = s.high = s.power = 0;
      s.way = 1;
      if (!s.tries) s.over = true;
    },
    draw(s, dt) {
      t += dt;
      const phase = s?.phase ?? 0;
      const blow = phase > 0 ? (phase < 0.3 ? (phase / 0.3) ** 2 : Math.max(0, 1 - (phase - 0.5) * 1.5)) : 0;
      // At rest it stands on the right, clear of the tower; it comes across as it is swung.
      const over = phase > 0 ? Math.min(1, blow * 3) : 0;
      swing.position.x = 0.66 - over * 0.64;
      swing.rotation.set(0.5 - blow * 2.02, 0, -0.22 * (1 - over));
      pad.position.y = 0.35 - (phase > 0.3 && phase < 0.45 ? 0.05 : 0);
      const high = s ? s.high : Math.max(0, Math.sin(t * 1.3)) ** 2 * 0.8;
      puck.position.y = 0.42 + high * (TOP - 0.62);
      const full = Math.max(0.002, s ? s.power : powerAt(t * 0.8));
      power.scale.y = full;
      power.position.y = LOW + (full * TALL) / 2;
      if (s && high > 0.985 && !rung) burst.go(30);
      if (high > 0.985) rung = 1;
      rung = Math.max(0, rung - dt);
      burst.move(dt);
      chime.rotation.z = Math.sin(t * 40) * rung * 0.12;
    },
  }));
}

// ---- Dragon's Hoard, the coin pusher ------------------------------------------------------------------

const COINS = 130;
const CR = 0.052;
const TRAY = { w: 0.62, back: -0.55, edge: 0.42 };
const SHELF = 0.12;
interface Hoard extends Round {
  /** x, z, level (0 on the bed, 1 on the pusher), kind (0 coin, 1 gem), height still to fall */
  coins: number[][];
  time: number; stock: number; x: number; wait: number; still: number;
}
const shove = (time: number): number => -0.28 + Math.sin(time * 1.5) * 0.14;
/** Moves the coins on: the pusher shoves, they shove one another, and over the edge they fall. */
export function pushCoins(s: Hoard, dt: number): { won: number[][]; lost: number } {
  const was = shove(s.time);
  s.time += dt;
  const face = shove(s.time);
  for (const c of s.coins) {
    c[4] = Math.max(0, c[4]! - dt * 2.4);
    if (c[2] === 1) {
      // It rides on the pusher and is scraped off by the wall behind it as that draws back.
      c[1]! += face - was;
      if (c[1]! < TRAY.back + CR) c[1] = TRAY.back + CR;
      if (c[1]! > face) {
        c[2] = 0;
        c[4] = SHELF;
        c[1] = Math.max(c[1]!, face + CR * 0.9);
      }
    } else if (c[1]! < face + CR) c[1] = face + CR;
  }
  for (let pass = 0; pass < 3; pass++) for (let i = 0; i < s.coins.length; i++) for (let k = i + 1; k < s.coins.length; k++) {
    const a = s.coins[i]!;
    const b = s.coins[k]!;
    if (a[2] !== b[2]) continue;
    const dx = b[0]! - a[0]!;
    const dz = b[1]! - a[1]!;
    const far = dx * dx + dz * dz;
    // A little of one coin may lie on the next.
    const want = CR * 1.86 + (a[3] || b[3] ? 0.012 : 0);
    if (far >= want * want) continue;
    const d = Math.sqrt(far) || 0.001;
    const push = (want - d) / 2;
    a[0]! -= (dx / d) * push;
    a[1]! -= (dz / d) * push;
    b[0]! += (dx / d) * push;
    b[1]! += (dz / d) * push;
  }
  const won: number[][] = [];
  let lost = 0;
  s.coins = s.coins.filter((c) => {
    if (c[2] === 1) c[0] = clamp(c[0]!, -TRAY.w + CR, TRAY.w - CR);
    if (c[1]! > TRAY.edge) {
      won.push(c);
      return false;
    }
    // Near the front the sides are open, and take their share.
    if (Math.abs(c[0]!) > TRAY.w - CR) {
      if (c[1]! > TRAY.edge - 0.16 && Math.abs(c[0]!) > TRAY.w) {
        lost += 1;
        return false;
      }
      if (c[1]! <= TRAY.edge - 0.16) c[0] = Math.sign(c[0]!) * (TRAY.w - CR);
    }
    return true;
  });
  return { won, lost };
}
function laidOut(): number[][] {
  const coins: number[][] = [];
  for (let z = 0; z < 7; z++) for (let x = 0; x < 11; x++) if (Math.random() < 0.88) coins.push([(x - 5) * CR * 2.1 + (z % 2 ? CR : 0) + (Math.random() - 0.5) * 0.01, TRAY.edge - 0.04 - z * CR * 1.85, 0, Math.random() < 0.07 ? 1 : 0, 0]);
  return coins;
}
export function pusher(kit: Kit, group: THREE.Group, offer: Offer): void {
  const Y = 0.95;
  // Stone and iron, as in a hall of the far north.
  const red = paint('#4a5360', 0.75, 0.1);
  kit.box(1.7, 0.86, 1.6, red, 0, 0.43, 0);
  kit.box(1.76, 0.06, 1.66, GOLD, 0, 0.87, 0);
  kit.box(1.36, 0.05, 1.05, CHROME, 0, Y - 0.03, -0.08);
  for (const s of [-1, 1]) {
    kit.box(0.14, 1.3, 1.5, red, s * 0.78, 1.5, -0.05);
    kit.box(0.03, 0.12, 0.8, GOLD, s * (TRAY.w + 0.015), Y + 0.05, -0.14);
  }
  // The mountains behind it, under the northern lights, and a wall of runes.
  const north = painted(512, 392, (g) => {
    const sky = g.createLinearGradient(0, 0, 0, 392);
    sky.addColorStop(0, '#071226');
    sky.addColorStop(1, '#2a4a6a');
    g.fillStyle = sky;
    g.fillRect(0, 0, 512, 392);
    for (let i = 0; i < 90; i++) {
      g.fillStyle = 'rgba(255, 255, 255, 0.7)';
      g.fillRect((i * 173) % 512, (i * 97) % 200, 2, 2);
    }
    for (const [y, colour] of [[70, 'rgba(90, 255, 170, 0.22)'], [104, 'rgba(120, 200, 255, 0.18)']] as const) for (let x = 0; x < 512; x += 4) {
      g.fillStyle = colour;
      g.fillRect(x, y + Math.sin(x * 0.02) * 26, 4, 74);
    }
    for (const [x, tall, wide] of [[90, 210, 170], [270, 270, 210], [440, 200, 160]] as const) {
      for (const [k, colour] of [[1, '#33465c'], [0.36, '#eef6ff']] as const) {
        g.fillStyle = colour;
        g.beginPath();
        for (const [dx, dy] of [[0, 0], [wide * k, tall * k], [wide * k * 0.4, tall * k * 0.86], [0, tall * k], [-wide * k * 0.45, tall * k * 0.84], [-wide * k, tall * k]] as const) g.lineTo(x + dx, 392 - tall + dy);
        g.fill();
      }
    }
    g.strokeStyle = '#8fe8ff';
    g.lineWidth = 4;
    for (let i = 0; i < 20; i++) {
      const x = 22 + i * 25;
      g.beginPath();
      g.moveTo(x, 352);
      g.lineTo(x, 382);
      g.moveTo(x, 354 + (i % 3) * 8);
      g.lineTo(x + 10, 360 + ((i * 5) % 4) * 6);
      if (i % 2) g.lineTo(x, 374);
      g.stroke();
    }
  });
  kit.box(1.7, 1.3, 0.1, paint('#2a323c', 0.8), 0, 1.5, -0.75);
  kit.plane(1.42, 1.09, new THREE.MeshStandardMaterial({ map: north, emissive: '#ffffff', emissiveMap: north, emissiveIntensity: 0.5 }), 0, 1.56, -0.695);
  const pane = kit.plane(1.42, 1.1, new THREE.MeshStandardMaterial({ color: '#bfe4ff', transparent: true, opacity: 0.07, roughness: 0.05 }), 0, 1.62, 0.7);
  pane.castShadow = false;
  kit.box(1.7, 0.5, 1.5, red, 0, 2.38, -0.05);
  marquee(kit, "DRAGON'S HOARD", '#ffd23f', 1.62, 0.42, 0, 2.4, 0.76);
  bulbs(kit, [-0.8, 2.1, 0.74], [0.8, 2.1, 0.74], 17);
  // The dragon on its shelf: coils, a crest and two eyes.
  const scales = paint('#3d4652', 0.45, 0.35);
  for (let i = 0; i < 15; i++) {
    const a = i * 0.55;
    kit.ball(0.12 - i * 0.004, scales, Math.sin(a) * 0.42, 1.55 + i * 0.012, -0.6 + Math.cos(a) * 0.05);
    kit.mesh(new THREE.ConeGeometry(0.03, 0.09, 6), GOLD, Math.sin(a) * 0.42, 1.68 + i * 0.012, -0.6 + Math.cos(a) * 0.05);
  }
  kit.ball(0.15, scales, 0, 1.9, -0.5).scale.set(1, 0.8, 1.3);
  kit.ball(0.09, scales, 0, 1.86, -0.32).scale.set(1.1, 0.7, 1.2);
  for (const s of [-1, 1]) {
    kit.ball(0.026, glow('#ffb52e', 2.4), s * 0.075, 1.96, -0.38);
    kit.mesh(new THREE.ConeGeometry(0.03, 0.2, 8), GOLD, s * 0.09, 2.04, -0.55).rotation.x = -0.7;
  }
  const push = live(kit.box(TRAY.w * 2 - 0.02, SHELF, 0.6, paint('#d29a3a', 0.35, 0.8), 0, Y + SHELF / 2, 0));
  const chute = live(kit.box(0.14, 0.1, 0.1, CHROME, 0, 1.78, -0.42));
  // The tray the winnings fall into.
  kit.box(1.3, 0.03, 0.2, DARK, 0, 0.9, 0.68);
  const map = painted(128, 128, (g) => {
    g.fillStyle = '#e2a92e';
    g.fillRect(0, 0, 128, 128);
    g.strokeStyle = '#8a5a10';
    g.lineWidth = 7;
    g.beginPath(); g.arc(64, 64, 50, 0, TAU); g.stroke();
    g.fillStyle = '#8a5a10';
    // A dragon's head in profile.
    g.beginPath();
    for (const [x, y] of [[34, 84], [44, 52], [30, 30], [62, 42], [92, 58], [98, 70], [72, 72], [84, 82], [62, 82], [54, 96]] as const) g.lineTo(x, y);
    g.fill();
  });
  const metal = [new THREE.MeshStandardMaterial({ color: '#c98f24', metalness: 0.85, roughness: 0.35 }), new THREE.MeshStandardMaterial({ map, metalness: 0.6, roughness: 0.35 }), new THREE.MeshStandardMaterial({ map, metalness: 0.6, roughness: 0.35 })];
  const pile = live(new THREE.InstancedMesh(new THREE.CylinderGeometry(CR, CR, 0.014, 22), metal, COINS));
  const gems = live(new THREE.InstancedMesh(new THREE.OctahedronGeometry(0.05), new THREE.MeshStandardMaterial({ color: '#c08aff', emissive: '#5a18c0', roughness: 0.1, metalness: 0.2 }), 24));
  pile.frustumCulled = gems.frustumCulled = false;
  group.add(pile, gems);
  const falling: { x: number; y: number; z: number; v: number; gem: boolean }[] = [];
  const matrix = new THREE.Matrix4();
  const turn = new THREE.Quaternion();
  const own = { coins: laidOut(), time: 0 } as Hoard;
  let before: number[][] = [];
  offer(arcadeStand<Hoard>('pusher', "Dragon's Hoard", {
    how: 'You have 25 coins. Move the mouse to aim the chute, click to drop one behind the pile. Every coin pushed over the front is a point, a soul gem is five. The sides take their share.',
    fresh: () => ({ score: 0, left: -1, over: false, say: '25 coins', coins: laidOut(), time: 0, stock: 25, x: 0, wait: 0, still: 0 }),
    place: { x: 0, z: 1.5, yaw: 0 },
    view: (host: Host) => frame(corners(-0.66, 0.66, 0.9, 1.6, -0.6, 0.6), new THREE.Vector3(0, 0.95, 1), host.aspect(), host.below()),
    tick(s, dt, hand) {
      const ray = hand.ray();
      const k = (-0.3 - ray.origin.z) / (ray.direction.z || -1);
      s.x = hand.x ? clamp(s.x + hand.x * dt * 0.9, -0.55, 0.55) : clamp(ray.origin.x + ray.direction.x * k, -0.55, 0.55);
      s.wait -= dt;
      if ((hand.press || hand.tapped('Space')) && s.stock > 0 && s.wait <= 0 && s.coins.length < COINS) {
        s.stock -= 1;
        s.wait = 0.28;
        s.still = 0;
        s.coins.push([s.x + (Math.random() - 0.5) * 0.02, -0.45, 1, 0, 0.6]);
        s.say = `${s.stock} coin${s.stock === 1 ? '' : 's'} left`;
        clink();
      }
      const { won } = pushCoins(s, dt);
      if (won.length) {
        const worth = won.reduce((sum, c) => sum + (c[3] ? 5 : 1), 0);
        s.score += worth;
        s.still = 0;
        s.say = `+${worth} · ${s.stock} left`;
        chips(Math.min(4, won.length));
        if (won.some((c) => c[3])) rise(5);
      }
      s.still += dt;
      // The last coins get two more shoves.
      if (!s.stock && s.still > 5) s.over = true;
    },
    draw(s, dt, away) {
      const now = s ?? own;
      if (!s && away < 16) {
        pushCoins(own, dt);
        if (Math.random() < dt * 0.5 && own.coins.length < 90) own.coins.push([(Math.random() - 0.5), -0.45, 1, Math.random() < 0.06 ? 1 : 0, 0.6]);
      }
      push.position.z = shove(now.time) - 0.3;
      chute.position.x = s ? s.x : Math.sin(own.time) * 0.4;
      // Whatever has gone from the front since the last picture is seen to fall.
      if (before !== now.coins) {
        if (now.coins.length < before.length) for (const c of before) if (c[1]! > TRAY.edge - 0.012 && !now.coins.includes(c) && falling.length < 20) falling.push({ x: c[0]!, y: Y, z: TRAY.edge, v: 0, gem: !!c[3] });
        before = now.coins;
      }
      let n = 0;
      let r = 0;
      const put = (x: number, y: number, z: number, gem: boolean, tip: number): void => {
        turn.setFromAxisAngle(new THREE.Vector3(1, 0, 0), tip);
        matrix.compose(new THREE.Vector3(x, y + (gem ? 0.035 : 0), z), turn, new THREE.Vector3(1, 1, 1));
        if (gem) r < 24 && gems.setMatrixAt(r++, matrix);
        else if (n < COINS) pile.setMatrixAt(n++, matrix);
      };
      now.coins.forEach((c, i) => put(c[0]!, Y + 0.008 + (i % 3) * 0.004 + (c[2] ? SHELF : 0) + c[4]!, c[1]!, !!c[3], c[4]! > 0.05 ? c[4]! * 6 : 0));
      for (const f of falling) {
        f.v += dt * 6;
        f.y -= f.v * dt;
        f.z += dt * 0.45;
        put(f.x, f.y, f.z, f.gem, f.v * 4);
      }
      for (let i = falling.length - 1; i >= 0; i--) if (falling[i]!.y < 0.86) falling.splice(i, 1);
      pile.count = n;
      gems.count = r;
      pile.instanceMatrix.needsUpdate = gems.instanceMatrix.needsUpdate = true;
    },
  }));
}

