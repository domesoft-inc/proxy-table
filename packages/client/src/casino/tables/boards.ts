// Board games for two: Connect 4, Othello, checkers, Go and chess.
import * as THREE from 'three';
import type { CheckersState, ChessState, FourState, GoState, OthelloState } from '@proxytable/shared/tables';
import { button, make } from '../../progress/ui.js';
import { GOLD, WOOD, paint, type Kit } from '../floor/kit.js';
import { fitText, painted } from '../floor/paint.js';
import { clack, clink, flip, plop, strike } from '../sound.js';
import type { Thing, V3 } from './pieces.js';
import { box3, fromAbove, fromSeat, onLevel, sides, type Part, type Seen, type Sight, type TableSet } from './set.js';
import { TOP, group3, halo, laid, rounded, spot, squareTable } from './wares.js';

const WIDE = 1.3;
const place = sides(1.02);
const STOOLS = [[0, 1.02], [0, -1.02]] as const;
/** A board about `1` wide, seen from your side or from above. */
const over = (half: number, high = 0.05) => (s: Seen): Sight => {
  const yaw = s.seat === 1 ? Math.PI : 0;
  return s.angle === 'top' ? fromAbove(yaw, box3(-half, half, TOP, TOP + 0.05, -half, half)) : fromSeat(yaw, half + 0.5, box3(-half, half, TOP, TOP + high, -half, half));
};
const ANGLES = ['top', 'seat'] as const;
const other = (s: Seen, i: number): string => (i === s.seat ? 'You' : s.name(i));

// ---- squares -------------------------------------------------------------------------------------

const CELL = 0.135;
const HALF = CELL * 4;
const DECK = TOP + 0.035;
const at8 = (i: number, y = DECK): V3 => [((i % 8) - 3.5) * CELL, y, (Math.floor(i / 8) - 3.5) * CELL];
const square8 = (ray: THREE.Ray): number | null => {
  const p = onLevel(ray, DECK);
  if (!p) return null;
  const [x, y] = [Math.floor(p.x / CELL + 4), Math.floor(p.z / CELL + 4)];
  return x < 0 || y < 0 || x > 7 || y > 7 ? null : y * 8 + x;
};
function chequered(kit: Kit, light: string, dark: string, letters: boolean): void {
  squareTable(kit, WIDE, WIDE, '#3b2417', STOOLS);
  kit.box(HALF * 2 + 0.14, 0.035, HALF * 2 + 0.14, paint('#3a1c10', 0.35), 0, TOP + 0.014, 0);
  laid(kit, painted(1024, 1024, (g) => {
    for (let i = 0; i < 64; i++) {
      const [x, y] = [i % 8, Math.floor(i / 8)];
      g.fillStyle = (x + y) % 2 ? dark : light;
      g.fillRect(x * 128, y * 128, 128, 128);
      // The grain of the wood.
      g.fillStyle = 'rgba(60, 25, 5, 0.06)';
      for (let k = 0; k < 9; k++) g.fillRect(x * 128, y * 128 + ((k * 37 + i * 13) % 128), 128, 2 + (k % 3));
      if (!letters) continue;
      g.fillStyle = (x + y) % 2 ? light : dark;
      if (x === 0) fitText(g, String(8 - y), x * 128 + 15, y * 128 + 20, 30, 24);
      if (y === 7) fitText(g, 'abcdefgh'[x]!, x * 128 + 113, y * 128 + 110, 30, 24);
    }
  }), HALF * 2, HALF * 2, DECK, 0, 0, 0.12);
}
/** Picks up a piece and puts it down: what both checkers and chess do. */
function pickHit(s: Seen<{ can: number[][]; cells: number[] }>, ray: THREE.Ray, go: (from: number, to: number) => void): { key: number; act(): void } | null {
  const at = square8(ray);
  if (at === null || !s.mine) return null;
  const from = s.ui.from as number | undefined;
  if (from !== undefined && s.v.can.some((m) => m[0] === from && m[1] === at)) return { key: at, act: () => go(from, at) };
  if (!s.v.can.some((m) => m[0] === at)) return from === undefined ? null : { key: -1, act: () => pick(s, undefined) };
  return { key: at, act: () => pick(s, from === at ? undefined : at) };
}
const pick = (s: Seen, from: number | undefined): void => {
  s.ui.from = from;
  s.again();
};
function marks(s: Seen<{ can: number[][]; last: number[]; cells: number[] }>): Thing[] {
  const { v, ui } = s;
  const out: Thing[] = v.last.map((i, k) => ({ id: `last${k}`, shape: 'last', at: at8(i, DECK + 0.002) }));
  if (!s.mine) return out;
  const from = ui.from as number | undefined;
  if (from !== undefined) for (const to of new Set(v.can.filter((m) => m[0] === from).map((m) => m[1]!))) out.push({ id: `to${to}`, shape: v.cells[to] ? 'take' : 'to', at: at8(to, DECK + 0.006) });
  else if (ui.over !== null && ui.over !== undefined && ui.over >= 0) out.push({ id: 'over', shape: 'take', at: at8(ui.over, DECK + 0.006) });
  return out;
}
const mark8 = (shape: string): THREE.Object3D | null => {
  if (shape === 'last') return new THREE.Mesh(new THREE.BoxGeometry(CELL, 0.002, CELL), new THREE.MeshBasicMaterial({ color: '#ffd23f', transparent: true, opacity: 0.35 }));
  if (shape === 'to') return spot(CELL * 0.17, '#3dff8a');
  if (shape === 'check') return halo(CELL * 0.45, '#ff3b30');
  return shape === 'take' ? halo(CELL * 0.42, '#3dff8a') : null;
};

