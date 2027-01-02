// What the Quizzard's Tower looks like: ten parts at the most, each of ten floors and a style of its own,
// each floor a row of windows. A lower tower leaves parts out.
import * as THREE from 'three';
import { DOOR } from '@proxytable/shared/tables';
import { GOLD, WOOD, glow, make3d, paint, type Kit } from '../floor/kit.js';
import { fitText, painted } from '../floor/paint.js';
import { pictureOf } from '../floor/still.js';
import { TOP } from './wares.js';

type G = CanvasRenderingContext2D;
/** How far off the wall the wizards fly. */
export const LANE = 0.13;
/** The foot of the lowest floor, on its hill. */
const FOOT = TOP + 0.3;
/** How high all floors are together: the more there are, the lower each. */
const highOf = (top: number): number => 0.55 + top * 0.0095;
const [WIDE, NARROW] = [0.3, 0.17];
const partsOf = (top: number): number => top / DOOR;
const radius = (part: number, parts: number): number => WIDE - ((WIDE - NARROW) * part) / Math.max(1, parts - 1);
/** Where a floor is, and how wide the tower is there. */
export function floorAt(floor: number, top: number): { y: number; r: number } {
  const parts = partsOf(top);
  return { y: FOOT + (floor / top) * highOf(top), r: radius(Math.min(parts - 1, Math.floor(floor / DOOR)), parts) };
}

/** How far round the tower its floors lead, from the foot up to `floor`: the way up winds. */
export const windOf = (floor: number, top: number): number => (floor / top) * Math.PI * 2 * (1.2 + top * 0.035);

