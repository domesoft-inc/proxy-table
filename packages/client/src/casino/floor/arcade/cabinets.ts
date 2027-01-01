// The arcade's smaller video games: Star Skirmish, Raccoon Rush, Tilt Tower and Step Riot.
import * as THREE from 'three';
import { audioContext } from '../../../audio/context.js';
import { duckMusic } from '../../../audio/musicPlayer.js';
import { gainFor } from '../../../audio/volumes.js';
import { blip, clack, deny, explosion, flick, rise, strike, thunk, tick as tock } from '../../sound.js';
import { CHROME, DARK, GOLD, glow, type Kit } from '../kit.js';
import { straightOn, type Offer } from '../play.js';
import { arcadeStand, type Round } from './cabin.js';
import { TAU, attract, caption, clamp, flatten, glassOn, marquee, topBar, upright } from './shell.js';

const W = 1280;
const H = 800;
type G = CanvasRenderingContext2D;
const STAND = { x: 0, z: 1.15, yaw: 0 };
const disc = (g: G, x: number, y: number, r: number, colour: string): void => {
  g.fillStyle = colour;
  g.beginPath();
  g.arc(x, y, Math.max(0, r), 0, TAU);
  g.fill();
};
const poly = (g: G, colour: string, ...points: number[]): void => {
  g.fillStyle = colour;
  g.beginPath();
  for (let i = 0; i < points.length; i += 2) g.lineTo(points[i]!, points[i + 1]!);
  g.fill();
};

// ---- Star Skirmish: hold off a drifting armada, and pick up what it drops -----------------------

