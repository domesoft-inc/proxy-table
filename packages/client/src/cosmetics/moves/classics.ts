// The first attacks in the shop, redrawn. Those that have a twin among the themed moves borrow it;
// the rest have their own here.
import { disc, glint, linear, lines, lit, oval, poly, radial, shine, sprite, star, streak, TAU, type C } from '../art/kit.js';
import { easeOut } from '../fx.js';
import { retier, tierOf } from '../rarity.js';
import type { AimCosmetic, CosmeticInfo } from '../types.js';
import { HOOPS } from './hoops.js';
import { cracks, guide, pop, puffs, seg, trail, type Move, type Paint } from './kit.js';
import { MAGIC } from './magic.js';
import { attack } from './pack.js';
import { SCROLLS } from './scrolls.js';
import { USA } from './usa.js';

const flipOf = (angle: number): number => (Math.cos(angle) < 0 ? -1 : 1);

function heart(c: C, fill: string | CanvasGradient, edge: string): void {
  c.beginPath();
  c.moveTo(0, 40);
  c.bezierCurveTo(-60, 0, -48, -48, -18, -40);
  c.bezierCurveTo(-6, -36, 0, -26, 0, -20);
  c.bezierCurveTo(0, -26, 6, -36, 18, -40);
  c.bezierCurveTo(48, -48, 60, 0, 0, 40);
  c.fillStyle = fill;
  c.fill();
  c.strokeStyle = edge;
  c.lineWidth = 6;
  c.stroke();
}

function banana(c: C): void {
  c.beginPath();
  c.moveTo(-40, -22);
  c.quadraticCurveTo(-6, 46, 46, -4);
  c.quadraticCurveTo(0, 16, -30, -30);
  c.closePath();
  c.fillStyle = linear(c, 0, -30, 0, 30, [[0, '#fff27a'], [0.6, '#ffd21f'], [1, '#c98f00']]);
  c.fill();
  c.strokeStyle = '#4a3000';
  c.lineWidth = 4;
  c.stroke();
  lines(c, '#4a3000', 9, [-40, -22, -46, -32]);
  lines(c, 'rgba(120,80,0,0.6)', 2.5, [-24, -8, -2, 14, 28, 6]);
}

function bat(c: C, flap: number): void {
  for (const side of [-1, 1]) {
    const up = -26 + flap * 28;
    poly(c, [side * 6, -6, side * 30, up - 8, side * 50, up + 4, side * 40, up + 14, side * 36, up + 28, side * 24, up + 22, side * 18, 14, side * 6, 8], '#241630', '#8a5ac0', 2.5);
  }
  oval(c, 0, 2, 9, 15, '#1a0e24');
  poly(c, [-9, -8, -8, -26, -1, -13], '#1a0e24');
  poly(c, [9, -8, 8, -26, 1, -13], '#1a0e24');
  disc(c, -4, -6, 2.6, '#ff3a5a');
  disc(c, 4, -6, 2.6, '#ff3a5a');
}

function throwingStar(c: C): void {
  star(c, 0, 0, 46, linear(c, -40, -40, 40, 40, [[0, '#eef2f8'], [0.5, '#7a8494'], [1, '#c8d0dc']]), '#0c1018', 4, 0.3);
  lines(c, 'rgba(255,255,255,0.8)', 2, [0, -40, 0, -12], [40, 0, 12, 0], [0, 40, 0, 12], [-40, 0, -12, 0]);
  disc(c, 0, 0, 7, '#1a1e28', '#c8d0dc', 2);
}

function katanaBlade(c: C): void {
  poly(c, [-18, -5, 30, -7, 48, -12, 40, -1, -18, 4], linear(c, 0, -10, 0, 6, [[0, '#ffffff'], [0.6, '#c8d4e4'], [1, '#6a7890']]), '#1a2030', 1.4);
  lines(c, 'rgba(120,140,170,0.9)', 1.2, [-16, -1, 8, -3, 36, -6]);
  poly(c, [-22, -11, -18, -11, -18, 10, -22, 10], '#e0b84a', '#4a3400', 1.4);
  poly(c, [-48, -5, -22, -5, -22, 4, -48, 4], '#1a1420', '#000', 1.2);
  for (let x = -46; x < -24; x += 7) lines(c, '#c8a04a', 1.6, [x, -5, x + 5, 4], [x + 5, -5, x, 4]);
}

function claw(shot: Parameters<Move['hit']>[0], p: Paint, k: number): void {
  const { c, b } = shot;
  for (let i = 0; i < 3 + (p.tier >= 5 ? 1 : 0); i++) {
    const q = easeOut(seg(k, i * 0.05, 0.14 + i * 0.05));
    if (q <= 0) continue;
    const fade = 1 - seg(k, 0.55, 1);
    const x = b.x + (i - 1.3) * 28 + 34;
    const tip = { x: x - 68 * q, y: b.y - 56 + 112 * q };
    poly(c, [x, b.y - 56, tip.x + 9, tip.y - 20, tip.x, tip.y, tip.x - 7, tip.y - 22], `rgba(140,8,16,${fade})`);
    lines(c, `rgba(255,70,60,${fade})`, 3.5, [x - 3, b.y - 50, tip.x + 2, tip.y - 8]);
    for (let j = 0; j < 4; j++) disc(c, tip.x + (shot.rand[i * 4 + j]! - 0.5) * 30, tip.y + k * (30 + shot.rand[i * 3 + j]! * 40), 3 * fade, `rgba(190,14,24,${fade})`);
  }
}