// ---- checkers ------------------------------------------------------------------------------------

type CheckersView = CheckersState & { can: number[][] };
export const CHECKERS_SET: TableSet<CheckersView> = {
  kind: 'checkers',
  colours: ['#e0262f', '#2a2630'],
  build: (kit) => chequered(kit, '#f0d5a4', '#7c2d1c', false),
  make(shape) {
    const made = mark8(shape);
    if (made) return made;
    const c = Number(shape);
    const colour = paint((c - 1) % 2 ? '#25212c' : '#d4202b', 0.3, 0.05);
    return group3(({ cylinder, mesh }) => {
      for (const y of c > 2 ? [0.012, 0.038] : [0.012]) {
        cylinder(0.052, 0.054, 0.022, colour, 0, y, 0, 30);
        const ridge = mesh(new THREE.TorusGeometry(0.036, 0.004, 6, 28), colour, 0, y + 0.011, 0);
        ridge.rotation.x = Math.PI / 2;
      }
      if (c > 2) {
        const crown = mesh(new THREE.TorusGeometry(0.024, 0.007, 6, 20), GOLD, 0, 0.053, 0);
        crown.rotation.x = Math.PI / 2;
      }
    });
  },
  things(s) {
    const cells = s?.v.cells ?? Array.from({ length: 64 }, (_, i) => ((i % 8) + Math.floor(i / 8)) % 2 === 0 ? 0 : i < 24 ? 2 : i > 39 ? 1 : 0);
    return [...(s ? marks(s) : []), ...pieceThings(cells, s?.v.last ?? [], s?.ui ?? {}, String)];
  },
  hit: (s, ray) => pickHit(s, ray, (from, to) => s.play([from, to])),
  score: (s, i) => `${s.v.cells.filter((c) => c && (c - 1) % 2 === i).length}`,
  words: (s) => (s.mine && s.v.must !== null ? 'Jump again!' : s.mine && s.v.can.some(([a, b]) => Math.abs(Math.floor(a! / 8) - Math.floor(b! / 8)) === 2) ? 'You have to jump' : undefined) ?? (s.mine ? 'Your turn' : `${s.name(s.v.turn)} to play`),
  view: over(HALF + 0.07),
  angles: ANGLES,
  place,
  rules: ['Move one step forward on the dark squares. Jump over a piece of the other’s to take it, as often as you can in one go; if you can jump, you have to.', 'A piece that reaches the far side becomes a king, and may move backwards too. Who cannot move loses.'],
  sound: () => clack(),
};
/** Pieces keep their names as they move, so that they are seen to go. */
const names = new WeakMap<readonly number[], string[]>();
/** What each game's board showed last. */
const lastOf: Record<'chess' | 'checkers', readonly number[]> = { chess: [], checkers: [] };
function pieceThings(cells: readonly number[], last: readonly number[], ui: Record<string, any>, shape: (c: number) => string, turn?: (c: number) => V3): Thing[] {
  const game = turn ? 'chess' : 'checkers';
  const lastCells = lastOf[game];
  let ids = names.get(cells);
  if (!ids) {
    const old = names.get(lastCells) ?? [];
    ids = cells.map((c, i) => (c ? (lastCells[i] && old[i] && sideAlike(lastCells[i]!, c) ? old[i]! : '') : ''));
    const gone = lastCells.map((c, i) => (c && !cells[i] ? i : -1)).filter((i) => i >= 0);
    cells.forEach((c, i) => {
      if (!c || ids![i]) return;
      // Whoever left a square for this one: of the same side, the last move's first.
      const from = gone.find((g) => last.includes(g) && last.includes(i) && old[g] && sideAlike(lastCells[g]!, c)) ?? gone.find((g) => old[g] && lastCells[g] === c);
      if (from !== undefined) {
        ids![i] = old[from]!;
        gone.splice(gone.indexOf(from), 1);
      } else ids![i] = `p${i} ${Math.random()}`;
    });
    names.set(cells, ids);
    lastOf[game] = cells;
  }
  return cells.flatMap((c, i) => (c ? [{ id: ids![i]!, shape: shape(c), at: at8(i, DECK + (ui.from === i ? 0.05 : 0)), ...(turn ? { turn: turn(c) } : {}), hop: 0.07 }] : []));
}
/** Chess pieces run from 1 and from 9, checkers odd and even. */
const sideAlike = (a: number, b: number): boolean => (a > 8) === (b > 8) && (Math.max(a, b) > 4 || (a - b) % 2 === 0 || a > 6 || b > 6);

