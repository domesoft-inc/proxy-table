// Cornerstones: cut stones on a board of slate, each player's own beside it.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { STARTS, STONES, cannotLay, cornerScore, type Cell, type CornersState } from '@proxytable/shared/tables';
import { button } from '../../progress/ui.js';
import { GOLD, paint, type Kit } from '../floor/kit.js';
import { painted } from '../floor/paint.js';
import { clack, deny, rise, strike, swivel } from '../sound.js';
import type { Thing, V3 } from './pieces.js';
import { box3, boxFrom, fromAbove, fromSeat, onLevel, ring, type Part, type Seen, type TableSet } from './set.js';
import { TOP, group3, laid, squareTable } from './wares.js';

type View = Omit<CornersState, 'level'>;
const HUES = ['#e2453c', '#3c86e8', '#f2b92f', '#3fb862'];
const BOARD = 1.08;
const DECK = TOP + 0.03;
const WIDE = 2.06;
/** A square of a stone that still waits beside the board, and how far out it lies. */
const MINI = 0.0275;
const SHELF = 0.655;
const turnOf = (seat: number, n: number): number => (n === 2 ? seat * Math.PI : (seat * Math.PI) / 2);

/** A stone with its first square at the middle, `1` a square. */
const cut = new Map<string, THREE.BufferGeometry>();
function stoneShape(stone: number, way: number): THREE.BufferGeometry {
  const key = `${stone} ${way}`;
  let made = cut.get(key);
  if (made) return made;
  const cells = STONES[stone]![way]!;
  const has = (x: number, y: number): boolean => cells.some(([a, b]) => a === x && b === y);
  const parts = cells.flatMap(([x, y]) => {
    // Its edges stand back where it ends, and run on where it goes on.
    const [l, r, t, b] = [has(x - 1, y) ? 0.5 : 0.47, has(x + 1, y) ? 0.5 : 0.47, has(x, y - 1) ? 0.5 : 0.47, has(x, y + 1) ? 0.5 : 0.47];
    const foot = new THREE.BoxGeometry(l + r, 0.26, t + b).translate(x + (r - l) / 2, 0.13, y + (b - t) / 2);
    const facet = new THREE.CylinderGeometry(0.44, 0.655, 0.16, 4, 1).rotateY(Math.PI / 4).translate(x, 0.34, y);
    return [foot, facet.toNonIndexed()].map((g) => (g.index ? g.toNonIndexed() : g));
  });
  made = mergeGeometries(parts)!;
  made.computeVertexNormals();
  cut.set(key, made);
  return made;
}
const ghosts = new Map<string, THREE.Material>();
const ghostly = (colour: string): THREE.Material => {
  let m = ghosts.get(colour);
  if (!m) ghosts.set(colour, (m = new THREE.MeshStandardMaterial({ color: colour, emissive: colour, emissiveIntensity: 0.35, roughness: 0.6, transparent: true, opacity: 0.72 })));
  return m;
};
/** How a stone lies on the shelf: as flat as it can. */
const FLAT = STONES.map((ways) => ways.reduce((a, b, i) => (Math.max(...b.map((c) => c[1])) < Math.max(...ways[a]!.map((c) => c[1])) ? i : a), 0));
/** Where each waits: two rows, filled from the left, in squares from the middle. */
const SHELVES: readonly (readonly [x: number, y: number])[] = ((): [number, number][] => {
  const wide = (i: number): number => Math.max(...STONES[i]![FLAT[i]!]!.map((c) => c[0])) + 1.75;
  const rows = [STONES.map((_, i) => i).filter((i) => i % 2 === 0), STONES.map((_, i) => i).filter((i) => i % 2)];
  const out: [number, number][] = [];
  rows.forEach((row, r) => {
    let x = -row.reduce((sum, i) => sum + wide(i), 0) / 2 + 0.85;
    for (const i of row) {
      out[i] = [x, r * 4.6];
      x += wide(i);
    }
  });
  return out;
})();
const shelfAt = (stone: number, yaw: number): V3 => {
  const [x, y] = SHELVES[stone]!;
  const at = ring(yaw, SHELF + y * MINI, x * MINI);
  return [at.x, TOP + 0.004, at.z];
};
const cellAt = (wide: number, x: number, y: number, up = 0): V3 => {
  const c = BOARD / wide;
  return [(x - (wide - 1) / 2) * c, DECK + up, (y - (wide - 1) / 2) * c];
};
/** The ways a stone can be turned to from one it lies in. */
const normal = (cells: readonly Cell[]): string => {
  const [x, y] = [Math.min(...cells.map((c) => c[0])), Math.min(...cells.map((c) => c[1]))];
  return cells.map(([a, b]) => `${a - x},${b - y}`).sort().join(';');
};
function turnedTo(stone: number, way: number, over: boolean): number {
  const to = normal(STONES[stone]![way]!.map(([x, y]) => (over ? [-x, y] : [-y, x]) as Cell));
  return STONES[stone]!.findIndex((w) => normal(w) === to);
}
function change(s: Seen<View>, over: boolean): void {
  if (s.ui.stone === undefined) return;
  s.ui.way = turnedTo(s.ui.stone, s.ui.way, over);
  swivel();
  s.again();
}
/** Where the stone in hand would go, the pointer at its middle. */
function aimed(s: Seen<View>, at: number): { stone: number; way: number; x: number; y: number } {
  const { stone, way } = s.ui as { stone: number; way: number };
  const shape = STONES[stone]![way]!;
  const [w, h] = [Math.max(...shape.map((c) => c[0])), Math.max(...shape.map((c) => c[1]))];
  const clamp = (v: number, size: number): number => Math.max(0, Math.min(s.v.wide - 1 - size, v));
  return { stone, way, x: clamp((at % s.v.wide) - Math.floor(w / 2), w), y: clamp(Math.floor(at / s.v.wide) - Math.floor(h / 2), h) };
}
function slate(wide: number, n: number): THREE.Object3D {
  return group3((kit: Kit) => laid(kit, painted(1200, 1200, (g) => {
    const c = 1200 / wide;
    g.fillStyle = '#26253a';
    g.fillRect(0, 0, 1200, 1200);
    for (let y = 0; y < wide; y++) for (let x = 0; x < wide; x++) {
      const tone = 62 + ((x * 7 + y * 13 + x * y) % 5) * 3;
      g.fillStyle = `rgb(${tone}, ${tone}, ${tone + 14})`;
      g.beginPath();
      g.roundRect(x * c + 2, y * c + 2, c - 4, c - 4, 5);
      g.fill();
      g.fillStyle = 'rgba(0, 0, 0, 0.28)';
      g.beginPath();
      g.arc((x + 0.5) * c, (y + 0.5) * c, c * 0.14, 0, 7);
      g.fill();
    }
    STARTS[n]!.forEach(([x, y], i) => {
      g.fillStyle = HUES[i]!;
      g.beginPath();
      g.roundRect(x * c + 5, y * c + 5, c - 10, c - 10, 6);
      g.fill();
      g.fillStyle = '#fff8e0';
      g.beginPath();
      for (let k = 0; k < 10; k++) {
        const a = (k * Math.PI) / 5 - Math.PI / 2;
        const r = c * (k % 2 ? 0.13 : 0.32);
        g.lineTo((x + 0.5) * c + Math.cos(a) * r, (y + 0.5) * c + Math.sin(a) * r);
      }
      g.fill();
    });
  }), BOARD, BOARD, 0, 0, 0, 0.1));
}
const inHand = (s: Seen<View> | null): number | undefined => (s && s.seat !== null && s.v.left[s.seat]?.includes(s.ui.stone) ? s.ui.stone : undefined);