const OWN: Record<string, Move> = {
  chains: {
    name: '', blurb: '', bow: 30,
    aim(shot, p) {
      guide(shot, p, 30);
      for (let i = 0; i < 6; i++) link(shot.c, shot.a.x + Math.cos(shot.s * 2 + i) * 26, shot.a.y + Math.sin(shot.s * 2 + i) * 18, shot.s + i, p);
    },
    fly(shot, k, p) {
      for (const side of [-1, 0, 1]) chain(shot.c, shot, easeOut(k), 30 + side * 110, p);
    },
    hit(shot, k, p) {
      const { c, b } = shot;
      c.globalAlpha = 1 - seg(k, 0.7, 1);
      for (const side of [-1, 0, 1]) chain(c, shot, 1, (30 + side * 110) * (1 - easeOut(seg(k, 0, 0.25))), p);
      for (let ring = 0; ring < 3; ring++) {
        const n = 16;
        const r = 54 - easeOut(seg(k, 0.05, 0.3)) * 18;
        for (let i = 0; i < n * easeOut(seg(k, ring * 0.06, 0.3 + ring * 0.06)); i++) {
          const at = (i / n) * TAU;
          link(c, b.x + Math.cos(at) * r, b.y - 18 + ring * 18 + Math.sin(at) * r * 0.36, at + 1.57, p);
        }
      }
      shine(c, b.x, b.y, 60, p.ra, 0.5 * (1 - k));
      c.globalAlpha = 1;
    },
  },
  katana: {
    name: '', blurb: '', bow: 0,
    aim(shot, p) {
      guide(shot, p, 0);
      sprite(shot.c, shot.a.x, shot.a.y, 40, shot.angle + Math.PI + 0.3, () => katanaBlade(shot.c));
      glint(shot.c, shot.a.x + Math.cos(shot.s * 2) * 20, shot.a.y - 8, 14 * Math.max(0, Math.sin(shot.s * 5)));
    },
    fly(shot, k, p) {
      const q = easeOut(seg(k, 0.4, 0.85));
      const at = shot.at(q);
      shine(shot.c, shot.a.x, shot.a.y, 44, '255,255,255', 0.6 * (1 - seg(k, 0.3, 0.5)));
      trail(shot, q, 0, p.ra, 30, 0.8);
      trail(shot, q, 0, '255,255,255', 8, 0.9);
      sprite(shot.c, at.x, at.y, 52, shot.angle - 0.5 + q, () => katanaBlade(shot.c), flipOf(shot.angle));
    },
    hit(shot, k, p) {
      const { c, b } = shot;
      // A held breath, and then the cut shows.
      const show = seg(k, 0.22, 0.3);
      if (k < 0.22) sprite(c, b.x + 60, b.y + 30, 52, 0.5, () => katanaBlade(c));
      c.save();
      c.translate(b.x, b.y);
      c.rotate(-0.55);
      const open = show * (1 - seg(k, 0.55, 1));
      lit(c, () => {
        poly(c, [-150, 0, 0, -18 * open, 150, 0, 0, 18 * open], `rgba(${p.ra},0.8)`);
        poly(c, [-140, 0, 0, -5 * open, 140, 0, 0, 5 * open], 'rgba(255,255,255,1)');
      });
      c.restore();
      if (show > 0) {
        for (let i = 0; i < 20; i++) {
          const x = b.x + (shot.rand[i]! - 0.5) * 200;
          const y = b.y - (x - b.x) * 0.6 + (shot.rand[i + 20]! - 0.5) * 30 + seg(k, 0.3, 1) * 70;
          sprite(c, x, y, 7, k * 9 + i, () => oval(c, 0, 0, 46, 24, i % 3 ? '#ffb8cc' : '#ffffff'), Math.sin(k * 14 + i) || 0.1);
        }
      }
    },
  },
  harpoon: {
    name: '', blurb: '', bow: 16,
    aim(shot, p) {
      guide(shot, p, 16);
      sprite(shot.c, shot.a.x, shot.a.y, 36, shot.angle, () => harpoonHead(shot.c));
    },
    fly(shot, k, p) {
      const at = shot.at(k, 16);
      rope(shot, at, Math.sin(k * 30) * 18 * (1 - k));
      trail(shot, k, 16, p.ra, 12, 0.3);
      sprite(shot.c, at.x, at.y, 46, shot.angle, () => harpoonHead(shot.c));
    },
    hit(shot, k, p) {
      const { c, b } = shot;
      const reel = seg(k, 0.35, 0.8) * 0.18;
      const at = shot.at(1 - reel);
      rope(shot, at, Math.sin(k * 90) * 7 * (1 - k));
      sprite(c, at.x, at.y, 46 * (1 - seg(k, 0.8, 1)), shot.angle + Math.sin(k * 60) * 0.1 * (1 - k), () => harpoonHead(c));
      for (let i = 0; i < 16; i++) {
        const ang = -Math.PI + (i / 15) * Math.PI;
        const r = easeOut(k) * (30 + shot.rand[i]! * 70);
        oval(c, b.x + Math.cos(ang) * r, b.y + Math.sin(ang) * r + k * k * 100, 4 * (1 - k), 7 * (1 - k), i % 2 ? '#9fdcff' : '#ffffff');
      }
      oval(c, b.x, b.y + 22, 20 + easeOut(k) * 70, 6 + easeOut(k) * 20, `rgba(120,190,255,${0.35 * (1 - k)})`);
      puffs(c, b.x, b.y + 16, 40, 12, p.ra, 0.4 * (1 - k), shot.rand, 7);
    },
  },
  beam: {
    name: '', blurb: '', bow: 0,
    aim(shot, p) {
      guide(shot, p, 0);
      orb(shot.c, shot.a.x, shot.a.y, 13 + Math.sin(shot.s * 10) * 2, p);
    },
    fly(shot, k, p) {
      const { c, a } = shot;
      const charge = seg(k, 0, 0.45);
      const fire = easeOut(seg(k, 0.45, 1));
      orb(c, a.x, a.y, 14 + charge * 22 + Math.sin(k * 90) * 2, p);
      lit(c, () => {
        for (let i = 0; i < 18; i++) {
          const q = (shot.rand[i]! + k * 4) % 1;
          const at = shot.rand[i + 30]! * TAU;
          streak(c, a.x + Math.cos(at) * (90 - q * 60), a.y + Math.sin(at) * (90 - q * 60), a.x + Math.cos(at) * (66 - q * 60), a.y + Math.sin(at) * (66 - q * 60), 4, p.ra, q * (1 - fire));
        }
      });
      if (fire > 0) ray(shot, shot.at(fire), 1, p);
    },
    hit(shot, k, p) {
      const { c, b } = shot;
      const power = 1 - seg(k, 0.45, 0.85);
      cracks(shot, p.d, p.ra, seg(k, 0.1, 0.4), 1 - seg(k, 0.7, 1), 110);
      ray(shot, b, power, p);
      orb(c, shot.a.x, shot.a.y, 32 * power, p);
      orb(c, b.x, b.y, (34 + p.tier * 4) * power * (1 + Math.sin(k * 80) * 0.1), p);
      puffs(c, b.x, b.y - k * 50, 50, 28, '30,24,34', 0.7 * seg(k, 0.45, 0.7) * (1 - k), shot.rand, 55, 30);
    },
  },
  shuriken: {
    name: '', blurb: '', bow: 0,
    aim(shot, p) {
      guide(shot, p, 0);
      for (let i = 0; i < 3; i++) sprite(shot.c, shot.a.x + (i - 1) * 24, shot.a.y - 10 + Math.abs(i - 1) * 8, 13, shot.s * 6 + i, () => throwingStar(shot.c));
    },
    fly(shot, k, p) {
      for (let i = 0; i < 3; i++) {
        const q = seg(k * 1.2 - i * 0.1, 0, 1);
        if (q <= 0 || q >= 1) continue;
        const bow = (i - 1) * 110;
        const at = shot.at(q, bow);
        trail(shot, q, bow, p.ra, 11, 0.3);
        puffs(shot.c, shot.at(Math.max(0, q - 0.12), bow).x, shot.at(Math.max(0, q - 0.12), bow).y, 8, 9, '20,12,34', 0.5, shot.rand, i * 9);
        sprite(shot.c, at.x, at.y, 18 + p.tier, q * 30, () => throwingStar(shot.c));
      }
    },
    hit(shot, k, p) {
      const { c, b } = shot;
      [[-22, -14], [20, 2], [-4, 24]].forEach(([dx, dy], i) => {
        const q = seg(k, i * 0.07, 0.12 + i * 0.07);
        if (q <= 0) return;
        lines(c, `rgba(255,255,255,${1 - seg(k, 0.25, 0.6)})`, 3, [b.x + dx! - 40, b.y + dy! + 22, b.x + dx! + 40, b.y + dy! - 22]);
        sprite(c, b.x + dx!, b.y + dy!, 21 * pop(q) * (1 - seg(k, 0.8, 1)), 0.4 + i, () => throwingStar(c));
      });
      puffs(c, b.x, b.y, 30 + k * 60, 20, '34,20,56', 0.6 * seg(k, 0.2, 0.4) * (1 - k), shot.rand, 21);
    },
  },
  claws: {
    name: '', blurb: '', bow: 0,
    aim(shot, p) {
      guide(shot, p, 0);
      for (let i = -1; i <= 1; i++) poly(shot.c, [shot.a.x + i * 14 - 4, shot.a.y - 30, shot.a.x + i * 14 + 6, shot.a.y - 28, shot.a.x + i * 14 - 6, shot.a.y - 2], '#f4ead8', '#3a0404', 2);
    },
    fly(shot, k, p) {
      const at = shot.at(easeOut(k));
      trail(shot, easeOut(k), 0, '255,50,40', 30, 0.3);
      for (let i = -1; i <= 1; i++) sprite(shot.c, at.x + i * 18, at.y - Math.sin(k * Math.PI) * 40, 24, 0.5 - k, () => poly(shot.c, [-14, -46, 22, -30, 26, 4, -30, 48, 0, 0], '#f4ead8', '#3a0404', 6));
    },
    hit(shot, k, p) {
      claw(shot, p, k);
    },
  },
  bats: {
    name: '', blurb: '', bow: 60,
    aim(shot, p) {
      guide(shot, p, 60);
      for (let i = 0; i < 3; i++) sprite(shot.c, shot.a.x + Math.cos(shot.s * 3 + i * 2) * 30, shot.a.y - 12 + Math.sin(shot.s * 4 + i) * 14, 26, 0, () => bat(shot.c, Math.sin(shot.s * 18 + i)));
    },
    fly(shot, k, p) {
      for (let i = 0; i < 11 + p.tier; i++) {
        const q = seg(k * 1.45 - shot.rand[i]! * 0.45, 0, 1);
        if (q <= 0 || q >= 1) continue;
        const at = shot.at(q, (shot.rand[i + 20]! - 0.5) * 300);
        sprite(shot.c, at.x + Math.sin(q * 17 + i) * 10, at.y + Math.cos(q * 14 + i) * 10, 20 + shot.rand[i + 40]! * 14, Math.sin(q * 9 + i) * 0.3, () => bat(shot.c, Math.sin(q * 40 + i)));
      }
    },
    hit(shot, k, p) {
      const { c, b } = shot;
      puffs(c, b.x, b.y, 40, 30, '24,10,40', 0.75 * Math.sin(seg(k, 0, 0.85) * Math.PI), shot.rand, 35);
      for (let i = 0; i < 11 + p.tier; i++) {
        const at = shot.rand[i]! * TAU + k * (i % 2 ? 7 : -7);
        const r = 16 + shot.rand[i + 20]! * 30 + seg(k, 0.5, 1) * 140;
        sprite(c, b.x + Math.cos(at) * r, b.y + Math.sin(at) * r * 0.7 - seg(k, 0.5, 1) * 60, (20 + shot.rand[i + 40]! * 13) * (1 - seg(k, 0.85, 1)), 0, () => bat(c, Math.sin(k * 60 + i)));
      }
    },
  },
  pixel: {
    name: '', blurb: '', bow: 0,
    aim(shot, p) {
      guide(shot, p, 0);
      blaster(shot.c, shot.a.x, shot.a.y, shot.angle, p);
    },
    fly(shot, k, p) {
      const { c } = shot;
      blaster(c, shot.a.x - Math.cos(shot.angle) * 6 * Math.abs(Math.sin(k * 16)), shot.a.y - Math.sin(shot.angle) * 6 * Math.abs(Math.sin(k * 16)), shot.angle, p);
      for (let i = 0; i < 5; i++) {
        const q = seg(k * 1.6 - i * 0.15, 0, 1);
        if (q <= 0 || q >= 1) continue;
        const at = shot.at(q);
        for (let j = 0; j < 5; j++) {
          const tail = shot.at(Math.max(0, q - j * 0.028));
          c.fillStyle = j === 0 ? '#ffffff' : j < 3 ? p.a : p.b;
          const s = 11 - j * 1.6;
          c.fillRect(Math.round((tail.x - s / 2) / 3) * 3, Math.round((tail.y - s / 2) / 3) * 3, s, s);
        }
        shine(c, at.x, at.y, 16, p.ra, 0.8);
      }
    },
    hit(shot, k, p) {
      const { c, b } = shot;
      for (let i = 0; i < 40; i++) {
        const at = (i % 16) * (TAU / 16);
        const r = easeOut(k) * (24 + shot.rand[i]! * 90);
        const s = Math.max(0, Math.round((9 * (1 - k)) / 3) * 3);
        c.fillStyle = i % 3 === 0 ? '#ffffff' : i % 3 === 1 ? p.a : p.b;
        c.fillRect(Math.round((b.x + Math.cos(at) * r) / 6) * 6, Math.round((b.y + Math.sin(at) * r) / 6) * 6, s, s);
      }
      c.font = '900 22px monospace';
      c.textAlign = 'center';
      c.fillStyle = '#ffffff';
      if (k < 0.8) c.fillText(p.tier >= 6 ? 'K.O.!!' : '-999', b.x, b.y - 40 - k * 30);
    },
  },
  boomerang: {
    name: '', blurb: '', bow: 100,
    aim(shot, p) {
      guide(shot, p, 100);
      sprite(shot.c, shot.a.x, shot.a.y, 26, shot.s * 2, () => boomerang(shot.c));
    },
    fly(shot, k, p) {
      const at = shot.at(k, 100);
      trail(shot, k, 100, p.ra, 24, 0.35);
      sprite(shot.c, at.x, at.y, 34, k * 30, () => boomerang(shot.c));
    },
    hit(shot, k, p) {
      const { c, b } = shot;
      const home = easeOut(seg(k, 0.15, 0.95));
      const at = shot.at(1 - home, -100);
      sprite(c, at.x, at.y, 34, -k * 34, () => boomerang(c));
      for (let i = 0; i < 6; i++) {
        const ang = (i / 6) * TAU + k * 5;
        star(c, b.x + Math.cos(ang) * 36, b.y - 34 + Math.sin(ang) * 12, 10 * (1 - k), '#ffd23f', '#5a3a00');
      }
    },
  },
  pie: {
    name: '', blurb: '', bow: -100,
    aim(shot, p) {
      guide(shot, p, -100);
      sprite(shot.c, shot.a.x, shot.a.y + Math.sin(shot.s * 4) * 4, 28, Math.sin(shot.s * 2) * 0.1, () => pie(shot.c));
    },
    fly(shot, k, p) {
      const at = shot.at(k, -100);
      trail(shot, k, -100, p.ra, 20, 0.3);
      sprite(shot.c, at.x, at.y, 36 + k * 14, k * 9, () => pie(shot.c));
    },
    hit(shot, k, p) {
      const { c, b } = shot;
      const splat = easeOut(seg(k, 0, 0.15));
      const slide = seg(k, 0.45, 1);
      c.globalAlpha = 1 - seg(k, 0.75, 1);
      for (let i = 0; i < 18; i++) {
        const ang = (i / 18) * TAU;
        const r = splat * (28 + shot.rand[i]! * 46);
        disc(c, b.x + Math.cos(ang) * r, b.y + Math.sin(ang) * r + slide * 30 * shot.rand[i + 18]!, 7 + shot.rand[i + 36]! * 12, '#fff8e8', '#d8c8a0', 1);
      }
      disc(c, b.x, b.y + slide * 10, 40 * splat, radial(c, b.x, b.y, 40 * splat + 0.1, [[0, '#ffffff'], [1, '#f4e8c8']]));
      for (let i = -2; i <= 2; i++) oval(c, b.x + i * 18, b.y + 26 + slide * (30 + shot.rand[i + 2]! * 46), 6, 10 + slide * 14, '#fff8e8');
      disc(c, b.x + 4, b.y - 10 + slide * 40, 9 * splat, '#d4172a', '#5a0408', 2);
      sprite(c, b.x - 8 + slide * 14, b.y - 6 + slide * 90, 30, slide * 2, () => poly(c, [-46, -8, 46, -8, 34, 22, -34, 22], '#d8a05a', '#5a3400', 5));
      c.globalAlpha = 1;
    },
  },
  plane: {
    name: '', blurb: '', bow: 80,
    aim(shot, p) {
      guide(shot, p, 80);
      sprite(shot.c, shot.a.x, shot.a.y + Math.sin(shot.s * 3) * 4, 28, shot.angle, () => paperPlane(shot.c));
    },
    fly(shot, k, p) {
      const loop = (q: number): { x: number; y: number } => {
        const at = shot.at(q, 80);
        const w = seg(q, 0.3, 0.7);
        const r = Math.sin(w * Math.PI) * 46;
        return { x: at.x + Math.sin(w * TAU) * r, y: at.y - (1 - Math.cos(w * TAU)) * r * 0.6 };
      };
      for (let i = 1; i < 16; i++) {
        const at = loop(Math.max(0, k - i * 0.025));
        disc(shot.c, at.x, at.y, 3 - i * 0.16, `rgba(255,255,255,${0.7 - i * 0.04})`);
      }
      const at = loop(k);
      const next = loop(Math.min(1, k + 0.012));
      sprite(shot.c, at.x, at.y, 34, k < 0.985 ? Math.atan2(next.y - at.y, next.x - at.x) : shot.angle, () => paperPlane(shot.c));
    },
    hit(shot, k, p) {
      const { c, b } = shot;
      const open = pop(seg(k, 0.12, 0.4));
      if (k < 0.14) sprite(c, b.x, b.y, 36, shot.angle + k * 8, () => paperPlane(c));
      else {
        sprite(c, b.x, b.y, 56 * open * (1 - seg(k, 0.85, 1)), -0.08 + Math.sin(k * 20) * 0.05, () => {
          poly(c, [-40, -46, 40, -42, 44, 44, -38, 46], '#fbf6e4', '#8a7a50', 2.5);
          for (let y = -28; y <= 30; y += 12) lines(c, 'rgba(90,140,200,0.55)', 2, [-32, y, 34, y + 2]);
          sprite(c, 0, 0, 22, -0.1, () => heart(c, '#e02c4a', '#7a0c1c'));
        });
      }
      for (let i = 0; i < 9; i++) sprite(c, b.x + (shot.rand[i]! - 0.5) * 150 * k, b.y - easeOut(k) * 60 * shot.rand[i + 9]! + k * k * 60, 6, k * 10 + i, () => poly(c, [-40, -30, 40, -10, 0, 40], '#fbf6e4', '#8a7a50', 4));
    },
  },
  bananas: {
    name: '', blurb: '', bow: -60,
    aim(shot, p) {
      guide(shot, p, -60);
      for (let i = 0; i < 3; i++) sprite(shot.c, shot.a.x + (i - 1) * 22, shot.a.y - 6 + Math.sin(shot.s * 5 + i) * 6, 17, (i - 1) * 0.5, () => banana(shot.c));
    },
    fly(shot, k, p) {
      for (let i = 0; i < 6; i++) {
        const q = seg(k * 1.5 - i * 0.1, 0, 1);
        if (q <= 0 || q >= 1) continue;
        const bow = -60 - (i % 3) * 60;
        const at = shot.at(q, bow);
        trail(shot, q, bow, '255,220,60', 12, 0.2);
        sprite(shot.c, at.x, at.y, 23, q * 15 + i, () => banana(shot.c));
      }
    },
    hit(shot, k, p) {
      const { c, b } = shot;
      for (let i = 0; i < 8; i++) {
        const ang = (i / 8) * TAU;
        const r = easeOut(k) * (30 + shot.rand[i]! * 60);
        sprite(c, b.x + Math.cos(ang) * r, b.y + Math.sin(ang) * r + k * k * 90, 22 * (1 - seg(k, 0.75, 1)), k * 12 * (i % 2 ? 1 : -1) + i, () => banana(c));
      }
      // The peel they are about to step on.
      sprite(c, b.x, b.y + 6, 40 * pop(seg(k, 0.05, 0.25)) * (1 - seg(k, 0.8, 1)), 0, () => {
        for (const [dx, dy] of [[-44, 24], [40, 28], [4, -34], [-30, -20]] as const) poly(c, [-8, 0, 8, 0, dx, dy], '#ffd21f', '#6a4800', 3);
        disc(c, 0, 0, 11, '#fff2a0', '#6a4800', 2);
      });
    },
  },
  hammer: {
    name: '', blurb: '', bow: 0,
    aim(shot, p) {
      guide(shot, p, 0);
      sprite(shot.c, shot.b.x, shot.b.y - 96 - Math.sin(shot.s * 3) * 6, 28, -0.5 + Math.sin(shot.s * 2) * 0.1, () => banHammer(shot.c, p));
    },
    fly(shot, k, p) {
      const { c, b } = shot;
      const swing = seg(k, 0.55, 1) ** 2;
      const raise = easeOut(seg(k, 0, 0.55));
      oval(c, b.x, b.y + 24, 20 + k * 44, 7 + k * 11, `rgba(0,0,0,${0.2 + k * 0.3})`);
      shine(c, b.x, b.y - 90, 70, p.ra, raise * (1 - swing));
      sprite(c, b.x + 40 - swing * 44, b.y - 96 - raise * 40 + swing * 122, 60 + p.tier * 5, 0.9 - raise * 1.5 + swing * 0.6, () => banHammer(c, p));
    },
    hit(shot, k, p) {
      const { c, b } = shot;
      cracks(shot, p.d, p.ra, seg(k, 0, 0.3), 1 - seg(k, 0.65, 1), 130);
      puffs(c, b.x, b.y + 18, 40 + easeOut(k) * 80, 26, '170,160,180', 0.7 * (1 - k), shot.rand, 63);
      sprite(c, b.x - 4, b.y - 14 - easeOut(seg(k, 0.4, 0.85)) * 70, (60 + p.tier * 5) * (1 - seg(k, 0.85, 1)), 0, () => banHammer(c, p));
      const stamp = seg(k, 0.15, 0.3);
      if (stamp > 0 && k < 0.95) {
        c.save();
        c.translate(b.x, b.y + 34);
        c.rotate(-0.18);
        c.scale(2 - easeOut(stamp), 2 - easeOut(stamp));
        c.font = '900 30px Impact, sans-serif';
        c.textAlign = 'center';
        c.textBaseline = 'middle';
        c.strokeStyle = '#d4101e';
        c.lineWidth = 3;
        c.strokeRect(-56, -20, 112, 40);
        c.fillStyle = '#ff2a38';
        c.fillText('BANNED', 0, 1);
        c.restore();
      }
    },
  },
  cupid: {
    name: '', blurb: '', bow: 60,
    aim(shot, p) {
      guide(shot, p, 60);
      sprite(shot.c, shot.a.x, shot.a.y, 16 + Math.sin(shot.s * 7) * 2, 0, () => heart(shot.c, '#ff4a78', '#8a0c30'));
    },
    fly(shot, k, p) {
      const at = shot.at(k, 60);
      const next = shot.at(Math.min(1, k + 0.02), 60);
      for (let i = 1; i <= 8; i++) {
        const g = shot.at(Math.max(0, k - i * 0.06), 60);
        sprite(shot.c, g.x, g.y + Math.sin(i * 2 + k * 20) * 9, 10 - i * 0.7, Math.sin(i + k * 9) * 0.4, () => heart(shot.c, i % 2 ? '#ff7aa0' : '#ffb8cc', '#a81a48'));
      }
      const lean = k < 0.98 ? Math.atan2(next.y - at.y, next.x - at.x) : shot.angle;
      shine(shot.c, at.x, at.y, 30, '255,90,140', 0.7);
      sprite(shot.c, at.x, at.y, 34, lean, () => {
        lines(shot.c, '#a8702c', 6, [-44, 0, 30, 0]);
        sprite(shot.c, 32, 0, 14, -1.57, () => heart(shot.c, '#e02c4a', '#7a0c1c'));
        poly(shot.c, [-44, 0, -52, -16, -28, -3], '#ffffff', '#c8607a', 2);
        poly(shot.c, [-44, 0, -52, 16, -28, 3], '#ffffff', '#c8607a', 2);
      });
    },
    hit(shot, k, p) {
      const { c, b } = shot;
      const beat = 1 + Math.sin(k * 30) * 0.14 * (1 - k);
      sprite(c, b.x, b.y, 44 * pop(seg(k, 0, 0.22)) * beat * (1 - seg(k, 0.75, 1)), 0, () => {
        heart(c, linear(c, -40, -40, 40, 40, [[0, '#ff9ab8'], [0.5, '#ff2a5a'], [1, '#a80830']]), '#ffffff');
        oval(c, -22, -20, 10, 6, 'rgba(255,255,255,0.7)');
      });
      for (let i = 0; i < 12 + p.tier; i++) {
        const ang = (i / (12 + p.tier)) * TAU;
        const r = easeOut(k) * (50 + shot.rand[i]! * 60);
        sprite(c, b.x + Math.cos(ang) * r, b.y + Math.sin(ang) * r - k * 40, 10 * (1 - k * 0.6), Math.sin(ang) * 0.5, () => heart(c, i % 2 ? '#ff6a94' : '#ffc2d4', '#a81a48'));
      }
    },
  },
  checkmate: {
    name: '', blurb: '', bow: 0,
    aim(shot, p) {
      guide(shot, p, 0);
      sprite(shot.c, shot.a.x, shot.a.y - 8 + Math.sin(shot.s * 3) * 4, 30, 0, () => knight(shot.c));
    },
    fly(shot, k, p) {
      const { c, a, b } = shot;
      // Two squares one way, one the other, as a knight goes.
      const corner = { x: b.x, y: a.y };
      const q = seg(k, 0, 0.6);
      const r = seg(k, 0.6, 1);
      const x = r > 0 ? corner.x : a.x + (corner.x - a.x) * easeOut(q);
      const y = r > 0 ? corner.y + (b.y - corner.y) * easeOut(r) : a.y;
      for (let i = 0; i < 7; i++) {
        const t = i / 6;
        const px = t < 0.6 ? a.x + (corner.x - a.x) * (t / 0.6) : corner.x;
        const py = t < 0.6 ? a.y : corner.y + (b.y - corner.y) * ((t - 0.6) / 0.4);
        if (t < k) poly(c, [px - 14, py - 9, px + 14, py - 9, px + 14, py + 9, px - 14, py + 9], `rgba(${p.ra},0.35)`, p.a, 1.6);
      }
      const hop = Math.abs(Math.sin((r > 0 ? r : q) * Math.PI)) * 56;
      sprite(c, x, y - hop, 40, 0, () => knight(c));
    },
    hit(shot, k, p) {
      const { c, b } = shot;
      const size = 54 * pop(seg(k, 0, 0.2));
      if (size > 2) {
        c.globalAlpha = 1 - seg(k, 0.75, 1);
        for (let row = -2; row < 2; row++) for (let col = -2; col < 2; col++) {
          c.fillStyle = (row + col) & 1 ? 'rgba(20,16,30,0.85)' : 'rgba(244,236,214,0.85)';
          c.fillRect(b.x + col * size * 0.5, b.y + 14 + row * size * 0.28, size * 0.5, size * 0.28);
        }
        c.globalAlpha = 1;
      }
      const fall = easeOut(seg(k, 0.2, 0.55));
      sprite(c, b.x + fall * 34, b.y - 10 + fall * 18, 34 * (1 - seg(k, 0.8, 1)), fall * 1.55, () => king(c));
      sprite(c, b.x - 18, b.y - 14, 38 * (1 - seg(k, 0.8, 1)), 0, () => knight(c));
    },
  },
};

