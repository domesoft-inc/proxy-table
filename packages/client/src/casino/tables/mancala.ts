// Mancala: a carved board of olive wood, with stones in the five colours of mana.
import * as THREE from 'three';
import { sowable, storeOf, type MancalaState } from '@proxytable/shared/tables';
import { GOLD, paint, type Kit } from '../floor/kit.js';
import { fitText, painted } from '../floor/paint.js';
import { clink, rise, strike } from '../sound.js';
import type { Thing, V3 } from './pieces.js';
import { box3, fromAbove, fromSeat, onLevel, sides, type Seen, type TableSet } from './set.js';
import { TOP, halo, laid, rounded, squareTable } from './wares.js';

type View = Omit<MancalaState, 'level'>;
const LONG = 1.62;
const BROAD = 0.56;
const HIGH = 0.09;
const DECK = TOP + HIGH;
const PIT = 0.084;
const STEP = 0.19;
const ROW = 0.125;
const STORE = { x: 0.69, rx: 0.075, rz: 0.2 };
const place = sides(1.12);

/** The middle of a pit, and whether it is a store. */
const pitAt = (i: number): { x: number; z: number; store: boolean } => {
  const k = i % 7;
  const side = i < 7 ? 1 : -1;
  return k === 6 ? { x: side * STORE.x, z: 0, store: true } : { x: side * (k - 2.5) * STEP, z: side * ROW, store: false };
};
/** Where the `n`th stone in a pit lies: round and round from the middle, then on top of the others. */
function lies(pit: number, n: number): V3 {
  const { x, z, store } = pitAt(pit);
  const layer = store ? 26 : 8;
  const k = n % layer;
  const up = Math.floor(n / layer);
  const out = Math.sqrt((k + 0.35) / layer) * (1 - up * 0.18);
  const a = k * 2.4 + up * 1.1 + pit;
  const [rx, rz] = store ? [STORE.rx - 0.02, STORE.rz - 0.03] : [PIT - 0.026, PIT - 0.026];
  // The bowl is deepest in the middle.
  return [x + Math.cos(a) * out * rx, DECK - 0.054 + out * out * 0.026 + up * 0.026, z + Math.sin(a) * out * rz];
}

