// The arcade's racing machines: Redline Harbor (cars), Canyon Howl (motorbikes) and Crust Cup (karts on
// a kitchen table). One race (raceSim.ts), three worlds drawn for it.
import * as THREE from 'three';
import { audioContext } from '../../../audio/context.js';
import { gainFor } from '../../../audio/volumes.js';
import { blip, count as beep, explosion, rail, whirl } from '../../sound.js';
import { CHROME, DARK, GOLD, glow, make3d, paint, type Kit } from '../kit.js';
import { painted } from '../paint.js';
import { isNumbers, live, straightOn, type Offer } from '../play.js';
import { arcadeStand } from './cabin.js';
import { BOX_AT, COUNTDOWN_S, ITEMS, LAPS, PADS, RACERS, ROWS, RULES, drive, ordinal, placeOn, startRace, type Course, type Kind, type Race } from './raceSim.js';
import { TAU, attract, bulbs, caption, clamp, flatten, glassOn, marquee } from './shell.js';

const COLOURS = ['#ff2f4d', '#2f9bff', '#ffd23f', '#5cf08a', '#c86bff', '#ff8a1e', '#f4f4f8', '#ff6bd6'];


interface World3 { scene: THREE.Scene; camera: THREE.PerspectiveCamera; update(s: Race, dt: number, t: number): void }

/** A strip along the course: `across` gives, for a point of it, its cross-section as [d, height] pairs. */
function strip(c: Course, across: (i: number) => readonly (readonly [number, number])[], long: number): THREE.BufferGeometry {
  const at: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  const n = c.at.length;
  let wide = 0;
  for (let i = 0; i <= n; i++) {
    const [x, y, z] = c.at[i % n]!;
    const [rx, rz] = c.right[i % n]!;
    const cut = across(i % n);
    wide = cut.length;
    cut.forEach(([d, h], k) => {
      at.push(x + rx * d, y + h, z + rz * d);
      uv.push(k / (wide - 1), (i * c.step) / long);
      if (i && k) {
        const a = i * wide + k;
        index.push(a - wide - 1, a - wide, a - 1, a - wide, a, a - 1);
      }
    });
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

const plain = (color: string, roughness = 0.7, metalness = 0): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial({ color, roughness, metalness });
const shine = (color: string, power: number): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: power });

/** Numbers that are the same every time, so that all see the same world. */
function dice(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a * 1664525 + 1013904223) >>> 0;
    return a / 4294967296;
  };
}

function car(on: Kit, colour: string): void {
  const body = plain(colour, 0.25, 0.4);
  const glass = plain('#101828', 0.1, 0.6);
  const hull = new THREE.Shape([[-2.05, 0.32], [2.0, 0.28], [2.05, 0.6], [1.0, 0.82], [0.35, 0.88], [-0.45, 1.3], [-1.35, 1.28], [-2.0, 0.95]].map(([x, y]) => new THREE.Vector2(x, y)));
  const g = new THREE.ExtrudeGeometry(hull, { depth: 1.5, bevelEnabled: true, bevelSize: 0.08, bevelThickness: 0.12, bevelSegments: 2 });
  g.translate(0, 0, -0.75);
  g.rotateY(Math.PI / 2);
  on.mesh(g, body, 0, 0, 0);
  const wind = on.box(1.34, 0.5, 0.06, glass, 0, 1.12, -0.12);
  wind.rotation.x = -1.02;
  on.box(1.3, 0.3, 0.08, glass, 0, 1.12, 1.84).rotation.x = 0.2;
  for (const s of [-1, 1]) {
    on.box(0.02, 0.26, 1.1, glass, s * 0.88, 1.06, 0.85);
    on.box(0.42, 0.1, 0.04, shine('#ff2030', 2.2), s * 0.55, 0.78, 2.12);
    on.box(0.36, 0.1, 0.06, shine('#fff3c8', 2.4), s * 0.58, 0.58, -2.12);
    for (const z of [-1.3, 1.3]) on.cylinder(0.36, 0.36, 0.28, plain('#111114', 0.9), s * 0.86, 0.36, z, 18).rotation.z = Math.PI / 2;
    on.box(0.06, 0.3, 0.1, DARK, s * 0.6, 1.3, 1.95);
  }
  on.box(1.7, 0.05, 0.4, body, 0, 1.46, 1.98);
}
function bike(on: Kit, colour: string): void {
  const body = plain(colour, 0.25, 0.4);
  const black = plain('#15151b', 0.7);
  for (const z of [-0.78, 0.78]) {
    const wheel = on.mesh(new THREE.TorusGeometry(0.33, 0.11, 10, 24), black, 0, 0.42, z);
    wheel.rotation.y = Math.PI / 2;
  }
  on.box(0.3, 0.4, 0.9, body, 0, 0.75, -0.1);
  on.box(0.26, 0.16, 0.7, black, 0, 0.98, 0.5);
  on.box(0.34, 0.5, 0.35, body, 0, 0.95, -0.7).rotation.x = 0.5;
  on.box(0.22, 0.08, 0.03, shine('#ff2030', 2.4), 0, 0.98, 0.88);
  on.box(0.7, 0.05, 0.05, black, 0, 1.18, -0.55);
  // The rider, lying forward.
  const back = on.mesh(new THREE.CapsuleGeometry(0.2, 0.42, 6, 14), body, 0, 1.36, 0.02);
  back.rotation.x = -0.85;
  on.ball(0.19, plain('#f6f6fa', 0.2, 0.2), 0, 1.66, -0.38);
  on.box(0.26, 0.1, 0.06, plain('#10141f', 0.1, 0.6), 0, 1.66, -0.55);
  for (const s of [-1, 1]) {
    const arm = on.mesh(new THREE.CapsuleGeometry(0.06, 0.5, 4, 8), body, s * 0.26, 1.34, -0.34);
    arm.rotation.x = -0.9;
    const leg = on.mesh(new THREE.CapsuleGeometry(0.09, 0.5, 4, 8), black, s * 0.22, 0.86, 0.28);
    leg.rotation.x = 0.9;
  }
}
/** Eight who drive the karts: a robot, a goblin, a raccoon, an ogre, a dragon, a knight, a ghost and an onion. */
function kart(on: Kit, colour: string, who: number): void {
  const body = plain(colour, 0.3, 0.3);
  const black = plain('#15151b', 0.8);
  on.box(1.2, 0.22, 1.9, body, 0, 0.36, 0);
  on.box(0.8, 0.26, 0.6, body, 0, 0.44, -0.95);
  on.box(1.5, 0.12, 0.2, CHROME, 0, 0.32, 1.02);
  on.box(0.8, 0.6, 0.16, black, 0, 0.75, 0.66).rotation.x = 0.15;
  for (const s of [-1, 1]) {
    for (const z of [-0.72, 0.72]) on.cylinder(0.29, 0.29, 0.3, black, s * 0.78, 0.29, z, 16).rotation.z = Math.PI / 2;
    on.cylinder(0.08, 0.1, 0.4, CHROME, s * 0.3, 0.62, 1, 10).rotation.x = 1.2;
  }
  const skin = plain(['#9fb2c6', '#7cc142', '#8f8f9c', '#5f8f36', '#c2413a', '#b9bdca', '#eef4ff', '#d9a7e6'][who]!, who === 0 || who === 5 ? 0.3 : 0.7, who === 0 || who === 5 ? 0.7 : 0);
  on.mesh(new THREE.CapsuleGeometry(0.26, 0.24, 6, 14), skin, 0, 0.86, 0.22);
  on.ball(0.3, skin, 0, 1.38, 0.14).scale.set(1, who === 7 ? 1.15 : 0.95, 1);
  for (const s of [-1, 1]) {
    on.ball(0.07, plain('#ffffff', 0.3), s * 0.11, 1.42, -0.12);
    on.ball(0.035, DARK, s * 0.11, 1.42, -0.18);
    if (who === 1 || who === 3) on.mesh(new THREE.ConeGeometry(0.08, 0.34, 8), skin, s * 0.38, 1.42, 0.14).rotation.z = -s * 1.2;
    if (who === 2) on.mesh(new THREE.ConeGeometry(0.1, 0.2, 8), plain('#4a4a56'), s * 0.18, 1.68, 0.14);
    if (who === 4) on.mesh(new THREE.ConeGeometry(0.06, 0.3, 8), GOLD, s * 0.14, 1.72, 0.2).rotation.x = 0.5;
  }
  if (who === 0) on.cylinder(0.02, 0.02, 0.26, CHROME, 0, 1.78, 0.14, 8);
  if (who === 0) on.ball(0.06, shine('#ff8a1e', 1.5), 0, 1.92, 0.14);
  if (who === 5) on.mesh(new THREE.ConeGeometry(0.07, 0.4, 8), shine('#e8364f', 0.3), 0, 1.78, 0.2).rotation.x = 0.6;
  if (who === 7) on.mesh(new THREE.ConeGeometry(0.07, 0.3, 8), plain('#5fae4a'), 0, 1.8, 0.14);
}