function link(c: C, x: number, y: number, angle: number, p: Paint): void {
  c.save();
  c.translate(x, y);
  c.rotate(angle);
  for (const [w, color] of [[6, p.d], [3, p.a], [1, '#ffffff']] as const) {
    c.strokeStyle = color;
    c.lineWidth = w;
    c.beginPath();
    c.ellipse(0, 0, 9, 5, 0, 0, TAU);
    c.stroke();
  }
  c.restore();
}

function chain(c: C, shot: Parameters<Move['fly']>[0], reach: number, bow: number, p: Paint): void {
  const n = Math.floor((shot.len / 14) * reach);
  for (let i = 0; i <= n; i++) {
    const q = (i / Math.max(1, n)) * reach;
    const at = shot.at(q, bow);
    link(c, at.x, at.y, shot.angle + (i % 2 ? 1.2 : 0), p);
  }
  const head = shot.at(reach, bow);
  shine(c, head.x, head.y, 20, p.ra, 0.8);
  sprite(c, head.x, head.y, 16, shot.angle, () => poly(c, [-20, -34, 48, 0, -20, 34, -2, 0], p.a, p.d, 6));
}

function harpoonHead(c: C): void {
  lines(c, '#6a4420', 8, [-48, 0, 12, 0]);
  lines(c, '#3a2408', 2, [-48, 2, 12, 2]);
  poly(c, [6, -8, 26, -6, 50, 0, 26, 6, 6, 8], linear(c, 0, -10, 0, 10, [[0, '#f0f4fa'], [0.5, '#8a96a8'], [1, '#4a5466']]), '#10141c', 2);
  poly(c, [22, -4, 4, -24, 30, -6], '#a8b4c4', '#10141c', 2);
  poly(c, [22, 4, 4, 24, 30, 6], '#7a869a', '#10141c', 2);
}