// ---- chess ---------------------------------------------------------------------------------------

const PROFILES: Record<number, readonly (readonly [number, number])[]> = {
  1: [[0.04, 0], [0.042, 0.012], [0.034, 0.022], [0.02, 0.034], [0.014, 0.062], [0.026, 0.07], [0.014, 0.077], [0.025, 0.094], [0.022, 0.11], [0, 0.118]],
  2: [[0.046, 0], [0.048, 0.014], [0.04, 0.026], [0.032, 0.036], [0, 0.038]],
  3: [[0.045, 0], [0.047, 0.014], [0.037, 0.026], [0.021, 0.044], [0.015, 0.1], [0.031, 0.108], [0.016, 0.117], [0.029, 0.138], [0.026, 0.156], [0.01, 0.174], [0.01, 0.184], [0, 0.188]],
  4: [[0.047, 0], [0.049, 0.014], [0.04, 0.026], [0.029, 0.042], [0.025, 0.094], [0.037, 0.104], [0.037, 0.132], [0.025, 0.132], [0.025, 0.12], [0, 0.12]],
  5: [[0.05, 0], [0.052, 0.016], [0.04, 0.03], [0.023, 0.052], [0.017, 0.124], [0.034, 0.133], [0.019, 0.143], [0.036, 0.186], [0.025, 0.182], [0.012, 0.194], [0.011, 0.204], [0, 0.208]],
  6: [[0.051, 0], [0.053, 0.016], [0.042, 0.03], [0.025, 0.052], [0.019, 0.134], [0.037, 0.144], [0.021, 0.154], [0.033, 0.196], [0.022, 0.206], [0, 0.21]],
};
const IVORY = paint('#f2e6c8', 0.28, 0.05);
const EBONY = paint('#352a33', 0.25, 0.15);
function chessman(c: number): THREE.Object3D {
  const kind = c % 8;
  const look = c < 8 ? IVORY : EBONY;
  return group3((kit) => {
    kit.mesh(new THREE.LatheGeometry(PROFILES[kind]!.map(([x, y]) => new THREE.Vector2(x, y)), 26), look, 0, 0, 0);
    if (kind === 2) {
      // A horse's head in outline, seen from its left.
      const head = new THREE.Shape();
      head.moveTo(-0.028, 0);
      head.lineTo(0.03, 0);
      head.bezierCurveTo(0.034, 0.03, 0.008, 0.045, 0.018, 0.064);
      head.lineTo(0.046, 0.05);
      head.lineTo(0.056, 0.066);
      head.bezierCurveTo(0.05, 0.088, 0.032, 0.108, 0.012, 0.118);
      head.lineTo(0.004, 0.138);
      head.lineTo(-0.008, 0.118);
      head.bezierCurveTo(-0.046, 0.1, -0.044, 0.04, -0.028, 0);
      const shape = new THREE.ExtrudeGeometry(head, { depth: 0.022, bevelEnabled: true, bevelSize: 0.006, bevelThickness: 0.008, bevelSegments: 3, curveSegments: 10 });
      shape.translate(0, 0, -0.011);
      kit.mesh(shape, look, 0, 0.034, 0).rotation.y = Math.PI / 2;
    }
    if (kind === 3) kit.box(0.006, 0.03, 0.03, c < 8 ? EBONY : IVORY, 0.012, 0.155, 0.014).rotation.x = -0.5;
    if (kind === 4) for (let i = 0; i < 6; i++) kit.box(0.014, 0.018, 0.012, look, Math.sin((i * Math.PI) / 3) * 0.031, 0.139, Math.cos((i * Math.PI) / 3) * 0.031).rotation.y = (i * Math.PI) / 3;
    if (kind === 5) for (let i = 0; i < 9; i++) kit.ball(0.006, look, Math.sin((i * Math.PI) / 4.5) * 0.033, 0.19, Math.cos((i * Math.PI) / 4.5) * 0.033);
    if (kind === 6) {
      kit.box(0.011, 0.046, 0.011, look, 0, 0.228, 0);
      kit.box(0.034, 0.011, 0.011, look, 0, 0.233, 0);
    }
  });
}
/** From above a piece is hard to tell by its head: there it is its sign, as in a book. */
const SIGNS = ['', '♟', '♞', '♝', '♜', '♛', '♚'];
const signs = new Map<number, THREE.Material>();
function chessSign(c: number): THREE.Object3D {
  let look = signs.get(c);
  if (!look) signs.set(c, (look = new THREE.MeshBasicMaterial({ transparent: true, map: painted(192, 192, (g) => {
    g.font = '158px "Segoe UI Symbol", "Apple Symbols", "Noto Sans Symbols 2", "DejaVu Sans", sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineJoin = 'round';
    g.lineWidth = 12;
    g.strokeStyle = c < 8 ? '#2b1a10' : '#cdb896';
    g.fillStyle = c < 8 ? '#fff6e0' : '#1d151c';
    // Said to be a letter, not an emoji.
    g.strokeText(`${SIGNS[c % 8]!}\ufe0e`, 96, 100);
    g.fillText(`${SIGNS[c % 8]!}\ufe0e`, 96, 100);
  }) })));
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(CELL * 0.96, CELL * 0.96), look);
  sign.rotation.x = -Math.PI / 2;
  sign.position.y = 0.012;
  return new THREE.Group().add(sign);
}
type ChessView = ChessState & { can: number[][]; check?: boolean };
const START = [12, 10, 11, 13, 14, 11, 10, 12, ...Array<number>(8).fill(9), ...Array<number>(32).fill(0), ...Array<number>(8).fill(1), 4, 2, 3, 5, 6, 3, 2, 4];
const INTO = [[5, 'Queen'], [4, 'Rook'], [3, 'Bishop'], [2, 'Knight']] as const;
export const CHESS_SET: TableSet<ChessView> = {
  kind: 'chess',
  colours: ['#f2e6c8', '#4a3d48'],
  build: (kit) => chequered(kit, '#efdcb4', '#8a5a34', true),
  make: (shape) => mark8(shape) ?? (shape.startsWith('sign') ? chessSign(Number(shape.slice(4))) : chessman(Number(shape))),
  things(s) {
    const cells = s?.v.cells ?? START;
    const sign = s?.angle === 'top' ? 'sign' : '';
    const out = [...(s ? marks(s) : []), ...pieceThings(cells, s?.v.last ?? [], s?.ui ?? {}, (c) => `${sign}${c}`, (c) => [0, sign ? (s!.seat === 1 ? Math.PI : 0) : c < 8 ? 0 : Math.PI, 0])];
    if (s) {
      if (s.v.check) out.push({ id: 'check', shape: 'check', at: at8(cells.findIndex((c) => c === (s.v.turn ? 14 : 6)), DECK + 0.004) });
      // What was taken stands beside the board, at the side of who took it.
      const many = [0, 0];
      s.v.taken.forEach((c, k) => {
        const by = c < 8 ? 1 : 0;
        const i = many[by]!++;
        const way = by ? -1 : 1;
        out.push({ id: `taken${k}`, shape: `${sign}${c}`, at: [way * (HALF + 0.05), TOP + 0.032, way * (HALF - 0.05 - i * 0.07)], size: 0.5, ...(sign ? { turn: [0, s.seat === 1 ? Math.PI : 0, 0] as V3 } : {}) });
      });
    }
    return out;
  },
  hit: (s, ray) => pickHit(s, ray, (from, to) => {
    if (s.v.can.some((m) => m[0] === from && m[1] === to && m[2])) {
      s.ui.into = to;
      return s.again();
    }
    s.play([from, to]);
  }),
  bar(s) {
    if (s.phase === 'over' || s.seat === null) return s.v.log.length ? [make('span', 'ct-note', s.v.log.slice(-6).join('  '))] : [];
    if (s.ui.into !== undefined) return [make('span', '', 'The pawn becomes a'), ...INTO.map(([into, name]) => button('st-btn', name, () => s.play([s.ui.from, s.ui.into, into])))];
    const out: Part[] = [];
    const log = s.v.log.slice(-(4 + (s.v.log.length % 2)));
    const first = s.v.log.length - log.length;
    if (log.length) out.push(make('span', 'ct-note', log.map((m, i) => ((first + i) % 2 ? m : `${(first + i) / 2 + 1}. ${m}`)).join(' ')));
    if (s.v.offer !== null && s.v.offer !== s.seat) out.push(make('span', '', `${s.name(s.v.offer)} offers a draw.`), button('ct-go', 'Accept', () => s.play({ do: 'accept' })), button('st-btn', 'No', () => s.play({ do: 'decline' })));
    else if (s.v.offer === null) out.push(button('st-btn ct-small', 'Offer a draw', () => s.play({ do: 'draw' })));
    out.push(...resign(s));
    return out;
  },
  words: (s) => (s.v.end ? s.v.end.why : `${s.v.check ? 'Check! ' : ''}${s.mine ? 'Your turn' : `${s.name(s.v.turn)} to play`}`),
  view: over(HALF + 0.07, 0.2),
  angles: ANGLES,
  place,
  rules: ['Click a piece, then where it goes: the green marks show every legal move. Castle by moving the king two squares.', 'Checkmate wins. A game is drawn by stalemate, by the same position three times, by fifty moves with no pawn moved and nothing taken, or when both agree.'],
  sound: (a, b) => (b.v.taken.length > a.v.taken.length ? strike(0.5) : clack()),
};
/** Giving up takes two presses. */
function resign(s: Seen): Part[] {
  return [button('st-btn ct-small', s.ui.sure ? 'Yes, I give up' : 'Resign', () => {
    if (s.ui.sure) return s.play({ do: 'resign' });
    s.ui.sure = true;
    s.again();
  })];
}