const GRAIN = ['#8a5a2c', '#a9753d', '#6f431d'];
function board(kit: Kit): void {
  const half = LONG / 2;
  const shape = new THREE.Shape();
  const r = BROAD / 2;
  shape.moveTo(-half + r, -r);
  shape.lineTo(half - r, -r);
  shape.absarc(half - r, 0, r, -Math.PI / 2, Math.PI / 2, false);
  shape.lineTo(-half + r, r);
  shape.absarc(-half + r, 0, r, Math.PI / 2, Math.PI * 1.5, false);
  for (let i = 0; i < 14; i++) {
    const { x, z, store } = pitAt(i);
    const hole = new THREE.Path();
    hole.absellipse(x, -z, store ? STORE.rx : PIT, store ? STORE.rz : PIT, 0, Math.PI * 2, true);
    shape.holes.push(hole);
  }
  const body = new THREE.ExtrudeGeometry(shape, { depth: HIGH - 0.012, bevelEnabled: true, bevelSize: 0.008, bevelThickness: 0.006, bevelSegments: 3, curveSegments: 36 });
  const wood = painted(1024, 512, (g) => {
    g.fillStyle = '#9a6a35';
    g.fillRect(0, 0, 1024, 512);
    for (let i = 0; i < 90; i++) {
      g.strokeStyle = GRAIN[i % 3]!;
      g.globalAlpha = 0.16 + (i % 5) * 0.06;
      g.lineWidth = 1 + (i % 4);
      g.beginPath();
      const y = (i * 53) % 512;
      g.moveTo(0, y);
      g.bezierCurveTo(300, y + Math.sin(i) * 46, 700, y - Math.cos(i * 1.7) * 46, 1024, y + Math.sin(i * 2.3) * 22);
      g.stroke();
    }
    g.globalAlpha = 1;
  });
  wood.wrapS = wood.wrapT = THREE.RepeatWrapping;
  wood.repeat.set(1 / LONG, 1 / BROAD);
  const look = new THREE.MeshStandardMaterial({ map: wood, roughness: 0.75 });
  const top = kit.mesh(body, [look, paint('#70431c', 0.8, 0)] as never, 0, TOP + 0.006, 0);
  top.rotation.x = -Math.PI / 2;
  const bowl = new THREE.LatheGeometry(Array.from({ length: 12 }, (_, i) => {
    const a = (i / 11) * (Math.PI / 2);
    return new THREE.Vector2(Math.sin(a), -Math.cos(a));
  }), 36);
  const hollow = new THREE.MeshStandardMaterial({ color: '#6b4120', roughness: 0.85, side: THREE.DoubleSide });
  for (let i = 0; i < 14; i++) {
    const { x, z, store } = pitAt(i);
    const it = kit.mesh(bowl, hollow, x, DECK - 0.002, z);
    it.scale.set(store ? STORE.rx : PIT, HIGH - 0.014, store ? STORE.rz : PIT);
    const rim = kit.mesh(new THREE.TorusGeometry(1, 0.035, 8, 48), paint('#c48a45', 0.7, 0), x, DECK, z);
    rim.rotation.x = Math.PI / 2;
    rim.scale.set(store ? STORE.rx + 0.003 : PIT + 0.003, store ? STORE.rz + 0.003 : PIT + 0.003, 0.09);
  }
  // A sun burnt into the wood at either end, and a brass line down the middle.
  kit.box(1.14, 0.003, 0.006, GOLD, 0, DECK + 0.0005, 0);
}
const STONES = ['#f4ecd0', '#3f8fe0', '#4a3a58', '#e0402e', '#35a655'];
/** Every stone keeps its own name, so that it is seen to be carried. */
let kept: { moves: number; pits: number[]; ids: number[][] } | null = null;
let carried = new Map<number, { wait: number; by: V3[] }>();
function stones(v: View): number[][] {
  if (kept && kept.moves === v.moves && kept.pits.join() === v.pits.join()) return kept.ids;
  const all = v.pits.reduce((a, b) => a + b, 0);
  const next = kept && kept.moves + 1 === v.moves && v.from !== null && kept.pits.reduce((a, b) => a + b, 0) === all;
  carried = new Map();
  let ids: number[][];
  if (next) {
    ids = kept!.ids.map((list) => [...list]);
    let hand = ids[v.from!]!.splice(0);
    const beat = Math.min(0.16, 2.2 / Math.max(1, v.path.length));
    v.path.forEach((to, k) => {
      if (!hand.length) hand = ids[v.path[k - 1]!]!.splice(0);
      const id = hand.shift();
      if (id === undefined) return;
      const had = carried.get(id);
      const at = lies(to, ids[to]!.length);
      had ? had.by.push(at) : carried.set(id, { wait: k * beat, by: [at] });
      ids[to]!.push(id);
    });
    // What was taken goes where there is now more than was sown.
    const spare = ids.flatMap((list, i) => list.splice(v.pits[i]!));
    const late = v.path.length * beat + 0.15;
    ids.forEach((list, i) => {
      while (list.length < v.pits[i]! && spare.length) {
        const id = spare.shift()!;
        const had = carried.get(id);
        carried.set(id, had ? { wait: had.wait, by: [...had.by, lies(i, list.length)] } : { wait: late, by: [lies(i, list.length)] });
        list.push(id);
      }
    });
  } else {
    let id = 0;
    ids = v.pits.map((many) => Array.from({ length: many }, () => id++));
  }
  kept = { moves: v.moves, pits: [...v.pits], ids };
  return ids;
}
const START: View = { pits: Array.from({ length: 14 }, (_, i) => (i % 7 === 6 ? 0 : 4)), turn: 0, rule: 'kalah', from: null, path: [], took: 0, moves: 0, done: false, said: '' };
const yawOf = (s: Seen | null): number => (s?.seat === 1 ? Math.PI : 0);
const may = (s: Seen<View>, i: number): boolean => s.mine && sowable(s.v.pits, s.seat!, s.v.rule).includes(i);