function rope(shot: Parameters<Move['fly']>[0], to: { x: number; y: number }, slack: number): void {
  const { c, a } = shot;
  const pts: number[] = [];
  for (let i = 0; i <= 20; i++) {
    const q = i / 20;
    const w = Math.sin(q * Math.PI * 3) * slack;
    pts.push(a.x + (to.x - a.x) * q - Math.sin(shot.angle) * w, a.y + (to.y - a.y) * q + Math.cos(shot.angle) * w);
  }
  lines(c, '#4a2c0c', 5, pts);
  lines(c, '#d8b478', 2, pts);
}

function orb(c: C, x: number, y: number, r: number, p: Paint): void {
  if (r <= 1) return;
  shine(c, x, y, r * 2.4, p.ra, 0.9);
  disc(c, x, y, r, radial(c, x, y, r, [[0, '#ffffff'], [0.5, '#ffffff'], [0.75, p.a], [1, p.b]]));
}

function ray(shot: Parameters<Move['fly']>[0], to: { x: number; y: number }, power: number, p: Paint): void {
  if (power <= 0) return;
  const { c, a } = shot;
  const thick = (30 + p.tier * 3) * power;
  lit(c, () => {
    for (const [w, color] of [[thick * 2, `rgba(${p.rb},0.35)`], [thick, `rgba(${p.ra},0.85)`], [thick * 0.45, 'rgba(255,255,255,1)']] as const) lines(c, color, w * (0.92 + Math.sin(shot.s * 60) * 0.08), [a.x, a.y, to.x, to.y]);
    for (let i = 0; i < 3; i++) {
      const pts: number[] = [];
      for (let j = 0; j <= 24; j++) {
        const q = j / 24;
        const w = Math.sin(q * 22 - shot.s * 30 + i * 2.1) * thick * 0.9;
        pts.push(a.x + (to.x - a.x) * q - Math.sin(shot.angle) * w, a.y + (to.y - a.y) * q + Math.cos(shot.angle) * w);
      }
      lines(c, `rgba(${p.ra},0.8)`, 2.5 * power, pts);
    }
  });
}

