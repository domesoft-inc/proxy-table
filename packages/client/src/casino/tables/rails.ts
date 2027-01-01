// Steamways: a painted map with little trains on it, carriages to take on its right, tickets on its left.
import * as THREE from 'three';
import { CARRIAGES, ENGINE, RAIL_MAPS, TRACK_POINTS, closed, paysFor, type RailMap, type RailMapId, type RailsView, type Track } from '@proxytable/shared/tables';
import { button, make } from '../../progress/ui.js';
import { GOLD, WOOD, glow, paint } from '../floor/kit.js';
import { fitText, painted } from '../floor/paint.js';
import { bell, clack, flip, plop, register, rise, strike, tick, uncover } from '../sound.js';
import { lines, paper, parchment } from './paper.js';
import type { Thing, V3 } from './pieces.js';
import { LAND } from './railLand.js';
import { COLOURS, around, boxFrom, fromAbove, fromSeat, onLevel, ring, tag, type Part, type Seen, type TableSet } from './set.js';
import { TOP, group3, laid, printed, rounded, roundTable } from './wares.js';

/** One step of the map's field, which is 100 by 62 of them. */
const U = 0.0162;
const [W, H] = [100 * U, 62 * U];
const DECK = TOP + 0.02;
const R = 1.27;
const PX = 26;
const place = around(1.76);
/** Carriage colours, as on the cards: red, orange, yellow, green, blue, purple, white, black. */
const HUES = ['#d8343c', '#f08322', '#f4d02c', '#3da351', '#2f80e6', '#9a52cc', '#f2f1ea', '#35353f'];
const INK = ['#5a0a10', '#5c2a00', '#5e4a00', '#0c3a18', '#06285a', '#34104e', '#77776c', '#a9a9b6'];
type G = CanvasRenderingContext2D;

