// Yahtzee, backgammon and dominoes.
import * as THREE from 'three';
import { BOXES, boxWorth, openBoxes, upperOf, yahtzeeTotal, type Bone, type DominoState, type GammonMove, type GammonState, type YahtzeeState } from '@proxytable/shared/tables';
import { button, make } from '../../progress/ui.js';
import { GOLD, WOOD, paint } from '../floor/kit.js';
import { fitText, painted } from '../floor/paint.js';
import { clack, clink, register, rise, strike } from '../sound.js';
import type { Thing, V3 } from './pieces.js';
import { Movers, around, box3, boxFrom, fromAbove, fromSeat, onTilted, ring, sides, tag, tilted, type Seen, type TableSet } from './set.js';
import { PIPS, TOP, die, dieTurn, group3, halo, laid, printed, rounded, roundTable, spot, squareTable } from './wares.js';

// ---- Yahtzee -------------------------------------------------------------------------------------

type YahtzeeView = YahtzeeState & { totals: number[] };
const DIE = 0.1;
const SHEET_W = 0.62;
const SHEET_H = 0.84;
const ROWS = 16;
/** What each line of the card says: a box by its number, or a sum. */
const LINES: readonly (number | 'bonus' | 'total')[] = [0, 1, 2, 3, 4, 5, 'bonus', 6, 7, 8, 9, 10, 11, 12, 'total'];
const yawNow = (s: Seen | null, r = 1): number => (s ? around(r)(s.seat ?? 0, s.n || 2).yaw : 0);
const sheetAt = (yaw: number): { at: V3; turn: V3 } => {
  const { x, z } = ring(yaw, 0.02, 0.76);
  return { at: [x, TOP + 0.2, z], turn: [0.42, yaw, 0] };
};
function sheet(shape: string): THREE.Object3D {
  const { cards, extra, names, mine, now } = JSON.parse(shape) as { cards: (number | null)[][]; extra: number[]; names: string[]; mine: number; now: (number | null)[] };
  const [w, h] = [768, 1040];
  const map = painted(w, h, (g) => {
    rounded(g, 0, 0, w, h, 0, '#fffaf0');
    const high = h / ROWS;
    const first = 300;
    const wide = (w - first) / cards.length;
    rounded(g, 0, 0, w, high, 0, '#b3202c');
    g.fillStyle = '#fff6e0';
    fitText(g, 'YAHTZEE', first / 2, high / 2 + 2, first - 30, 50);
    names.forEach((name, i) => fitText(g, name, first + (i + 0.5) * wide, high / 2 + 2, wide - 12, 32));
    if (mine >= 0) rounded(g, first + mine * wide, high, wide, h, 0, '#fff0b8');
    LINES.forEach((line, k) => {
      const y = (k + 1) * high;
      if (typeof line === 'string') rounded(g, 0, y, w, high, 0, 'rgba(179, 32, 44, 0.14)');
      g.fillStyle = '#2b1a10';
      fitText(g, line === 'bonus' ? 'Bonus (63 or more: 35)' : line === 'total' ? 'TOTAL' : BOXES[line]!, first / 2, y + high / 2, first - 24, 33);
      cards.forEach((card, i) => {
        const x = first + (i + 0.5) * wide;
        const value = line === 'bonus' ? (upperOf(card) >= 63 ? 35 : `${upperOf(card)}/63`) : line === 'total' ? yahtzeeTotal(card, extra[i]!) : card[line];
        const may = i === mine && typeof line === 'number' && card[line] === null ? now[line] : null;
        if (value !== null && value !== undefined) {
          g.fillStyle = '#2b1a10';
          fitText(g, String(value), x, y + high / 2, wide - 8, 36);
        } else if (may !== null && may !== undefined) {
          g.fillStyle = may ? '#c07a00' : 'rgba(120, 90, 60, 0.45)';
          fitText(g, String(may), x, y + high / 2, wide - 8, 36);
        }
      });
    });
    g.strokeStyle = 'rgba(70, 35, 15, 0.45)';
    g.lineWidth = 2;
    for (let k = 1; k < ROWS; k++) g.strokeRect(0, k * high, w, 0);
    for (let i = 0; i <= cards.length; i++) g.strokeRect(first + i * wide, 0, 0, h);
  });
  const paper = new THREE.Mesh(new THREE.PlaneGeometry(SHEET_W, SHEET_H), printed(map, 0.25));
  paper.rotation.x = -Math.PI / 2;
  paper.userData.own = true;
  return new THREE.Group().add(paper, group3(({ box }) => void box(SHEET_W + 0.05, 0.02, SHEET_H + 0.05, WOOD, 0, -0.013, 0)));
}
const sheetRow = (s: Seen<YahtzeeView>, ray: THREE.Ray): number | null => {
  const { at, turn } = sheetAt(yawNow(s));
  const p = onTilted(ray, at, turn);
  if (!p || Math.abs(p.x) > SHEET_W / 2 || Math.abs(p.z) > SHEET_H / 2) return null;
  const line = LINES[Math.floor((p.z / SHEET_H + 0.5) * ROWS) - 1];
  return typeof line === 'number' ? line : null;
};
const fillable = (s: Seen<YahtzeeView>): number[] => (s.mine && s.v.rolls ? openBoxes(s.v.cards[s.seat!]!, s.v.dice).boxes : []);
export const YAHTZEE_SET: TableSet<YahtzeeView> = {
  kind: 'yahtzee',
  build(kit) {
    roundTable(kit, 1.22, '#7a1f2c', 6);
    kit.cylinder(0.42, 0.42, 0.03, WOOD, 0, TOP + 0.015, 0, 40);
    kit.cylinder(0.38, 0.38, 0.01, paint('#14532f', 0.95, 0), 0, TOP + 0.027, 0, 40);
    const rim = kit.mesh(new THREE.TorusGeometry(0.4, 0.026, 10, 44), GOLD, 0, TOP + 0.035, 0);
    rim.rotation.x = Math.PI / 2;
  },
  make(shape) {
    if (shape === 'die') return die(DIE);
    if (shape.startsWith('~')) return sheet(shape.slice(7));
    if (shape === 'row') return new THREE.Mesh(new THREE.BoxGeometry(SHEET_W, 0.004, SHEET_H / ROWS), new THREE.MeshBasicMaterial({ color: '#ffb52e', transparent: true, opacity: 0.35 }));
    return shape === 'kept' ? halo(DIE * 0.8, '#ffd23f') : tag(shape);
  },
  things(s) {
    const yaw = yawNow(s);
    const v = s?.v ?? { dice: [6, 6, 6, 6, 6], rolls: 1, thrown: 0, held: [] as number[], cards: [Array<number | null>(13).fill(null)], extra: [0], turn: 0 };
    const out: Thing[] = [];
    const keep = s && v.rolls && s.mine ? ((s.ui.keep as number[] | undefined) ?? v.held) : v.held;
    const card = s && s.seat !== null ? v.cards[s.seat]! : null;
    const may = s ? fillable(s) : [];
    const joker = s?.mine && v.rolls ? openBoxes(card!, v.dice).joker : false;
    const now = range13((b) => (may.includes(b) ? boxWorth(v.dice, b, joker) : null));
    const { at, turn } = sheetAt(yaw);
    out.push({ id: 'sheet', shape: `~sheet:${JSON.stringify({ cards: v.cards, extra: v.extra, names: v.cards.map((_, i) => (s ? (i === s.seat ? 'You' : s.name(i)) : '')), mine: s?.seat ?? -1, now })}`, at, turn });
    if (s && typeof s.ui.over === 'number') out.push({ id: 'row', shape: 'row', at: tilted(at, turn, 0, 0.004, ((LINES.indexOf(s.ui.over) + 1.5) / ROWS - 0.5) * SHEET_H), turn, quick: true });
    if (!v.rolls && s) return out;
    v.dice.forEach((d, i) => {
      const kept = keep.includes(i);
      // Each lies in its own part of the tray, never on another.
      const spin = Math.sin(v.thrown * 7.3 + i * 2.1);
      const a = (i / 5) * Math.PI * 2 + v.thrown * 1.3;
      const inTray: V3 = [Math.sin(a) * (0.2 + spin * 0.03), TOP + 0.032 + DIE / 2, Math.cos(a) * (0.2 - spin * 0.03)];
      const row = ring(yaw, 0.56, (i - 2) * 0.16);
      const where: V3 = kept ? [row.x, TOP + DIE / 2, row.z] : inTray;
      const start = ring(yaw, 0.7, 0.2);
      out.push({
        id: `d${i} ${v.held.includes(i) && v.rolls > 1 ? 'kept' : v.thrown}`, shape: 'die', at: where, turn: dieTurn(d, kept ? yaw : spin * 3), ...(v.held.includes(i) && v.rolls > 1 ? {} : { from: [start.x, TOP + 0.5, start.z] as V3, wait: i * 0.05, slow: 0.45 }), hop: kept ? 0.06 : 0.15,
        press: s?.mine && v.rolls < 3 ? () => {
          s.ui.keep = kept ? keep.filter((k) => k !== i) : [...keep, i];
          s.again();
        } : undefined,
      });
      if (kept && s) out.push({ id: `k${i}`, shape: 'kept', at: [row.x, TOP + 0.005, row.z] });
    });
    return out;
  },
  hit(s, ray) {
    const box = sheetRow(s, ray);
    return box !== null && fillable(s).includes(box) ? { key: box, act: () => s.play({ do: 'fill', box }) } : null;
  },
  bar(s) {
    if (!s.mine) return [];
    const { rolls } = s.v;
    const keep = (s.ui.keep as number[] | undefined) ?? s.v.held;
    return [
      ...(rolls < 3 ? [button('ct-go', rolls ? `Roll again (${3 - rolls} left)` : 'Roll the dice', () => (rolls && keep.length === 5 ? s.tell('Click a die to let it roll again.') : s.play({ do: 'roll', keep: rolls ? keep : [] })))] : []),
      ...(rolls ? [make('span', 'ct-note', rolls < 3 ? 'Click dice to keep them, or click a line on the card to use them there.' : 'Click a line on the card to use the dice there.')] : []),
    ];
  },
  score: (s, i) => String(s.v.totals[i]),
  view(s) {
    const yaw = yawNow(s);
    const points = [...boxFrom(yaw, -0.45, 1.08, TOP, TOP + 0.02, -0.42, 0.62), ...boxFrom(yaw, 0.42, 1.1, TOP + 0.34, TOP + 0.4, -0.44, -0.4)];
    return s.angle === 'top' ? fromAbove(yaw, points, 0.3) : fromSeat(yaw, 0.95, points, 2, 0.33);
  },
  angles: ['seat', 'top'],
  place: around(1.7),
  rules: ['Up to three rolls a turn: keep the dice you like and roll the others again. Then use them for one line of your card. Every line is used once, if need be for nothing.', 'Three and four of a kind and Chance count all the dice; a full house 25, a small straight 30, a large straight 40, five alike 50. With 63 or more in the upper half you get 35 on top, and every further Yahtzee brings 100.'],
  sound: (a, b) => (b.v.thrown !== a.v.thrown ? (strike(0.6), void setTimeout(clack, 180)) : b.v.turn !== a.v.turn ? register() : clink()),
};
const range13 = <T>(f: (i: number) => T): T[] => Array.from({ length: 13 }, (_, i) => f(i));