function blaster(c: C, x: number, y: number, angle: number, p: Paint): void {
  c.save();
  c.translate(x, y);
  c.rotate(angle);
  c.scale(1, flipOf(angle));
  const px = 6;
  const art = ['.ddddddd..', 'dggggggggd', 'dgaaaaagdd', 'dggggggggd', '.ddggdddd.', '..dgd.....', '..ddd.....'];
  const colors: Record<string, string> = { d: '#14161e', g: '#8a92a8', a: p.a };
  art.forEach((row, j) => [...row].forEach((ch, i) => {
    if (ch !== '.') {
      c.fillStyle = colors[ch]!;
      c.fillRect((i - 5) * px, (j - 3) * px, px, px);
    }
  }));
  c.restore();
}

function boomerang(c: C): void {
  poly(c, [-46, -30, -28, -42, 10, -6, 46, 30, 30, 44, -4, 14, -10, 8], linear(c, -40, -40, 40, 40, [[0, '#e8a84a'], [0.5, '#a8621c'], [1, '#6a3a08']]), '#2a1400', 4);
  for (const [x, y] of [[-30, -30], [-18, -20], [24, 22], [34, 32]] as const) disc(c, x, y, 4.5, '#f4e4c0');
  lines(c, 'rgba(255,230,180,0.6)', 3, [-38, -30, 2, 4, 36, 36]);
}