function build(kind: Kind): World3 {
  const { course: c } = RULES[kind];
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(66, 16 / 9, 0.3, 900);
  const roll = dice(kind.length * 7919 + kind.charCodeAt(0));
  const look = {
    cars: { sky: ['#0a0a2a', '#3a1f6a', '#ff6a8a'], fog: '#3a2458', near: 90, ground: '#0e2338', verge: '#3c3f4c', hemi: ['#9a8bff', '#2a2040', 1.5], sun: ['#ffb0c8', 1.4] },
    bikes: { sky: ['#3a5fae', '#ff9a5a', '#ffd9a0'], fog: '#f0a878', near: 130, ground: '#c8703a', verge: '#d98a4c', hemi: ['#ffe0c0', '#a0502a', 1.7], sun: ['#ffd9a0', 2.6] },
    karts: { sky: ['#ffd98a', '#ffc2a0', '#fff0d0'], fog: '#ffdcae', near: 120, ground: '#ffffff', verge: '#f0c070', hemi: ['#ffffff', '#c89a70', 2], sun: ['#fff6e0', 2.2] },
  }[kind];
  scene.fog = new THREE.Fog(look.fog, look.near, 420);
  scene.add(new THREE.HemisphereLight(look.hemi[0] as string, look.hemi[1] as string, look.hemi[2] as number));
  const sun = new THREE.DirectionalLight(look.sun[0] as string, look.sun[1] as number);
  sun.position.set(-60, 90, 40);
  scene.add(sun);
  const on = make3d(scene);
  on.mesh(new THREE.SphereGeometry(700, 32, 20), new THREE.MeshBasicMaterial({ side: THREE.BackSide, fog: false, map: painted(16, 512, (g) => {
    const fade = g.createLinearGradient(0, 0, 0, 262);
    look.sky.forEach((colour, i) => fade.addColorStop(i / 2, colour));
    g.fillStyle = fade;
    g.fillRect(0, 0, 16, 512);
  }) }), 90, 0, 20);
  if (kind === 'cars') {
    // The moon, and stars.
    const moon = on.mesh(new THREE.CircleGeometry(38, 40), new THREE.MeshBasicMaterial({ color: '#fff0d8', fog: false }), 40, 190, -620);
    moon.lookAt(90, 0, 20);
  } else if (kind === 'bikes') {
    const low = on.mesh(new THREE.CircleGeometry(60, 40), new THREE.MeshBasicMaterial({ color: '#fff3c0', fog: false }), -60, 80, -630);
    low.lookAt(90, 0, 20);
  }

  // ---- the ground, the road and its edges
  const cloth = painted(256, 256, (g) => {
    if (kind === 'karts') {
      g.fillStyle = '#fff6ea';
      g.fillRect(0, 0, 256, 256);
      g.fillStyle = 'rgba(214, 48, 58, 0.62)';
      g.fillRect(0, 0, 128, 256);
      g.fillRect(0, 0, 256, 128);
      return;
    }
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 700; i++) {
      g.fillStyle = `rgba(0, 0, 0, ${roll() * 0.13})`;
      g.fillRect(roll() * 256, roll() * 256, 3 + roll() * (kind === 'cars' ? 40 : 9), 2);
    }
  });
  cloth.wrapS = cloth.wrapT = THREE.RepeatWrapping;
  cloth.repeat.set(90, 90);
  const ground = on.mesh(new THREE.PlaneGeometry(1500, 1500), new THREE.MeshStandardMaterial({ map: cloth, color: look.ground, roughness: kind === 'cars' ? 0.25 : 0.95, metalness: kind === 'cars' ? 0.4 : 0 }), 90, -0.6, 20);
  ground.rotation.x = -Math.PI / 2;
  const h = c.half;
  const tar = painted(512, 512, (g) => {
    const [base, line] = { cars: ['#2c2e3a', '#f4f4ff'], bikes: ['#5c4a48', '#ffe9b0'], karts: ['#c98a4a', '#fff3d8'] }[kind];
    g.fillStyle = base!;
    g.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 2600; i++) {
      g.fillStyle = `rgba(${i % 2 ? '255, 255, 255' : '0, 0, 0'}, ${roll() * 0.09})`;
      g.fillRect(roll() * 512, roll() * 512, 3, kind === 'karts' ? 40 : 5);
    }
    g.fillStyle = line!;
    g.fillRect(14, 0, 9, 512);
    g.fillRect(489, 0, 9, 512);
    for (const x of kind === 'cars' ? [170, 342] : [256]) g.fillRect(x - 4, 0, 8, 210);
  });
  tar.wrapS = tar.wrapT = THREE.RepeatWrapping;
  tar.anisotropy = 8;
  on.mesh(strip(c, () => [[-h, 0.05], [h, 0.05]], 16), new THREE.MeshStandardMaterial({ map: tar, roughness: kind === 'cars' ? 0.35 : 0.85, metalness: kind === 'cars' ? 0.25 : 0, side: THREE.DoubleSide }), 0, 0, 0);
  const curb = painted(16, 128, (g) => {
    const [a, b] = { cars: ['#ff3d6e', '#ffffff'], bikes: ['#ffffff', '#c0392b'], karts: ['#ffd23f', '#e8364f'] }[kind];
    g.fillStyle = a!;
    g.fillRect(0, 0, 16, 64);
    g.fillStyle = b!;
    g.fillRect(0, 64, 16, 64);
  });
  curb.wrapT = THREE.RepeatWrapping;
  const edge = new THREE.MeshStandardMaterial({ map: curb, roughness: 0.6, side: THREE.DoubleSide, ...(kind === 'cars' ? { emissive: '#ffffff', emissiveMap: curb, emissiveIntensity: 0.35 } : {}) });
  const verge = new THREE.MeshStandardMaterial({ color: look.verge, roughness: 0.95, side: THREE.DoubleSide });
  const rail3d = kind === 'karts' ? plain('#e8b45e', 0.8) : kind === 'cars' ? shine('#39d5ff', 0.55) : plain('#b9bfca', 0.4, 0.7);
  rail3d.side = THREE.DoubleSide;
  for (const s of [-1, 1]) {
    on.mesh(strip(c, () => [[s * h, 0.08], [s * (h + 0.7), 0.1]], 4), edge, 0, 0, 0);
    on.mesh(strip(c, (i) => [[s * (h + 0.7), 0.04], [s * (h + 3.4), 0.02], [s * (h + 5 + c.at[i]![1] * 1.4), -c.at[i]![1] - 0.7]], 20), verge, 0, 0, 0);
    // The rail you scrape along.
    on.mesh(strip(c, () => [[s * (h + 3.4), 0.35], [s * (h + 3.4), 0.95]], 8), rail3d, 0, 0, 0);
  }

  // ---- what stands about: placed by the dice, never on the road
  const free = (x: number, z: number, room: number): boolean => c.at.every(([px, , pz], i) => i % 3 !== 0 || Math.hypot(px - x, pz - z) > h + 5 + room);
  const spots = (count: number, near: number, far: number, room: number): { x: number; y: number; z: number; turn: number }[] => {
    const out: { x: number; y: number; z: number; turn: number }[] = [];
    for (let tries = 0; tries < count * 12 && out.length < count; tries++) {
      const s = roll() * c.length;
      const d = (roll() < 0.5 ? -1 : 1) * (h + near + roll() * (far - near));
      const p = placeOn(c, s, d);
      if (free(p.x, p.z, room)) out.push({ x: p.x, y: -0.6, z: p.z, turn: roll() * TAU });
    }
    return out;
  };
  const many = (geometry: THREE.BufferGeometry, material: THREE.Material, places: readonly { x: number; y: number; z: number; turn: number }[], size: (i: number) => [number, number, number], colour?: (i: number) => string): void => {
    const m = new THREE.InstancedMesh(geometry, material, places.length);
    const dummy = new THREE.Object3D();
    places.forEach((p, i) => {
      const [w, tall, d] = size(i);
      dummy.position.set(p.x, p.y, p.z);
      dummy.rotation.y = p.turn;
      dummy.scale.set(w, tall, d);
      dummy.updateMatrix();
      m.setMatrixAt(i, dummy.matrix);
      if (colour) m.setColorAt(i, new THREE.Color(colour(i)));
    });
    m.frustumCulled = false;
    scene.add(m);
  };
  const cube = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
  if (kind === 'cars') {
    const windows = painted(128, 256, (g) => {
      g.fillStyle = '#0c0e1e';
      g.fillRect(0, 0, 128, 256);
      for (let y = 6; y < 250; y += 12) for (let x = 6; x < 122; x += 12) if (roll() < 0.55) {
        g.fillStyle = ['#ffd98a', '#8fe0ff', '#ff9ec6', '#fff3d0'][Math.floor(roll() * 4)]!;
        g.fillRect(x, y, 7, 7);
      }
    });
    many(cube, new THREE.MeshStandardMaterial({ map: windows, emissive: '#ffffff', emissiveMap: windows, emissiveIntensity: 0.8, roughness: 0.6 }), spots(130, 14, 130, 14), (i) => [14 + (i % 4) * 4, 24 + ((i * 37) % 70), 14 + (i % 3) * 5]);
    const boxes = spots(120, 6, 16, 3);
    many(cube, plain('#ffffff', 0.6, 0.2), boxes, () => [3, 3, 8], (i) => ['#c0392b', '#2f6fb0', '#d9902f', '#2f8a5a', '#7a4ba8'][i % 5]!);
    many(cube, plain('#ffffff', 0.6, 0.2), boxes.filter((_, i) => i % 3 === 0).map((p) => ({ ...p, y: 2.4, turn: p.turn + 0.06 })), () => [3, 3, 8], (i) => ['#d9902f', '#7a4ba8', '#2f8a5a', '#c0392b'][i % 4]!);
    for (const p of spots(7, 16, 40, 12)) {
      const crane = make3d(new THREE.Group());
      const steel = plain('#e8762c', 0.5, 0.4);
      for (const x of [-6, 6]) for (const z of [-4, 4]) crane.box(0.9, 34, 0.9, steel, x, 17, z);
      crane.box(14, 1.4, 9, steel, 0, 34, 0);
      crane.box(3, 2, 54, steel, 0, 37, -12);
      crane.ball(0.8, shine('#ff2030', 4), 0, 39, -38);
      crane.to.position.set(p.x, -0.6, p.z);
      crane.to.rotation.y = p.turn;
      scene.add(crane.to);
    }
  } else if (kind === 'bikes') {
    const rock = new THREE.DodecahedronGeometry(1, 1);
    const at = rock.getAttribute('position');
    for (let i = 0; i < at.count; i++) {
      // Layered, as wind and water leave it.
      const y = at.getY(i);
      const bulge = 0.82 + 0.16 * Math.sin(y * 9);
      at.setXYZ(i, at.getX(i) * bulge, y * 0.5 + 0.5, at.getZ(i) * bulge);
    }
    rock.computeVertexNormals();
    many(rock, new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.95, flatShading: true }), spots(120, 16, 170, 16), (i) => [10 + (i % 5) * 5, 16 + ((i * 29) % 60), 10 + (i % 4) * 5], (i) => ['#b5502a', '#c9643a', '#a0442a', '#d97a48'][i % 4]!);
    many(rock, new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.95, flatShading: true }), spots(150, 6, 24, 2), (i) => [1 + (i % 3), 1 + (i % 4) * 0.5, 1 + (i % 2)], (i) => ['#b5502a', '#d98a58'][i % 2]!);
    const green = plain('#4f7a3a', 0.9);
    const cacti = spots(90, 5, 40, 2);
    many(new THREE.CapsuleGeometry(0.4, 3, 6, 10).translate(0, 1.8, 0), green, cacti, (i) => [1, 1 + (i % 3) * 0.3, 1]);
    many(new THREE.CapsuleGeometry(0.25, 1, 6, 10).rotateZ(0.5).translate(0.8, 2.4, 0), green, cacti, () => [1, 1, 1]);
  } else {
    const giants = (geometry: THREE.BufferGeometry, material: THREE.Material, count: number, size: number, colour?: (i: number) => string): void => many(geometry, material, spots(count, 7, 60, 6), (i) => [size * (0.8 + (i % 3) * 0.2), size * (0.8 + (i % 3) * 0.2), size * (0.8 + (i % 3) * 0.2)], colour);
    const lathe = (points: readonly (readonly [number, number])[]): THREE.BufferGeometry => new THREE.LatheGeometry(points.map(([x, y]) => new THREE.Vector2(x, y)), 22);
    giants(lathe([[0, 0], [2.4, 0], [2.5, 7], [1, 10], [0.9, 12.5], [0, 12.6]]), plain('#ffffff', 0.25), 16, 1, (i) => ['#c2260f', '#e8b52e', '#3f8a3a'][i % 3]!);
    giants(lathe([[0, 0], [2, 0], [2.7, 7.6], [2.9, 7.7], [2.6, 7.2], [0, 7]]), plain('#ffffff', 0.5), 16, 1, (i) => ['#39a5e8', '#ff6b8a', '#ffffff'][i % 3]!);
    giants(new THREE.SphereGeometry(2, 18, 12).translate(0, 1.6, 0), plain('#7a3a20', 0.8), 22, 1);
    giants(new THREE.BoxGeometry(13, 1.4, 13).translate(0, 0.7, 0), plain('#e2c79a', 0.9), 12, 1);
    giants(new THREE.CylinderGeometry(3.4, 3.4, 0.6, 26).rotateX(1.35).translate(0, 3, 0), plain('#ffffff', 0.7), 16, 1, (i) => ['#ffcf5a', '#d6402c'][i % 2]!);
    giants(new THREE.BoxGeometry(1, 13, 0.3).translate(0, 6.5, 0), CHROME, 14, 1);
    // The far walls of the kitchen: tiles and a window or two.
    const tiles = painted(256, 256, (g) => {
      g.fillStyle = '#ffe9c8';
      g.fillRect(0, 0, 256, 256);
      g.strokeStyle = '#f2c78e';
      g.lineWidth = 6;
      g.strokeRect(0, 0, 256, 256);
    });
    tiles.wrapS = tiles.wrapT = THREE.RepeatWrapping;
    tiles.repeat.set(60, 6);
    on.mesh(new THREE.CylinderGeometry(330, 330, 150, 48, 1, true), new THREE.MeshStandardMaterial({ map: tiles, side: THREE.BackSide, roughness: 0.8 }), 40, 74, 0);
  }
  // Lamps along the road, and arrows where it bends.
  const posts = Array.from({ length: Math.floor(c.length / 34) }, (_, i) => {
    const p = placeOn(c, i * 34, (i % 2 ? 1 : -1) * (h + 4.2));
    return { ...p, turn: Math.atan2(-p.ax, -p.az) };
  });
  many(new THREE.CylinderGeometry(0.1, 0.16, 7, 8).translate(0, 3.5, 0), plain(kind === 'karts' ? '#e8b45e' : '#3a3f4c', 0.5, 0.4), posts, () => [1, 1, 1]);
  many(new THREE.SphereGeometry(0.42, 12, 8).translate(0, 7.1, 0), shine({ cars: '#ffd9a0', bikes: '#ffe9b0', karts: '#ff5f5f' }[kind], kind === 'cars' ? 3.5 : 0.8), posts, () => [1, 1, 1]);
  const chevron = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.5, map: painted(256, 96, (g) => {
    g.fillStyle = '#1a1420';
    g.fillRect(0, 0, 256, 96);
    g.fillStyle = '#ffd23f';
    for (let i = 0; i < 4; i++) {
      g.beginPath();
      for (const [x, y] of [[8, 12], [30, 12], [54, 48], [30, 84], [8, 84], [32, 48]] as const) g.lineTo(x + i * 62, y);
      g.fill();
    }
  }) });
  chevron.emissive.set('#ffffff');
  chevron.emissiveMap = chevron.map;
  chevron.emissiveIntensity = 0.5;
  for (let s = 0; s < c.length; s += 15) {
    const bend = c.bend[Math.floor(s / c.step)]!;
    if (Math.abs(bend) < 0.011) continue;
    const way = Math.sign(bend);
    const p = placeOn(c, s, -way * (h + 4));
    const board = on.plane(4.6, 1.7, chevron, p.x, p.y + 1.9, p.z);
    board.rotation.y = Math.atan2(-p.ax, -p.az);
    board.scale.x = way;
  }
  // The start: a gate and a checkered line.
  const start = placeOn(c, 0, 0);
  const gate = make3d(new THREE.Group());
  for (const s of [-1, 1]) gate.box(0.7, 8, 0.7, plain(COLOURS[s > 0 ? 0 : 1]!, 0.4), s * (h + 1.6), 4, 0);
  const banner = painted(1024, 128, (g) => {
    g.fillStyle = '#14101f';
    g.fillRect(0, 0, 1024, 128);
    for (let i = 0; i < 32; i++) for (let k = 0; k < 2; k++) {
      g.fillStyle = (i + k) % 2 ? '#ffffff' : '#14101f';
      g.fillRect(i * 32, k * 14, 32, 14);
      g.fillRect(i * 32, 100 + k * 14, 32, 14);
    }
    caption(g, { cars: 'REDLINE HARBOR', bikes: 'CANYON HOWL', karts: 'CRUST CUP' }[kind], 512, 66, 62, '#ffd23f');
  });
  gate.plane(h * 2 + 4, 2.2, new THREE.MeshStandardMaterial({ map: banner, emissive: '#ffffff', emissiveMap: banner, emissiveIntensity: 0.6 }), 0, 7.2, 0.4);
  gate.box(h * 2 + 4, 2.3, 0.6, DARK, 0, 7.2, 0);
  const squares = painted(256, 32, (g) => {
    for (let i = 0; i < 16; i++) for (let k = 0; k < 2; k++) {
      g.fillStyle = (i + k) % 2 ? '#ffffff' : '#101014';
      g.fillRect(i * 16, k * 16, 16, 16);
    }
  });
  gate.plane(h * 2, 1.8, new THREE.MeshStandardMaterial({ map: squares }), 0, 0.09, 0).rotation.x = -Math.PI / 2;
  gate.to.position.set(start.x, start.y, start.z);
  gate.to.rotation.y = Math.atan2(-start.ax, -start.az);
  scene.add(gate.to);
  // Pads that hurry you on.
  const arrows = painted(128, 256, (g) => {
    g.fillStyle = '#0a2a3a';
    g.fillRect(0, 0, 128, 256);
    g.fillStyle = '#5ff2ff';
    for (let i = 0; i < 4; i++) {
      g.beginPath();
      for (const [x, y] of [[64, 4], [118, 40], [118, 58], [64, 24], [10, 58], [10, 40]] as const) g.lineTo(x, y + i * 62);
      g.fill();
    }
  });
  const fast = new THREE.MeshStandardMaterial({ map: arrows, emissive: '#ffffff', emissiveMap: arrows, emissiveIntensity: 1 });
  for (const [part, side] of PADS) {
    const p = placeOn(c, part * c.length, side * h);
    const holder = make3d(new THREE.Group());
    const pad = holder.plane(3.2, 6, fast, 0, 0.12, 0);
    pad.rotation.x = -Math.PI / 2 + Math.atan(p.slope);
    holder.to.position.set(p.x, p.y, p.z);
    holder.to.rotation.y = Math.atan2(-p.ax, -p.az);
    scene.add(holder.to);
  }
  const boxes: THREE.Mesh[] = [];
  if (kind === 'karts') {
    // Little pizza boxes, each with something in it.
    const lid = painted(128, 128, (g) => {
      g.fillStyle = '#ffe3a8';
      g.fillRect(0, 0, 128, 128);
      g.strokeStyle = '#e8364f';
      g.lineWidth = 12;
      g.strokeRect(6, 6, 116, 116);
      caption(g, '?', 64, 70, 88, '#e8364f');
    });
    const card = new THREE.MeshStandardMaterial({ map: lid, emissive: '#ffffff', emissiveMap: lid, emissiveIntensity: 0.4 });
    for (const row of ROWS) for (const b of BOX_AT) {
      const p = placeOn(c, row * c.length, b * h);
      boxes.push(on.box(1.3, 1.3, 1.3, card, p.x, p.y + 1.2, p.z));
    }
  }

  // ---- those who race
  const shade = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, map: painted(64, 64, (g) => {
    const dim = g.createRadialGradient(32, 32, 4, 32, 32, 32);
    dim.addColorStop(0, 'rgba(0, 0, 0, 0.55)');
    dim.addColorStop(1, 'rgba(0, 0, 0, 0)');
    g.fillStyle = dim;
    g.fillRect(0, 0, 64, 64);
  }) });
  const flame = new THREE.MeshBasicMaterial({ color: '#6fe6ff', transparent: true, opacity: 0.9 });
  const racers = COLOURS.map((colour, i) => {
    const place = new THREE.Group();
    const lean = new THREE.Group();
    place.add(lean);
    const own = make3d(lean);
    if (kind === 'cars') car(own, colour);
    else if (kind === 'bikes') bike(own, colour);
    else kart(own, colour, i);
    const dark = make3d(place).plane(kind === 'bikes' ? 1.6 : 3, kind === 'bikes' ? 3 : 5.4, shade, 0, 0.1, 0);
    dark.rotation.x = -Math.PI / 2;
    const jets = [-1, 1].map((s) => {
      const jet = own.mesh(new THREE.ConeGeometry(0.14, 1.3, 10), flame, kind === 'bikes' ? 0 : s * 0.42, kind === 'bikes' ? 0.6 : 0.45, { cars: 2.8, bikes: 1.5, karts: 1.7 }[kind]);
      jet.rotation.x = Math.PI / 2;
      return jet;
    });
    const shield = own.ball(1.6, new THREE.MeshBasicMaterial({ color: '#ffe15e', transparent: true, opacity: 0.32, depthWrite: false }), 0, 0.8, 0);
    scene.add(place);
    return { place, lean, jets, shield };
  });
  const puddles = Array.from({ length: 14 }, () => on.mesh(new THREE.CylinderGeometry(1.4, 1.4, 0.06, 20), plain('#b8860b', 0.1, 0.3), 0, -9, 0));
  const balls = Array.from({ length: 4 }, () => on.ball(0.75, plain('#7a3418', 0.7), 0, -9, 0));

  const eye = new THREE.Vector3();
  const to = new THREE.Vector3();
  let begun = false;
  let side = 0;
  return {
    scene, camera,
    update(s, dt, t) {
      s.cars.forEach((row, i) => {
        const r = racers[i];
        if (!r) return;
        const [along, across, v, turn, boost, spin, shield] = row as [number, number, number, number, number, number, number];
        const p = placeOn(c, along, across);
        r.place.position.set(p.x, p.y + 0.06, p.z);
        r.place.rotation.set(0, Math.atan2(-p.ax, -p.az), 0);
        r.place.rotateX(Math.atan(p.slope));
        r.lean.rotation.y = -turn * (kind === 'karts' ? 0.5 : 0.3) + (spin > 0 ? spin * 11 : 0);
        r.lean.rotation.z = kind === 'bikes' ? -turn * 0.65 : turn * 0.06;
        r.lean.position.y = Math.abs(Math.sin(t * 30 + i)) * 0.012 * Math.min(1, v / 10) + (kind === 'karts' && spin > 0 ? 0.4 * Math.abs(Math.sin(spin * 6)) : 0);
        for (const jet of r.jets) {
          jet.visible = boost > 0;
          jet.scale.y = 0.7 + Math.random() * 0.7;
        }
        r.shield.visible = shield > 0;
        // A rival right in front of the camera would hide the road.
        r.place.visible = !i || Math.hypot(p.x - eye.x, p.z - eye.z) > (kind === 'cars' ? 5.5 : 3.6);
      });
      const flat = s.things.filter((x) => !x[2]);
      puddles.forEach((m, i) => {
        const it = flat[i];
        m.visible = !!it;
        if (!it) return;
        const p = placeOn(c, it[0]!, it[1]!);
        m.position.set(p.x, p.y + 0.12, p.z);
      });
      const shot = s.things.filter((x) => x[2]);
      balls.forEach((m, i) => {
        const it = shot[i];
        m.visible = !!it;
        if (!it) return;
        const p = placeOn(c, it[0]!, it[1]!);
        m.position.set(p.x, p.y + 0.8, p.z);
        m.rotation.x = -t * 20;
      });
      boxes.forEach((m, i) => {
        m.rotation.set(t, t * 1.4, 0);
        // The row just passed is empty for a moment.
        const at = ROWS[Math.floor(i / 4)]! * c.length;
        const past = ((s.cars[0]![0]! - at) % c.length + c.length) % c.length;
        m.visible = !(s.time - s.took < 1.5 && past < 60);
      });
      // Behind you, a little above; further back the faster you go.
      const me = s.cars[0]!;
      const quick = me[2]! / RULES[kind].top;
      side += (me[3]! - side) * (1 - Math.exp(-dt * 5));
      const back = (kind === 'karts' ? 5 : kind === 'bikes' ? 4.8 : 6.6) + quick * 1.1;
      const p = placeOn(c, me[0]! - back, me[1]! * 0.94);
      const q = placeOn(c, me[0]! + 12, me[1]! * 0.8 + side * 1.6);
      const want = new THREE.Vector3(p.x, p.y + (kind === 'karts' ? 2.7 : 2.5), p.z);
      const aim = new THREE.Vector3(q.x, q.y + 1.1, q.z);
      const near = !begun || want.distanceTo(eye) > 25 ? 1 : 1 - Math.exp(-dt * 22);
      begun = true;
      eye.lerp(want, near);
      to.lerp(aim, near);
      camera.position.copy(eye);
      camera.lookAt(to);
      if (kind === 'bikes') camera.rotateZ(-side * 0.09);
      const wide = 62 + quick * 8 + (me[4]! > 0 ? 9 : 0);
      camera.fov += (wide - camera.fov) * (1 - Math.exp(-dt * 6));
      camera.updateProjectionMatrix();
    },
  };
}