interface Skirmish extends Round {
  x: number; y: number; hp: number; safe: number; gun: number; power: number; wave: number; wait: number;
  /** kind, x, y, hp, phase, home x, home y */
  foes: number[][];
  /** x, y, dx, dy, whose */
  shots: number[][];
  drops: number[][];
  booms: number[][];
}
export function swarm(kit: Kit, group: THREE.Group, offer: Offer): void {
  const glass = upright(kit, group, 'STAR SKIRMISH', '#a56bff', '#1a1040');
  let t = 0;
  const stars = Array.from({ length: 130 }, () => [Math.random() * W, Math.random() * H, Math.random()]);
  const boom = (s: Skirmish, x: number, y: number, r: number): void => void (s.booms.length < 24 && s.booms.push([x, y, 0, r]));
  const ship = (g: G, x: number, y: number): void => {
    disc(g, x, y + 30, 11 + Math.random() * 7, '#ff9d3a');
    disc(g, x, y + 27, 7, '#fff3b0');
    poly(g, '#5a3fb8', x - 40, y + 26, x, y - 8, x + 40, y + 26, x, y + 16);
    poly(g, '#e6e0ff', x - 13, y + 26, x, y - 40, x + 13, y + 26);
    disc(g, x, y - 4, 7, '#39d5ff');
  };
  const foe = (g: G, kind: number, x: number, y: number, p: number): void => {
    const flap = Math.sin(t * 8 + p) * 8;
    if (kind === 0) {
      poly(g, '#2fc46b', x - 34, y - 14 + flap, x, y + 6, x + 34, y - 14 + flap, x + 14, y + 14, x - 14, y + 14);
      disc(g, x, y, 15, '#7dffb0');
    } else if (kind === 1) {
      g.save();
      g.translate(x, y);
      g.rotate(t * 2 + p);
      for (let i = 0; i < 6; i++) {
        g.rotate(TAU / 6);
        poly(g, '#ff5f7a', 8, -8, 34, 0, 8, 8);
      }
      g.restore();
      disc(g, x, y, 16, '#ffd23f');
    } else {
      g.fillStyle = '#7a4bd8';
      g.beginPath();
      g.ellipse(x, y, 92, 36, 0, 0, TAU);
      g.fill();
      disc(g, x, y - 18, 40, '#c9b0ff');
      for (let i = -2; i <= 2; i++) disc(g, x + i * 32, y + 12, 7, i % 2 ? '#ffd23f' : '#ff5f7a');
    }
    disc(g, x, y, kind === 2 ? 14 : 6, '#1a0a2a');
  };
  offer(arcadeStand<Skirmish>('swarm', 'Star Skirmish', {
    how: 'Fly with WASD or the mouse. Your guns fire by themselves. Golden stars make them stronger.',
    fresh: () => ({ score: 0, left: -1, over: false, say: 'Wave 1', x: W / 2, y: H - 110, hp: 3, safe: 1, gun: 0, power: 1, wave: 0, wait: 0.6, foes: [], shots: [], drops: [], booms: [] }),
    place: STAND,
    view: (host) => glass.view(host),
    tick(s, dt, hand) {
      const p = glass.under(hand.at);
      if (hand.x || hand.y) {
        s.x += hand.x * 620 * dt;
        s.y -= hand.y * 520 * dt;
      } else if (p) {
        s.x += clamp(p.x - s.x, -900 * dt, 900 * dt);
        s.y += clamp(p.y - s.y, -900 * dt, 900 * dt);
      }
      s.x = clamp(s.x, 40, W - 40);
      s.y = clamp(s.y, H * 0.45, H - 60);
      s.safe = Math.max(0, s.safe - dt);
      s.gun -= dt;
      if (s.gun <= 0) {
        s.gun = 0.17;
        for (let i = 0; i < s.power; i++) s.shots.push([s.x + (i - (s.power - 1) / 2) * 20, s.y - 40, (i - (s.power - 1) / 2) * 60, -900, 0]);
        flick();
      }
      if (!s.foes.length && (s.wait -= dt) <= 0) {
        s.wave += 1;
        s.wait = 1.2;
        s.say = s.wave % 4 ? `Wave ${s.wave}` : 'The mothership!';
        if (s.wave % 4 === 0) s.foes.push([2, W / 2, -80, 26 + s.wave * 5, 0, W / 2, 190]);
        const many = Math.min(24, 7 + s.wave * 2);
        for (let i = 0; i < (s.wave % 4 ? many : 6); i++) {
          const row = Math.floor(i / 8);
          s.foes.push([s.wave > 1 && i % 3 === 0 ? 1 : 0, i % 2 ? W + 60 : -60, 40, s.wave > 5 ? 2 : 1, i * 0.7, 190 + (i % 8) * 128, 120 + row * 86 + (s.wave % 4 ? 0 : 180)]);
        }
      }
      for (const f of s.foes) {
        f[4]! += dt;
        // Now and then one leaves its place and comes for you.
        const dive = f[0] !== 2 && f[4]! % 7 > 5.6;
        const tx = dive ? s.x : f[5]! + Math.sin(f[4]! * 0.9) * (f[0] === 2 ? 380 : 70);
        const ty = dive ? s.y + 60 : f[6]!;
        const k = 1 - Math.exp(-dt * (dive ? 1.5 : 1.9));
        f[1]! += (tx - f[1]!) * k;
        f[2]! += (ty - f[2]!) * k;
        if (Math.random() < dt * (f[0] === 2 ? 2.4 : 0.1 + s.wave * 0.012)) {
          const a = Math.atan2(s.y - f[2]!, s.x - f[1]!);
          s.shots.push([f[1]!, f[2]! + 20, Math.cos(a) * (260 + s.wave * 10), Math.sin(a) * (260 + s.wave * 10), 1]);
        }
      }
      const hurt = (): void => {
        if (s.safe > 0) return;
        s.hp -= 1;
        s.power = Math.max(1, s.power - 1);
        s.safe = 2;
        boom(s, s.x, s.y, 90);
        explosion();
        s.say = s.hp ? `${s.hp} hull left` : 'Lost with all hands';
        if (s.hp <= 0) s.over = true;
      };
      s.shots = s.shots.filter((b) => {
        b[0]! += b[2]! * dt;
        b[1]! += b[3]! * dt;
        if (b[1]! < -20 || b[1]! > H + 20 || b[0]! < -20 || b[0]! > W + 20) return false;
        if (b[4]) {
          if (Math.hypot(b[0]! - s.x, b[1]! - s.y) > 24) return true;
          hurt();
          return false;
        }
        const f = s.foes.find((e) => e[3]! > 0 && Math.hypot(e[1]! - b[0]!, (e[2]! - b[1]!) * (e[0] === 2 ? 1.8 : 1)) < (e[0] === 2 ? 88 : 32));
        if (!f) return true;
        f[3]! -= 1;
        if (f[3]! <= 0) {
          s.score += [10, 20, 150][f[0]!] ?? 0;
          boom(s, f[1]!, f[2]!, f[0] === 2 ? 170 : 48);
          strike(f[0] === 2 ? 1 : 0.4);
          if (f[0] === 2 || Math.random() < 0.07) s.drops.push([f[1]!, f[2]!]);
        }
        return false;
      }).slice(-90);
      s.foes = s.foes.filter((f) => {
        if (f[3]! <= 0) return false;
        if (Math.hypot(f[1]! - s.x, f[2]! - s.y) < 46) hurt();
        return true;
      });
      s.drops = s.drops.filter((d) => {
        d[1]! += 150 * dt;
        if (Math.hypot(d[0]! - s.x, d[1]! - s.y) < 48) {
          s.power = Math.min(5, s.power + 1);
          s.score += 25;
          s.say = 'Stronger guns!';
          rise(s.power);
          return false;
        }
        return d[1]! < H + 30;
      });
      s.booms = s.booms.filter((b) => (b[2]! += dt) < 0.45);
    },
    draw(s, dt, away) {
      t += dt;
      glass.paint(dt, away, (g) => {
        const sky = g.createLinearGradient(0, 0, W, H);
        sky.addColorStop(0, '#0a0624');
        sky.addColorStop(0.6, '#24104a');
        sky.addColorStop(1, '#0a1838');
        g.fillStyle = sky;
        g.fillRect(0, 0, W, H);
        for (const [x, y, d] of stars as [number, number, number][]) {
          g.fillStyle = `rgba(255, 255, 255, ${0.3 + d * 0.7})`;
          g.fillRect(x, (y + t * (40 + d * 260)) % H, 1 + d * 2, 2 + d * 9);
        }
        for (const [kind, x, y, , p] of s?.foes ?? Array.from({ length: 12 }, (_, i) => [i % 3 ? 0 : 1, 200 + (i % 6) * 170 + Math.sin(t) * 40, 130 + Math.floor(i / 6) * 100, 1, i])) foe(g, kind!, x!, y!, p!);
        for (const [x, y, , , theirs] of s?.shots ?? []) {
          g.fillStyle = theirs ? '#ff5f7a' : '#8ff6ff';
          if (theirs) disc(g, x!, y!, 8, '#ff5f7a');
          else g.fillRect(x! - 3, y! - 14, 6, 26);
        }
        for (const [x, y] of s?.drops ?? []) {
          g.save();
          g.translate(x!, y!);
          g.rotate(t * 3);
          for (let i = 0; i < 5; i++) {
            g.rotate(TAU / 5);
            poly(g, '#ffd23f', -8, 0, 0, -24, 8, 0);
          }
          g.restore();
        }
        for (const [x, y, at, r] of s?.booms ?? []) {
          g.globalAlpha = 1 - at! / 0.45;
          disc(g, x!, y!, r! * (0.3 + at! * 2), '#ffb347');
          disc(g, x!, y!, r! * (0.15 + at! * 1.2), '#fff6d0');
          g.globalAlpha = 1;
        }
        if (!s) return attract(g, W, H, 'STAR SKIRMISH', '#c9b0ff', t);
        if (s.safe <= 0 || t % 0.2 < 0.12) ship(g, s.x, s.y);
        topBar(g, W, String(s.score), `WAVE ${s.wave}`, '♥'.repeat(clamp(s.hp, 0, 3)));
      });
    },
  }));
}