// ---- Backgammon ----------------------------------------------------------------------------------

type GammonView = GammonState & { can: GammonMove[]; back: boolean };
const GAP = 0.098;
const BAR_W = 0.1;
const DEEP_G = 0.56;
const MAN = 0.043;
const FLOOR = TOP + 0.03;
const pointX = (p: number): number => {
  const k = p <= 12 ? 12 - p : p - 13;
  return (k - 5.5) * GAP + (k > 5 ? BAR_W / 2 : -BAR_W / 2);
};
const OFF_X = GAP * 6 + BAR_W / 2 + 0.1;
/** The `n`th man on a point; 0 and 25 are the bar and the tray of either player. */
function manAt(seat: number, place: number, n: number): { at: V3; turn: V3 } {
  const side = seat ? -1 : 1;
  const bar = seat ? 0 : 25;
  const off = seat ? 25 : 0;
  if (place === bar) return { at: [0, FLOOR + 0.045 + Math.floor(n / 4) * 0.022, -side * (0.1 + (n % 4) * MAN * 2)], turn: [0, 0, 0] };
  if (place === off) return { at: [OFF_X, FLOOR + 0.045, side * (DEEP_G - 0.03 - n * 0.026)], turn: [Math.PI / 2, 0, 0] };
  const near = place <= 12 ? 1 : -1;
  return { at: [pointX(place), FLOOR + 0.012 + Math.floor(n / 5) * 0.022, near * (DEEP_G - MAN - 0.01 - (n % 5) * MAN * 2)], turn: [0, 0, 0] };
}
const MEN = new Movers();
const GAMMON_START = (p: number): number => ({ 24: 2, 13: 5, 8: 3, 6: 5, 1: -2, 12: -5, 17: -3, 19: -5 } as Record<number, number>)[p] ?? 0;
function gammonDie(s: Seen<GammonView>, from: number, to: number): void {
  // The smaller die will do if both would.
  const moves = s.v.can.filter((m) => m[0] === from && m[1] === to).sort((a, b) => a[2] - b[2]);
  if (moves[0]) s.play(moves[0]);
}
export const BACKGAMMON_SET: TableSet<GammonView> = {
  kind: 'backgammon',
  colours: ['#f2e6c8', '#7a1f2c'],
  build(kit) {
    squareTable(kit, 1.72, 1.5, '#3b2417', [[0, 1.12], [0, -1.12]]);
    const leather = paint('#2c1a12', 0.5);
    kit.box(GAP * 12 + BAR_W + 0.1, 0.025, DEEP_G * 2 + 0.1, leather, 0, TOP + 0.012, 0);
    kit.box(0.16, 0.025, DEEP_G * 2 + 0.1, leather, OFF_X, TOP + 0.012, 0);
    const wide = GAP * 12 + BAR_W;
    laid(kit, painted(1400, 1280, (g) => {
      rounded(g, 0, 0, 1400, 1280, 0, '#1c4a38');
      const px = 1400 / wide;
      for (let p = 1; p <= 24; p++) {
        const x = (pointX(p) + wide / 2) * px;
        const near = p <= 12;
        g.fillStyle = p % 2 ? '#e8cf9a' : '#a8402e';
        g.beginPath();
        g.moveTo(x - (GAP / 2) * px, near ? 1280 : 0);
        g.lineTo(x + (GAP / 2) * px, near ? 1280 : 0);
        g.lineTo(x, near ? 760 : 520);
        g.fill();
      }
    }), wide, DEEP_G * 2, TOP + 0.026);
    for (const z of [-1, 1]) kit.box(wide + 0.1, 0.06, 0.04, WOOD, 0, TOP + 0.045, z * (DEEP_G + 0.02));
    for (const x of [-wide / 2 - 0.02, wide / 2 + 0.02]) kit.box(0.04, 0.06, DEEP_G * 2 + 0.08, WOOD, x, TOP + 0.045, 0);
    kit.box(BAR_W - 0.01, 0.055, DEEP_G * 2, WOOD, 0, TOP + 0.04, 0);
  },
  make(shape) {
    const [what, arg = ''] = shape.split(':');
    if (what === 'man') return group3(({ cylinder, mesh }) => {
      const look = paint(arg === '0' ? '#f2e6c8' : '#7a1f2c', 0.3, 0.05);
      cylinder(MAN, MAN, 0.02, look, 0, 0, 0, 28);
      const ridge = mesh(new THREE.TorusGeometry(MAN * 0.65, 0.003, 6, 24), look, 0, 0.011, 0);
      ridge.rotation.x = Math.PI / 2;
    });
    if (what === 'die') return die(0.075, arg === '0' ? '#fffdf5' : '#7a1f2c', arg === '0' ? '#1a1420' : '#fff4d6');
    if (what === 'cube') {
      const side = printed(painted(128, 128, (g) => {
        rounded(g, 0, 0, 128, 128, 0, '#f6ecd2');
        g.fillStyle = '#7a1f2c';
        fitText(g, arg, 64, 68, 100, 84);
      }));
      return new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.085, 0.085), side);
    }
    if (what === 'to') return spot(MAN * 0.55, '#3dff8a', 0.9);
    return what === 'pick' ? halo(MAN * 1.05, '#3dff8a') : tag(shape);
  },
  things(s) {
    const v = s?.v;
    const out: Thing[] = [];
    const pick = s?.ui.from as number | undefined;
    for (const seat of [0, 1]) {
      const men: number[] = [];
      for (let p = 1; p <= 24; p++) {
        const count = (v ? v.points[p]! : GAMMON_START(p)) * (seat ? -1 : 1);
        for (let k = 0; k < count; k++) men.push(p);
      }
      for (let k = 0; k < (v?.bar[seat] ?? 0); k++) men.push(seat ? 0 : 25);
      for (let k = 0; k < (v?.off[seat] ?? 0); k++) men.push(seat ? 25 : 0);
      const names = MEN.name(seat, men);
      const count = new Map<number, number>();
      men.forEach((p, i) => {
        const n = count.get(p) ?? 0;
        count.set(p, n + 1);
        const { at, turn } = manAt(seat, p, n);
        const bar = p === (seat ? 0 : 25);
        // The top one of a stack is the one that is picked up.
        const all = bar ? v!.bar[seat]! : p > 0 && p < 25 ? Math.abs(v ? v.points[p]! : 0) : 0;
        const top = n === all - 1;
        const may = s?.mine && seat === s.seat && v!.can.some((m) => m[0] === p);
        const picked = top && pick === p && may;
        out.push({
          id: `m${names[i]}`, shape: `man:${seat}`, at: picked ? [at[0], at[1] + 0.04, at[2]] : at, turn, hop: 0.08,
          press: may ? () => {
            s.ui.from = pick === p ? undefined : p;
            s.again();
          } : undefined,
        });
        if (may && top && pick === undefined) out.push({ id: `c${p}`, shape: 'pick', at: [at[0], at[1] + 0.013, at[2]] });
      });
    }
    if (!s || !v) return [...out, { id: 'r0', shape: 'die:0', at: [0.3, FLOOR + 0.04, 0], turn: dieTurn(5, 0.3) }, { id: 'r1', shape: 'die:0', at: [0.42, FLOOR + 0.04, 0.04], turn: dieTurn(3, 1) }];
    if (pick !== undefined && s.mine) for (const to of new Set(v.can.filter((m) => m[0] === pick).map((m) => m[1]))) {
      const off = to === (s.seat ? 25 : 0);
      const many = off ? v.off[s.seat!]! : Math.max(0, v.points[to]! * (s.seat ? -1 : 1));
      const { at } = manAt(s.seat!, to, many);
      out.push({ id: `to${to}`, shape: 'to', at: off ? [at[0], TOP + 0.1, at[2]] : at, size: 1.5, press: () => gammonDie(s, pick, to) });
    }
    if (v.phase !== 'roll' || v.end) {
      // The dice left to play are bright; one used lies aside.
      const all = v.rolled[0] === v.rolled[1] ? Array<number>(4).fill(v.rolled[0]!) : v.rolled;
      const left = [...v.dice];
      const way = v.turn ? -1 : 1;
      all.forEach((d, i) => {
        const k = left.indexOf(d);
        if (k >= 0) left.splice(k, 1);
        out.push({ id: `r${v.thrown} ${i}`, shape: `die:${v.turn}`, at: [way * (0.2 + i * 0.115), FLOOR + 0.04, k < 0 ? 0.1 * way : 0], turn: dieTurn(d, Math.sin(v.thrown * 3 + i) * 0.5), size: k < 0 ? 0.6 : 1, from: [way * 0.5, TOP + 0.5, way * 0.4], slow: 0.4, wait: i * 0.06 });
      });
    }
    if (v.target > 1) out.push({ id: 'cube', shape: `cube:${v.cube === 1 ? 64 : v.cube}`, at: [-OFF_X + 0.05, TOP + 0.045, v.cubeWith === null ? 0 : v.cubeWith ? -0.4 : 0.4], turn: [0, s.seat === 1 ? Math.PI : 0, 0] });
    return out;
  },
  bar(s) {
    const { v } = s;
    if (!s.mine) return [];
    if (v.phase === 'double') return [make('span', '', `Play on for ${v.cube * 2} points, or give up this game for ${v.cube}?`), button('ct-go', 'Take it', () => s.play({ do: 'take' })), button('st-btn', 'Give up', () => s.play({ do: 'drop' }))];
    if (v.phase === 'roll') return [button('ct-go', 'Roll', () => s.play({ do: 'roll' })), ...(v.target > 1 && (v.cubeWith === null || v.cubeWith === s.seat) && v.cube < 64 ? [button('st-btn', `Double to ${v.cube * 2}`, () => s.play({ do: 'double' }))] : [])];
    return [
      ...(v.can.length ? [make('span', 'ct-note', `To play: ${v.dice.join(', ')}. Click a man, then where it goes.`)] : [button('ct-go', 'Done', () => s.play({ do: 'done' }))]),
      ...(v.back ? [button('st-btn', 'Take back', () => s.play({ do: 'undo' }))] : []),
    ];
  },
  score: (s, i) => (s.v.target > 1 ? `${s.v.score[i as 0 | 1]} of ${s.v.target}` : `${s.v.off[i as 0 | 1]} off`),
  view(s) {
    const yaw = s.seat === 1 ? Math.PI : 0;
    const points = box3(-OFF_X - 0.02, OFF_X + 0.06, TOP, TOP + 0.08, -DEEP_G - 0.04, DEEP_G + 0.04);
    return s.angle === 'top' ? fromAbove(yaw, points) : fromSeat(yaw, DEEP_G + 0.5, points);
  },
  angles: ['top', 'seat'],
  place: sides(1.12),
  rules: ['Bring all fifteen of your men round into your last quarter of the board, then off it. You move towards the tray on your side by what each die shows; a double is played four times.', 'You cannot land where two or more of the other’s men stand. One alone is hit: it goes on the bar and has to start over before its player can move anything else.', 'In a match the cube doubles what a game counts. Winning before the other has taken a man off counts twice, and three times if one is still on the bar or in your last quarter.'],
  sound: (a, b) => (b.v.thrown !== a.v.thrown ? strike(0.6) : clack()),
};