/** The motor, for the one who drives. */
function motor(kind: Kind): { set(v: number, boost: boolean): void; stop(): void } | null {
  const volume = gainFor('cards');
  const audio = volume > 0 ? audioContext() : null;
  if (!audio) return null;
  const low = audio.createBiquadFilter();
  low.type = 'lowpass';
  low.frequency.value = 500;
  const out = audio.createGain();
  out.gain.value = 0;
  low.connect(out).connect(audio.destination);
  const base = { cars: 48, bikes: 72, karts: 92 }[kind];
  const voices = [1, 1.01, 0.5].map((f, i) => {
    const o = audio.createOscillator();
    o.type = i === 2 ? 'square' : 'sawtooth';
    o.connect(low);
    o.start();
    return { o, f };
  });
  return {
    set(v, boost) {
      // Up through the gears.
      const gear = Math.min(4, Math.floor(v * 5));
      const revs = 0.55 + (v * 5 - gear) * 0.55 + gear * 0.12 + (boost ? 0.35 : 0);
      for (const { o, f } of voices) o.frequency.setTargetAtTime(base * f * (1 + revs * 1.7), audio.currentTime, 0.05);
      low.frequency.setTargetAtTime(350 + v * 900 + (boost ? 900 : 0), audio.currentTime, 0.08);
      out.gain.setTargetAtTime(volume * (0.05 + v * 0.05), audio.currentTime, 0.1);
    },
    stop() {
      out.gain.setTargetAtTime(0, audio.currentTime, 0.1);
      setTimeout(() => {
        for (const { o } of voices) o.stop();
        out.disconnect();
      }, 700);
    },
  };
}

