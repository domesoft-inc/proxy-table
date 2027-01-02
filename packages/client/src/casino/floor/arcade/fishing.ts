// Lantern Lagoon: a tin robot fishes from a rowboat by night. The boat goes left and right, the lamp on
// the line up and down; up to three fish hang on it, worth more together, until they are hauled aboard.
import * as THREE from 'three';
import { plop, blip, deny, rise } from '../../sound.js';
import { GOLD, WOOD, glow, paint, type Kit } from '../kit.js';
import type { Offer } from '../play.js';
import { arcadeStand, type Round } from './cabin.js';
import { TAU, attract, bulbs, caption, clamp, glassOn, halo, marquee, topBar } from './shell.js';

const W = 1440;
const H = 900;
const TOP = 230;
const BED = H - 46;
const SECONDS = 75;
/** What swims, from the shallows down: points, speed, size, colour, how deep. */
const FISH = [
  { points: 5, speed: 90, r: 20, colour: '#7ff3ff', from: 300, to: 480 },
  { points: 10, speed: 130, r: 25, colour: '#ffb45e', from: 420, to: 640 },
  { points: 20, speed: 170, r: 30, colour: '#ff7bd8', from: 580, to: 800 },
  { points: 40, speed: 235, r: 22, colour: '#ffe65e', from: 690, to: 830 },
] as const;
const JELLY = 4;
const EEL = 5;
const CRATE = 6;

interface Pond extends Round {
  boat: number;
  lamp: number;
  lines: number;
  /** kind, x, y, way, phase */
  swim: number[][];
  hung: number[];
  shock: number;
  spawn: number;
  /** What was just won, where, and how long ago. */
  pop: number[];
}

const reach = (s: Pond): [number, number] => [s.boat + 92, s.lamp];