// ---- Raccoon Rush: across one lane after another with the bins' best, before the lorry behind catches up ----

const LANE = 100;
interface Rush extends Round {
  col: number; row: number; x: number; z: number; far: number; eye: number;
  /** The seed the lanes are made from. */
  seed: number;
  time: number;
  got: number[];
}
/** What lane `row` is: grass, a road or a canal, and how its traffic goes. */
function lane(seed: number, row: number): { kind: number; speed: number; gap: number; size: number; hue: number } {
  const r = (k: number): number => {
    const v = Math.sin((row + 1) * 127.1 + k * 311.7 + seed * 0.013) * 43758.5453;
    return v - Math.floor(v);
  };
  const kind = row < 3 || r(1) < 0.27 ? 0 : r(1) < 0.72 ? 1 : 2;
  const way = r(2) < 0.5 ? -1 : 1;
  return { kind, speed: way * (90 + r(3) * 130 + Math.min(110, row * 2)), gap: 330 + r(4) * 190, size: kind === 2 ? 190 + r(5) * 60 : 95 + r(5) * 85, hue: Math.floor(r(6) * 360) };
}
/** Where a lane's nth thing is, going round and round. */
function traffic(l: ReturnType<typeof lane>, time: number): number[] {
  const count = Math.ceil((W + 500) / l.gap);
  const whole = count * l.gap;
  return Array.from({ length: count }, (_, i) => ((((i * l.gap + time * l.speed) % whole) + whole) % whole) - 250);
}
const snack = (seed: number, row: number): number => (row > 3 && row % 3 === 0 ? (Math.abs(Math.floor(Math.sin(row * 91.7 + seed) * 1e4)) % 11) + 1 : -1);