export const MANCALA_SET: TableSet<View> = {
  kind: 'mancala',
  colours: ['#ffb52e', '#39d5ff'],
  build(kit) {
    squareTable(kit, 1.9, 1.06, '#5a2b3c', [[0, 1.02], [0, -1.02]]);
    laid(kit, painted(1024, 512, (g) => {
      // A woven runner under the board.
      g.fillStyle = '#7a2436';
      g.fillRect(0, 0, 1024, 512);
      for (let x = 0; x < 1024; x += 32) for (const [y, c] of [[16, '#e8b64a'], [56, '#2f6f78'], [424, '#2f6f78'], [464, '#e8b64a']] as const) {
        g.fillStyle = c;
        g.beginPath();
        g.moveTo(x, y + 32);
        g.lineTo(x + 16, y);
        g.lineTo(x + 32, y + 32);
        g.fill();
      }
    }), 1.72, 0.84, TOP + 0.003);
    board(kit);
  },
  make(shape) {
    const [what, arg = '0'] = shape.split(':');
    if (what === 'stone') {
      const stone = new THREE.Mesh(new THREE.SphereGeometry(0.0175, 16, 12), paint(STONES[Number(arg)]!, 0.42, 0.02));
      stone.scale.set(1, 0.78, 1.12);
      stone.castShadow = false;
      return new THREE.Group().add(stone);
    }
    if (what === 'num') {
      const map = painted(128, 128, (g) => {
        rounded(g, 8, 8, 112, 112, 56, 'rgba(22, 9, 14, 0.9)');
        g.fillStyle = '#ffe9b0';
        fitText(g, arg, 64, 68, 92, 74);
      });
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(0.056, 0.056), new THREE.MeshBasicMaterial({ map, transparent: true }));
      mesh.rotation.x = -Math.PI / 2;
      return new THREE.Group().add(mesh);
    }
    if (what === 'storehalo') {
      const it = halo(0.1, '#ffd23f');
      it.scale.set(0.8, 1, 2.05);
      return it;
    }
    return halo(PIT + 0.012, what === 'over' ? '#3dff8a' : '#ffd23f');
  },
  things(s) {
    const v = s?.v ?? START;
    const yaw = yawOf(s);
    const out: Thing[] = stones(v).flatMap((list, pit) => list.map((id, n) => {
      const way = carried.get(id);
      return { id: `s${id}`, shape: `stone:${id % 5}`, at: lies(pit, n), hop: 0.09, ...(way ? { wait: way.wait, by: way.by.slice(0, -1), slow: 0.34 * way.by.length } : {}) };
    }));
    v.pits.forEach((many, i) => {
      const { x, z, store } = pitAt(i);
      const side = i < 7 ? 1 : -1;
      out.push({ id: `num${i}`, shape: `num:${many}`, at: store ? [x, DECK + 0.004, side * -0.236] : [x, DECK + 0.004, z + side * 0.118], turn: [0, yaw, 0] });
    });
    const last = v.path.at(-1);
    if (s && last !== undefined) {
      const { x, z, store } = pitAt(last);
      out.push({ id: 'last', shape: store ? 'storehalo' : 'last', at: [x, DECK + 0.006, z] });
    }
    const over = s?.ui.over;
    if (s && typeof over === 'number') out.push({ id: 'over', shape: 'over', at: [pitAt(over).x, DECK + 0.01, pitAt(over).z] });
    return out;
  },
  hit(s, ray) {
    const p = onLevel(ray, DECK);
    if (!p) return null;
    const i = Array.from({ length: 14 }, (_, k) => k).find((k) => k % 7 !== 6 && Math.hypot(p.x - pitAt(k).x, p.z - pitAt(k).z) < PIT + 0.008);
    return i !== undefined && may(s, i) ? { key: i, act: () => s.play(i) } : null;
  },
  score: (s, i) => String(s.v.pits[storeOf(i)]),
  words: (s) => (s.mine ? 'Pick one of your pits' : `${s.name(s.v.turn)} to play`),
  view(s) {
    const points = box3(-LONG / 2, LONG / 2, TOP, DECK + 0.03, -BROAD / 2, BROAD / 2);
    return s.angle === 'top' ? fromAbove(yawOf(s), points) : fromSeat(yawOf(s), 1, points);
  },
  angles: ['seat', 'top'],
  place,
  rules: [
    'The six pits nearest to you are yours, and the long store on your right. Pick a pit: its stones are sown one by one into the pits that follow, towards the right and round the board. Most stones wins.',
    'Kalah: you also sow into your own store, never into the other’s. End there and you go again. End in an empty pit of your own and you take that stone and all that lie opposite. When one side is bare, the rest goes to whoever’s side it is on.',
    'Oware: stores are not sown. End on the other side in a pit that now holds two or three, and you take them, and those in the pits just before it as long as they hold two or three as well. Who has nothing left has to be fed.',
    'Avalanche: where your last stone falls among others you pick them all up and sow on, until it falls in an empty pit, or in your store: then you go again.',
  ],
  sound(before, now) {
    const beat = Math.min(0.16, 2.2 / Math.max(1, now.v.path.length));
    if (now.v.moves !== before.v.moves) now.v.path.slice(0, 18).forEach((_, k) => setTimeout(clink, k * beat * 1000 + 180));
    if (now.v.took) setTimeout(() => rise(Math.min(8, now.v.took / 2)), now.v.path.length * beat * 1000 + 250);
    else strike(0.1);
  },
};