const TITLES: Record<Kind, readonly [string, string, string]> = {
  cars: ['REDLINE HARBOR', '#ff3d6e', '#7a0f24'],
  bikes: ['CANYON HOWL', '#ff9a3a', '#5a2410'],
  karts: ['CRUST CUP', '#ffd23f', '#1f5a8a'],
};

export function racing(kind: Kind, kit: Kit, group: THREE.Group, offer: Offer): (t: number) => void {
  const [title, colour, body] = TITLES[kind];
  const rules = RULES[kind];
  const w = 1.9;
  // The cabinet: a great screen on a console, and what you sit on in front of it.
  flatten(kit, [[-1.25, 0], [-0.35, 0], [-0.35, 0.72], [-0.12, 0.86], [-0.12, 0.94], [-0.72, 1], [-0.82, 2.2], [-0.5, 2.3], [-0.5, 2.72], [-1.25, 2.72]], w - 0.1, paint(body, 0.25, 0.3));
  for (const s of [-1, 1]) {
    flatten(kit, [[-1.28, 0], [-0.3, 0], [-0.05, 0.9], [-0.6, 1.1], [-0.66, 2.2], [-0.4, 2.3], [-0.4, 2.8], [-1.28, 2.8]], 0.05, DARK, s * (w / 2 - 0.01));
    const path = [[-0.29, 0.02], [-0.04, 0.9], [-0.59, 1.1], [-0.65, 2.2], [-0.39, 2.3], [-0.39, 2.8]] as const;
    for (let i = 1; i < path.length; i++) {
      const [z1, y1] = path[i - 1]!;
      const [z2, y2] = path[i]!;
      kit.box(0.022, Math.hypot(z2 - z1, y2 - y1), 0.022, glow(colour, 1.7), s * (w / 2 + 0.015), (y1 + y2) / 2, (z1 + z2) / 2).rotation.x = Math.atan2(z2 - z1, y2 - y1);
    }
  }
  marquee(kit, title, colour, w - 0.14, 0.36, 0, 2.52, -0.465);
  bulbs(kit, [-w / 2 + 0.1, 2.76, -0.46], [w / 2 - 0.1, 2.76, -0.46], 17);
  const W = 1.72;
  const H = (W * 9) / 16;
  kit.box(W + 0.05, H + 0.05, 0.03, DARK, 0, 1.59, -0.745).rotation.x = -0.083;
  const target = new THREE.WebGLRenderTarget(1280, 720, { type: THREE.HalfFloatType, samples: 4 });
  const screen = live(new THREE.Mesh(new THREE.PlaneGeometry(W, H), new THREE.MeshBasicMaterial({ map: target.texture })));
  screen.position.set(0, 1.59, -0.722);
  screen.rotation.x = -0.083;
  group.add(screen);
  const hud = glassOn(group, 1024, 576, W, 0, 1.59, -0.717, -0.083);
  (hud.mesh.material as THREE.Material).transparent = true;
  // What you hold on to, and what you sit on.
  const wheel = live(new THREE.Group());
  wheel.position.set(0, 1.0, -0.1);
  wheel.rotation.x = -0.5;
  group.add(wheel);
  const grip = make3d(wheel);
  if (kind === 'bikes') {
    grip.cylinder(0.022, 0.022, 0.7, CHROME, 0, 0, 0, 12).rotation.z = Math.PI / 2;
    for (const s of [-1, 1]) grip.cylinder(0.034, 0.034, 0.16, DARK, s * 0.32, 0, 0, 14).rotation.z = Math.PI / 2;
    const tank = kit.mesh(new THREE.CapsuleGeometry(0.2, 0.9, 8, 20), paint(COLOURS[0]!, 0.2, 0.4), 0, 0.72, 0.5);
    tank.rotation.x = Math.PI / 2;
    kit.box(0.34, 0.1, 0.7, DARK, 0, 0.86, 0.72);
    kit.box(0.22, 0.5, 1.1, CHROME, 0, 0.35, 0.5);
    for (const z of [0.02, 1.0]) {
      const tyre = kit.mesh(new THREE.TorusGeometry(0.24, 0.08, 10, 26), DARK, 0, 0.32, z);
      tyre.rotation.y = Math.PI / 2;
    }
  } else {
    grip.mesh(new THREE.TorusGeometry(0.17, 0.024, 12, 36), DARK, 0, 0, 0);
    grip.cylinder(0.05, 0.05, 0.03, glow(colour, 0.8), 0, 0, 0, 20).rotation.x = Math.PI / 2;
    for (const a of [0.3, Math.PI - 0.3, -Math.PI / 2]) {
      const spoke = grip.box(0.15, 0.03, 0.015, CHROME, Math.cos(a) * 0.09, Math.sin(a) * 0.09, 0);
      spoke.rotation.z = a;
    }
    const seat = paint(kind === 'cars' ? '#c01225' : '#e8a21e', 0.5);
    kit.box(0.9, 0.3, 1.5, DARK, 0, 0.15, 0.5);
    kit.box(0.62, 0.16, 0.6, seat, 0, 0.42, 0.7);
    const back = kit.box(0.62, 0.95, 0.16, seat, 0, 0.88, 1.06);
    back.rotation.x = 0.16;
    kit.box(0.34, 0.2, 0.14, seat, 0, 1.42, 1.14).rotation.x = 0.16;
    for (const s of [-1, 1]) {
      kit.box(0.1, 0.36, 0.62, seat, s * 0.33, 0.55, 0.72);
      kit.box(0.02, 0.02, 1.4, glow(colour, 1.5), s * 0.46, 0.2, 0.5);
    }
    for (const [x, c] of [[-0.1, '#ff3d4d'], [0.12, '#5cf08a']] as const) kit.box(0.12, 0.16, 0.03, glow(c, 0.5), x, 0.3, -0.26).rotation.x = -0.5;
  }
  const { course: c } = rules;

  let world: World3 | null = null;
  let shown: Race | null = null;
  let passed = 0;
  let t = 0;
  let since = 9;
  let painting = false;
  /** It could not be drawn: no more of it until whoever plays there has left. */
  let broken = false;
  // Painted just before the hall is, and only when this screen is in the picture.
  screen.onBeforeRender = (renderer) => {
    if (!shown || passed <= 0 || painting) return;
    painting = true;
    const was = renderer.getRenderTarget();
    try {
      world ??= build(kind);
      world.update(shown, passed, t);
      renderer.setRenderTarget(target);
      renderer.clear();
      renderer.render(world.scene, world.camera);
    } catch (error) {
      // The hall goes on without this picture.
      console.warn('A race could not be drawn.', error);
      shown = null;
      broken = true;
    } finally {
      passed = 0;
      renderer.setRenderTarget(was);
      painting = false;
    }
  };
  const xs = c.at.map((p) => p[0]);
  const zs = c.at.map((p) => p[2]);
  const [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
  const scale = 130 / Math.max(x1 - x0, z1 - z0);
  const map = (x: number, z: number): [number, number] => [870 + (x - (x0 + x1) / 2) * scale, 120 + (z - (z0 + z1) / 2) * scale];
  function board(g: CanvasRenderingContext2D, s: Race): void {
    g.clearRect(0, 0, 1024, 576);
    const me = s.cars[0]!;
    caption(g, ordinal(s.place), 34, 66, 82, s.place === 1 ? '#ffd23f' : '#ffffff', 'left');
    caption(g, `LAP ${clamp(Math.floor(me[0]! / c.length) + 1, 1, LAPS)}/${LAPS}`, 512, 38, 36, '#ffffff');
    caption(g, `${Math.round(me[2]! * 3.6)}`, 990, 520, 70, '#7ff3ff', 'right');
    caption(g, 'KM/H', 990, 560, 22, '#7ff3ff', 'right');
    g.lineWidth = 9;
    g.strokeStyle = 'rgba(8, 4, 20, 0.7)';
    g.lineJoin = 'round';
    for (const [wide, tone] of [[11, 'rgba(8, 4, 20, 0.7)'], [5, 'rgba(255, 255, 255, 0.9)']] as const) {
      g.lineWidth = wide;
      g.strokeStyle = tone;
      g.beginPath();
      c.at.forEach(([x, , z], i) => {
        if (i % 4 === 0) g.lineTo(...map(x, z));
      });
      g.closePath();
      g.stroke();
    }
    for (let i = RACERS - 1; i >= 0; i--) {
      const p = placeOn(c, s.cars[i]![0]!, 0);
      const [x, y] = map(p.x, p.z);
      g.fillStyle = COLOURS[i]!;
      g.strokeStyle = i ? '#14101f' : '#ffffff';
      g.lineWidth = 3;
      g.beginPath();
      g.arc(x, y, i ? 5 : 8, 0, TAU);
      g.fill();
      g.stroke();
    }
    if (rules.boxes) {
      g.fillStyle = 'rgba(8, 4, 20, 0.6)';
      g.beginPath();
      g.roundRect(30, 470, 330, 76, 18);
      g.fill();
      caption(g, s.item ? ITEMS[s.item]! : 'Empty', 195, 508, 34, s.item ? '#ffe58a' : '#8f8aa0');
    } else {
      g.fillStyle = 'rgba(8, 4, 20, 0.6)';
      g.fillRect(30, 506, 300, 34);
      g.fillStyle = me[4]! > 0 ? '#ffffff' : '#39d5ff';
      g.fillRect(34, 510, 292 * clamp(s.fuel), 26);
      caption(g, 'NITRO', 180, 524, 22, '#ffffff');
    }
    if (s.time < COUNTDOWN_S + 0.8) caption(g, s.time < COUNTDOWN_S ? String(Math.max(1, Math.ceil(COUNTDOWN_S - s.time))) : 'GO!', 512, 270, 190, '#ffd23f');
    if (s.over) caption(g, `${ordinal(s.place)} PLACE`, 512, 270, 130, '#ffd23f');
  }

  let engine: ReturnType<typeof motor> = null;
  offer(arcadeStand<Race>(kind, { cars: 'Redline Harbor', bikes: 'Canyon Howl', karts: 'Crust Cup' }[kind], {
    how: `Three laps against seven rivals. A and D steer, S brakes, the throttle stays open. ${kind === 'karts' ? 'Drive through a pizza box for something useful, and press Space to use it.' : 'Hold Space for nitro. Following close behind a rival fills the tank.'} Fourth place wins Bronze. First wins Gold, and a point more for every metre you win by.`,
    fresh: startRace,
    whole: (s) => s.cars.length === RACERS && s.things.every((it) => isNumbers(it, 4)),
    place: { x: 0, z: 0.75, yaw: 0 },
    view: (host) => straightOn(screen, W, H, host.aspect(), host.below(), 1.03),
    play(on) {
      engine?.stop();
      engine = on ? motor(kind) : null;
    },
    tick(s, dt, hand) {
      const was = s.time;
      const heard = drive(rules, s, dt, { steer: hand.x, brake: hand.held.has('KeyS') || hand.held.has('ArrowDown'), use: hand.tapped('Space'), burn: hand.held.has('Space') });
      if (heard.beep || (was === 0 && dt)) beep(false);
      if (heard.go) beep(true);
      if (heard.boost) whirl(0.7);
      if (heard.box) blip();
      if (heard.hit) explosion();
      if (heard.bump) rail(0.5);
      engine?.set(s.cars[0]![2]! / rules.top, s.cars[0]![4]! > 0);
    },
    draw(s, dt, away) {
      t += dt;
      // From across the room, a still picture will do.
      if (s && (away < 16 || t % 1 < dt)) passed += dt;
      if (!s) broken = false;
      shown = broken ? null : s;
      screen.visible = !!s;
      wheel.rotation.z = s ? -s.cars[0]![3]! * (kind === 'bikes' ? 0.35 : 1.1) : Math.sin(t * 0.9) * 0.25;
      since += dt;
      // The words over the picture need no more than this.
      if (since < (s ? 0.05 : 0.08)) return;
      hud.paint(since, away, (g) => (s ? board(g, s) : idle(g)));
      since = 0;
    },
  }));
  function idle(g: CanvasRenderingContext2D): void {
    // The road running towards you, painted flat.
    const sky = g.createLinearGradient(0, 0, 0, 300);
    const tones = { cars: ['#120a3a', '#ff5f8a'], bikes: ['#4a6fc0', '#ffb070'], karts: ['#ffcf8a', '#fff3d8'] }[kind];
    sky.addColorStop(0, tones[0]!);
    sky.addColorStop(1, tones[1]!);
    g.fillStyle = sky;
    g.fillRect(0, 0, 1024, 300);
    for (let y = 300; y < 576; y += 4) {
      const deep = 1 / (y - 285);
      const z = deep * 1800 + t * 22;
      const band = Math.floor(z / 4) % 2;
      const wide = (y - 285) * 1.9;
      const x = 512 + Math.sin(t * 0.35) * (576 - y) ** 2 * 0.0035;
      g.fillStyle = { cars: ['#12283c', '#163048'], bikes: ['#c8703a', '#d07c46'], karts: ['#f4e6d8', '#e88a8f'] }[kind][band]!;
      g.fillRect(0, y, 1024, 4);
      g.fillStyle = band ? '#ffffff' : colour;
      g.fillRect(x - wide * 1.12, y, wide * 2.24, 4);
      g.fillStyle = kind === 'karts' ? '#c98a4a' : '#33343f';
      g.fillRect(x - wide, y, wide * 2, 4);
      g.fillStyle = '#ffffff';
      if (band) g.fillRect(x - wide * 0.02, y, wide * 0.04, 4);
    }
    attract(g, 1024, 576, title, colour, t);
  }
  return () => {};
}