export function crossing(kit: Kit, group: THREE.Group, offer: Offer): void {
  const glass = upright(kit, group, 'RACCOON RUSH', '#5cf08a', '#123a2a');
  let t = 0;
  const COLS = 13;
  const at = (col: number): number => W / 2 + (col - (COLS - 1) / 2) * 96;
  const raccoon = (g: G, x: number, y: number, hop: number): void => {
    g.fillStyle = 'rgba(0, 0, 0, 0.3)';
    g.beginPath();
    g.ellipse(x, y + 26, 30, 9, 0, 0, TAU);
    g.fill();
    y -= hop * 26;
    for (let i = 0; i < 4; i++) disc(g, x + 26 + i * 6, y + 12 - i * 9, 11 - i, i % 2 ? '#3a3a46' : '#9a9aa8');
    disc(g, x, y + 8, 25, '#8a8a98');
    disc(g, x, y - 16, 20, '#a8a8b6');
    poly(g, '#6a6a78', x - 19, y - 26, x - 14, y - 44, x - 5, y - 32);
    poly(g, '#6a6a78', x + 19, y - 26, x + 14, y - 44, x + 5, y - 32);
    g.fillStyle = '#2a2a34';
    g.fillRect(x - 18, y - 24, 36, 11);
    disc(g, x - 8, y - 18, 4, '#ffffff');
    disc(g, x + 8, y - 18, 4, '#ffffff');
    disc(g, x, y - 8, 4, '#1a1a20');
  };
  const paint = (g: G, s: Rush): void => {
    const base = H - 190 + s.eye * LANE;
    const y = (row: number): number => base - row * LANE;
    const from = Math.floor(s.eye) - 3;
    for (let row = from + 13; row >= from; row--) {
      const l = lane(s.seed, row);
      const top = y(row) - LANE / 2;
      g.fillStyle = l.kind === 0 ? (row % 2 ? '#2d7a46' : '#32864d') : l.kind === 1 ? '#34343f' : '#1f6fa8';
      g.fillRect(0, top, W, LANE + 1);
      if (l.kind === 0) for (let i = 0; i < 9; i++) disc(g, ((i * 173 + row * 97) % W + W) % W, top + 24 + ((i * 37) % 60), 5, i % 3 ? '#4fae62' : '#ffd9f0');
      if (l.kind === 1) {
        g.fillStyle = 'rgba(255, 230, 150, 0.6)';
        for (let x = 0; x < W; x += 90) g.fillRect(x, top - 3, 46, 5);
      }
      if (l.kind === 2) {
        g.fillStyle = 'rgba(255, 255, 255, 0.22)';
        for (let x = 0; x < W; x += 110) g.fillRect(((x + t * l.speed * 0.4) % W + W) % W, top + 30 + (x % 50), 40, 4);
      }
      const bin = snack(s.seed, row);
      if (bin >= 0 && l.kind === 0 && !s.got.includes(row)) {
        const sx = at(bin);
        disc(g, sx, y(row), 22 + Math.sin(t * 5) * 3, 'rgba(255, 220, 90, 0.35)');
        poly(g, '#ffc93d', sx - 20, y(row) - 12, sx + 20, y(row) - 12, sx, y(row) + 24);
        disc(g, sx - 5, y(row) - 4, 5, '#d6402c');
        disc(g, sx + 6, y(row) - 3, 4, '#d6402c');
      }
      if (l.kind) for (const x of traffic(l, s.time)) {
        const h = l.kind === 1 ? 62 : 56;
        if (l.kind === 1) {
          g.fillStyle = 'rgba(0, 0, 0, 0.35)';
          g.fillRect(x - l.size / 2 + 6, y(row) - h / 2 + 10, l.size, h);
          g.fillStyle = `hsl(${l.hue} 75% 55%)`;
          g.beginPath();
          g.roundRect(x - l.size / 2, y(row) - h / 2, l.size, h, 14);
          g.fill();
          g.fillStyle = '#1b2436';
          g.fillRect(x + Math.sign(l.speed) * l.size * 0.16 - 13, y(row) - h / 2 + 8, 26, h - 16);
          g.fillStyle = '#fff3b0';
          for (const k of [-1, 1]) g.fillRect(x + Math.sign(l.speed) * (l.size / 2 - 6) - 4, y(row) + k * 20 - 5, 8, 10);
        } else {
          g.fillStyle = '#8a5a2e';
          g.beginPath();
          g.roundRect(x - l.size / 2, y(row) - h / 2, l.size, h, 10);
          g.fill();
          g.fillStyle = '#a97440';
          for (let k = 0; k < 4; k++) g.fillRect(x - l.size / 2 + 6, y(row) - h / 2 + 5 + k * 13, l.size - 12, 8);
        }
      }
      if (row === Math.round(s.z)) raccoon(g, s.x, y(s.z), Math.min(1, Math.abs(s.z - s.row) + Math.abs(s.x - at(s.col)) / 96));
    }
  };
  offer(arcadeStand<Rush>('crossing', 'Raccoon Rush', {
    how: 'Hop with WASD or the arrow keys. Dodge the traffic, ride the rafts, grab the pizza slices. Do not dawdle: the night creeps up behind you.',
    fresh: () => ({ score: 0, left: -1, over: false, say: 'Go!', col: 6, row: 0, x: at(6), z: 0, far: 0, eye: 0, seed: Math.floor(Math.random() * 1e6), time: 0, got: [] }),
    place: STAND,
    view: (host) => glass.view(host),
    tick(s, dt, hand) {
      s.time += dt;
      const was = s.row;
      const col = s.col;
      if (hand.tapped('KeyW', 'ArrowUp')) s.row += 1;
      else if (hand.tapped('KeyS', 'ArrowDown')) s.row = Math.max(Math.floor(s.eye) - 1, s.row - 1);
      else if (hand.tapped('KeyA', 'ArrowLeft')) s.col -= 1;
      else if (hand.tapped('KeyD', 'ArrowRight')) s.col += 1;
      if (s.row !== was || s.col !== col) tock();
      const l = lane(s.seed, s.row);
      // On a raft you go where it goes; ashore you stand in line again.
      if (l.kind === 2 && s.row === was) s.x += l.speed * dt + (s.col - col) * 96;
      else if (l.kind === 2) s.x += (s.col - col) * 96;
      else {
        if (lane(s.seed, was).kind === 2 && s.row !== was) s.col = clamp(Math.round((s.x - W / 2) / 96 + (COLS - 1) / 2), 0, COLS - 1);
        s.col = clamp(s.col, 0, COLS - 1);
        s.x += (at(s.col) - s.x) * (1 - Math.exp(-dt * 22));
      }
      s.z += (s.row - s.z) * (1 - Math.exp(-dt * 20));
      if (s.row > s.far) {
        s.far = s.row;
        s.score += 1;
      }
      s.eye = Math.max(s.eye + dt * (0.35 + Math.min(0.75, s.far * 0.014)), s.z - 3);
      const end = (why: string): void => {
        s.over = true;
        s.say = why;
        deny();
      };
      if (snack(s.seed, s.row) >= 0 && l.kind === 0 && !s.got.includes(s.row) && Math.abs(at(snack(s.seed, s.row)) - s.x) < 50) {
        s.got.push(s.row);
        s.got = s.got.slice(-12);
        s.score += 3;
        s.say = '+3, a slice!';
        blip();
      }
      if (Math.abs(s.z - s.row) < 0.35) {
        const near = traffic(l, s.time).some((x) => Math.abs(x - s.x) < l.size / 2 + (l.kind === 1 ? 14 : 8));
        if (l.kind === 1 && near) end('Flattened!');
        if (l.kind === 2 && (!near || s.x < 0 || s.x > W)) end('Splash!');
      }
      if (s.row < s.eye - 1.9) end('Too slow!');
    },
    draw(s, dt, away) {
      t += dt;
      glass.paint(dt, away, (g) => {
        paint(g, s ?? { col: 6, row: 0, x: at(6), z: Math.floor(t * 0.7) * 1, eye: t * 0.7 - 1, far: 0, seed: 7, time: t, got: [], score: 0, left: 0, over: false, say: '' });
        if (!s) return attract(g, W, H, 'RACCOON RUSH', '#8dffb0', t);
        const dark = g.createLinearGradient(0, H - 130, 0, H);
        dark.addColorStop(0, 'rgba(10, 4, 30, 0)');
        dark.addColorStop(1, 'rgba(10, 4, 30, 0.95)');
        g.fillStyle = dark;
        g.fillRect(0, H - 130, W, 130);
        topBar(g, W, String(s.score), '', `Lane ${s.far}`);
      });
    },
  }));
}