export function fishing(kit: Kit, group: THREE.Group, offer: Offer): (t: number) => void {
  // A boathouse front, with the lagoon for its window.
  const plank = paint('#23405a', 0.7);
  kit.box(3.5, 0.75, 0.9, WOOD, 0, 0.375, -0.1);
  kit.box(3.6, 0.07, 1, GOLD, 0, 0.78, -0.1);
  kit.box(3.5, 2.4, 0.3, plank, 0, 1.98, -0.45);
  for (const s of [-1, 1]) {
    kit.cylinder(0.13, 0.15, 3.3, WOOD, s * 1.68, 1.65, 0.12, 14);
    kit.cylinder(0.17, 0.17, 0.1, GOLD, s * 1.68, 3.3, 0.12, 14);
    kit.mesh(new THREE.TorusGeometry(0.2, 0.05, 10, 24), paint(s < 0 ? '#e8364f' : '#fff6e0', 0.6), s * 1.68, 2.3, 0.28);
    kit.ball(0.13, glow('#ffd98a', 1.8), s * 1.68, 3.48, 0.12);
  }
  marquee(kit, 'LANTERN LAGOON', '#7ff3ff', 3, 0.5, 0, 3.42, -0.1);
  bulbs(kit, [-1.5, 3.1, -0.05], [1.5, 3.1, -0.05], 21);
  const glass = glassOn(group, W, H, 3.05, 0, 1.92, -0.27);
  kit.box(3.17, 2.03, 0.04, GOLD, 0, 1.92, -0.305);
  const rod = kit.cylinder(0.012, 0.025, 1.1, paint('#c98f34', 0.4), 0.9, 1.15, 0.25, 8);
  rod.rotation.x = 0.9;

  let t = 0;
  const stars = Array.from({ length: 90 }, () => [Math.random() * W, Math.random() * (TOP - 30), Math.random() * 1.8 + 0.4, Math.random() * 6]);
  const weed = Array.from({ length: 26 }, (_, i) => [i * 58 + Math.random() * 40, 50 + Math.random() * 130, Math.random() * 6]);
  const dust = Array.from({ length: 60 }, () => [Math.random() * W, TOP + Math.random() * (BED - TOP), Math.random() * 2 + 0.6]);

  function creature(g: CanvasRenderingContext2D, kind: number, x: number, y: number, way: number, phase: number, tilt = 0): void {
    g.save();
    g.translate(x, y);
    g.rotate(tilt);
    g.scale(way, 1);
    if (kind < 4) {
      const { r, colour } = FISH[kind]!;
      halo(g, 0, 0, r * 2.6, colour);
      const wag = Math.sin(phase * 9) * r * 0.35;
      const skin = g.createLinearGradient(0, -r, 0, r);
      skin.addColorStop(0, colour);
      skin.addColorStop(1, '#1d2a5a');
      g.fillStyle = skin;
      g.beginPath();
      g.moveTo(r * 1.5, 0);
      g.quadraticCurveTo(r * 0.4, -r * 1.15, -r * 1.1, 0);
      g.lineTo(-r * 1.9, -r * 0.7 + wag);
      g.lineTo(-r * 1.65, wag * 0.5);
      g.lineTo(-r * 1.9, r * 0.7 + wag);
      g.lineTo(-r * 1.1, 0);
      g.quadraticCurveTo(r * 0.4, r * 1.15, r * 1.5, 0);
      g.fill();
      g.strokeStyle = 'rgba(255, 255, 255, 0.5)';
      g.lineWidth = 2;
      for (const k of [-0.5, 0, 0.5]) {
        g.beginPath();
        g.arc(r * k - r * 0.3, 0, r * 0.42, -0.9, 0.9);
        g.stroke();
      }
      if (kind === 3) {
        // The rare one wears a little crown of spines.
        g.fillStyle = '#fffbe0';
        for (const k of [-0.3, 0.1, 0.5]) g.fillRect(r * k, -r * 1.15, 4, r * 0.5);
      }
      g.fillStyle = '#ffffff';
      g.beginPath();
      g.arc(r * 0.85, -r * 0.18, r * 0.22, 0, TAU);
      g.fill();
      g.fillStyle = '#0a0a20';
      g.beginPath();
      g.arc(r * 0.92, -r * 0.18, r * 0.11, 0, TAU);
      g.fill();
    } else if (kind === JELLY) {
      const breathe = 1 + Math.sin(phase * 4) * 0.12;
      halo(g, 0, 10, 80, '#b46bff');
      g.strokeStyle = 'rgba(200, 140, 255, 0.8)';
      g.lineWidth = 4;
      for (let i = -3; i <= 3; i++) {
        g.beginPath();
        g.moveTo(i * 9, 6);
        for (let k = 1; k < 6; k++) g.lineTo(i * 9 + Math.sin(phase * 5 + k + i) * 7, 6 + k * 14);
        g.stroke();
      }
      g.fillStyle = 'rgba(190, 120, 255, 0.85)';
      g.beginPath();
      g.ellipse(0, 6, 38 * breathe, 34 / breathe, 0, Math.PI, 0);
      g.closePath();
      g.fill();
      g.fillStyle = 'rgba(255, 255, 255, 0.5)';
      g.beginPath();
      g.ellipse(-12, -12, 9, 5, -0.5, 0, TAU);
      g.fill();
    } else if (kind === EEL) {
      g.lineCap = 'round';
      for (const [wide, colour] of [[30, '#0f3a2c'], [20, '#2fae6e'], [6, '#b8ffd0']] as const) {
        g.strokeStyle = colour;
        g.lineWidth = wide;
        g.beginPath();
        for (let k = 0; k <= 12; k++) g.lineTo(60 - k * 17, Math.sin(phase * 7 - k * 0.7) * k * 2.2);
        g.stroke();
      }
      g.fillStyle = '#ff4a5e';
      g.beginPath();
      g.arc(62, -6, 6, 0, TAU);
      g.fill();
      g.fillStyle = '#ffffff';
      for (let k = 0; k < 4; k++) g.fillRect(56 + k * 6, 6, 3, 9);
    } else {
      g.fillStyle = '#8a5a2a';
      g.fillRect(-26, -22, 52, 44);
      g.strokeStyle = '#ffd98a';
      g.lineWidth = 5;
      g.strokeRect(-26, -22, 52, 44);
      caption(g, '+1', 0, 2, 26, '#ffe58a');
    }
    g.restore();
  }

  // What does not move, painted once.
  const still = document.createElement('canvas');
  function scenery(): HTMLCanvasElement {
    if (still.width === W) return still;
    still.width = W;
    still.height = H;
    const g = still.getContext('2d')!;
    const night = g.createLinearGradient(0, 0, 0, TOP);
    night.addColorStop(0, '#0b0a2a');
    night.addColorStop(1, '#4a2a6a');
    g.fillStyle = night;
    g.fillRect(0, 0, W, TOP);
    halo(g, W - 210, 92, 130, '#ffe9a8');
    g.fillStyle = '#fff3cf';
    g.beginPath();
    g.arc(W - 210, 92, 48, 0, TAU);
    g.fill();
    // Hills far off.
    g.fillStyle = '#1b1440';
    g.beginPath();
    g.moveTo(0, TOP);
    for (let x = 0; x <= W; x += 40) g.lineTo(x, TOP - 34 - Math.sin(x * 0.006) * 22 - Math.sin(x * 0.017 + 2) * 12);
    g.lineTo(W, TOP);
    g.fill();
    const deep = g.createLinearGradient(0, TOP, 0, H);
    deep.addColorStop(0, '#1d6f92');
    deep.addColorStop(0.45, '#123a6b');
    deep.addColorStop(1, '#070d2c');
    g.fillStyle = deep;
    g.fillRect(0, TOP, W, H - TOP);
    g.fillStyle = '#0a1230';
    g.beginPath();
    g.moveTo(0, H);
    for (let x = 0; x <= W; x += 30) g.lineTo(x, BED - Math.sin(x * 0.011) * 16 - Math.sin(x * 0.03) * 7);
    g.lineTo(W, H);
    g.fill();
    return still;
  }

  function sea(g: CanvasRenderingContext2D, s: Pond | null): void {
    g.drawImage(scenery(), 0, 0);
    for (const [x, y, r, p] of stars as [number, number, number, number][]) {
      g.fillStyle = `rgba(255, 250, 225, ${0.5 + 0.5 * Math.sin(t * 2 + p)})`;
      if (y < TOP - 75) g.fillRect(x, y, r * 1.6, r * 1.6);
    }
    // Moonlight, let down through the water.
    for (let i = 0; i < 6; i++) {
      const x = 180 + i * 230 + Math.sin(t * 0.3 + i) * 50;
      const ray = g.createLinearGradient(0, TOP, 0, TOP + 520);
      ray.addColorStop(0, 'rgba(190, 240, 255, 0.13)');
      ray.addColorStop(1, 'rgba(190, 240, 255, 0)');
      g.fillStyle = ray;
      g.beginPath();
      g.moveTo(x, TOP);
      g.lineTo(x + 70, TOP);
      g.lineTo(x - 60, TOP + 520);
      g.lineTo(x - 210, TOP + 520);
      g.fill();
    }
    g.fillStyle = 'rgba(200, 240, 255, 0.35)';
    for (const [x, y, r] of dust as [number, number, number][]) g.fillRect((x + t * 8) % W, y + Math.sin(t + x) * 6, r, r);
    g.lineCap = 'round';
    for (const [x, tall, p] of weed as [number, number, number][]) {
      g.strokeStyle = '#1c6b55';
      g.lineWidth = 9;
      g.beginPath();
      g.moveTo(x, H);
      g.quadraticCurveTo(x + Math.sin(t + p) * 22, H - tall * 0.6, x + Math.sin(t * 1.1 + p) * 38, H - tall);
      g.stroke();
    }
    for (const [kind, x, y, way, phase] of s?.swim ?? []) creature(g, kind!, x!, y!, way!, phase! + t);
  }

  function boat(g: CanvasRenderingContext2D, s: Pond): void {
    const y = TOP - 4 + Math.sin(t * 1.6) * 4;
    g.save();
    g.translate(s.boat, y);
    g.rotate(Math.sin(t * 1.3) * 0.025);
    // The robot: a kettle of a body, a dome with one round eye.
    g.fillStyle = '#8fa3b8';
    g.beginPath();
    g.roundRect(-34, -84, 52, 62, 14);
    g.fill();
    g.fillStyle = '#5f7389';
    g.fillRect(-34, -52, 52, 6);
    g.fillStyle = '#b9cadb';
    g.beginPath();
    g.arc(-8, -84, 27, Math.PI, 0);
    g.fill();
    g.fillStyle = '#1b2436';
    g.beginPath();
    g.arc(0, -92, 12, 0, TAU);
    g.fill();
    g.fillStyle = s.shock > 0 ? '#ff4a5e' : '#7dffb0';
    g.beginPath();
    g.arc(2, -91, 6, 0, TAU);
    g.fill();
    g.strokeStyle = '#5f7389';
    g.lineWidth = 4;
    g.beginPath();
    g.moveTo(-8, -110);
    g.lineTo(-8, -126);
    g.stroke();
    g.fillStyle = '#ff8a1e';
    g.beginPath();
    g.arc(-8, -130, 6, 0, TAU);
    g.fill();
    g.strokeStyle = '#8fa3b8';
    g.lineWidth = 10;
    g.beginPath();
    g.moveTo(10, -60);
    g.lineTo(34, -50);
    g.stroke();
    g.strokeStyle = '#d9a35a';
    g.lineWidth = 6;
    g.beginPath();
    g.moveTo(28, -46);
    g.quadraticCurveTo(66, -92, 92, -88);
    g.stroke();
    const hull = g.createLinearGradient(0, -26, 0, 26);
    hull.addColorStop(0, '#c4552f');
    hull.addColorStop(1, '#5a1f1a');
    g.fillStyle = hull;
    g.beginPath();
    g.moveTo(-96, -26);
    g.lineTo(78, -26);
    g.quadraticCurveTo(66, 22, 30, 24);
    g.lineTo(-58, 24);
    g.quadraticCurveTo(-90, 18, -96, -26);
    g.fill();
    g.fillStyle = '#ffd98a';
    g.fillRect(-98, -30, 180, 8);
    g.restore();
    const [x, lampY] = reach(s);
    g.strokeStyle = 'rgba(255, 255, 255, 0.8)';
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(x, y - 88);
    g.lineTo(x, lampY - 18);
    g.stroke();
    s.hung.forEach((kind, i) => creature(g, kind, x + (i - 1) * 14, lampY + 34 + i * 26, 1, t, -1.45 + Math.sin(t * 6 + i) * 0.15));
    const light = g.createRadialGradient(x, lampY, 4, x, lampY, 130);
    light.addColorStop(0, 'rgba(255, 220, 130, 0.65)');
    light.addColorStop(1, 'rgba(255, 220, 130, 0)');
    g.fillStyle = light;
    g.fillRect(x - 130, lampY - 130, 260, 260);
    g.fillStyle = '#3a2a18';
    g.fillRect(x - 11, lampY - 18, 22, 6);
    g.fillStyle = s.shock > 0 && t % 0.1 < 0.05 ? '#ffffff' : '#ffd25e';
    g.beginPath();
    g.roundRect(x - 10, lampY - 13, 20, 24, 7);
    g.fill();
    g.strokeStyle = '#dfe8f2';
    g.lineWidth = 4;
    g.beginPath();
    g.arc(x + 5, lampY + 18, 8, -0.4, Math.PI);
    g.stroke();
  }

  offer(arcadeStand<Pond>('fishing', 'Lantern Lagoon', {
    how: 'A and D row the boat, the mouse (or W and S) moves the lamp. Hang up to three fish, then bring them to the surface: two together pay double, three pay triple. Mind the jellyfish and the eels.',
    fresh: () => ({ score: 0, left: SECONDS, over: false, say: 'Three lines', boat: W / 2, lamp: TOP + 60, lines: 3, swim: [[0, 300, 360, 1, 0]], hung: [], shock: 0, spawn: 0, pop: [0, 0, 0, 9] }),
    place: { x: 0, z: 1.5, yaw: 0 },
    view: (host) => glass.view(host),
    tick(s, dt, hand) {
      const p = glass.under(hand.at);
      s.boat = clamp(s.boat + hand.x * 330 * dt, 110, W - 130);
      const want = hand.y ? s.lamp - hand.y * 420 * dt : p ? p.y : s.lamp;
      const pull = 520 - s.hung.length * 70;
      if (s.shock <= 0) s.lamp += clamp(clamp(want, TOP - 20, BED - 20) - s.lamp, -pull * dt, pull * dt);
      s.shock = Math.max(0, s.shock - dt);
      s.pop[3]! += dt;
      s.spawn -= dt;
      if (s.spawn <= 0) {
        s.spawn = 0.5 + Math.random() * 0.45;
        const r = Math.random();
        const late = 1 - s.left / SECONDS;
        const kind = r < 0.13 + late * 0.07 ? JELLY : r < 0.21 + late * 0.08 ? EEL : r < 0.225 && s.lines < 3 ? CRATE : r < 0.55 ? 0 : r < 0.78 ? 1 : r < 0.95 ? 2 : 3;
        const way = Math.random() < 0.5 ? 1 : -1;
        const f = FISH[kind as 0];
        const [from, to] = kind < 4 ? [f.from, f.to] : kind === CRATE ? [500, 760] : [320, 780];
        if (s.swim.length < 26) s.swim.push([kind, way > 0 ? -80 : W + 80, from + Math.random() * (to - from), way, Math.random() * 6]);
      }
      const [x, y] = reach(s);
      s.swim = s.swim.filter((f) => {
        const kind = f[0]!;
        f[1]! += f[3]! * (kind < 4 ? FISH[kind]!.speed : kind === EEL ? 200 : 70) * dt;
        if (kind === JELLY) f[2]! += Math.sin(t * 1.4 + f[4]!) * 40 * dt;
        // An eel comes for what hangs on the line.
        if (kind === EEL && s.hung.length) f[2]! += clamp(y + 40 - f[2]!, -70 * dt, 70 * dt);
        if (f[1]! < -120 || f[1]! > W + 120) return false;
        const near = Math.hypot(f[1]! - x, f[2]! - y);
        if (kind < 4) {
          if (near > FISH[kind]!.r + 16 || s.hung.length >= 3 || s.shock > 0) return true;
          s.hung.push(kind);
          plop();
          s.say = s.hung.length === 3 ? 'Full: haul them up!' : 'Got one';
          return false;
        }
        if (kind === CRATE && near < 44) {
          s.lines = Math.min(3, s.lines + 1);
          s.say = 'A spare line!';
          rise(3);
          return false;
        }
        if (kind === JELLY && near < 52 && s.shock <= 0) {
          s.lines -= 1;
          s.hung = [];
          s.shock = 0.9;
          s.say = s.lines ? `Zapped! ${s.lines} line${s.lines === 1 ? '' : 's'} left` : 'Out of line';
          deny();
        }
        if (kind === EEL && s.hung.length && Math.abs(f[1]! + f[3]! * 60 - x) < 34 && Math.abs(f[2]! - y - 40) < 52) {
          s.hung.pop();
          s.say = 'The eel took one!';
          deny();
        }
        return true;
      });
      if (s.hung.length && s.lamp < TOP + 26) {
        const worth = s.hung.reduce((sum, k) => sum + FISH[k]!.points, 0) * s.hung.length;
        s.score += worth;
        s.pop = [worth, x, TOP - 60, 0];
        s.say = s.hung.length > 1 ? `${s.hung.length} at once: +${worth}` : `+${worth}`;
        if (s.hung.length > 1) rise(s.hung.length * 2);
        else blip();
        s.hung = [];
      }
      if (s.left <= 0 || s.lines <= 0) s.over = true;
    },
    draw(s, dt, away) {
      t += dt;
      glass.paint(dt, away, (g) => {
        sea(g, s);
        g.fillStyle = 'rgba(190, 240, 255, 0.5)';
        for (let x = 0; x < W; x += 60) g.fillRect(x + Math.sin(t + x) * 8, TOP - 2 + Math.sin(t * 2 + x * 0.05) * 3, 44, 3);
        boat(g, s ?? { boat: W * 0.4 + Math.sin(t * 0.3) * 150, lamp: 480 + Math.sin(t * 0.7) * 130, hung: [], shock: 0 } as unknown as Pond);
        if (!s) return attract(g, W, H, 'LANTERN LAGOON', '#7ff3ff', t);
        if (s.pop[3]! < 1.2) caption(g, `+${s.pop[0]}`, s.pop[1]!, s.pop[2]! - s.pop[3]! * 50, 54, '#ffe58a');
        topBar(g, W, String(Math.round(s.score)), `${Math.ceil(Math.max(0, s.left))}`, `Lines ${'●'.repeat(clamp(s.lines, 0, 3))}`);
      });
    },
  }));
  return () => {};
}
