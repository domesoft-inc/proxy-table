// Dragon Barrow: a shooting gallery in a Nordic tomb, after Skyrim. The dead climb out of the dark; put
// them back before they reach you, with arrows and, now and then, a shout.
import type * as THREE from 'three';
import { clack, deny, explosion, flick, rise, strike } from '../../sound.js';
import type { Kit } from '../kit.js';
import type { Offer } from '../play.js';
import { arcadeStand, type Round } from './cabin.js';
import { TAU, attract, caption, clamp, topBar, upright, halo } from './shell.js';

const W = 1280;
const H = 800;
const SHELLS = 8;
/** How many must fall before you can shout. */
const BREATH = 8;
/** Draugr, bat, frost wraith, dragon, and the lost adventurer, who is not to be shot: points and hits. */
const KIND = [{ points: 10, hp: 1, r: 62 }, { points: 15, hp: 1, r: 46 }, { points: 20, hp: 1, r: 60 }, { points: 60, hp: 5, r: 96 }, { points: -30, hp: 1, r: 52 }] as const;
interface Crypt extends Round {
  /** kind, x, y, how near (0 to 1), hits left, phase, flash */
  foes: number[][];
  hearts: number;
  shells: number;
  load: number;
  aim: number[];
  flash: number;
  next: number;
  time: number;
  /** Breath gathered for a shout, and how long since the last one. */
  breath: number;
  shout: number;
  /** x, y, age, points */
  marks: number[][];
}