function pie(c: C): void {
  poly(c, [-44, 4, 44, 4, 32, 32, -32, 32], '#c8904a', '#4a2a04', 4);
  for (let x = -38; x <= 38; x += 12) lines(c, '#8a5a1c', 3, [x, 6, x * 0.76, 30]);
  oval(c, 0, 4, 48, 14, '#e8b468', '#4a2a04', 3);
  for (const [x, y, r] of [[-24, -2, 17], [22, -2, 17], [-6, -10, 20], [10, -12, 16], [0, -24, 12]] as const) disc(c, x, y, r, '#fffaf0', '#d8c490', 2);
  disc(c, 0, -34, 9, '#d4172a', '#5a0408', 2);
  disc(c, -3, -37, 2.5, '#ff9aa8');
}

function paperPlane(c: C): void {
  poly(c, [48, 0, -42, -34, -24, -4], '#ffffff', '#5a6478', 2.4);
  poly(c, [48, 0, -24, -4, -30, 20], '#c4ccda', '#5a6478', 2.4);
  poly(c, [48, 0, -44, 26, -24, -4], '#e8ecf4', '#5a6478', 2.4);
}

function banHammer(c: C, p: Paint): void {
  poly(c, [-6, -8, 6, -8, 8, 48, -8, 48], linear(c, -8, 0, 8, 0, [[0, '#4a2c10'], [0.5, '#a8723a'], [1, '#3a2008']]), '#1a0c02', 2.5);
  for (let y = 26; y < 46; y += 6) lines(c, '#1a0c02', 2.4, [-8, y, 8, y + 3]);
  poly(c, [-40, -46, 40, -46, 46, -38, 46, -8, 40, 0, -40, 0, -46, -8, -46, -38], linear(c, 0, -46, 0, 0, [[0, '#c8ccd8'], [0.45, '#6a7084'], [1, '#2a2e3c']]), '#0c0e14', 3);
  for (const x of [-34, 34]) poly(c, [x - 6, -46, x + 6, -46, x + 6, 0, x - 6, 0], p.b, '#0c0e14', 2);
  star(c, 0, -23, 15, p.a, '#0c0e14', 5, 0.45);
}