// ---- Dominoes ------------------------------------------------------------------------------------

type DominoView = Omit<DominoState, 'hands' | 'yard'> & { hand: [number, number][]; counts: number[]; yard: number; left: [number, number][][] | null; can: [number, 'l' | 'r'][] };
const BW = 0.084;
const BL = BW * 2;
const BONE_Y = TOP + 0.012;
const INK = ['#1a1420', '#1f6fe0', '#1d8f4d', '#c3122f', '#7a2bc0', '#c06a00', '#0c7f8f'];
const boneFaces = new Map<string, THREE.Object3D>();
function bone(a: number, b: number, hidden: boolean): THREE.Object3D {
  const key = hidden ? 'back' : `${a},${b}`;
  let it = boneFaces.get(key);
  if (!it) {
    const ivory = paint('#fbf3df', 0.35, 0);
    const front = hidden ? ivory : printed(painted(128, 256, (g) => {
      rounded(g, 0, 0, 128, 256, 0, '#fbf3df');
      g.fillStyle = '#8a7a5a';
      g.fillRect(12, 125, 104, 6);
      [a, b].forEach((n, half) => {
        g.fillStyle = INK[n]!;
        for (const [x, y] of PIPS[n]!) {
          g.beginPath();
          g.arc(64 + x * 34, 64 + half * 128 + y * 34, 13, 0, 7);
          g.fill();
        }
      });
    }), 0.15);
    it = new THREE.Mesh(new THREE.BoxGeometry(BW - 0.004, 0.022, BL - 0.004), [ivory, ivory, front, paint('#20305e', 0.4), ivory, ivory]);
    it.castShadow = true;
    boneFaces.set(key, it);
  }
  return it;
}
let anchor = '';
const boneKey = (b: Bone): string => `${Math.min(b.a, b.b)}${Math.max(b.a, b.b)}`;
/** The line runs both ways from the bone that was first, and turns at the edges. */
function lineUp(line: readonly Bone[]): { bones: { at: V3; yaw: number }[]; ends: [V3, V3] } {
  if (line.length < 2 || !line.some((b) => boneKey(b) === anchor)) anchor = line.length ? boneKey(line[Math.floor(line.length / 2)]!) : '';
  const first = Math.max(0, line.findIndex((b) => boneKey(b) === anchor));
  const bones: { at: V3; yaw: number }[] = Array(line.length);
  const EDGE = 0.66;
  const arm = (way: 1 | -1): V3 => {
    const head = line[first];
    // `dir` is the way this row runs, `x` where the last one ended.
    let dir: number = way;
    let x = head ? way * (head.a === head.b ? BW / 2 : BL / 2) : 0;
    let z = 0;
    let row = 0;
    for (let i = first + way; i >= 0 && i < line.length; i += way) {
      const double = line[i]!.a === line[i]!.b && row === 0;
      const long = double ? BW : BL;
      if (Math.abs(x + dir * long) > EDGE) {
        // One bone down the side, and back the other way.
        const cx = x + dir * (BW / 2);
        // On the left arm the line comes up from its second number to its first.
        bones[i] = { at: [cx, BONE_Y, z + way * (BL / 2 - BW / 2)], yaw: 0 };
        z += way * (BL - BW);
        dir = -dir;
        x = cx + dir * (BW / 2);
        row++;
        continue;
      }
      // From the first number to the second is the way of the line; on the left arm that is back.
      const run = dir * way;
      bones[i] = { at: [x + dir * (long / 2), BONE_Y, z], yaw: double ? 0 : run > 0 ? Math.PI / 2 : -Math.PI / 2 };
      x += dir * long;
    }
    return [x + dir * 0.1, BONE_Y, z];
  };
  if (line.length) bones[first] = { at: [0, BONE_Y, 0], yaw: line[first]!.a === line[first]!.b ? 0 : Math.PI / 2 };
  const right = arm(1);
  const left = arm(-1);
  return { bones, ends: [left, right] };
}
export const DOMINOES_SET: TableSet<DominoView> = {
  kind: 'dominoes',
  build: (kit) => roundTable(kit, 1.22, '#23513a', 4),
  make(shape) {
    const [what, arg = ''] = shape.split(':');
    if (what === 'bone') {
      const [a, b] = arg.split(',').map(Number);
      return bone(a!, b!, false);
    }
    if (what === 'back') return bone(0, 0, true);
    return what === 'end' ? spot(0.05, '#3dff8a', 0.85) : tag(shape);
  },
  things(s) {
    const line: Bone[] = s?.v.line ?? [{ a: 3, b: 5, by: 0 }, { a: 5, b: 5, by: 0 }, { a: 5, b: 2, by: 0 }, { a: 2, b: 6, by: 0 }, { a: 6, b: 6, by: 0 }, { a: 6, b: 1, by: 0 }];
    const { bones, ends } = lineUp(line);
    const out: Thing[] = line.map((b, i) => {
      const { at, yaw } = bones[i]!;
      const from = ring(around(1)(b.by, s?.n || 2).yaw, 0.95);
      // A bone is one shape whichever way it lies.
      const swap = b.a > b.b;
      return { id: `b${boneKey(b)}`, shape: `bone:${Math.min(b.a, b.b)},${Math.max(b.a, b.b)}`, at, turn: [0, yaw + (swap ? Math.PI : 0), 0], from: [from.x, TOP + 0.2, from.z] };
    });
    if (!s) return out;
    const { v } = s;
    const picked = s.ui.bone as number | undefined;
    for (let i = 0; i < v.yard; i++) {
      const a = 0.9 + (i % 14) * 0.115;
      const yaw = around(1)(s.seat ?? 0, s.n).yaw;
      const { x, z } = ring(yaw + Math.PI - 0.8 + a * 0.9 - 0.8, 0.98 - Math.floor(i / 14) * 0.1);
      out.push({ id: `y${i}`, shape: 'back', at: [x, BONE_Y, z], turn: [0, yaw + a * 2, 0], size: 0.7, press: s.mine && !v.can.length && !v.block ? () => s.play({ do: 'draw' }) : undefined });
    }
    v.counts.forEach((count, i) => {
      const { yaw, x, z } = around(1.16)(i, s.n);
      if (i === s.seat) v.hand.forEach(([a, b], k) => {
        const across = Math.min(14, v.hand.length);
        const p = ring(yaw, 0.92 + Math.floor(k / 14) * 0.1, ((k % 14) - (across - 1) / 2) * 0.1);
        const mine = v.can.filter((m) => m[0] === k);
        out.push({
          id: `b${Math.min(a, b)}${Math.max(a, b)}`, shape: `bone:${Math.min(a, b)},${Math.max(a, b)}`, at: [p.x, TOP + 0.1 + (mine.length ? 0.03 : 0) + (picked === k ? 0.05 : 0), p.z], turn: [s.angle === 'top' ? 0.3 : 1.1, yaw, 0],
          press: mine.length ? () => {
            const both = mine.length > 1;
            if (!both) return s.play(mine[0]);
            s.ui.bone = picked === k ? undefined : k;
            s.again();
          } : undefined,
        });
      });
      else {
        const open = v.left?.[i];
        for (let k = 0; k < count; k++) {
          const p = ring(yaw, 0.98, (k - (count - 1) / 2) * 0.09);
          const at: V3 = [p.x, open ? BONE_Y : TOP + 0.08, p.z];
          if (open) out.push({ id: `b${Math.min(...open[k]!)}${Math.max(...open[k]!)}`, shape: `bone:${Math.min(...open[k]!)},${Math.max(...open[k]!)}`, at, turn: [0, yaw, 0] });
          else out.push({ id: `h${i} ${k}`, shape: 'back', at, turn: [1.45, yaw, 0] });
        }
        out.push({ id: `n${i}`, shape: `tag:${s.name(i)}|${count} left · ${v.scores[i]}|${s.turn.includes(i) ? '#ffd23f' : '#ffe9b0'}|0.42`, at: [x, TOP + 0.36, z] });
      }
    });
    if (s.mine && picked !== undefined) (['l', 'r'] as const).forEach((end, k) => {
      if (v.can.some((m) => m[0] === picked && m[1] === end)) out.push({ id: `end${end}`, shape: 'end', at: ends[k]!, press: () => s.play([picked, end]) });
    });
    return out;
  },
  bar(s) {
    if (!s.mine) return [];
    if (s.v.can.length) return s.ui.bone === undefined ? [] : [make('span', 'ct-note', 'It fits at both ends: click one of the green spots.')];
    return [s.v.block || !s.v.yard ? button('ct-go', 'Pass', () => s.play({ do: 'pass' })) : button('ct-go', 'Draw a domino', () => s.play({ do: 'draw' }))];
  },
  score: (s, i) => (s.v.target ? `${s.v.scores[i]} of ${s.v.target}` : ''),
  words: (s) => (s.v.round ? 'The next round comes in a moment' : s.mine ? (s.v.can.length ? 'Your turn: the raised ones fit' : 'Nothing fits') : `${s.name(s.v.turn)} to play`),
  view(s) {
    const { yaw } = around(1)(s.seat ?? 0, s.n || 2);
    const points = boxFrom(yaw, -0.84, 0.84, TOP, TOP + 0.04, -0.9, 1.02);
    return s.angle === 'top' ? fromAbove(yaw, points) : fromSeat(yaw, 1.5, points, 1.9);
  },
  angles: ['seat', 'top'],
  place: around(1.68),
  rules: ['Put a domino against either end of the line, number to same number. Who has none that fits draws until one does (in Draw) or passes (in Block).', 'Whoever gets rid of all of theirs gets the dots the others still hold. If nobody can go on, whoever holds the fewest dots does.', 'In All fives you also score whenever the two ends add up to a multiple of five.'],
  sound: (a, b) => (b.v.round && !a.v.round ? rise(3) : clack()),
};