export function crypt(kit: Kit, group: THREE.Group, offer: Offer): void {
  const glass = upright(kit, group, 'DRAGON BARROW', '#8fe8ff', '#2c343c');
  let t = 0;
  const stones = Array.from({ length: 90 }, (_, i) => [(i % 15) * 88 - 20 + Math.random() * 14, Math.floor(i / 15) * 62 + Math.random() * 10, Math.random()]);

  function foe(g: CanvasRenderingContext2D, [kind, x, y, near, , p, flash]: number[]): void {
    const size = 0.35 + near! * 1.15;
    g.save();
    g.translate(x!, y!);
    g.scale(size, size);
    g.globalAlpha = clamp(near! * 6);
    const tone = (c: string): string => (flash! > 0 ? '#ffffff' : c);
    const sway = Math.sin(t * 5 + p!);
    if (kind === 0) {
      g.strokeStyle = tone('#8fa3a0');
      g.lineCap = 'round';
      g.lineWidth = 9;
      g.beginPath();
      for (const s of [-1, 1]) {
        g.moveTo(0, -20);
        g.lineTo(s * 38, 2);
        g.lineTo(s * 46, -34 - sway * s * 10);
        g.moveTo(0, 42);
        g.lineTo(s * 16, 92);
      }
      g.moveTo(0, -30);
      g.lineTo(0, 44);
      for (let i = 0; i < 4; i++) {
        g.moveTo(-22 + i * 3, -12 + i * 13);
        g.lineTo(22 - i * 3, -12 + i * 13);
      }
      g.stroke();
      g.fillStyle = tone('#a9b8b2');
      g.beginPath();
      g.arc(0, -56, 28, 0, TAU);
      g.fill();
      g.fillRect(-15, -40, 30, 18);
      // An old horned helm, a grey beard and an axe.
      g.fillStyle = tone('#5a5348');
      g.beginPath();
      g.arc(0, -62, 31, Math.PI, 0);
      g.fill();
      for (const s of [-1, 1]) {
        g.beginPath();
        g.moveTo(s * 26, -70);
        g.quadraticCurveTo(s * 56, -78, s * 48, -112);
        g.quadraticCurveTo(s * 40, -84, s * 22, -84);
        g.fill();
      }
      g.fillStyle = tone('#d5dcd8');
      g.beginPath();
      g.moveTo(-18, -38);
      g.lineTo(18, -38);
      g.lineTo(0, 0);
      g.fill();
      g.strokeStyle = '#6b4426';
      g.lineWidth = 7;
      g.beginPath();
      g.moveTo(46, 10);
      g.lineTo(50, -84);
      g.stroke();
      g.fillStyle = tone('#c3ccd4');
      g.beginPath();
      g.moveTo(50, -86);
      g.quadraticCurveTo(92, -86, 82, -44);
      g.lineTo(50, -58);
      g.fill();
      eyes(g, -56, 11, 7, '#6fe6ff');
    } else if (kind === 1) {
      g.fillStyle = tone('#5a3a7a');
      const flap = Math.sin(t * 16 + p!) * 26;
      g.beginPath();
      g.moveTo(0, -14);
      g.quadraticCurveTo(-40, -50 + flap, -92, -18 + flap);
      g.quadraticCurveTo(-60, -4 + flap * 0.4, -46, 20);
      g.lineTo(0, 16);
      g.lineTo(46, 20);
      g.quadraticCurveTo(60, -4 + flap * 0.4, 92, -18 + flap);
      g.quadraticCurveTo(40, -50 + flap, 0, -14);
      g.fill();
      g.beginPath();
      g.arc(0, 0, 25, 0, TAU);
      g.fill();
      eyes(g, -4, 9, 6, '#ffd23f');
    } else if (kind === 2) {
      const veil = g.createLinearGradient(0, -80, 0, 90);
      veil.addColorStop(0, tone('#dff6ff'));
      veil.addColorStop(1, 'rgba(120, 200, 255, 0)');
      g.fillStyle = veil;
      g.beginPath();
      g.moveTo(-46, 86);
      g.quadraticCurveTo(-56, -84, 0, -84);
      g.quadraticCurveTo(56, -84, 46, 86);
      for (let i = 0; i < 4; i++) g.lineTo(34 - i * 23, i % 2 ? 90 : 58 + sway * 8);
      g.fill();
      eyes(g, -34, 15, 11, '#16324a');
    } else if (kind === 3) {
      g.fillStyle = tone('#4a5562');
      for (const s of [-1, 1]) {
        g.beginPath();
        g.moveTo(s * 20, -20);
        g.lineTo(s * 130, -92 + sway * 8);
        g.lineTo(s * 116, 0);
        g.lineTo(s * 92, -12);
        g.lineTo(s * 76, 30);
        g.lineTo(s * 24, 30);
        g.fill();
        g.beginPath();
        g.moveTo(s * 14, -74);
        g.lineTo(s * 44, -120);
        g.lineTo(s * 38, -62);
        g.fill();
      }
      g.beginPath();
      g.ellipse(0, 16, 56, 72, 0, 0, TAU);
      g.fill();
      g.fillStyle = tone('#66737f');
      g.beginPath();
      g.arc(0, -54, 42, 0, TAU);
      g.fill();
      eyes(g, -60, 16, 10, '#ff3d3d');
      g.fillStyle = '#f6f0dc';
      for (const s of [-1, 1]) g.fillRect(s * 14 - 4, -36, 8, 18);
    } else {
      // The adventurer with the lantern, waving.
      g.fillStyle = tone('#3f7ac0');
      g.fillRect(-20, -14, 40, 56);
      g.fillStyle = tone('#f0c8a0');
      g.beginPath();
      g.arc(0, -36, 24, 0, TAU);
      g.fill();
      g.fillStyle = '#7a3d1c';
      g.beginPath();
      g.arc(0, -42, 25, Math.PI, 0);
      g.fill();
      eyes(g, -34, 9, 4, '#1a1a22');
      halo(g, 41, -20 + sway * 10, 70, '#ffd25e');
      g.fillStyle = '#ffd25e';
      g.fillRect(30, -34 + sway * 10, 22, 28);
      caption(g, 'HELP!', 0, -86, 28, '#ffe58a');
    }
    g.restore();
  }
  function eyes(g: CanvasRenderingContext2D, y: number, apart: number, r: number, colour: string): void {
    for (const s of [-1, 1]) {
      halo(g, s * apart, y, r * 3, colour);
      g.fillStyle = colour;
      g.beginPath();
      g.arc(s * apart, y, r, 0, TAU);
      g.fill();
    }
  }

  offer(arcadeStand<Crypt>('crypt', 'Dragon Barrow', {
    how: 'Point and click to shoot. Press Space, or click below the floor, to reload. Every eight you put down, W is a shout that throws the rest back. Do not shoot the lost adventurer with the lantern.',
    fresh: () => ({ score: 0, left: 60, over: false, say: 'Watch the dark', foes: [], hearts: 5, shells: SHELLS, load: 0, aim: [W / 2, H / 2], flash: 0, next: 0.8, time: 0, breath: 0, shout: 9, marks: [] }),
    place: { x: 0, z: 1.15, yaw: 0 },
    view: (host) => glass.view(host),
    tick(s, dt, hand) {
      s.time += dt;
      s.flash = Math.max(0, s.flash - dt * 7);
      const p = glass.under(hand.at);
      if (p) s.aim = [p.x, p.y];
      s.next -= dt;
      if (s.next <= 0 && s.foes.length < 9) {
        s.next = Math.max(0.42, 1.15 - s.time * 0.013) * (0.7 + Math.random() * 0.6);
        const r = Math.random();
        const kind = s.time > 18 && r < 0.07 ? 3 : r < 0.17 ? 4 : r < 0.36 ? 1 : r < 0.55 && s.time > 8 ? 2 : 0;
        s.foes.push([kind, 150 + Math.random() * (W - 300), kind === 1 ? 180 + Math.random() * 160 : kind === 3 ? 330 : 420 + Math.random() * 50, 0.02, KIND[kind].hp, Math.random() * 6, 0]);
        s.foes.sort((a, b) => a[3]! - b[3]!);
      }
      if (s.load > 0 && (s.load -= dt) <= 0) s.shells = SHELLS;
      const reload = (): void => {
        if (s.load > 0 || s.shells === SHELLS) return;
        s.load = 0.55;
        clack();
      };
      if (hand.tapped('Space')) reload();
      if (hand.press && s.load <= 0) {
        const [x, y] = s.aim as [number, number];
        if (y > H - 80) reload();
        else if (!s.shells) {
          deny();
          s.say = 'Reload!';
        } else {
          s.shells -= 1;
          s.flash = 1;
          strike(0.8);
          // The nearest one is in front.
          const hit = [...s.foes].reverse().find((f) => Math.hypot(f[1]! - x, f[2]! - y) < KIND[f[0]! as 0].r * (0.35 + f[3]! * 1.15) * 1.05);
          if (hit) {
            hit[4]! -= 1;
            hit[6] = 0.1;
            if (hit[4]! <= 0) {
              const { points } = KIND[hit[0]! as 0];
              // A long shot is worth more.
              const worth = points > 0 ? Math.round(points * (hit[3]! < 0.35 ? 1.5 : 1)) : points;
              s.score = Math.max(0, s.score + worth);
              s.marks.push([hit[1]!, hit[2]!, 0, worth]);
              s.say = worth > 0 ? `+${worth}` : 'Not the adventurer!';
              if (worth > 0 && (s.breath = Math.min(BREATH, s.breath + 1)) === BREATH) s.say = 'Shout ready: W';
              if (worth < 0) deny();
              else if (hit[0] === 3) rise(6);
              else flick();
            }
          }
          if (!s.shells) s.say = 'Reload!';
        }
      }
      s.shout += dt;
      if (hand.tapped('KeyW', 'ArrowUp') && s.breath >= BREATH) {
        s.breath = 0;
        s.shout = 0;
        explosion();
        for (const f of s.foes) {
          if (f[0] === 4 || f[4]! <= 0) continue;
          f[3] = Math.max(0.05, f[3]! - 0.6);
          f[4]! -= 1;
          f[6] = 0.25;
          if (f[4]! > 0) continue;
          s.score += KIND[f[0]! as 0].points;
          s.marks.push([f[1]!, f[2]!, 0, KIND[f[0]! as 0].points]);
        }
        s.say = 'The barrow shakes!';
      }
      s.foes = s.foes.filter((f) => {
        f[6] = Math.max(0, f[6]! - dt);
        if (f[4]! <= 0) return false;
        f[3]! += dt * ([0.26, 0.34, 0.28, 0.14, 0.24][f[0]!]! + s.time * 0.0022);
        f[1]! += Math.sin(s.time * 2 + f[5]!) * (f[0] === 1 ? 190 : f[0] === 2 ? 90 : 14) * dt;
        f[2]! += (f[0] === 1 ? Math.cos(s.time * 3 + f[5]!) * 90 : 16) * dt;
        if (f[3]! < 1) return true;
        if (f[0] === 4) {
          s.score += 20;
          s.say = 'Safe! +20';
          s.marks.push([f[1]!, f[2]!, 0, 20]);
          return false;
        }
        s.hearts -= 1;
        s.flash = 0;
        s.say = s.hearts ? 'Ouch!' : 'The barrow keeps you';
        explosion();
        if (s.hearts <= 0) s.over = true;
        return false;
      });
      for (const m of s.marks) m[2]! += dt;
      s.marks = s.marks.filter((m) => m[2]! < 0.9);
      if (s.left <= 0) s.over = true;
    },
    draw(s, dt, away) {
      t += dt;
      glass.paint(dt, away, (g) => {
        g.fillStyle = '#141a1c';
        g.fillRect(0, 0, W, H);
        for (const [x, y, d] of stones as [number, number, number][]) {
          g.fillStyle = `rgb(${34 + d * 16}, ${42 + d * 16}, ${44 + d * 14})`;
          g.fillRect(x, y, 80, 54);
        }
        // Three arches into the dark, with a torch between each two.
        for (let i = 0; i < 3; i++) {
          const x = 220 + i * 420;
          g.fillStyle = '#3f4a48';
          g.beginPath();
          g.arc(x, 260, 168, Math.PI, 0);
          g.lineTo(x + 168, 500);
          g.lineTo(x - 168, 500);
          g.fill();
          g.fillStyle = '#04070a';
          g.beginPath();
          g.arc(x, 264, 142, Math.PI, 0);
          g.lineTo(x + 142, 500);
          g.lineTo(x - 142, 500);
          g.fill();
        }
        const ground = g.createLinearGradient(0, 480, 0, H);
        ground.addColorStop(0, '#1b2422');
        ground.addColorStop(1, '#4a5a50');
        g.fillStyle = ground;
        g.fillRect(0, 490, W, H - 490);
        g.strokeStyle = 'rgba(0, 0, 0, 0.35)';
        g.lineWidth = 4;
        for (let i = -8; i <= 8; i++) {
          g.beginPath();
          g.moveTo(W / 2 + i * 70, 490);
          g.lineTo(W / 2 + i * 220, H);
          g.stroke();
        }
        for (const x of [430, 850]) {
          const lick = Math.sin(t * 13 + x) * 6 + Math.sin(t * 21) * 4;
          const light = g.createRadialGradient(x, 200, 6, x, 200, 260);
          light.addColorStop(0, 'rgba(255, 150, 60, 0.6)');
          light.addColorStop(1, 'rgba(255, 150, 60, 0)');
          g.fillStyle = light;
          g.fillRect(x - 260, 0, 520, 480);
          g.fillStyle = '#5a3a20';
          g.fillRect(x - 7, 214, 14, 74);
          for (const [r, c] of [[26, '#ff7a2e'], [15, '#ffe58a']] as const) {
            g.fillStyle = c;
            g.beginPath();
            g.moveTo(x - r, 212);
            g.quadraticCurveTo(x - r, 190, x + lick * 0.4, 212 - r * 2.6 - lick);
            g.quadraticCurveTo(x + r, 190, x + r, 212);
            g.fill();
          }
        }
        for (const f of s?.foes ?? [[0, 260, 430, 0.5 + Math.sin(t) * 0.1, 1, 0, 0], [2, 660, 420, 0.5, 1, 2, 0], [1, 1010, 280, 0.6, 1, 4, 0]]) foe(g, f);
        // Mist along the floor.
        for (let i = 0; i < 5; i++) {
          g.fillStyle = 'rgba(150, 190, 180, 0.07)';
          g.beginPath();
          g.ellipse(((i * 330 + t * 26) % (W + 500)) - 250, 560 + i * 34, 330, 40, 0, 0, TAU);
          g.fill();
        }
        if (!s) return attract(g, W, H, 'DRAGON BARROW', '#8fe8ff', t);
        for (const [x, y, age, worth] of s.marks) caption(g, `${worth! > 0 ? '+' : ''}${worth}`, x!, y! - age! * 70, 46, worth! > 0 ? '#ffe58a' : '#ff5f5f');
        const [x, y] = s.aim as [number, number];
        if (s.flash > 0) {
          g.fillStyle = `rgba(255, 240, 200, ${s.flash * 0.22})`;
          g.fillRect(0, 0, W, H);
        }
        if (s.shout < 0.6) {
          for (let i = 0; i < 4; i++) {
            const r = s.shout * 1700 - i * 90;
            if (r <= 0) continue;
            g.strokeStyle = `rgba(160, 230, 255, ${0.8 - s.shout * 1.3})`;
            g.lineWidth = 26;
            g.beginPath();
            g.arc(W / 2, H, r, Math.PI, 0);
            g.stroke();
          }
        }
        for (let i = 0; i < BREATH; i++) {
          g.fillStyle = i < s.breath ? (s.breath === BREATH && t % 0.4 < 0.2 ? '#ffffff' : '#6fe6ff') : 'rgba(255, 255, 255, 0.15)';
          g.beginPath();
          g.moveTo(W - 40 - i * 30, H - 66);
          g.lineTo(W - 28 - i * 30, H - 44);
          g.lineTo(W - 40 - i * 30, H - 22);
          g.lineTo(W - 52 - i * 30, H - 44);
          g.fill();
        }
        g.strokeStyle = s.shells && s.load <= 0 ? '#ff4a5e' : '#8f8f9a';
        g.lineWidth = 5;
        g.beginPath();
        g.arc(x, y, 26 + s.flash * 14, 0, TAU);
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
          g.moveTo(x + dx * 14, y + dy * 14);
          g.lineTo(x + dx * 42, y + dy * 42);
        }
        g.stroke();
        for (let i = 0; i < SHELLS; i++) {
          g.fillStyle = s.load > 0 ? (i < (1 - s.load / 0.55) * SHELLS ? '#ffd23f' : 'rgba(255, 255, 255, 0.15)') : i < s.shells ? '#e8364f' : 'rgba(255, 255, 255, 0.15)';
          g.fillRect(40 + i * 30, H - 66, 20, 44);
        }
        if (!s.shells && t % 0.5 < 0.3) caption(g, 'RELOAD: SPACE', W / 2, H - 44, 44, '#ffd23f');
        topBar(g, W, String(s.score), `${Math.ceil(Math.max(0, s.left))}`, '♥'.repeat(clamp(s.hearts, 0, 5)));
      });
    },
  }));
}