function knight(c: C): void {
  const fill = linear(c, -30, -40, 30, 40, [[0, '#ffffff'], [0.5, '#d8d0bc'], [1, '#8a806a']]);
  poly(c, [-28, 30, -18, 4, -34, 2, -40, -10, -12, -30, -10, -44, 0, -34, 20, -28, 30, -6, 28, 30], fill, '#1a1408', 3);
  disc(c, -6, -18, 4, '#1a1408');
  lines(c, '#1a1408', 2.5, [12, -28, 20, -8, 16, 14]);
  poly(c, [-36, 30, 36, 30, 40, 44, -40, 44], fill, '#1a1408', 3);
}

function king(c: C): void {
  const fill = linear(c, -30, -40, 30, 40, [[0, '#5a5468'], [0.5, '#2a2436'], [1, '#100c18']]);
  poly(c, [-22, 30, -14, -8, -26, -18, -14, -28, 14, -28, 26, -18, 14, -8, 22, 30], fill, '#c8c0dc', 2.5);
  poly(c, [-4, -48, 4, -48, 4, -42, 11, -42, 11, -35, 4, -35, 4, -28, -4, -28, -4, -35, -11, -35, -11, -42, -4, -42], '#e8c46a', '#3a2800', 2);
  poly(c, [-32, 30, 32, 30, 36, 44, -36, 44], fill, '#c8c0dc', 2.5);
}