// ---- Othello -------------------------------------------------------------------------------------

type OthelloView = OthelloState & { can: number[] };
export const OTHELLO_SET: TableSet<OthelloView> = {
  kind: 'othello',
  colours: ['#25222c', '#f4f0e6'],
  build(kit) {
    squareTable(kit, WIDE, WIDE, '#1b3b2c', STOOLS);
    kit.box(HALF * 2 + 0.12, 0.035, HALF * 2 + 0.12, paint('#17151c', 0.35), 0, TOP + 0.014, 0);
    laid(kit, painted(1024, 1024, (g) => {
      rounded(g, 0, 0, 1024, 1024, 0, '#1c8a4c');
      g.strokeStyle = '#0b3d22';
      g.lineWidth = 6;
      for (let i = 0; i <= 8; i++) {
        g.strokeRect(-10, i * 128, 1044, 0);
        g.strokeRect(i * 128, -10, 0, 1044);
      }
      g.fillStyle = '#0b3d22';
      for (const [x, y] of [[2, 2], [6, 2], [2, 6], [6, 6]] as const) {
        g.beginPath();
        g.arc(x * 128, y * 128, 11, 0, 7);
        g.fill();
      }
    }), HALF * 2, HALF * 2, DECK);
  },
  make(shape) {
    if (shape !== 'disc') return mark8(shape) ?? spot(CELL * 0.14, '#0d5c30', 0.9);
    return group3(({ cylinder }) => {
      cylinder(0.055, 0.055, 0.011, paint('#1c1922', 0.3), 0, 0.005, 0, 30);
      cylinder(0.055, 0.055, 0.011, paint('#f6f2e8', 0.3), 0, -0.005, 0, 30);
    });
  },
  things(s) {
    const cells = s?.v.cells ?? Array.from({ length: 64 }, (_, i) => ({ 27: 2, 28: 1, 35: 1, 36: 2 } as Record<number, number>)[i] ?? 0);
    const out: Thing[] = cells.flatMap((c, i) => (c ? [{ id: `d${i}`, shape: 'disc', at: at8(i, DECK + 0.013), turn: [0, 0, c === 1 ? 0 : Math.PI] as V3, from: [at8(i)[0], DECK + 0.35, at8(i)[2]] as V3, hop: 0.1, wait: s?.v.flipped.includes(i) ? 0.12 : 0 }] : []));
    if (s?.v.last !== null && s?.v.last !== undefined) out.push({ id: 'last', shape: 'last', at: at8(s.v.last, DECK + 0.002) });
    if (s?.mine) for (const i of s.v.can) out.push({ id: `can${i}`, shape: s.ui.over === i ? 'take' : 'can', at: at8(i, DECK + 0.005) });
    return out;
  },
  hit(s, ray) {
    const at = square8(ray);
    return s.mine && at !== null && s.v.can.includes(at) ? { key: at, act: () => s.play(at) } : null;
  },
  score: (s, i) => String(s.v.cells.filter((c) => c === i + 1).length),
  words: (s) => `${s.v.passed ? `${other(s, 1 - s.v.turn)} could not move. ` : ''}${s.mine ? 'Your turn' : `${s.name(s.v.turn)} to play`}`,
  view: over(HALF + 0.07),
  angles: ANGLES,
  place,
  rules: ['Put a disc so that a line of the other’s discs is caught between it and another of yours: all of them turn over to your colour. The marks show where you can.', 'Who cannot move misses a turn. When nobody can, the most discs win.'],
  sound: () => flip(),
};