// ---- Tilt Tower: drop floor on floor as they swing over; what hangs over is cut off -----------------

interface Tower extends Round {
  /** x and width of each floor, the lowest first. */
  floors: number[][];
  x: number; way: number; high: number;
  /** x, y, width, how long it has fallen, hue */
  scraps: number[][];
  streak: number;
}
export function tower(kit: Kit, group: THREE.Group, offer: Offer): void {
  const glass = upright(kit, group, 'TILT TOWER', '#ffb52e', '#40200a');
  let t = 0;
  const TALL = 58;
  const floor = (g: G, x: number, y: number, w: number, i: number): void => {
    const hue = (i * 17 + 18) % 360;
    const deep = 22;
    poly(g, `hsl(${hue} 60% 30%)`, x + w / 2, y, x + w / 2 + deep, y - deep * 0.6, x + w / 2 + deep, y + TALL - deep * 0.6, x + w / 2, y + TALL);
    poly(g, `hsl(${hue} 80% 74%)`, x - w / 2, y, x - w / 2 + deep, y - deep * 0.6, x + w / 2 + deep, y - deep * 0.6, x + w / 2, y);
    const front = g.createLinearGradient(0, y, 0, y + TALL);
    front.addColorStop(0, `hsl(${hue} 78% 58%)`);
    front.addColorStop(1, `hsl(${hue} 72% 42%)`);
    g.fillStyle = front;
    g.fillRect(x - w / 2, y, w, TALL);
    g.fillStyle = 'rgba(255, 244, 190, 0.85)';
    for (let k = 14; k + 16 < w; k += 34) g.fillRect(x - w / 2 + k, y + 16, 16, 24);
  };
  offer(arcadeStand<Tower>('tower', 'Tilt Tower', {
    how: 'Press Space or click to drop the floor. What hangs over the edge is cut off. Three dead-centre drops in a row make it wider again.',
    fresh: () => ({ score: 0, left: -1, over: false, say: 'Steady…', floors: [[W / 2, 420]], x: 100, way: 1, high: 0, scraps: [], streak: 0 }),
    place: STAND,
    view: (host) => glass.view(host),
    tick(s, dt, hand) {
      const top = s.floors.at(-1)!;
      s.x += s.way * (380 + Math.min(620, s.score * 26)) * dt;
      if (s.x > W - 60 || s.x < 60) {
        s.way = s.x > W / 2 ? -1 : 1;
        s.x = clamp(s.x, 60, W - 60);
      }
      for (const c of s.scraps) c[3]! += dt;
      s.scraps = s.scraps.filter((c) => c[3]! < 1.4);
      if (!hand.press && !hand.tapped('Space')) return;
      const off = s.x - top[0]!;
      const left = top[1]! - Math.abs(off);
      if (left <= 4) {
        s.scraps.push([s.x, s.score + 1, top[1]!, 0]);
        s.over = true;
        s.say = 'Down it goes!';
        return deny();
      }
      if (Math.abs(off) < 9) {
        s.streak += 1;
        const wide = s.streak >= 3 ? Math.min(420, top[1]! + 34) : top[1]!;
        s.floors.push([top[0]!, wide]);
        s.say = s.streak >= 3 ? 'Perfect! Wider again' : 'Perfect!';
        rise(s.streak);
      } else {
        s.streak = 0;
        s.scraps.push([top[0]! + off / 2 + Math.sign(off) * (top[1]! / 2), s.score + 1, Math.abs(off), 0]);
        s.floors.push([top[0]! + off / 2, left]);
        s.say = left < 90 ? 'Careful now…' : '';
        thunk(1);
      }
      s.floors = s.floors.slice(-16);
      s.score += 1;
      s.x = s.way > 0 ? 60 : W - 60;
    },
    draw(s, dt, away) {
      t += dt;
      if (s) s.high += (s.score - s.high) * (1 - Math.exp(-dt * 7));
      glass.paint(dt, away, (g) => {
        const high = s ? s.high : 6;
        const sky = g.createLinearGradient(0, 0, 0, H);
        const dusk = clamp(high / 26);
        sky.addColorStop(0, `hsl(${250 - dusk * 10} 60% ${26 - dusk * 18}%)`);
        sky.addColorStop(1, `hsl(${20 + dusk * 230} 80% ${62 - dusk * 40}%)`);
        g.fillStyle = sky;
        g.fillRect(0, 0, W, H);
        for (let i = 0; i < 9; i++) {
          const cy = ((i * 211 + high * 30) % (H + 200)) - 100;
          g.fillStyle = 'rgba(255, 255, 255, 0.16)';
          g.beginPath();
          g.ellipse((i * 337 + t * 12) % (W + 300) - 150, cy, 120, 22, 0, 0, TAU);
          g.fill();
        }
        const y = (at: number): number => H - 160 - (at - Math.max(0, high - 4)) * TALL;
        for (let i = 0; i < 16; i++) {
          g.fillStyle = 'rgba(20, 10, 40, 0.55)';
          const tall = 90 + ((i * 73) % 170);
          g.fillRect(i * 84, y(0) + TALL - tall + 60, 74, tall + 900);
        }
        const floors = s?.floors ?? Array.from({ length: 9 }, (_, i) => [W / 2 + Math.sin(i * 1.7) * 14, 380 - i * 16]);
        const first = (s?.score ?? 8) - floors.length + 1;
        floors.forEach(([x, w], i) => floor(g, x!, y(first + i), w!, first + i));
        for (const [x, at, w, fell] of s?.scraps ?? []) {
          g.globalAlpha = clamp(1.4 - fell!);
          floor(g, x!, y(at!) + fell! * fell! * 900, w!, at!);
          g.globalAlpha = 1;
        }
        if (!s) return attract(g, W, H, 'TILT TOWER', '#ffcf6a', t);
        if (!s.over) {
          const fy = y(s.score + 1) - 12;
          g.strokeStyle = 'rgba(255, 255, 255, 0.6)';
          g.lineWidth = 4;
          g.beginPath();
          g.moveTo(s.x, 0);
          g.lineTo(s.x, fy);
          g.stroke();
          floor(g, s.x, fy, floors.at(-1)![1]!, s.score + 1);
        }
        topBar(g, W, String(s.score), s.streak > 1 ? `PERFECT ×${s.streak}` : '', 'FLOORS');
      });
    },
  }));
}