const borrow = (moves: readonly Move[], name: string): Move => moves.find((m) => m.name === name)!;

type Entry = [info: Omit<CosmeticInfo, 'id'> & { id: string }, move: Move, colors: readonly [string, string, string]];
const c3 = (a: string, b: string, d: string): [string, string, string] => [a, b, d];
const entry = (id: string, name: string, rarity: CosmeticInfo['rarity'], blurb: string, move: Move, colors: [string, string, string]): Entry => [{ id, name, rarity, blurb }, move, colors];

const ENTRIES: Entry[] = [
  entry('starfall-volley', 'Starfall Volley', 'common', 'Loose a sheaf of astral arrows along the stars.', borrow(SCROLLS, 'Arrow Volley'), c3('#bfe4ff', '#7a8aff', '#0a0e30')),
  entry('soul-shackles', 'Soul Shackles', 'rare', 'Ghost chains that snap taut and will not let go.', OWN.chains!, c3('#8affd8', '#2aa8a0', '#042a28')),
  entry('tempest-fork', 'Tempest Fork', 'epic', 'Forked lightning seeks your foe, then the sky answers.', borrow(MAGIC, 'Lightning Call'), c3('#8ac8ff', '#c89aff', '#08102e')),
  entry('void-cleaver', 'Void Cleaver', 'epic', 'Bend gravity around them, then cut the world open.', borrow(MAGIC, 'Void Rift'), c3('#c07aff', '#ff5ac8', '#120422')),
  entry('dragonfire', 'Wyrm of the Ashen Crown', 'legendary', 'A dragon uncoils from your card and spits ruin.', borrow(SCROLLS, 'Dragon Breath'), c3('#ffa42a', '#c8321a', '#24060a')),
  entry('alley-oop', 'Alley-Oop', 'epic', 'A dotted shot arc, then the rock comes down hard.', borrow(HOOPS, 'Poster Dunk'), c3('#ff9a2a', '#2a6ad8', '#1a0a02')),
  entry('laser-eyes', 'Laser Eyes', 'legendary', 'Two red beams, straight out of the meme.', OWN.beam!, c3('#ff3a2a', '#ff8a1a', '#2a0202')),
  entry('boomerang', 'Boomerang', 'common', 'Whips out, clonks them, comes home.', OWN.boomerang!, c3('#ffc46a', '#a8621c', '#2a1400')),
  entry('rocket', 'Rocket Delivery', 'epic', 'A cartoon rocket with your name on it.', borrow(USA, 'Liftoff'), c3('#ffb02a', '#ff4a2a', '#2a0c02')),
  entry('pie', 'Pie to the Face', 'rare', 'Cream. Everywhere.', OWN.pie!, c3('#ffe8b0', '#e8a04a', '#3a2004')),
  entry('paper-plane', 'Note Passed', 'common', 'A looping paper plane. Deadly in the right hands.', OWN.plane!, c3('#dfe8ff', '#8a9ac8', '#10182e')),
  entry('bananas', 'Banana Barrage', 'rare', 'Five bananas. No further questions.', OWN.bananas!, c3('#ffe23a', '#c89a00', '#2a1c00')),
  entry('ban-hammer', 'Ban Hammer', 'legendary', 'Judgement, delivered with a mallet the size of a door.', OWN.hammer!, c3('#ff4a5a', '#8a2ae0', '#14040e')),
  entry('cupid', 'Cupid’s Shot', 'rare', 'An arrow of love with a trail of little hearts.', OWN.cupid!, c3('#ff7aa8', '#ff2a5a', '#3a0414')),
  entry('katana', 'Iaijutsu', 'legendary', 'One breath, one step, one cut.', OWN.katana!, c3('#ff5a6a', '#bfe0ff', '#14060a')),
  entry('harpoon', 'Harpoon', 'rare', 'Stick it and reel it.', OWN.harpoon!, c3('#9fdcff', '#2a7ab8', '#041828')),
  entry('super-beam', 'Final Beam', 'legendary', 'Charge. Charge more. Let go of everything.', OWN.beam!, c3('#5ad8ff', '#2a5aff', '#02102e')),
  entry('shuriken', 'Shadow Stars', 'epic', 'Three throwing stars on three paths.', OWN.shuriken!, c3('#b88aff', '#5a3ab0', '#0e061e')),
  entry('claws', 'Beast Swipe', 'common', 'Three red gashes where it hurts.', OWN.claws!, c3('#ff4a3a', '#a80a14', '#1e0204')),
  entry('vine-lash', 'Vine Lash', 'common', 'A thorny whip that snaps.', borrow(MAGIC, 'Thorn Lash'), c3('#9aea5a', '#3a9a2a', '#0a2404')),
  entry('bat-swarm', 'Bat Swarm', 'epic', 'A cloud of bats peels off your card.', OWN.bats!, c3('#c87aff', '#7a1a5a', '#12041c')),
  entry('sonic-boom', 'Sonic Boom', 'rare', 'Rings of pure noise march across the table.', borrow(SCROLLS, 'Thu’um'), c3('#8affff', '#d8f8ff', '#04202e')),
  entry('pixel-blaster', 'Pixel Blaster', 'common', 'Pew pew, straight out of the arcade.', OWN.pixel!, c3('#4affb0', '#ff4ad8', '#041a12')),
  entry('comet', 'Comet Tail', 'rare', 'A star loops high and crashes down.', borrow(MAGIC, 'Falling Star'), c3('#8ad8ff', '#5a6aff', '#060c30')),
  entry('checkmate', 'Checkmate', 'epic', 'A knight’s move, and the king falls.', OWN.checkmate!, c3('#ffe08a', '#a87ae0', '#140c24')),
];

/** The original attacks, on the tiers they are sold at. */
export const CLASSIC_ATTACKS: readonly AimCosmetic[] = retier(ENTRIES.map(([info, move, colors]) => ({ ...info, move, colors }))).map(
  ({ move, colors, ...info }) => attack(info, move, colors, tierOf(info.rarity)),
);

