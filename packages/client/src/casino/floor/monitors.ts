// The little monitor beside every machine: who has the best score there, or won and lost the most. What the
// others have done comes from their own computers through the server, and is remembered here, so that
// a friend's score still stands when they are not in. All the screens are one picture on one surface.
import * as THREE from 'three';
import { measureOf, rank, readCard, scoreKey, type Measure, type Ranked, type ScoreCard } from '@proxytable/shared';
import { TABLE_GAMES } from '@proxytable/shared/tables';
import { getPref, setPref } from '../../prefs.js';
import { n } from '../room.js';
import { CHROME, DARK, GOLD, make3d } from './kit.js';
import { fitText, painted } from './paint.js';
import type { Station } from './plan.js';
import { live } from './play.js';
import { ownColours } from './screen.js';

const KEPT = 'casino.scores';
const KEPT_MOST = 30;
/** One screen's part of the picture, in dots. */
const CELL = { w: 384, h: 240 };
const ACROSS = 8;
const SIZE = { w: 0.6, h: 0.375 };
/** At least so long between two paintings. */
const PAINT_S = 0.5;

interface Player { name: string; card: ScoreCard }
/** What is told apart by: the figure's number, which stays with a player, or the name. */
export const playerKey = (name: string, look?: number): string => (look === undefined ? `n:${name.toLowerCase()}` : `p:${look}`);

/** The others' scores from earlier visits, whatever was really saved. */
export function remembered(raw: unknown): Map<string, Player> {
  const all = new Map<string, Player>();
  for (const it of Array.isArray(raw) ? raw : []) {
    const [key, name, card] = Array.isArray(it) ? (it as unknown[]) : [];
    const read = readCard(card);
    if (typeof key === 'string' && typeof name === 'string' && read) all.set(key, { name: name.slice(0, 24), card: read });
  }
  return all;
}

const HEADS: Record<Measure, string> = { score: 'HIGH SCORES', money: 'MOST WON', wins: 'MOST WINS', debt: 'OWES THE MOST' };
const COLOURS: Record<Measure, string> = { score: '#ffd23f', money: '#5cf08a', wins: '#39d5ff', debt: '#ff5f6e' };

/** What a monitor says, line by line. */
export function linesOf(kind: string, players: readonly Player[]): { head: string; colour: string; rows: Ranked[] }[] {
  const measure = measureOf(kind);
  const { best, worst } = rank(kind, players, measure === 'money' ? 2 : 3);
  const first = { head: HEADS[measure], colour: COLOURS[measure], rows: best };
  return measure === 'money' ? [first, { head: 'MOST LOST', colour: '#ff5f6e', rows: worst }] : [first];
}

export interface Monitors {
  /** Your own numbers. */
  mine(name: string, card: ScoreCard): void;
  /** Another player's, now or from before. */
  put(key: string, name: string, card: unknown): void;
  /** Every frame: paints what has changed. */
  draw(dt: number): void;
}