/** The same numbers each time, so that the tower is the same for everyone. */
const seeded = (seed: number) => (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;

interface Style {
  /** The wall's colours, from light to dark. */
  wall: readonly [string, string, string];
  /** What is laid over it. */
  over: 'bricks' | 'books' | 'glass' | 'iron' | 'ice' | 'brass' | 'water' | 'crystal' | 'stars' | 'marble';
  pane: readonly string[];
  shape: 'arch' | 'round' | 'slit' | 'square' | 'star';
  trim: string;
}
const STYLES: readonly Style[] = [
  { wall: ['#a79c8e', '#8b8177', '#5f574f'], over: 'bricks', pane: ['#ffd98a', '#ffc15a'], shape: 'arch', trim: '#6b6058' },
  { wall: ['#8a5a34', '#6b4022', '#3d2211'], over: 'books', pane: ['#ffe0a0', '#ffb84a'], shape: 'square', trim: '#4a2a14' },
  { wall: ['#4fa873', '#2c7a50', '#174a30'], over: 'glass', pane: ['#d8ffb0', '#9cff8a'], shape: 'arch', trim: '#3f8f78' },
  { wall: ['#57505a', '#3b353d', '#1f1b21'], over: 'iron', pane: ['#ff8a2a', '#ff5a1a', '#ffc040'], shape: 'slit', trim: '#2a2529' },
  { wall: ['#e2f4ff', '#a9d6ee', '#6fa6cc'], over: 'ice', pane: ['#b8f4ff', '#7ae0ff'], shape: 'arch', trim: '#c8ecff' },
  { wall: ['#d2a04a', '#a87428', '#694415'], over: 'brass', pane: ['#fff0b0', '#ffd870'], shape: 'round', trim: '#7a5a20' },
  { wall: ['#2c86b8', '#175c8c', '#0c3558'], over: 'water', pane: ['#7affea', '#4ad8ff'], shape: 'round', trim: '#2f7f8f' },
  { wall: ['#7a4ab8', '#54308c', '#2c1852'], over: 'crystal', pane: ['#f0a8ff', '#c070ff'], shape: 'slit', trim: '#5a3a90' },
  { wall: ['#2a3a7c', '#1a2556', '#0d1330'], over: 'stars', pane: ['#fff6c0', '#a8c8ff'], shape: 'star', trim: '#3a4a90' },
  { wall: ['#fbf4e6', '#e6d8bc', '#b8a27a'], over: 'marble', pane: ['#ffd0e8', '#ffe9a8'], shape: 'arch', trim: '#d8a83a' },
];
/** Which styles a tower of so many parts has: the first and the last always. */
const styleOf = (part: number, parts: number): number => (parts < 2 ? 0 : Math.round((part * (STYLES.length - 1)) / (parts - 1)));

const H = 400;
/** A quarter of a part's wall, ten floors high, and what of it shines. */
function wallOf(index: number, W: number): THREE.MeshStandardMaterial {
  /** Windows side by side. */
  const ACROSS = W / 160;
  const style = STYLES[index]!;
  const random = seeded(index * 977 + 13);
  const [light, mid, dark] = style.wall;
  const each = H / DOOR;
  const some = <T>(from: readonly T[]): T => from[Math.floor(random() * from.length)]!;
  /** Drawn at both edges, so that the quarters join. */
  const round = (x: number, draw: (x: number) => void): void => [x - W, x, x + W].forEach(draw);
  const windows: { x: number; y: number; lit: boolean; colour: string }[] = [];
  for (let floor = 0; floor < DOOR; floor++) for (let i = 0; i < ACROSS; i++) {
    windows.push({ x: ((i + (floor % 2 ? 0.75 : 0.25)) * W) / ACROSS, y: H - (floor + 0.5) * each, lit: random() < 0.78, colour: some(style.pane) });
  }
  const outline = (g: G, x: number, y: number, k: number): void => {
    g.beginPath();
    const [w, h] = [style.shape === 'slit' ? 8 * k : style.shape === 'square' ? 21 * k : 17 * k, 25 * k];
    if (style.shape === 'round') g.arc(x, y, 12.5 * k, 0, 7);
    else if (style.shape === 'star') for (let i = 0; i < 8; i++) g.lineTo(x + Math.sin((i * Math.PI) / 4) * (i % 2 ? 6.5 : 15) * k, y - Math.cos((i * Math.PI) / 4) * (i % 2 ? 6.5 : 15) * k);
    else if (style.shape === 'arch') g.roundRect(x - w / 2, y - h / 2, w, h, [w / 2, w / 2, 1, 1]);
    else g.roundRect(x - w / 2, y - h / 2, w, h, 2);
    g.closePath();
  };
  const map = painted(W, H, (g) => {
    g.fillStyle = mid;
    g.fillRect(0, 0, W, H);
    if (style.over === 'bricks' || style.over === 'ice' || style.over === 'marble') {
      const high = style.over === 'bricks' ? 10 : 20;
      const long = style.over === 'bricks' ? 32 : 64;
      for (let y = 0, row = 0; y < H; y += high, row++) for (let x = (row % 2) * (long / 2) - long; x < W; x += long) {
        g.globalAlpha = 0.25 + random() * 0.55;
        g.fillStyle = random() < 0.5 ? light : dark;
        if (x >= 0 && x + long <= W) g.fillRect(x + 1, y + 1, long - 2, high - 2);
        else round(x, (rx) => g.fillRect(rx + 1, y + 1, long - 2, high - 2));
      }
      g.globalAlpha = 1;
    }
    if (style.over === 'bricks') for (let i = 0; i < 260; i++) {
      // Ivy, thick at the foot.
      const y = H - random() ** 2 * H * 0.75;
      g.fillStyle = some(['#3f7a34', '#2f5f2a', '#5a9a3c']);
      const x = (Math.sin(y * 0.03) * 60 + (i % 2 ? 120 : 430) + random() * 90) % W;
      round(x, (rx) => (g.beginPath(), g.arc(rx, y, 2 + random() * 4, 0, 7), g.fill()));
    }
    if (style.over === 'books') for (let floor = 0; floor < DOOR; floor++) {
      const y = H - floor * each;
      for (let x = 0; x < W;) {
        const w = 4 + Math.floor(random() * 6);
        const h = each * (0.5 + random() * 0.32);
        g.fillStyle = some(['#a83232', '#2f6a8a', '#3f7f46', '#c29032', '#70407f', '#d8c8a0', '#27436f']);
        g.fillRect(x, y - 5 - h, w - 1, h);
        g.fillStyle = 'rgba(255, 220, 140, 0.55)';
        g.fillRect(x, y - 5 - h * 0.75, w - 1, 2);
        x += w;
      }
      g.fillStyle = dark;
      g.fillRect(0, y - 5, W, 5);
      g.fillStyle = light;
      g.fillRect(0, y - 5, W, 1.5);
    }
    if (style.over === 'glass') {
      for (let i = 0; i < 300; i++) {
        g.fillStyle = some(['rgba(120, 230, 120, 0.35)', 'rgba(20, 90, 50, 0.5)', 'rgba(255, 130, 180, 0.6)', 'rgba(220, 255, 140, 0.4)']);
        g.beginPath();
        g.ellipse(6 + random() * (W - 12), random() * H, 3 + random() * 5, 2 + random() * 3, random() * 3, 0, 7);
        g.fill();
      }
      g.strokeStyle = '#d8ffe8';
      g.lineWidth = 2;
      for (let x = 0; x <= W; x += W / 20) g.strokeRect(x, -4, W / 20, H + 8);
      for (let y = 0; y <= H; y += each) g.strokeRect(-4, y, W + 8, each);
    }
    if (style.over === 'iron' || style.over === 'brass') {
      for (let y = 0; y < H; y += each) for (let x = 0; x < W; x += 80) {
        const grad = g.createLinearGradient(x, y, x + 80, y + each);
        grad.addColorStop(0, light);
        grad.addColorStop(0.5, mid);
        grad.addColorStop(1, dark);
        g.fillStyle = grad;
        g.fillRect(x + 1, y + 1, 78, each - 2);
        g.fillStyle = style.over === 'brass' ? '#ffe9a8' : '#8a7f88';
        for (const [dx, dy] of [[6, 6], [74, 6], [6, each - 6], [74, each - 6]] as const) g.fillRect(x + dx - 1.5, y + dy - 1.5, 3, 3);
      }
    }
    if (style.over === 'water') {
      const deep = g.createLinearGradient(0, 0, 0, H);
      deep.addColorStop(0, light);
      deep.addColorStop(1, dark);
      g.fillStyle = deep;
      g.fillRect(0, 0, W, H);
      for (let i = 0; i < 26; i++) {
        // Fish behind the glass.
        const [x, y, k, way] = [24 + random() * (W - 48), random() * H, 5 + random() * 7, random() < 0.5 ? -1 : 1];
        g.fillStyle = some(['#ff9a3d', '#ffe06a', '#ff6bb0', '#c8f4ff']);
        g.beginPath();
        g.ellipse(x, y, k * 1.5, k * 0.8, 0, 0, 7);
        g.moveTo(x - way * k * 1.2, y);
        g.lineTo(x - way * k * 2.4, y - k * 0.8);
        g.lineTo(x - way * k * 2.4, y + k * 0.8);
        g.fill();
      }
      g.strokeStyle = 'rgba(220, 255, 255, 0.5)';
      for (let i = 0; i < 90; i++) {
        g.beginPath();
        g.arc(5 + random() * (W - 10), random() * H, 1 + random() * 4, 0, 7);
        g.stroke();
      }
    }
    if (style.over === 'crystal') for (let i = 0; i < 130; i++) {
      const [x, y, w, h] = [random() * W, random() * H, 20 + random() * 40, 30 + random() * 60];
      g.globalAlpha = 0.45;
      g.fillStyle = some([light, dark, '#9a6ae0', '#3a1f70']);
      round(x, (rx) => (g.beginPath(), g.moveTo(rx, y - h / 2), g.lineTo(rx + w / 2, y), g.lineTo(rx, y + h / 2), g.lineTo(rx - w / 2, y), g.fill()));
      g.globalAlpha = 1;
    }
    if (style.over === 'stars') {
      const night = g.createLinearGradient(0, 0, 0, H);
      night.addColorStop(0, dark);
      night.addColorStop(1, light);
      g.fillStyle = night;
      g.fillRect(0, 0, W, H);
      g.strokeStyle = 'rgba(180, 205, 255, 0.5)';
      g.lineWidth = 1.5;
      for (let i = 0; i < 9; i++) {
        g.beginPath();
        let [x, y] = [30 + random() * (W - 200), 30 + random() * (H - 60)];
        g.moveTo(x, y);
        for (let k = 0; k < 4; k++) {
          x += 14 + random() * 26;
          y += random() * 50 - 25;
          g.lineTo(x, y);
          g.fillStyle = '#ffffff';
          g.fillRect(x - 2, y - 2, 4, 4);
        }
        g.stroke();
      }
    }
    if (style.over === 'marble') {
      g.strokeStyle = 'rgba(214, 160, 60, 0.55)';
      for (let i = 0; i < 16; i++) {
        g.lineWidth = 0.6 + random() * 1.6;
        g.beginPath();
        let [x, y] = [random() * W, random() * H];
        g.moveTo(x, y);
        for (let k = 0; k < 6; k++) g.lineTo((x += 8 + random() * 22), (y += random() * 40 - 20));
        g.stroke();
      }
    }
    // A sill under each floor, so that they can be counted.
    for (let floor = 0; floor < DOOR; floor++) {
      const y = H - floor * each;
      g.fillStyle = 'rgba(0, 0, 0, 0.38)';
      g.fillRect(0, y - 1, W, 2.5);
      g.fillStyle = 'rgba(255, 255, 255, 0.22)';
      g.fillRect(0, y - 3, W, 2);
    }
    for (const { x, y, lit, colour } of windows) round(x, (rx) => {
      g.fillStyle = style.trim;
      outline(g, rx, y, 1.42);
      g.fill();
      g.fillStyle = 'rgba(0, 0, 0, 0.5)';
      outline(g, rx, y, 1.14);
      g.fill();
      g.fillStyle = lit ? colour : '#1a1822';
      outline(g, rx, y, 1);
      g.fill();
    });
  });
  const shine = painted(W / 2, H / 2, (g) => {
    g.scale(0.5, 0.5);
    g.fillStyle = '#000000';
    g.fillRect(0, 0, W, H);
    for (const { x, y, lit, colour } of windows) if (lit) round(x, (rx) => {
      const halo = g.createRadialGradient(rx, y, 4, rx, y, 30);
      halo.addColorStop(0, `${colour}70`);
      halo.addColorStop(1, `${colour}00`);
      g.fillStyle = halo;
      g.fillRect(rx - 30, y - 30, 60, 60);
      g.fillStyle = colour;
      outline(g, rx, y, 1);
      g.fill();
    });
  });
  for (const texture of [map, shine]) {
    texture.wrapS = THREE.RepeatWrapping;
    texture.repeat.x = 4;
  }
  return new THREE.MeshStandardMaterial({ map, emissive: '#ffffff', emissiveMap: shine, emissiveIntensity: 1.15, roughness: style.over === 'brass' || style.over === 'iron' ? 0.5 : 0.85, metalness: style.over === 'brass' ? 0.35 : 0 });
}
const walls = new Map<string, THREE.MeshStandardMaterial>();
/** The wall for a part so wide and high: painted wider where that is low, so that nothing is drawn out. */
const wall = (index: number, r: number, high: number): THREE.MeshStandardMaterial => {
  const wide = (r * Math.PI) / 2 / high > 1.9 ? 960 : 640;
  const key = `${index} ${wide}`;
  let made = walls.get(key);
  if (!made) walls.set(key, (made = wallOf(index, wide)));
  return made;
};

/** Something at each of `count` places round the tower. */
const ringed = (count: number, off: number, each: (sin: number, cos: number, a: number, i: number) => void): void => {
  for (let i = 0; i < count; i++) {
    const a = ((i + off) / count) * Math.PI * 2;
    each(Math.sin(a), Math.cos(a), a, i);
  }
};
function hill(kit: Kit): void {
  const random = seeded(4711);
  const high = FOOT - TOP;
  const rock = new THREE.CylinderGeometry(0.4, 0.62, high, 30, 5);
  const at = rock.getAttribute('position');
  for (let i = 0; i < at.count; i++) {
    const [x, y, z] = [at.getX(i), at.getY(i), at.getZ(i)];
    if (y > high / 2 - 0.001) continue;
    const a = Math.atan2(x, z);
    const k = 1 + Math.sin(a * 5 + y * 30) * 0.05 + Math.sin(a * 11 - y * 47) * 0.035;
    at.setXYZ(i, x * k, y, z * k);
  }
  const stone = rock.toNonIndexed();
  stone.computeVertexNormals();
  kit.mesh(stone, paint('#6e6660', 0.95, 0), 0, TOP + high / 2, 0);
  kit.cylinder(0.405, 0.42, 0.02, paint('#4f8a3a', 0.95, 0), 0, FOOT - 0.006, 0, 40);
  kit.mesh(new THREE.TorusGeometry(0.63, 0.035, 8, 48).rotateX(Math.PI / 2).scale(1, 0.3, 1), paint('#3f7a34', 0.95, 0), 0, TOP + 0.006, 0);
  // Firs and little houses with their lamps lit, on ledges up the hill.
  ringed(26, 0.2, (sin, cos, a, i) => {
    const up = random() * 0.72;
    const r = 0.6 - 0.2 * up + 0.006;
    const y = TOP + high * up;
    if (i % 4 === 1) {
      const house = new THREE.Group();
      const k = make3d(house);
      k.box(0.044, 0.034, 0.036, paint('#e8dcc0', 0.9, 0), 0, 0.017, 0);
      const roof = k.mesh(new THREE.ConeGeometry(0.037, 0.03, 4).rotateY(Math.PI / 4), paint(['#a8402c', '#3a5a9a', '#7a3a8a'][i % 3]!, 0.8, 0), 0, 0.049, 0);
      roof.scale.set(1, 1, 0.9);
      for (const x of [-0.011, 0.011]) k.box(0.009, 0.011, 0.003, glow('#ffc860', 1.4), x, 0.018, 0.018);
      house.position.set(sin * r, y - 0.006, cos * r);
      house.rotation.y = a;
      kit.to.add(house);
      return;
    }
    const size = 0.7 + random() * 0.6;
    kit.cylinder(0.004, 0.005, 0.02, WOOD, sin * r, y + 0.006, cos * r, 6);
    for (let k = 0; k < 3; k++) kit.mesh(new THREE.ConeGeometry((0.022 - k * 0.005) * size, 0.03 * size, 8), paint(k % 2 ? '#2f6a38' : '#27592f', 0.95, 0), sin * r, y + (0.024 + k * 0.016) * size, cos * r);
  });
}
/** The doors to a part, with lamps in the colour of their subject, and the number of the floor. */
function doors(kit: Kit, r: number, y: number, floor: number, colour: string, trim: THREE.Material): void {
  kit.mesh(new THREE.LatheGeometry([[r - 0.01, -0.03], [r + 0.012, -0.022], [r + 0.03, -0.004], [r + 0.03, 0.006], [r - 0.01, 0.01]].map(([x, h]) => new THREE.Vector2(x, h)), 48), trim, 0, y, 0);
  kit.mesh(new THREE.TorusGeometry(r + 0.03, 0.0035, 6, 56).rotateX(Math.PI / 2), GOLD, 0, y + 0.006, 0);
  ringed(18, 0.5, (sin, cos) => void kit.ball(0.0058, glow(colour, 1.7), sin * (r + 0.031), y - 0.0075, cos * (r + 0.031)));
  const plate = new THREE.MeshStandardMaterial({ emissive: '#ffffff', emissiveIntensity: 0.85, emissiveMap: null, roughness: 0.6 });
  plate.map = plate.emissiveMap = painted(160, 80, (g) => {
    g.fillStyle = '#1a1026';
    g.fillRect(0, 0, 160, 80);
    g.strokeStyle = colour;
    g.lineWidth = 7;
    g.strokeRect(5, 5, 150, 70);
    g.fillStyle = '#fff4d6';
    fitText(g, String(floor), 80, 43, 130, 60);
  });
  ringed(6, 0.5, (sin, cos, a) => {
    const sign = kit.mesh(new THREE.PlaneGeometry(0.058, 0.029), plate, sin * (r + 0.034), y + 0.024, cos * (r + 0.034));
    sign.rotation.y = a;
    sign.castShadow = false;
  });
}
/** What sticks out of a part's wall. */
function outside(kit: Kit, index: number, r: number, y: number, high: number): void {
  const random = seeded(index + 99);
  const tip = (x: number, yy: number, z: number, size: number, long: number, material: THREE.Material, out: number, a: number): void => {
    const it = kit.mesh(new THREE.ConeGeometry(size, long, 6), material, x, yy, z);
    it.rotation.set(out, a, 0, 'YXZ');
  };
  if (index === 0 || index === 3) ringed(9, 0, (sin, cos, a) => {
    const rib = kit.box(0.022, high * 0.8, 0.03, paint(STYLES[index]!.trim, 0.9, 0), sin * (r + 0.004), y + high * 0.4, cos * (r + 0.004));
    rib.rotation.y = a;
    if (index === 3) kit.ball(0.009, glow('#ff6a1a', 2), sin * (r + 0.022), y + high * 0.82, cos * (r + 0.022));
  });
  if (index === 2) ringed(22, 0, (sin, cos) => void kit.ball(0.012 + random() * 0.01, paint(['#3f8f3a', '#5fae4a', '#ff8ac0'][Math.floor(random() * 3)]!, 0.9, 0), sin * (r + 0.006), y + high * (0.02 + random() * 0.07), cos * (r + 0.006)));
  if (index === 4) ringed(34, 0, (sin, cos, a) => {
    const long = 0.02 + random() * 0.04;
    tip(sin * (r + 0.022), y + high - 0.018 - long / 2, cos * (r + 0.022), 0.006, long, paint('#d8f4ff', 0.12, 0.1), Math.PI, a);
  });
  if (index === 5) ringed(7, 0, (sin, cos, a, i) => {
    const size = 0.022 + (i % 3) * 0.006;
    const gear = new THREE.Group();
    const k = make3d(gear);
    k.mesh(new THREE.TorusGeometry(size * 0.72, size * 0.2, 6, 22), GOLD, 0, 0, 0);
    for (let t = 0; t < 9; t++) k.box(size * 0.28, size * 0.3, size * 0.3, GOLD, Math.sin(t * 0.698) * size, Math.cos(t * 0.698) * size, 0).rotation.z = -t * 0.698;
    for (let t = 0; t < 3; t++) k.box(size * 1.4, size * 0.14, size * 0.14, GOLD, 0, 0, 0).rotation.z = (t * Math.PI) / 3;
    gear.position.set(sin * (r + 0.008), y + high * (0.25 + (i % 3) * 0.24), cos * (r + 0.008));
    gear.rotation.y = a;
    kit.to.add(gear);
  });
  if (index === 7) ringed(16, 0, (sin, cos, a) => {
    const long = 0.03 + random() * 0.045;
    tip(sin * (r + 0.01), y + high * (0.08 + random() * 0.8), cos * (r + 0.01), 0.008 + random() * 0.005, long, glow(random() < 0.5 ? '#a050ff' : '#ff7af0', 0.7), 0.75, a);
  });
  if (index === 9) ringed(8, 0, (sin, cos, a, i) => {
    const flag = kit.box(0.03, high * 0.55, 0.003, paint(['#8a1f5a', '#2a3f9a'][i % 2]!, 0.8, 0), sin * (r + 0.006), y + high * 0.55, cos * (r + 0.006));
    flag.rotation.y = a;
    kit.ball(0.006, GOLD, sin * (r + 0.008), y + high * 0.84, cos * (r + 0.008));
  });
}
/** The roof is a wizard's hat, bent at its tip, a star on its end. */
function hat(kit: Kit, r: number, y: number): void {
  const cloth = paint('#3a2a9a', 0.75, 0);
  kit.cylinder(r + 0.012, r + 0.03, 0.02, GOLD, 0, y + 0.01, 0, 40);
  kit.mesh(new THREE.LatheGeometry([[0, 0.03], [r + 0.02, 0.032], [r + 0.075, 0.016], [r + 0.08, 0.02], [r + 0.02, 0.042], [r - 0.02, 0.05]].map(([x, h]) => new THREE.Vector2(x, h)), 44), cloth, 0, y, 0);
  kit.cylinder(r - 0.018, r - 0.008, 0.03, GOLD, 0, y + 0.058, 0, 40);
  const cone = new THREE.ConeGeometry(r - 0.02, 0.3, 40, 12, true);
  const at = cone.getAttribute('position');
  const bend = (up: number): number => Math.max(0, up - 0.45) ** 2 * 0.24;
  for (let i = 0; i < at.count; i++) {
    const up = at.getY(i) / 0.3 + 0.5;
    at.setX(i, at.getX(i) + bend(up));
    at.setY(i, at.getY(i) - Math.max(0, up - 0.75) * 0.12);
  }
  cone.computeVertexNormals();
  kit.mesh(cone, cloth, 0, y + 0.2, 0);
  const random = seeded(8);
  for (let i = 0; i < 26; i++) {
    const up = 0.08 + random() * 0.6;
    const a = random() * Math.PI * 2;
    const rr = (r - 0.02) * (1 - up) + 0.001;
    kit.ball(0.0035 + random() * 0.004, glow('#ffe27a', 1.1), Math.sin(a) * rr + bend(up), y + 0.05 + up * 0.3, Math.cos(a) * rr);
  }
  const star = new THREE.Shape(Array.from({ length: 10 }, (_, i) => new THREE.Vector2(Math.sin((i * Math.PI) / 5) * (i % 2 ? 0.014 : 0.034), Math.cos((i * Math.PI) / 5) * (i % 2 ? 0.014 : 0.034))));
  for (const a of [0, Math.PI / 2]) {
    const it = kit.mesh(new THREE.ExtrudeGeometry(star, { depth: 0.008, bevelEnabled: false }).translate(0, 0, -0.004), glow('#ffe58a', 1.5), bend(1), y + 0.345, 0);
    it.rotation.y = a;
  }
}

export function tower(top: number, colours: readonly string[]): THREE.Object3D {
  const group = new THREE.Group();
  const kit = make3d(group);
  const parts = partsOf(top);
  const high = highOf(top) / parts;
  hill(kit);
  for (let part = 0; part < parts; part++) {
    const r = radius(part, parts);
    const y = FOOT + part * high;
    const index = styleOf(part, parts);
    kit.mesh(new THREE.CylinderGeometry(r, r, high, 56, 1, true), wall(index, r, high), 0, y + high / 2, 0);
    outside(kit, index, r, y, high);
    doors(kit, r, y + high, (part + 1) * DOOR, colours[part % colours.length]!, paint(STYLES[index]!.trim, 0.8, 0));
  }
  // The way in, down on the hill.
  ringed(6, 0, (sin, cos, a) => {
    const gate = new THREE.Group();
    const k = make3d(gate);
    k.box(0.066, 0.05, 0.02, paint('#6b6058', 0.9, 0), 0, 0.025, 0);
    k.cylinder(0.033, 0.033, 0.02, paint('#6b6058', 0.9, 0), 0, 0.05, 0, 24).rotation.x = Math.PI / 2;
    k.box(0.044, 0.05, 0.004, WOOD, 0, 0.025, 0.011);
    k.cylinder(0.022, 0.022, 0.004, WOOD, 0, 0.05, 0.011, 20).rotation.x = Math.PI / 2;
    for (const x of [-0.042, 0.042]) k.ball(0.007, glow('#ffb84a', 2), x, 0.056, 0.012);
    gate.position.set(sin * (radius(0, parts) + 0.004), FOOT, cos * (radius(0, parts) + 0.004));
    gate.rotation.y = a;
    group.add(gate);
  });
  hat(kit, radius(parts - 1, parts), FOOT + parts * high);
  // Lanterns that hang in the air about it.
  const random = seeded(31);
  for (let i = 0; i < 10 + parts * 3; i++) {
    const a = random() * Math.PI * 2;
    const up = random();
    const r = 0.4 + random() * 0.16 - up * 0.08;
    const [x, y, z] = [Math.sin(a) * r, FOOT + 0.06 + up * (highOf(top) + 0.1), Math.cos(a) * r];
    kit.ball(0.0062, glow(['#ffc45a', '#ff9a5a', '#ffe08a'][i % 3]!, 2), x, y, z).castShadow = false;
    kit.cylinder(0.0035, 0.006, 0.005, GOLD, x, y + 0.0075, z, 8);
  }
  // Hundreds of small shapes, drawn as the few they come to.
  const whole = pictureOf(group)!.group;
  group.traverse((o) => void (o instanceof THREE.Mesh && !o.material.emissiveMap && o.geometry.dispose()));
  return whole;
}