// ---- Step Riot: arrows rise to a beat of our own making; step on them as they cross the line --------

const BEAT = 60 / 128;
const STEPS_S = 62;
const WAYS = [['KeyA', 'ArrowLeft'], ['KeyS', 'ArrowDown'], ['KeyW', 'ArrowUp'], ['KeyD', 'ArrowRight']] as const;
const HUES = ['#ff5f9e', '#39d5ff', '#5cf08a', '#ffb52e'];
interface Steps extends Round {
  time: number;
  /** beat, which arrow, done (0 no, 1 hit, 2 missed) */
  notes: number[][];
  combo: number; most: number;
  /** For each arrow how lately it was hit, and how well the last step went. */
  lit: number[];
  judged: string;
  since: number;
}
/** The tune: a bass line, a lead and drums, written for this cabinet. */
function tune(): { stop(): void } | null {
  const volume = gainFor('music');
  const audio = volume > 0 ? audioContext() : null;
  if (!audio) return null;
  const out = audio.createGain();
  out.gain.value = volume * 0.5;
  out.connect(audio.destination);
  const from = audio.currentTime + 0.05;
  const note = (at: number, hz: number, long: number, wave: OscillatorType, loud: number, to?: number): void => {
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    osc.type = wave;
    osc.frequency.setValueAtTime(hz, from + at);
    if (to) osc.frequency.exponentialRampToValueAtTime(to, from + at + long);
    gain.gain.setValueAtTime(loud, from + at);
    gain.gain.exponentialRampToValueAtTime(0.001, from + at + long);
    osc.connect(gain).connect(out);
    osc.start(from + at);
    osc.stop(from + at + long);
  };
  const roots = [57, 53, 60, 55, 57, 62, 53, 52];
  const lead = [12, 15, 19, 15, 22, 19, 15, 10, 12, 19, 24, 22, 19, 15, 17, 14];
  const hz = (midi: number): number => 440 * 2 ** ((midi - 69) / 12);
  let made = 0;
  const bars = Math.ceil(STEPS_S / (BEAT * 4));
  // A bar or two ahead at a time.
  const more = (): void => {
    while (made < bars && made * BEAT * 4 < audio.currentTime - from + 3) {
      const root = roots[made % roots.length]!;
      for (let k = 0; k < 8; k++) {
        const at = (made * 4 + k / 2) * BEAT;
        note(at, hz(root - 24 + (k % 4 === 3 ? 12 : 0)), 0.2, 'sawtooth', 0.22);
        if (k % 2 === 0) note(at, 150, 0.16, 'sine', 0.8, 42);
        else note(at, 5200, 0.03, 'square', 0.05);
        if (k === 2 || k === 6) note(at, 320, 0.12, 'triangle', 0.35, 90);
        if (made > 1) note(at, hz(root + lead[(made * 3 + k) % lead.length]!), 0.22, 'square', 0.07);
      }
      made += 1;
    }
  };
  more();
  const timer = setInterval(more, 700);
  return {
    stop() {
      clearInterval(timer);
      out.gain.setTargetAtTime(0, audio.currentTime, 0.08);
      setTimeout(() => out.disconnect(), 600);
    },
  };
}
export function steps(kit: Kit, group: THREE.Group, offer: Offer): (t: number) => void {
  // The stage: four lit arrows in a steel floor, a rail behind, the screen beyond.
  kit.box(2.3, 0.18, 1.7, DARK, 0, 0.09, 0.55);
  kit.box(2.36, 0.05, 1.76, GOLD, 0, 0.16, 0.55);
  const pads = HUES.map((c, i) => {
    const material = glow(c, 0.5).clone();
    const [x, z] = [[-0.55, 0], [0, 0.5], [0, -0.5], [0.55, 0]][i]!;
    kit.box(0.5, 0.04, 0.46, CHROME, x!, 0.185, 0.55 + z!);
    const arrow = new THREE.Shape([[0, 0.17], [0.17, 0], [0.07, 0], [0.07, -0.16], [-0.07, -0.16], [-0.07, 0], [-0.17, 0]].map(([a, b]) => new THREE.Vector2(a, b)));
    const m = kit.mesh(new THREE.ShapeGeometry(arrow), material, x!, 0.208, 0.55 + z!);
    m.rotation.set(-Math.PI / 2, 0, [Math.PI / 2, Math.PI, 0, -Math.PI / 2][i]!);
    m.userData.live = true;
    return material;
  });
  for (const s of [-1, 1]) {
    kit.cylinder(0.03, 0.03, 1, CHROME, s * 0.7, 0.68, 1.32, 12);
    // Loudspeakers.
    kit.box(0.5, 2.5, 0.5, DARK, s * 1.0, 1.25, -0.6);
    for (const [y, r] of [[0.5, 0.2], [1.05, 0.2], [1.55, 0.13], [1.95, 0.1]] as const) {
      kit.mesh(new THREE.TorusGeometry(r, 0.025, 8, 28), glow(HUES[y > 1.3 ? 1 : 0]!, 1.2), s, y, -0.34);
      kit.cylinder(r * 0.8, r * 0.5, 0.05, DARK, s, y, -0.35, 24).rotation.x = Math.PI / 2;
    }
  }
  kit.cylinder(0.03, 0.03, 1.4, CHROME, 0, 1.18, 1.32, 12).rotation.z = Math.PI / 2;
  flatten(kit, [[-0.85, 0], [-0.4, 0], [-0.4, 1], [-0.5, 1.1], [-0.55, 2.5], [-0.85, 2.5]], 1.5, DARK);
  marquee(kit, 'STEP RIOT', '#ff5f9e', 2.4, 0.46, 0, 2.78, -0.5);
  const glass = glassOn(group, 1024, 832, 1.42, 0, 1.78, -0.47, -0.04);
  let t = 0;
  let music: { stop(): void } | null = null;
  const X = (i: number): number => 512 + (i - 1.5) * 170;
  const LINE = 150;
  const arrow = (g: G, x: number, y: number, way: number, colour: string, r = 58): void => {
    g.save();
    g.translate(x, y);
    g.rotate([-Math.PI / 2, Math.PI, 0, Math.PI / 2][way]!);
    g.beginPath();
    for (const [a, b] of [[0, -1], [1, 0], [0.42, 0], [0.42, 1], [-0.42, 1], [-0.42, 0], [-1, 0]] as const) g.lineTo(a * r, b * r);
    g.closePath();
    g.fillStyle = colour;
    g.fill();
    g.lineWidth = 7;
    g.strokeStyle = 'rgba(255, 255, 255, 0.85)';
    g.stroke();
    g.restore();
  };
  const chart = (): number[][] => {
    const notes: number[][] = [];
    let was = 0;
    for (let beat = 8; beat < STEPS_S / BEAT - 4; beat += beat < 40 ? 1 : 0.5) {
      const whole = Number.isInteger(beat);
      if (Math.random() > (whole ? 0.86 : 0.34)) continue;
      let way = Math.floor(Math.random() * 4);
      if (way === was) way = (way + 1 + Math.floor(Math.random() * 3)) % 4;
      was = way;
      notes.push([beat, way, 0]);
      if (beat > 70 && beat % 4 === 0 && Math.random() < 0.6) notes.push([beat, (way + 1 + Math.floor(Math.random() * 3)) % 4, 0]);
    }
    return notes;
  };
  offer(arcadeStand<Steps>('steps', 'Step Riot', {
    how: 'Press the arrow keys (or WASD) as each arrow crosses the line, to the beat. A long run of hits multiplies your points.',
    fresh: () => ({ score: 0, left: STEPS_S, over: false, say: 'Get ready…', time: 0, notes: chart(), combo: 0, most: 0, lit: [0, 0, 0, 0], judged: '', since: 9 }),
    place: { x: 0, z: 0.6, yaw: 0 },
    view: (host) => straightOn(glass.mesh, glass.w, glass.h, host.aspect(), host.below(), 1.08),
    play(on) {
      music?.stop();
      music = on ? tune() : null;
      duckMusic(on, 'steps');
    },
    tick(s, dt, hand) {
      s.time += dt;
      s.since += dt;
      s.lit = s.lit.map((v) => Math.max(0, v - dt * 4));
      const beat = s.time / BEAT;
      const judge = (words: string, points: number): void => {
        s.judged = words;
        s.since = 0;
        if (points) {
          s.combo += 1;
          s.most = Math.max(s.most, s.combo);
          s.score += points * Math.min(4, 1 + Math.floor(s.combo / 15));
        } else s.combo = 0;
        s.say = s.combo > 4 ? `${s.combo} in a row` : words;
      };
      WAYS.forEach((codes, way) => {
        if (!hand.tapped(...codes)) return;
        const n = s.notes.find((it) => !it[2] && it[1] === way && Math.abs(it[0]! - beat) * BEAT < 0.16);
        if (!n) return tock();
        const off = Math.abs(n[0]! - beat) * BEAT;
        n[2] = 1;
        s.lit[way] = 1;
        judge(off < 0.05 ? 'PERFECT' : off < 0.1 ? 'GREAT' : 'OK', off < 0.05 ? 50 : off < 0.1 ? 30 : 15);
        clack();
      });
      for (const n of s.notes) if (!n[2] && (beat - n[0]!) * BEAT > 0.17) {
        n[2] = 2;
        judge('MISS', 0);
      }
      s.notes = s.notes.filter((n) => n[0]! > beat - 3);
      if (s.left <= 0) s.over = true;
    },
    draw(s, dt, away) {
      t += dt;
      pads.forEach((p, i) => void (p.emissiveIntensity = s ? 0.35 + s.lit[i]! * 3 : 0.4 + 1.4 * Math.max(0, Math.sin(t * 4 - i * 1.6))));
      glass.paint(dt, away, (g) => {
        const beat = (s?.time ?? t) / BEAT;
        const pulse = 1 - (beat % 1);
        const ground = g.createRadialGradient(512, 420, 40, 512, 420, 700);
        ground.addColorStop(0, `hsl(${(beat * 6) % 360} 70% ${22 + pulse * 14}%)`);
        ground.addColorStop(1, '#080418');
        g.fillStyle = ground;
        g.fillRect(0, 0, 1024, 832);
        for (let i = 0; i < 12; i++) {
          g.save();
          g.translate(512, 420);
          g.rotate((i / 12) * TAU + t * 0.2);
          poly(g, 'rgba(255, 255, 255, 0.035)', 0, 0, 900, -90, 900, 90);
          g.restore();
        }
        for (let i = 0; i < 4; i++) {
          g.fillStyle = 'rgba(0, 0, 0, 0.3)';
          g.fillRect(X(i) - 78, 0, 156, 832);
          arrow(g, X(i), LINE, i, s && s.lit[i]! > 0 ? HUES[i]! : 'rgba(255, 255, 255, 0.14)', 58 + (s?.lit[i] ?? 0) * 12);
        }
        const notes = s?.notes ?? Array.from({ length: 8 }, (_, i) => [Math.floor(beat) + i, (Math.floor(beat) + i) * 7 % 4, 0]);
        for (const [when, way, done] of notes) {
          const y = LINE + (when! - beat) * 190;
          if (done === 1 || y > 900 || y < -80) continue;
          g.globalAlpha = done === 2 ? 0.3 : 1;
          arrow(g, X(way!), y, way!, HUES[way!]!);
          g.globalAlpha = 1;
        }
        if (!s) return attract(g, 1024, 832, 'STEP RIOT', '#ff9ec6', t);
        if (s.since < 0.6) caption(g, s.judged, 512, 440, 84 + (0.6 - s.since) * 40, s.judged === 'MISS' ? '#ff5f7a' : '#ffe58a');
        if (s.combo > 4) caption(g, `${s.combo}`, 512, 520, 74, '#7ff3ff');
        caption(g, `${Math.round(s.score)}`, 28, 780, 54, '#ffffff', 'left');
      });
    },
  }));
  return () => {};
}