/** Puts a monitor at each of `stations`; `name` is what a game is called, nothing for what is none. */
export function monitors(scene: THREE.Object3D, stations: readonly Station[], name: (kind: string) => string | undefined): Monitors {
  const games = stations.filter((s) => name(s.kind));
  const kinds = [...new Map(games.map((s) => [scoreKey(s.kind), name(scoreKey(s.kind)) ?? name(s.kind)!]))];
  const down = Math.ceil(kinds.length / ACROSS);
  const [W, H] = [CELL.w * ACROSS, CELL.h * down];
  const texture = painted(W, H, (g) => {
    g.fillStyle = '#0a0614';
    g.fillRect(0, 0, W, H);
  });
  const at: number[] = [];
  const uv: number[] = [];
  const frames = new THREE.Group();
  scene.add(frames);
  const screen = (x: number, y: number, z: number, yaw: number, tilt: number, cell: number): void => {
    const turn = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(tilt, yaw, 0, 'YXZ')).setPosition(x, y, z);
    const back = new THREE.Group();
    back.applyMatrix4(turn);
    frames.add(back);
    make3d(back).box(SIZE.w + 0.05, SIZE.h + 0.05, 0.035, DARK, 0, 0, -0.02);
    make3d(back).box(SIZE.w + 0.065, 0.014, 0.045, GOLD, 0, SIZE.h / 2 + 0.03, -0.02);
    const [left, top] = [(cell % ACROSS) / ACROSS, 1 - Math.floor(cell / ACROSS) / down];
    for (const [sx, sy] of [[-1, 1], [-1, -1], [1, -1], [-1, 1], [1, -1], [1, 1]] as const) {
      at.push(...new THREE.Vector3((sx * SIZE.w) / 2, (sy * SIZE.h) / 2, 0.001).applyMatrix4(turn).toArray());
      uv.push(left + (sx > 0 ? 1 / ACROSS : 0), top - (sy < 0 ? 1 / down : 0));
    }
  };
  for (const s of games) {
    const cell = kinds.findIndex(([kind]) => kind === scoreKey(s.kind));
    const yaw = (s.turn * Math.PI) / 2;
    const place = (x: number, z: number): [number, number] => [s.x + Math.cos(yaw) * x + Math.sin(yaw) * z, s.z - Math.sin(yaw) * x + Math.cos(yaw) * z];
    // Over a table it hangs under the table's sign, for both sides; the tower is as high as that.
    if (s.kind in TABLE_GAMES && s.kind !== 'quiz') {
      const [x, z] = [s.x, s.z];
      for (const way of [0, Math.PI]) screen(x, 2.72, z + Math.cos(way) * 0.045, way, 0.12, cell);
      for (const side of [-1, 1]) make3d(frames).cylinder(0.008, 0.008, 0.2, GOLD, x + side * 0.24, 3.0, z, 6);
      continue;
    }
    const [x, z] = place(s.w / 2 + (s.kind in TABLE_GAMES ? -0.1 : 0.4), s.d / 2 - (s.kind in TABLE_GAMES ? 0.1 : 0.16));
    screen(x, 1.5, z, yaw, -0.12, cell);
    const on = make3d(frames);
    on.cylinder(0.018, 0.018, 1.32, CHROME, x - Math.sin(yaw) * 0.05, 0.68, z - Math.cos(yaw) * 0.05, 10);
    on.cylinder(0.13, 0.15, 0.03, CHROME, x - Math.sin(yaw) * 0.05, 0.015, z - Math.cos(yaw) * 0.05, 20);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.computeVertexNormals();
  scene.add(live(new THREE.Mesh(geometry, ownColours(new THREE.MeshBasicMaterial({ map: texture }), 0.74))));

  const others = remembered(getPref<unknown>(KEPT, []));
  let me: Player | null = null;
  const said = kinds.map(() => '');
  let changed = true;
  let since = PAINT_S;
  const g = (texture.image as HTMLCanvasElement).getContext('2d')!;
  function paint(cell: number, title: string, parts: ReturnType<typeof linesOf>): void {
    const [x, y] = [(cell % ACROSS) * CELL.w, Math.floor(cell / ACROSS) * CELL.h];
    const { w, h } = CELL;
    g.save();
    g.beginPath();
    g.rect(x, y, w, h);
    g.clip();
    g.translate(x, y);
    g.fillStyle = '#0c0820';
    g.fillRect(0, 0, w, h);
    g.fillStyle = '#1d1440';
    g.fillRect(0, 0, w, 40);
    g.fillStyle = '#ffffff';
    fitText(g, title.toUpperCase(), w / 2, 22, w - 24, 27);
    let line = 62;
    for (const { head, colour, rows } of parts) {
      g.fillStyle = colour;
      fitText(g, head, w / 2, line, w - 24, 23);
      line += 31;
      const places = parts.length > 1 ? 2 : 3;
      for (let i = 0; i < places; i++, line += parts.length > 1 ? 29 : 46) {
        const it = rows[i];
        const size = parts.length > 1 ? 25 : 34;
        g.font = `700 ${size}px system-ui, sans-serif`;
        g.textBaseline = 'middle';
        g.textAlign = 'left';
        g.fillStyle = it && it.name === me?.name ? '#ffe58a' : it ? '#f4efff' : '#4a4268';
        const value = it ? `${it.value > 0 && parts.length > 1 ? '+' : ''}${n(it.value)}` : '–';
        const wide = g.measureText(value).width;
        g.fillText(`${i + 1}  ${it?.name ?? ''}`, 18, line, w - wide - 52);
        g.textAlign = 'right';
        if (it) g.fillStyle = colour;
        g.fillText(value, w - 18, line);
      }
    }
    g.restore();
  }
  return {
    mine(who, card) {
      me = { name: who, card };
      changed = true;
    },
    put(key, who, raw) {
      const card = readCard(raw);
      if (!card) return;
      others.delete(key);
      others.set(key, { name: who, card });
      while (others.size > KEPT_MOST) others.delete(others.keys().next().value!);
      setPref(KEPT, [...others].map(([k, p]) => [k, p.name, p.card]));
      changed = true;
    },
    draw(dt) {
      since += dt;
      if (!changed || since < PAINT_S) return;
      since = 0;
      changed = false;
      const all = [...(me ? [me] : []), ...others.values()];
      let any = false;
      kinds.forEach(([kind, title], i) => {
        const parts = linesOf(kind, all);
        const now = JSON.stringify(parts);
        if (now === said[i]) return;
        said[i] = now;
        any = true;
        paint(i, title, parts);
      });
      if (any) texture.needsUpdate = true;
    },
  };
}