export const CORNERS_SET: TableSet<View> = {
  kind: 'corners',
  colours: HUES,
  keeps: true,
  build(kit) {
    squareTable(kit, WIDE, WIDE, '#2c3f4a', [[0, 1.34], [0, -1.34], [1.34, 0], [-1.34, 0]]);
    const half = BOARD / 2;
    kit.box(BOARD + 0.02, 0.028, BOARD + 0.02, paint('#1b1a24', 0.8, 0), 0, TOP + 0.014, 0);
    for (const side of [-1, 1]) {
      kit.box(BOARD + 0.07, 0.046, 0.028, GOLD, 0, TOP + 0.023, side * (half + 0.021));
      kit.box(0.028, 0.046, BOARD + 0.07, GOLD, side * (half + 0.021), TOP + 0.023, 0);
    }
  },
  make(shape) {
    const [what, a = '0', b = '0', c = '0'] = shape.split(':');
    if (what === 'slate') return slate(Number(a), Number(b));
    if (what === 'stone' || what === 'ghost') {
      const colour = a === 'no' ? '#8a8a94' : HUES[Number(a)]!;
      const mesh = new THREE.Mesh(stoneShape(Number(b), Number(c)), what === 'ghost' ? ghostly(colour) : paint(colour, 0.5, 0));
      mesh.castShadow = false;
      return new THREE.Group().add(mesh);
    }
    if (what === 'gem') return group3((kit) => {
      const gem = kit.mesh(new THREE.OctahedronGeometry(0.3), new THREE.MeshStandardMaterial({ color: '#7fe9ff', emissive: '#2fb6e8', emissiveIntensity: 0.6, roughness: 0.4, flatShading: true }), 0, 0.2, 0);
      gem.scale.set(1, 0.7, 1);
    });
    if (what === 'ruin') return group3((kit) => {
      kit.box(0.9, 0.16, 0.9, paint('#6f6a62', 0.95, 0), 0, 0.08, 0);
      kit.cylinder(0.27, 0.3, 0.5, paint('#8d877c', 0.95, 0), -0.05, 0.36, 0.05, 9);
      kit.box(0.28, 0.2, 0.28, paint('#7d776c', 0.95, 0), 0.27, 0.24, -0.25).rotation.y = 0.6;
    });
    return new THREE.Group().add(new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.02, 20), new THREE.MeshBasicMaterial({ color: HUES[Number(a)]! })));
  },
  things(s) {
    const n = s?.n || 4;
    const v = s?.v ?? null;
    const wide = v?.wide ?? 20;
    const c = BOARD / wide;
    const out: Thing[] = [{ id: 'slate', shape: `slate:${wide}:${n}`, at: [0, DECK, 0] }];
    const held = inHand(s);
    for (let seat = 0; seat < n; seat++) {
      const yaw = turnOf(seat, n);
      for (const stone of v?.left[seat] ?? STONES.map((_, i) => i)) {
        const mine = s?.seat === seat && !v!.out[seat];
        const picked = mine && held === stone;
        const at = shelfAt(stone, yaw);
        out.push({
          id: `l${seat}-${stone}`, shape: `stone:${seat}:${stone}:${FLAT[stone]}`, at: picked ? [at[0], at[1] + 0.05, at[2]] : at, turn: [0, yaw, 0], size: MINI,
          ...(mine && s!.phase === 'playing' ? { press: () => {
            const same = held === stone;
            // It lies in the hand as it lay before the player.
            let way = FLAT[stone]!;
            for (let k = Math.round(yaw / (Math.PI / 2)); k > 0 && !same; k--) for (let i = 0; i < 3; i++) way = turnedTo(stone, way, false);
            Object.assign(s!.ui, { stone: same ? undefined : stone, way });
            s!.again();
          } } : {}),
        });
      }
    }
    if (!v || !s) return out;
    for (const m of v.laid) out.push({ id: `l${m.seat}-${m.stone}`, shape: `stone:${m.seat}:${m.stone}:${m.way}`, at: cellAt(wide, m.x, m.y), size: c, hop: 0.16 });
    v.cells.forEach((it, i) => it === -1 && out.push({ id: `r${i}`, shape: 'ruin', at: cellAt(wide, i % wide, Math.floor(i / wide)), size: c }));
    for (const i of v.gems) out.push({ id: `g${i}`, shape: 'gem', at: cellAt(wide, i % wide, Math.floor(i / wide)), size: c });
    if (held !== undefined && s.mine) {
      const seat = s.seat!;
      const free = (x: number, y: number): number => (x < 0 || y < 0 || x >= wide || y >= wide ? -2 : v.cells[y * wide + x]!);
      if (v.left[seat]!.length < STONES.length) v.cells.forEach((it, i) => {
        const [x, y] = [i % wide, Math.floor(i / wide)];
        if (!it && [[1, 1], [-1, 1], [1, -1], [-1, -1]].some(([a, b]) => free(x + a!, y + b!) === seat + 1) && ![[1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, b]) => free(x + a!, y + b!) === seat + 1)) out.push({ id: `tip${i}`, shape: `tip:${seat}`, at: cellAt(wide, x, y, 0.002), size: c });
      });
      if (typeof s.ui.over === 'number') {
        const m = aimed(s, s.ui.over);
        out.push({ id: 'ghost', shape: `ghost:${cannotLay(v, seat, { ...m, leap: true }) ? 'no' : seat}:${m.stone}:${m.way}`, at: cellAt(wide, m.x, m.y, 0.012), size: c, quick: true });
      }
    }
    return out;
  },
  hit(s, ray) {
    if (!s.mine || inHand(s) === undefined) return null;
    const p = onLevel(ray, DECK);
    const c = BOARD / s.v.wide;
    const [x, y] = [Math.floor((p?.x ?? 9) / c + s.v.wide / 2), Math.floor((p?.z ?? 9) / c + s.v.wide / 2)];
    if (x < 0 || y < 0 || x >= s.v.wide || y >= s.v.wide) return null;
    const at = y * s.v.wide + x;
    return { key: at, act: () => {
      const m = aimed(s, at);
      const why = cannotLay(s.v, s.seat!, m);
      if (why && cannotLay(s.v, s.seat!, { ...m, leap: true })) {
        deny();
        return s.tell(why);
      }
      s.play({ ...m, ...(why ? { leap: true } : {}) });
    } };
  },
  bar(s) {
    if (s.seat === null || s.v.out[s.seat] || inHand(s) === undefined) return [];
    return [button('st-btn', 'Turn (R)', () => change(s, false)), button('st-btn', 'Flip over (F)', () => change(s, true))] satisfies Part[];
  },
  keys: ['KeyR', 'KeyF'],
  key: (s, code) => change(s, code === 'KeyF'),
  score: (s, i) => `${cornerScore(s.v, i)}${s.v.out[i] ? ' · done' : ''}`,
  words(s) {
    if (s.seat !== null && s.v.out[s.seat]) return 'Nothing of yours fits any more';
    if (!s.mine) return `${s.name(s.v.turn)} to play`;
    const first = s.v.left[s.seat!]!.length === STONES.length;
    return inHand(s) === undefined ? 'Pick one of your stones' : first ? 'Cover your star' : 'Corner to corner with your own';
  },
  view(s) {
    const yaw = s.seat === null ? 0 : turnOf(s.seat, s.n);
    if (s.angle === 'top') return fromAbove(yaw, [...box3(-BOARD / 2, BOARD / 2, TOP, DECK, -BOARD / 2, BOARD / 2), ...boxFrom(yaw, -0.72, 0.72, TOP, TOP, 0.6, 0.94)]);
    return fromSeat(yaw, 1.16, [...box3(-BOARD / 2, BOARD / 2, TOP, DECK, -BOARD / 2, BOARD / 2), ...boxFrom(yaw, -0.72, 0.72, TOP, TOP, 0.6, 0.94)], 1.95);
  },
  angles: ['seat', 'top'],
  place: (seat, n) => ({ ...ring(turnOf(seat, n), 1.44), yaw: turnOf(seat, n) }),
  rules: [
    'Everyone has the same twenty-one stones. Your first covers your star. Every one after it has to touch another of yours corner to corner, and may never lie side by side with your own. Next to somebody else’s is fine.',
    'Click a stone, turn it with R, flip it with F, and click the board. A point for each square laid, and ten more for laying them all. Who can lay nothing more is done; the others go on.',
    'Add-ons. Buried gems: cover one for three points. Ruins: nothing can be laid on them. One leap: once in the game you may lay a stone that touches no corner of yours.',
  ],
  sound(before, now) {
    if (now.v.laid.length === before.v.laid.length) return;
    if (now.seat !== null && !now.v.left[now.seat]!.includes(now.ui.stone)) now.ui.stone = undefined;
    setTimeout(() => {
      strike(0.35);
      clack();
      if (now.v.gems.length < before.v.gems.length) rise(3);
    }, 380);
  },
};