/** A small mark for each colour, for those who cannot tell two colours apart. */
function mark(g: G, c: number, x: number, y: number, r: number): void {
  g.beginPath();
  if (c === 0) g.arc(x, y, r * 0.8, 0, 7);
  else if (c === 1) g.rect(x - r * 0.7, y - r * 0.7, r * 1.4, r * 1.4);
  else if (c === 2) for (let i = 0; i < 10; i++) g.lineTo(x + Math.sin((i * Math.PI) / 5) * r * (i % 2 ? 0.45 : 1.05), y - Math.cos((i * Math.PI) / 5) * r * (i % 2 ? 0.45 : 1.05));
  else if (c === 3) for (let i = 0; i < 3; i++) g.lineTo(x + Math.sin((i * Math.PI * 2) / 3) * r, y - Math.cos((i * Math.PI * 2) / 3) * r);
  else if (c === 4) for (let i = 0; i < 4; i++) g.lineTo(x + Math.sin((i * Math.PI) / 2) * r, y - Math.cos((i * Math.PI) / 2) * r);
  else if (c === 5) for (let i = 0; i < 6; i++) g.lineTo(x + Math.sin((i * Math.PI) / 3) * r * 0.95, y - Math.cos((i * Math.PI) / 3) * r * 0.95);
  else if (c === 6) {
    g.rect(x - r * 0.9, y - r * 0.28, r * 1.8, r * 0.56);
    g.rect(x - r * 0.28, y - r * 0.9, r * 0.56, r * 1.8);
  } else {
    g.arc(x, y, r * 0.9, 0.6, Math.PI * 2 - 0.6);
    g.arc(x + r * 0.45, y, r * 0.6, Math.PI * 2 - 0.9, 0.9, true);
  }
  g.closePath();
  g.fill();
}
/** Where a track's spaces lie: middles on the field, and which way they run. */
export function spaces(map: RailMap, track: Track): { at: { x: number; y: number }[]; angle: number } {
  const [a, b] = [map.cities[track.a]!, map.cities[track.b]!];
  const [dx, dy] = [b.x - a.x, b.y - a.y];
  const far = Math.hypot(dx, dy);
  const [ux, uy] = [dx / far, dy / far];
  const side = track.twin === null ? 0 : map.tracks.indexOf(track) < track.twin ? 0.98 : -0.98;
  const step = (far - 2.6) / track.length;
  return { at: Array.from({ length: track.length }, (_, i) => ({ x: a.x + ux * (1.3 + step * (i + 0.5)) - uy * side, y: a.y + uy * (1.3 + step * (i + 0.5)) + ux * side })), angle: Math.atan2(dy, dx) };
}
/** Always the same throw of the dice, so that a map looks the same each time. */
const throws = (seed: number) => (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
const field = (text: string): { x: number; y: number }[] => {
  const n = text.split(' ').map(Number);
  return Array.from({ length: n.length / 2 }, (_, i) => ({ x: n[i * 2]!, y: n[i * 2 + 1]! }));
};
/** A closed line, smooth through all its corners. */
function coast(points: readonly { x: number; y: number }[]): (g: G) => void {
  const mid = (i: number): { x: number; y: number } => {
    const [p, q] = [points[i % points.length]!, points[(i + 1) % points.length]!];
    return { x: ((p.x + q.x) / 2) * PX, y: ((p.y + q.y) / 2) * PX };
  };
  return (g) => {
    const first = mid(0);
    g.beginPath();
    g.moveTo(first.x, first.y);
    for (let i = 1; i <= points.length; i++) {
      const p = points[i % points.length]!;
      const m = mid(i);
      g.quadraticCurveTo(p.x * PX, p.y * PX, m.x, m.y);
    }
    g.closePath();
  };
}
interface Style { sea: [string, string]; land: [string, string]; shore: string; ink: string; halo: string; title: [x: number, y: number]; trees: string; hills: string }
const STYLE: Record<RailMapId, Style> = {
  hoops: { sea: ['#3f86a8', '#235a7c'], land: ['#e6d3a0', '#b7bd7c'], shore: '#f6ecc8', ink: '#2b1a10', halo: '#fff6da', title: [11, 54], trees: '#8a9a55', hills: '#b0956a' },
  europe: { sea: ['#5b93a6', '#2c5f78'], land: ['#f0dfb4', '#cfc08a'], shore: '#fff6d8', ink: '#2b1a10', halo: '#fff6da', title: [10.5, 6], trees: '#9ba662', hills: '#b89c6e' },
  north: { sea: ['#35587a', '#172c48'], land: ['#dfe8ee', '#9fb2bf'], shore: '#ffffff', ink: '#14202c', halo: '#f2f8ff', title: [10, 57.5], trees: '#5d7a78', hills: '#8496a6' },
  mana: { sea: ['#3b2a66', '#140c2c'], land: ['#d8c8a8', '#a89878'], shore: '#e8d8ff', ink: '#160c24', halo: '#fdf6ff', title: [12, 6], trees: '#ffffff', hills: '#ffffff' },
};
const REALMS = [['#fbf3d4', '#dcc98c'], ['#9fd4f2', '#3f86c4'], ['#8a7a94', '#4b3e58'], ['#f2a07c', '#c04a2c'], ['#a5d696', '#4a8f4c']] as const;
function drawMap(g: G, id: RailMapId): void {
  const map: RailMap = RAIL_MAPS[id];
  const style = STYLE[id];
  const [w, h] = [100 * PX, 62 * PX];
  const random = throws(77);
  const sea = g.createRadialGradient(w / 2, h / 2, h * 0.2, w / 2, h / 2, w * 0.62);
  sea.addColorStop(0, style.sea[0]);
  sea.addColorStop(1, style.sea[1]);
  g.fillStyle = sea;
  g.fillRect(0, 0, w, h);
  const places: [(g: G) => void, string, string][] = LAND[id]!.land.map((text) => [coast(field(text)), ...style.land]);
  if (id === 'mana') {
    // Five islands round the gate in the middle.
    for (let k = 0; k < 5; k++) {
      const own = map.cities.slice(k * 4, k * 4 + 4);
      const [cx, cy] = [own.reduce((n, c) => n + c.x, 0) / 4, own.reduce((n, c) => n + c.y, 0) / 4];
      const rim = Array.from({ length: 22 }, (_, i) => {
        const a = (i / 22) * Math.PI * 2;
        const far = Math.max(...own.map((c) => (c.x - cx) * Math.cos(a) + (c.y - cy) * Math.sin(a))) + 2.6 + random() * 1.5;
        return { x: cx + Math.cos(a) * far, y: cy + Math.sin(a) * far };
      });
      places.push([coast(rim), ...REALMS[k]!]);
    }
    const gate = map.cities.at(-1)!;
    places.push([coast(Array.from({ length: 12 }, (_, i) => ({ x: gate.x + Math.cos(i * 0.5236) * 5, y: gate.y + Math.sin(i * 0.5236) * 4.6 }))), '#fff4d0', '#d8a8e8']);
    for (let i = 0; i < 260; i++) {
      g.fillStyle = `rgba(255, 255, 255, ${0.15 + random() * 0.6})`;
      g.beginPath();
      g.arc(random() * w, random() * h, 1 + random() * 2.6, 0, 7);
      g.fill();
    }
  } else {
    g.strokeStyle = 'rgba(255, 255, 255, 0.1)';
    g.lineWidth = 3;
    for (let i = 0; i < 190; i++) {
      const [x, y] = [random() * w, random() * h];
      g.beginPath();
      g.moveTo(x, y);
      g.quadraticCurveTo(x + 14, y - 12, x + 28, y);
      g.quadraticCurveTo(x + 42, y + 12, x + 56, y);
      g.stroke();
    }
  }
  // Shallows, then the shore, then the land.
  g.lineJoin = 'round';
  for (const [width, colour] of [[64, 'rgba(255,255,255,0.07)'], [40, 'rgba(255,255,255,0.09)'], [20, 'rgba(255,255,255,0.14)']] as const) for (const [path] of places) {
    g.strokeStyle = colour;
    g.lineWidth = width;
    path(g);
    g.stroke();
  }
  for (const [path, high, low] of places) {
    const ground = g.createLinearGradient(0, 0, w * 0.5, h);
    ground.addColorStop(0, high);
    ground.addColorStop(1, low);
    g.strokeStyle = style.shore;
    g.lineWidth = 8;
    path(g);
    g.stroke();
    g.fillStyle = ground;
    g.fill();
    g.save();
    g.clip();
    g.strokeStyle = 'rgba(70, 40, 10, 0.16)';
    g.lineWidth = 26;
    g.stroke();
    for (let i = 0; i < (places.length > 3 && id === 'mana' ? 60 : 420); i++) {
      const [x, y] = [random() * w, random() * h];
      g.globalAlpha = 0.34;
      if (random() < 0.62) {
        g.fillStyle = style.trees;
        g.beginPath();
        g.moveTo(x - 9, y);
        g.lineTo(x, y - 24);
        g.lineTo(x + 9, y);
        g.fill();
      } else {
        g.fillStyle = style.hills;
        g.beginPath();
        g.moveTo(x - 30, y);
        g.lineTo(x - 4, y - 34);
        g.lineTo(x + 24, y);
        g.fill();
        g.fillStyle = 'rgba(255, 255, 255, 0.8)';
        g.beginPath();
        g.moveTo(x - 12, y - 23);
        g.lineTo(x - 4, y - 34);
        g.lineTo(x + 5, y - 23);
        g.fill();
      }
    }
    g.restore();
  }
  for (const text of LAND[id]!.water) {
    const lake = coast(field(text));
    g.strokeStyle = style.shore;
    g.lineWidth = 6;
    lake(g);
    g.stroke();
    g.fillStyle = style.sea[0];
    g.fill();
  }
  // The tracks.
  for (const track of map.tracks) {
    const { at, angle } = spaces(map, track);
    const long = at.length > 1 ? Math.hypot(at[1]!.x - at[0]!.x, at[1]!.y - at[0]!.y) * 0.89 : 2.72;
    const must = track.kind === 'sea' ? Math.max(1, Math.floor(track.length / 3)) : 0;
    at.forEach((p, i) => {
      g.save();
      g.translate(p.x * PX, p.y * PX);
      g.rotate(angle);
      const [l, d] = [long * PX, 1.5 * PX];
      if (track.kind === 'tunnel') {
        g.strokeStyle = '#2a1c14';
        g.lineWidth = 9;
        g.setLineDash([12, 7]);
        g.strokeRect(-l / 2, -d / 2, l, d);
        g.setLineDash([]);
      }
      rounded(g, -l / 2, -d / 2, l, d, track.kind === 'sea' ? 16 : 5, track.colour === ENGINE ? (track.kind === 'sea' ? '#b9d2dc' : '#a9a49a') : HUES[track.colour]!);
      g.strokeStyle = track.kind === 'sea' ? '#f4fbff' : 'rgba(20, 12, 8, 0.85)';
      g.lineWidth = 3.5;
      g.beginPath();
      g.roundRect(-l / 2, -d / 2, l, d, track.kind === 'sea' ? 16 : 5);
      g.stroke();
      if (i < must) {
        // An engine for this one: a wheel.
        g.strokeStyle = '#14202c';
        g.lineWidth = 4;
        g.beginPath();
        g.arc(0, 0, 11, 0, 7);
        for (let k = 0; k < 3; k++) {
          g.moveTo(Math.cos(k * 1.047) * 11, Math.sin(k * 1.047) * 11);
          g.lineTo(-Math.cos(k * 1.047) * 11, -Math.sin(k * 1.047) * 11);
        }
        g.stroke();
      } else if (track.colour !== ENGINE) {
        g.fillStyle = INK[track.colour]!;
        g.globalAlpha = 0.62;
        mark(g, track.colour, 0, 0, 9);
      }
      g.restore();
    });
  }
  // The cities, each with its name where it covers least.
  const blocks: [x: number, y: number, w: number, h: number, weight: number][] = map.tracks.flatMap((t) => spaces(map, t).at.map((p) => [p.x - 1.1, p.y - 1.1, 2.2, 2.2, 1] as [number, number, number, number, number]));
  for (const c of map.cities) blocks.push([c.x - 1.3, c.y - 1.3, 2.6, 2.6, 3]);
  const size = 1.62;
  g.textBaseline = 'middle';
  g.textAlign = 'center';
  for (const c of map.cities) {
    g.font = `800 ${size * PX}px Georgia, serif`;
    const wide = g.measureText(c.name).width / PX;
    const room: [number, number][] = [[0, -2.15], [0, 2.15], [wide / 2 + 1.55, 0], [-wide / 2 - 1.55, 0], [wide / 2 + 0.9, -1.6], [-wide / 2 - 0.9, -1.6], [wide / 2 + 0.9, 1.6], [-wide / 2 - 0.9, 1.6]];
    let top = { bad: Infinity, x: 0, y: 0 };
    for (const [dx, dy] of room) {
      const [x, y] = [c.x + dx, c.y + dy];
      const box = [x - wide / 2, y - 0.75, wide, 1.5] as const;
      let bad = box[0] < 0.6 || box[0] + wide > 99.4 || box[1] < 0.5 || box[1] + 1.5 > 61.5 ? 1000 : 0;
      for (const [bx, by, bw, bh, weight] of blocks) bad += weight * Math.max(0, Math.min(box[0] + wide, bx + bw) - Math.max(box[0], bx)) * Math.max(0, Math.min(box[1] + 1.5, by + bh) - Math.max(box[1], by));
      if (bad < top.bad - 0.05) top = { bad, x, y };
    }
    blocks.push([top.x - wide / 2, top.y - 0.8, wide, 1.6, 6]);
    const knob = g.createRadialGradient(c.x * PX - 8, c.y * PX - 9, 3, c.x * PX, c.y * PX, 1.25 * PX);
    knob.addColorStop(0, '#fff3c0');
    knob.addColorStop(0.5, '#e0a83a');
    knob.addColorStop(1, '#8a4a12');
    g.fillStyle = knob;
    g.beginPath();
    g.arc(c.x * PX, c.y * PX, 1.16 * PX, 0, 7);
    g.fill();
    g.strokeStyle = '#2b1408';
    g.lineWidth = 5;
    g.stroke();
    g.lineWidth = 9;
    g.strokeStyle = style.halo;
    g.strokeText(c.name, top.x * PX, top.y * PX);
    g.fillStyle = style.ink;
    g.fillText(c.name, top.x * PX, top.y * PX);
  }
  const [tx, ty] = style.title;
  g.save();
  g.translate(tx * PX, ty * PX);
  g.fillStyle = 'rgba(20, 10, 8, 0.72)';
  g.beginPath();
  g.roundRect(-9 * PX, -2.5 * PX, 18 * PX, 5 * PX, 20);
  g.fill();
  g.strokeStyle = '#d8a83a';
  g.lineWidth = 6;
  g.stroke();
  g.fillStyle = '#ffe9b0';
  lines(g, map.name, 0, 2, 16.6 * PX, 62, 1, 'Georgia, serif', 800);
  g.restore();
}

/** A locomotive's or a wagon's side on a card 300 wide. */
function carriage(g: G, c: number, x: number, y: number, k: number): void {
  const body = c === ENGINE ? '#d8a83a' : HUES[c]!;
  g.save();
  g.translate(x, y);
  g.scale(k, k);
  g.strokeStyle = '#1a1014';
  g.lineWidth = 5;
  const piece = (px: number, py: number, pw: number, ph: number, r: number, fill: string): void => {
    g.fillStyle = fill;
    g.beginPath();
    g.roundRect(px, py, pw, ph, r);
    g.fill();
    g.stroke();
  };
  if (c === ENGINE) {
    piece(-96, -30, 120, 44, 20, body);
    piece(20, -66, 66, 80, 8, '#b8303c');
    piece(32, -54, 38, 30, 5, '#cfe8f4');
    piece(-82, -62, 22, 34, 4, '#35353f');
    piece(-34, -46, 22, 18, 8, '#d8a83a');
    g.fillStyle = 'rgba(255, 255, 255, 0.85)';
    for (const [sx, sy, sr] of [[-66, -84, 14], [-44, -100, 20], [-12, -108, 26]] as const) {
      g.beginPath();
      g.arc(sx, sy, sr, 0, 7);
      g.fill();
    }
  } else {
    piece(-96, -56, 184, 70, 10, body);
    piece(-102, -66, 196, 14, 7, '#4a3528');
    for (let i = 0; i < 4; i++) piece(-82 + i * 42, -40, 28, 26, 5, '#ffeec0');
  }
  for (const wx of c === ENGINE ? [-70, -30, 46] : [-64, -28, 24, 60]) {
    g.fillStyle = '#26262e';
    g.beginPath();
    g.arc(wx, 20, c === ENGINE ? 21 : 15, 0, 7);
    g.fill();
    g.stroke();
    g.fillStyle = '#d8a83a';
    g.beginPath();
    g.arc(wx, 20, 6, 0, 7);
    g.fill();
  }
  g.restore();
}
function card(c: number, n: number): THREE.Object3D {
  return paper(0.132, 0.088, 330, (g, w, h) => {
    const back = g.createLinearGradient(0, 0, w, h);
    if (c === ENGINE) ['#ff8a7a', '#ffd27a', '#b8f29a', '#8ad2ff', '#d9a8ff'].forEach((x, i) => back.addColorStop(i / 4, x));
    else if (c > ENGINE) {
      back.addColorStop(0, '#2a3a6e');
      back.addColorStop(1, '#161e40');
    } else {
      back.addColorStop(0, '#fffaf0');
      back.addColorStop(1, HUES[c]!);
    }
    g.fillStyle = back;
    g.beginPath();
    g.roundRect(3, 3, w - 6, h - 6, 20);
    g.fill();
    g.strokeStyle = c < ENGINE ? HUES[c]! : '#d8a83a';
    g.lineWidth = 10;
    g.stroke();
    if (c > ENGINE) {
      g.fillStyle = '#d8a83a';
      g.font = '800 46px Georgia, serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText('Steamways', w / 2, h / 2);
      return;
    }
    carriage(g, c, w / 2, h * 0.64, 1.12);
    if (c < ENGINE) {
      g.fillStyle = INK[c]!;
      mark(g, c, w - 34, 34, 15);
    }
    if (n) {
      g.fillStyle = '#1a1014';
      g.beginPath();
      g.arc(46, 46, 36, 0, 7);
      g.fill();
      g.fillStyle = '#ffe9b0';
      fitText(g, String(n), 46, 50, 56, 54);
    }
  });
}
function ticket(id: RailMapId, i: number, look: string): THREE.Object3D {
  const map: RailMap = RAIL_MAPS[id];
  const t = map.tickets[i]!;
  return paper(0.2, 0.1, 480, (g, w, h) => {
    parchment(g, w, h, 18);
    if (t.long || look) {
      g.strokeStyle = look === 'done' ? '#2fae54' : look === 'lost' ? '#c8302c' : look === 'on' ? '#1f6fe0' : '#8a3ad0';
      g.lineWidth = look ? 14 : 9;
      g.beginPath();
      g.roundRect(8, 8, w - 16, h - 16, 16);
      g.stroke();
    }
    g.fillStyle = '#2b1a10';
    lines(g, map.cities[t.a]!.name, w * 0.38, h * 0.28, w * 0.66, 52, 1, 'Georgia, serif');
    lines(g, map.cities[t.b]!.name, w * 0.38, h * 0.73, w * 0.66, 52, 1, 'Georgia, serif');
    g.strokeStyle = '#a8763a';
    g.lineWidth = 4;
    g.setLineDash([10, 8]);
    g.beginPath();
    g.moveTo(w * 0.1, h * 0.5);
    g.lineTo(w * 0.68, h * 0.5);
    g.stroke();
    g.setLineDash([]);
    g.fillStyle = look === 'done' ? '#2fae54' : t.long ? '#8a3ad0' : '#b8303c';
    g.beginPath();
    g.arc(w * 0.85, h / 2, h * 0.27, 0, 7);
    g.fill();
    g.fillStyle = '#fff8e0';
    fitText(g, look === 'done' ? '✓' : String(t.points), w * 0.85, h / 2 + 4, h * 0.44, 76);
  });
}
/** A whole train of `n`, an engine before its wagons, along x. */
function train(seat: number, n: number, length: number): THREE.Object3D {
  return group3((kit) => {
    const colour = paint(COLOURS[seat]!, 0.45, 0.05);
    const dark = paint(new THREE.Color(COLOURS[seat]!).multiplyScalar(0.45).getStyle(), 0.6, 0);
    const iron = paint('#22222a', 0.6, 0.1);
    for (let i = 0; i < n; i++) {
      const x = (i - (n - 1) / 2) * length;
      kit.box(0.041, 0.005, 0.0165, iron, x, 0.0065, 0);
      for (const px of [-0.012, 0.012]) for (const side of [-1, 1]) kit.cylinder(0.0045, 0.0045, 0.003, iron, x + px, 0.0045, side * 0.0085, 10).rotation.x = Math.PI / 2;
      if (i === n - 1) {
        const boiler = kit.cylinder(0.0078, 0.0078, 0.027, colour, x + 0.0065, 0.0165, 0, 14);
        boiler.rotation.z = Math.PI / 2;
        kit.box(0.014, 0.0205, 0.0175, colour, x - 0.013, 0.019, 0);
        kit.box(0.0165, 0.003, 0.02, dark, x - 0.013, 0.0305, 0);
        kit.cylinder(0.0036, 0.0024, 0.011, dark, x + 0.0145, 0.028, 0, 10);
        kit.ball(0.0032, GOLD, x + 0.003, 0.0255, 0);
      } else {
        kit.box(0.038, 0.014, 0.0165, colour, x, 0.016, 0);
        kit.box(0.0405, 0.0035, 0.0185, dark, x, 0.0247, 0);
      }
    }
  });
}

interface Ui { track?: number | null; city?: number | null; show?: number | null; keep?: number[]; offered?: string }
const ui = (s: Seen<RailsView>): Ui => s.ui as Ui;
// A screen is wide: the tickets go to the left of the map, the carriages to its right.
const [LEFT, OPEN, HAND] = [-W / 2 - 0.135, W / 2 + 0.1, W / 2 + 0.243];
const yawOf = (s: Seen<RailsView> | null): number => (s ? place(s.seat ?? 0, s.n || 2).yaw : 0);
const onMap = (yaw: number, x: number, y: number, up = 0): V3 => {
  const p = ring(yaw, (y - 31) * U, (x - 50) * U);
  return [p.x, DECK + up, p.z];
};
const beside = (yaw: number, side: number, r: number, up = 0.006): V3 => {
  const p = ring(yaw, r, side);
  return [p.x, TOP + up, p.z];
};
/** What is ticked among the tickets on offer: all of them, to begin with. */
function keeping(s: Seen<RailsView>): number[] {
  const offer = s.v.offer[s.seat!]!;
  const u = ui(s);
  if (u.offered !== offer.join()) Object.assign(u, { offered: offer.join(), keep: [...offer] });
  return u.keep!;
}
const layable = (s: Seen<RailsView>, i: number): string | null => closed(s.v, s.seat!, i) ?? (paysFor(s.v, s.seat!, i).length ? null : `You need ${RAIL_MAPS[s.v.map].tracks[i]!.length} ${RAIL_MAPS[s.v.map].tracks[i]!.colour === ENGINE ? 'of one colour' : CARRIAGES[RAIL_MAPS[s.v.map].tracks[i]!.colour]}${RAIL_MAPS[s.v.map].tracks[i]!.kind === 'sea' ? ' with an engine among them' : ''}`);

export const RAILS_SET: TableSet<RailsView> = {
  kind: 'rails',
  colours: COLOURS,
  keeps: true,
  build: (kit) => roundTable(kit, R, '#1f3a34', 5),
  make(shape) {
    if (shape.startsWith('tag:')) return tag(shape);
    const [what, a = '', b = '', c = ''] = shape.split(':');
    if (what === 'map') return group3((kit) => {
      kit.box(W + 0.05, 0.018, H + 0.05, WOOD, 0, -0.011, 0);
      for (const x of [-1, 1]) for (const z of [-1, 1]) kit.cylinder(0.022, 0.022, 0.022, GOLD, x * (W / 2 + 0.014), -0.008, z * (H / 2 + 0.014), 18);
      laid(kit, painted(100 * PX, 62 * PX, (g) => drawMap(g, a as RailMapId)), W, H, 0, 0, 0, 0.1);
    });
    if (what === 'train') return train(Number(a), Number(b), Number(c));
    if (what === 'card') return card(Number(a), Number(b));
    if (what === 'ticket') return ticket(a as RailMapId, Number(b), c);
    if (what === 'pile') return group3((kit) => {
      const n = Math.min(30, Number(b));
      const size: [number, number] = a === 'tickets' ? [0.2, 0.1] : [0.132, 0.088];
      kit.box(size[0], 0.0012 * n, size[1], paint('#e8dcc0', 0.9, 0), 0, 0.0006 * n, 0);
      const top = a === 'tickets' ? paper(0.2, 0.1, 480, (g, w, h) => {
        rounded(g, 3, 3, w - 6, h - 6, 18, '#7a2030');
        g.strokeStyle = '#d8a83a';
        g.lineWidth = 8;
        g.strokeRect(20, 20, w - 40, h - 40);
        g.fillStyle = '#ffe9b0';
        fitText(g, 'TICKETS', w / 2, h / 2, w * 0.7, 80);
      }) : card(9, 0);
      top.position.y = 0.0012 * n + 0.001;
      kit.to.add(top);
    });
    if (what === 'station') return group3((kit) => {
      const colour = paint(COLOURS[Number(a)]!, 0.5, 0);
      kit.box(0.032, 0.02, 0.024, paint('#f4e6c8', 0.8, 0), 0, 0.01, 0);
      const roof = kit.mesh(new THREE.CylinderGeometry(0.0195, 0.0195, 0.036, 3), colour, 0, 0.0285, 0);
      roof.rotation.set(0, 0, Math.PI / 2);
      roof.rotation.x = Math.PI / 2;
      kit.box(0.007, 0.028, 0.007, colour, 0.009, 0.034, 0);
      kit.box(0.006, 0.011, 0.001, paint('#5a3418', 0.9, 0), 0, 0.006, 0.0125);
    });
    if (what === 'parcel') return group3((kit) => {
      const top = printed(painted(96, 96, (g) => {
        g.fillStyle = '#c98f4e';
        g.fillRect(0, 0, 96, 96);
        g.fillStyle = '#b8303c';
        g.fillRect(40, 0, 16, 96);
        g.fillStyle = '#fff4d0';
        g.beginPath();
        g.arc(48, 48, 36, 0, 7);
        g.fill();
        g.fillStyle = '#2b1a10';
        fitText(g, a, 48, 52, 50, 62);
      }), 0.4);
      const side = paint('#b07a3c', 0.9, 0);
      kit.to.add(Object.assign(new THREE.Mesh(new THREE.BoxGeometry(0.021, 0.014, 0.021), [side, side, top, side, side, side]), {}));
      kit.to.children.at(-1)!.position.y = 0.007;
    });
    // A bright ring round a city, or a bar along a track.
    return group3((kit) => {
      const light = glow(b || '#7dff9a', 1);
      if (what === 'ring') kit.mesh(new THREE.TorusGeometry(Number(a), 0.0032, 8, 32), light, 0, 0.004, 0).rotation.x = Math.PI / 2;
      else for (const side of [-1, 1]) {
        kit.box(Number(a), 0.003, 0.0035, light, 0, 0.003, side * 0.0155);
        kit.box(0.0035, 0.003, 0.0345, light, (side * Number(a)) / 2, 0.003, 0);
      }
    });
  },
  things(s) {
    const v = s?.v ?? null;
    const id: RailMapId = v?.map ?? 'hoops';
    const map: RailMap = RAIL_MAPS[id];
    const yaw = yawOf(s);
    const turn: V3 = [0, yaw, 0];
    const out: Thing[] = [{ id: 'map', shape: `map:${id}`, at: [0, DECK, 0], turn }];
    if (!v || !s) return out;
    const u = ui(s);
    map.tracks.forEach((t, i) => {
      const { at, angle } = spaces(map, t);
      const [x, y] = [at.reduce((n, p) => n + p.x, 0) / at.length, at.reduce((n, p) => n + p.y, 0) / at.length];
      const step = at.length > 1 ? Math.hypot(at[1]!.x - at[0]!.x, at[1]!.y - at[0]!.y) * U : 0.05;
      if (v.owner[i] !== null) {
        const from = ring(place(v.owner[i]!, s.n).yaw, 1);
        out.push({ id: `t${i}`, shape: `train:${v.owner[i]}:${t.length}:${step.toFixed(4)}`, at: onMap(yaw, x, y), turn: [0, yaw - angle, 0], from: [from.x, TOP + 0.1, from.z], hop: 0.16, slow: 1.3 });
      } else if (u.track === i && s.mine) out.push({ id: `on${i}`, shape: `bar:${(t.length * step + 0.004).toFixed(3)}:${layable(s, i) ? '#ff6a5a' : '#7dff9a'}`, at: onMap(yaw, x, y), turn: [0, yaw - angle, 0], quick: true });
    });
    for (const { city, seat } of v.built) out.push({ id: `s${city}`, shape: `station:${seat}`, at: onMap(yaw, map.cities[city]!.x, map.cities[city]!.y), turn, hop: 0.1 });
    v.parcels.forEach((n, i) => {
      const c = map.cities[i]!;
      if (n) out.push({ id: `p${i}`, shape: `parcel:${n}`, at: onMap(yaw, c.x + 1.15, c.y - 1.15), turn, size: 1.5 });
    });
    // What can be taken: five carriages and the pile on the right, the tickets on the left.
    const taking = s.mine && (v.phase === 'turn' || v.phase === 'second');
    const high = H / 2 - 0.06;
    v.open.forEach((c, i) => {
      const may = taking && (v.phase === 'turn' || c !== ENGINE);
      out.push({ id: `o${i}-${c}`, shape: `card:${c}:0`, at: beside(yaw, OPEN, -high + 0.16 + i * 0.1, 0.01), turn, from: beside(yaw, OPEN, -high, 0.05), ...(may ? { press: () => s.play({ do: 'draw', open: i }) } : {}) });
    });
    if (v.deck) out.push({ id: 'deck', shape: `pile:cards:${Math.ceil(v.deck / 4)}`, at: beside(yaw, OPEN, -high + 0.03, 0.001), turn, ...(taking ? { press: () => s.play({ do: 'draw' }) } : {}) });
    if (v.pile) out.push({ id: 'pile', shape: `pile:tickets:${v.pile}`, at: beside(yaw, LEFT, -high + 0.1, 0.001), turn, ...(s.mine && v.phase === 'turn' ? { press: () => s.play({ do: 'tickets' }) } : {}) });
    const me = s.seat;
    for (let i = 0; i < s.n; i++) if (i !== me) {
      // Along the far edge of the map, in the order they sit, so that the map may fill the picture.
      const k = s.seat === null ? i : (i - s.seat - 1 + s.n) % s.n;
      const others = s.seat === null ? s.n : s.n - 1;
      const p = ring(yaw, -H / 2 - 0.075, ((others - 1) / 2 - k) * 0.42);
      const now = s.turn.includes(i);
      out.push({ id: `n${i}`, shape: `tag:${s.name(i)}|${v.trains[i]} trains, ${v.held[i]} cards|${now ? '#ffd23f' : COLOURS[i]}|0.36${now ? '|now' : ''}`, at: [p.x, TOP + 0.05, p.z] });
    }
    const mark2 = (city: number, colour: string, r = 0.0245): void => {
      const c = map.cities[city]!;
      if (!out.some((t) => t.id === `r${city}`)) out.push({ id: `r${city}`, shape: `ring:${r}:${colour}`, at: onMap(yaw, c.x, c.y), quick: true });
    };
    if (me === null) return out;
    if (v.phase === 'over') {
      const ends = v.ends!;
      v.kept[me]!.forEach((t, k, all) => out.push({ id: `k${t}`, shape: `ticket:${id}:${t}:${ends[me]!.done[k] ? 'done' : 'lost'}`, at: beside(yaw, LEFT, -high + 0.05 + k * Math.min(0.106, 0.88 / all.length), 0.006 + k * 0.001), turn }));
      return out;
    }
    const offer = v.offer[me]!;
    if (offer.length) {
      const keep = keeping(s);
      offer.forEach((t, k) => {
        const on = keep.includes(t);
        out.push({
          id: `k${t}`, shape: `ticket:${id}:${t}:${on ? 'on' : ''}`, at: beside(yaw, LEFT + (on ? 0.012 : -0.012), -0.02 + k * 0.118, on ? 0.02 : 0.006), turn, size: 1.12,
          press: () => {
            u.keep = on ? keep.filter((x) => x !== t) : [...keep, t];
            tick();
            s.again();
          },
        });
        if (on) for (const city of [map.tickets[t]!.a, map.tickets[t]!.b]) mark2(city, ['#4aa8ff', '#ff8a3a', '#7dff9a', '#ff6bd6'][k]!);
      });
    }
    // The hand, by colour, with how many of each.
    const row = v.hands[me]!.flatMap((n, c) => (n ? [c] : []));
    row.forEach((c, k) => out.push({ id: `h${c}`, shape: `card:${c}:${v.hands[me]![c]}`, at: beside(yaw, HAND, -high + 0.03 + k * 0.1, 0.01), turn }));
    if (offer.length) return out;
    const kept = v.kept[me]!;
    kept.forEach((t, k) => {
      const on = u.show === t;
      out.push({
        id: `k${t}`, shape: `ticket:${id}:${t}:${v.done[k] ? 'done' : on ? 'on' : ''}`, at: beside(yaw, LEFT, -high + 0.21 + k * Math.min(0.106, 0.72 / kept.length), 0.006 + k * 0.0012 + (on ? 0.02 : 0)), turn,
        press: () => {
          u.show = on ? null : t;
          tick();
          s.again();
        },
      });
      if (on || (u.show === undefined || u.show === null) && !v.done[k]) for (const city of [map.tickets[t]!.a, map.tickets[t]!.b]) mark2(city, on ? '#4aa8ff' : '#ffd23f', on ? 0.03 : 0.0235);
    });
    if (u.city !== undefined && u.city !== null && s.mine) out.push({ id: 'city', shape: 'ring:0.034:#7dff9a', at: onMap(yaw, map.cities[u.city]!.x, map.cities[u.city]!.y), quick: true });
    return out;
  },
  hit(s, ray) {
    if (!s.mine || s.v.phase !== 'turn') return null;
    const p = onLevel(ray, DECK);
    if (!p) return null;
    const yaw = yawOf(s);
    const x = (p.x * Math.cos(yaw) - p.z * Math.sin(yaw)) / U + 50;
    const y = (p.x * Math.sin(yaw) + p.z * Math.cos(yaw)) / U + 31;
    const map: RailMap = RAIL_MAPS[s.v.map];
    const u = ui(s);
    if (s.v.stations[s.seat!]! > 0) {
      const city = map.cities.findIndex((c) => Math.hypot(c.x - x, c.y - y) < 1.25);
      if (city >= 0) return { key: `c${city}`, act: () => {
        Object.assign(u, { city: u.city === city ? null : city, track: null });
        tick();
        s.again();
      } };
    }
    let near = { far: 1.25, i: -1 };
    map.tracks.forEach((t, i) => {
      if (s.v.owner[i] !== null) return;
      for (const q of spaces(map, t).at) {
        const far = Math.hypot(q.x - x, q.y - y);
        if (far < near.far) near = { far, i };
      }
    });
    if (near.i < 0) return null;
    const { i } = near;
    return { key: `t${i}`, act: () => {
      const ways = layable(s, i) ? [] : paysFor(s.v, s.seat!, i);
      // The same track again lays it, where there is no choice to make.
      if (u.track === i && ways.length) return s.play({ do: 'lay', track: i, colour: ways[0]!.colour });
      Object.assign(u, { track: i, city: null });
      tick();
      s.again();
    } };
  },
  bar(s) {
    const { v } = s;
    if (v.phase === 'over' && v.ends) return [make('span', 'ct-note', v.ends.map((e, i) => `${s.name(i)}: track ${v.points[i]}, tickets ${e.tickets}${v.parcelPoints[i] ? `, passengers ${v.parcelPoints[i]}` : ''}${e.left ? `, stations ${e.left}` : ''}${e.crown ? ', longest line 10' : ''}`).join(' · '))];
    if (s.seat === null || s.phase !== 'playing') return [];
    const u = ui(s);
    if (v.offer[s.seat]!.length) {
      const keep = keeping(s);
      const go = button('ct-go', `Keep ${keep.length}`, () => s.play({ do: 'keep', keep }));
      go.disabled = keep.length < v.least;
      return [make('span', 'ct-note', `Click a ticket to keep it or not. At least ${v.least === 1 ? 'one' : 'two'} must stay.`), go];
    }
    if (!s.mine) return [];
    if (v.phase === 'tunnel') {
      const { track, colour, engines, more } = v.tunnel!;
      const hand = v.hands[s.seat]!;
      const spare = colour === ENGINE ? 0 : Math.min(more, hand[colour]! - (RAIL_MAPS[v.map].tracks[track]!.length - engines));
      const go = button('ct-go', `Pay ${more} more`, () => s.play({ do: 'on' }));
      go.disabled = spare + hand[ENGINE]! - engines < more;
      return [go, button('st-btn', 'Leave the tunnel', () => s.play({ do: 'back' }))];
    }
    const out: Part[] = [];
    if (v.phase === 'turn') {
      if (u.track !== undefined && u.track !== null && v.owner[u.track] === null && !layable(s, u.track)) {
        const t = RAIL_MAPS[v.map].tracks[u.track]!;
        const i = u.track;
        for (const { colour, engines } of paysFor(v, s.seat, i).slice(0, 6)) {
          const n = t.length - engines;
          const words = colour === ENGINE || !n ? `${engines} ${engines === 1 ? 'engine' : 'engines'}` : `${n} ${CARRIAGES[colour]}${engines ? ` and ${engines} ${engines === 1 ? 'engine' : 'engines'}` : ''}`;
          const it = button(out.length ? 'st-btn' : 'ct-go', out.length ? words : `Lay for ${TRACK_POINTS[t.length]}: ${words}`, () => s.play({ do: 'lay', track: i, colour }));
          out.push(it);
        }
      }
      if (u.city !== undefined && u.city !== null) out.push(button('ct-go', `Station in ${RAIL_MAPS[v.map].cities[u.city]!.name} (${4 - v.stations[s.seat]!} of a colour)`, () => s.play({ do: 'station', city: u.city })));
      if (v.pile) out.push(button('st-btn', 'New tickets', () => s.play({ do: 'tickets' })));
      if (v.trip) out.push(button('st-btn', `Send the passenger: ${v.trip} points`, () => s.play({ do: 'ride' })));
      if (!v.deck && !v.open.length && !v.pile) out.push(button('st-btn', 'Pass', () => s.play({ do: 'pass' })));
    }
    return out;
  },
  score: (s, i) => (s.v.ends ? `${s.v.ends[i]!.total}` : `${s.v.points[i]! + s.v.parcelPoints[i]!}`),
  words(s) {
    const { v } = s;
    if (v.phase === 'start') return s.mine ? 'Which of these journeys will you make?' : 'The others are picking tickets';
    if (!s.mine) return `${s.name(v.turn)} to play`;
    if (v.phase === 'tickets') return 'Which will you keep?';
    if (v.phase === 'second') return 'Take a second carriage';
    if (v.phase === 'tunnel') return `The tunnel costs ${v.tunnel!.more} more`;
    const u = ui(s);
    const i = u.track;
    if (i !== undefined && i !== null && v.owner[i] === null) {
      const t = RAIL_MAPS[v.map].tracks[i]!;
      const names = `${RAIL_MAPS[v.map].cities[t.a]!.name} to ${RAIL_MAPS[v.map].cities[t.b]!.name}`;
      return `${names}: ${layable(s, i) ?? `${TRACK_POINTS[t.length]} ${t.length === 1 ? 'point' : 'points'}`}`;
    }
    return 'Take two carriages, or click a track';
  },
  view(s) {
    const yaw = yawOf(s);
    const points = boxFrom(yaw, LEFT - 0.11, HAND + 0.07, TOP, DECK, -H / 2 - 0.08, H / 2 + 0.02);
    return s.angle === 'top' ? fromAbove(yaw, points) : fromSeat(yaw, 1.5, points, 2.15);
  },
  angles: ['top', 'seat'],
  place,
  rules: [
    'Join cities with track. On your turn do one thing: take two carriages, lay one track, or look at three new tickets and keep at least one.',
    'To lay a track pay as many carriages of its colour as it has spaces; a grey one takes any one colour. Engines stand for any colour. An engine from the open five counts as both your carriages.',
    'A track brings 1, 2, 4, 7, 10, 15, 18 or 21 points for its length. Each ticket names two cities: join them by your own tracks for its points, or lose as many at the end. The longest unbroken line brings 10.',
    'Ferries, with a wheel on them, want an engine for each wheel. Tunnels, with a broken edge, turn up three cards: for each of your colour you pay one more, or give up.',
    'With two or three players only one of two tracks side by side is laid. When somebody has two trains or fewer, everyone has one more turn.',
    'Stations add-on: click a city to build one, for 1, 2, then 3 of a colour. It lets you use one track of somebody else’s from there for your tickets. Each one you keep is worth 4.',
    'Passengers add-on: parcels wait in the cities. Twice in a game, instead of anything else, your passenger rides your longest haul and brings home all that lies on the way.',
  ],
  sound(was, now) {
    const { v } = now;
    if (v.phase === 'over') register();
    else if (v.count !== was.v.count) {
      const l = v.lately!;
      if (l.track !== undefined) {
        const n = RAIL_MAPS[v.map].tracks[l.track]!.length;
        for (let i = 0; i < n; i++) setTimeout(() => strike(0.12), 350 + i * 80);
        setTimeout(() => rise(Math.min(8, n + 1)), 500 + n * 80);
      } else if (l.path) uncover(3);
      else plop();
    } else if (v.phase === 'tunnel' && was.v.phase !== 'tunnel') bell();
    else if (v.phase === 'tickets' || was.v.phase === 'start') flip();
    else clack();
    if (v.said && v.turn !== was.v.turn) Object.assign(now.ui, { track: null, city: null });
  },
};