// ---- Connect 4 -----------------------------------------------------------------------------------

const HOLE = 0.125;
const FOOT = TOP + 0.13;
const four = (i: number): V3 => [((i % 7) - 3) * HOLE, FOOT + (Math.floor(i / 7) + 0.5) * HOLE, 0];
export const CONNECT4_SET: TableSet<FourState> = {
  kind: 'connect4',
  colours: ['#e0262f', '#ffd23f'],
  build(kit) {
    squareTable(kit, WIDE, 1.1, '#20305e', [[0, 0.95], [0, -0.95]]);
    const frame = new THREE.Shape();
    const [w, h] = [HOLE * 3.72, HOLE * 6 + 0.05];
    frame.moveTo(-w, -0.02);
    frame.lineTo(w, -0.02);
    frame.lineTo(w, h);
    frame.lineTo(-w, h);
    for (let i = 0; i < 42; i++) {
      const hole = new THREE.Path();
      hole.absarc(((i % 7) - 3) * HOLE, (Math.floor(i / 7) + 0.5) * HOLE, HOLE * 0.41, 0, Math.PI * 2, true);
      frame.holes.push(hole);
    }
    const blue = paint('#1d4fd0', 0.3, 0.1);
    for (const z of [-0.032, 0.02]) kit.mesh(new THREE.ExtrudeGeometry(frame, { depth: 0.012, bevelEnabled: false, curveSegments: 20 }), blue, 0, FOOT, z);
    for (const side of [-1, 1]) {
      kit.box(0.05, 0.98, 0.07, blue, side * (w + 0.02), TOP + 0.49, 0);
      kit.box(0.09, 0.04, 0.42, blue, side * (w + 0.02), TOP + 0.02, 0);
    }
  },
  make(shape) {
    if (shape === 'ring') return group3(({ mesh }) => void mesh(new THREE.TorusGeometry(HOLE * 0.3, 0.012, 8, 30), new THREE.MeshBasicMaterial({ color: '#ffffff' }), 0, 0, 0));
    const disc = (open: boolean, colour: string): THREE.Object3D => group3(({ cylinder }) => {
      const look = open ? new THREE.MeshStandardMaterial({ color: colour, transparent: true, opacity: 0.55 }) : paint(colour, 0.35, 0.05);
      cylinder(HOLE * 0.46, HOLE * 0.46, 0.026, look, 0, 0, 0, 32).rotation.x = Math.PI / 2;
      cylinder(HOLE * 0.3, HOLE * 0.3, 0.032, look, 0, 0, 0, 32).rotation.x = Math.PI / 2;
    });
    return disc(shape.startsWith('ghost'), shape.endsWith('1') ? '#e0262f' : '#ffcf1e');
  },
  things(s) {
    if (!s) return [[0, 1], [1, 2], [2, 1], [3, 2], [4, 1], [9, 2], [10, 1], [17, 1]].map(([i, c]): Thing => ({ id: `d${i}`, shape: `disc${c}`, at: four(i!) }));
    const { v } = s;
    const top = FOOT + HOLE * 6.7;
    const out: Thing[] = v.cells.flatMap((c, i) => (c ? [{ id: `d${i}`, shape: `disc${c}`, at: four(i), from: [four(i)[0], top, 0] as V3, hop: 0, slow: 0.2 + 0.07 * (6 - Math.floor(i / 7)) }] : []));
    if (v.last !== null) for (const z of [-0.036, 0.036]) out.push({ id: `last${z}`, shape: 'ring', at: [four(v.last)[0], four(v.last)[1], z] });
    for (const i of (v as { line?: number[] | null }).line ?? []) for (const z of [-0.037, 0.037]) out.push({ id: `line${i} ${z}`, shape: 'ring', at: [four(i)[0], four(i)[1], z] });
    if (s.mine && typeof s.ui.over === 'number') out.push({ id: 'ghost', shape: `ghost${v.turn + 1}`, at: [(s.ui.over - 3) * HOLE, top, 0], hop: 0, slow: 0.08 });
    return out;
  },
  hit(s, ray) {
    if (!s.mine) return null;
    const p = ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 0, 1), 0), new THREE.Vector3());
    if (!p || p.y < FOOT - 0.1 || p.y > FOOT + HOLE * 8) return null;
    const column = Math.round(p.x / HOLE + 3);
    return column < 0 || column > 6 || s.v.cells[35 + column] ? null : { key: column, act: () => s.play(column) };
  },
  view: (s) => ({ points: box3(-HOLE * 4, HOLE * 4, TOP, FOOT + HOLE * 7.2, -0.05, 0.05), way: new THREE.Vector3(0, 0.28, s.seat === 1 ? -1 : 1) }),
  place: sides(0.95),
  rules: ['Drop a disc into a column by turns. Four of yours in a line, across, up or slanting, win.'],
  sound: () => clack(),
};

// ---- Go ------------------------------------------------------------------------------------------

type GoView = GoState & { count: { score: [number, number]; land: number[] } | null };
const GO_WIDE = 1.14;
const goAt = (size: number, i: number): V3 => {
  const gap = GO_WIDE / (size + 0.6);
  return [((i % size) - (size - 1) / 2) * gap, TOP + 0.064, (Math.floor(i / size) - (size - 1) / 2) * gap];
};
const grids = new Map<string, THREE.Object3D>();
function goGrid(size: number): THREE.Object3D {
  let it = grids.get(String(size));
  if (it) return it;
  it = group3((kit) => {
    const map = painted(1024, 1024, (g) => {
      rounded(g, 0, 0, 1024, 1024, 0, '#dcae62');
      for (let i = 0; i < 90; i++) {
        g.fillStyle = `rgba(120, 70, 20, ${0.04 + (i % 5) * 0.012})`;
        g.fillRect((i * 137) % 1024, 0, 2 + (i % 7), 1024);
      }
      const gap = 1024 / (size + 0.6);
      const from = 512 - ((size - 1) / 2) * gap;
      g.strokeStyle = '#2a1a0a';
      g.lineWidth = size > 13 ? 2.5 : 3.5;
      for (let i = 0; i < size; i++) {
        g.beginPath();
        g.moveTo(from, from + i * gap);
        g.lineTo(1024 - from, from + i * gap);
        g.moveTo(from + i * gap, from);
        g.lineTo(from + i * gap, 1024 - from);
        g.stroke();
      }
      const [edge, middle] = [size > 9 ? 3 : 2, (size - 1) / 2];
      g.fillStyle = '#2a1a0a';
      for (const x of [edge, middle, size - 1 - edge]) for (const y of [edge, middle, size - 1 - edge]) {
        if (size < 19 && (x === middle) !== (y === middle)) continue;
        g.beginPath();
        g.arc(from + x * gap, from + y * gap, 7, 0, 7);
        g.fill();
      }
    });
    laid(kit, map, GO_WIDE, GO_WIDE, 0, 0, 0, 0.1);
  });
  grids.set(String(size), it);
  return it;
}
export const GO_SET: TableSet<GoView> = {
  kind: 'go',
  colours: ['#25222c', '#f4f0e6'],
  build(kit) {
    squareTable(kit, 1.5, 1.4, '#3b2417', [[0, 1.08], [0, -1.08]]);
    kit.box(GO_WIDE + 0.02, 0.06, GO_WIDE + 0.02, paint('#c9964a', 0.5), 0, TOP + 0.03, 0);
    for (const way of [-1, 1]) {
      kit.cylinder(0.075, 0.05, 0.07, WOOD, way * 0.665, TOP + 0.03, way * 0.5, 24);
      kit.cylinder(0.064, 0.064, 0.02, paint(way > 0 ? '#1c1922' : '#f6f2e8', 0.35), way * 0.665, TOP + 0.06, way * 0.5, 24);
    }
  },
  make(shape) {
    const [what, arg] = shape.split(':');
    if (what === 'grid') return goGrid(Number(arg));
    if (what === 'land') return spot(0.014, arg === '1' ? '#15121a' : '#ffffff', 1);
    if (what === 'ring') return halo(0.018, '#ff4a5e');
    if (what === 'cross') return group3(({ box }) => {
      for (const turn of [-1, 1]) box(0.05, 0.006, 0.009, new THREE.MeshBasicMaterial({ color: '#ff3d4d' }), 0, 0, 0).rotation.y = (turn * Math.PI) / 4;
    });
    const group = new THREE.Group();
    const colour = arg === '1' ? '#1c1922' : '#f6f2e8';
    const stone = new THREE.Mesh(new THREE.SphereGeometry(1, 22, 12), what === 'ghost' ? new THREE.MeshStandardMaterial({ color: colour, transparent: true, opacity: 0.5 }) : paint(colour, arg === '1' ? 0.35 : 0.2, 0.05));
    stone.scale.y = 0.42;
    group.add(stone);
    return group;
  },
  things(s) {
    const size = s?.v.size ?? 9;
    const r = (GO_WIDE / (size + 0.6)) * 0.47;
    const cells = s?.v.cells ?? Array.from({ length: 81 }, (_, i) => ({ 24: 1, 20: 2, 60: 1, 56: 2, 33: 2, 42: 1 } as Record<number, number>)[i] ?? 0);
    const out: Thing[] = [{ id: 'grid', shape: `grid:${size}`, at: [0, TOP + 0.0615, 0] }];
    const way = (i: number): V3 => [goAt(size, i)[0], TOP + 0.4, goAt(size, i)[2]];
    const dead = s?.v.counting?.dead ?? [];
    cells.forEach((c, i) => {
      if (!c) return;
      const at = goAt(size, i);
      out.push({ id: `s${i}`, shape: `stone:${c}`, at: [at[0], at[1] + r * 0.4, at[2]], size: r, from: way(i), slow: 0.18 });
      if (dead.includes(i)) out.push({ id: `x${i}`, shape: 'cross', at: [at[0], at[1] + r * 0.95, at[2]] });
    });
    if (!s) return out;
    const land = s.v.over?.land ?? s.v.count?.land ?? [];
    land.forEach((c, i) => c && out.push({ id: `l${i}`, shape: `land:${c}`, at: goAt(size, i) }));
    if (s.v.last !== null) out.push({ id: 'last', shape: 'ring', at: [goAt(size, s.v.last)[0], goAt(size, s.v.last)[1] + r * 0.9, goAt(size, s.v.last)[2]] });
    if (s.mine && !s.v.counting && typeof s.ui.over === 'number' && !cells[s.ui.over]) out.push({ id: 'ghost', shape: `ghost:${s.seat! + 1}`, at: [goAt(size, s.ui.over)[0], goAt(size, 0)[1] + r * 0.4, goAt(size, s.ui.over)[2]], size: r, quick: true });
    return out;
  },
  hit(s, ray) {
    if (s.seat === null || s.phase !== 'playing' || (!s.mine && !s.v.counting)) return null;
    const p = onLevel(ray, TOP + 0.064);
    const { size } = s.v;
    const gap = GO_WIDE / (size + 0.6);
    if (!p) return null;
    const [x, y] = [Math.round(p.x / gap + (size - 1) / 2), Math.round(p.z / gap + (size - 1) / 2)];
    if (x < 0 || y < 0 || x >= size || y >= size) return null;
    const at = y * size + x;
    if (s.v.counting) return s.v.cells[at] ? { key: at, act: () => s.play({ do: 'mark', at }) } : null;
    return s.v.cells[at] ? null : { key: at, act: () => s.play({ at }) };
  },
  bar(s) {
    if (s.seat === null || s.phase === 'over') return [];
    if (s.v.counting) return [make('span', '', 'Click the stones that are dead, then both agree.'), button('ct-go', s.v.counting.agree[s.seat] ? 'You agree' : 'Agree', () => s.play({ do: 'agree' })), button('st-btn', 'Play on', () => s.play({ do: 'resume' }))];
    return [...(s.mine ? [button('st-btn', 'Pass', () => s.play({ do: 'pass' }))] : []), ...resign(s)];
  },
  score(s, i) {
    const count = s.v.over && s.v.over.gaveUp === undefined ? s.v.over : s.v.count;
    return count ? `${count.score[i]} points` : `${s.v.took[i]} taken`;
  },
  words: (s) => (s.v.over?.gaveUp !== undefined ? `${other(s, s.v.over.gaveUp)} gave up` : s.v.counting ? 'Counting' : `${s.v.passes ? `${other(s, 1 - s.v.turn)} passed. ` : ''}${s.mine ? 'Your turn' : `${s.name(s.v.turn)} to play`}`),
  view: over(GO_WIDE / 2 + 0.03, 0.08),
  angles: ANGLES,
  place: sides(1.08),
  rules: ['Put a stone on a crossing by turns. Stones with no free crossing left beside them are taken off. You cannot put back the position there was just before.', 'Pass when there is nothing left to win; two passes end the game. The stones you have on the board and the crossings they surround are your points. The second player gets 6½ more for going second.'],
  sound: (a, b) => (b.v.took.some((t, i) => t > a.v.took[i]!) ? clink() : plop()),
};
