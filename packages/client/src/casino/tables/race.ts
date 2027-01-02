// Chinese Checkers, Candyland and Trouble.
import * as THREE from 'three';
import { CANDY_END, CANDY_PATH, CORNERS, SHORTCUTS, STAR, STICKY, TRACK, TREATS, starMoves, trackPlace, type CandyState, type StarState, type TroubleState } from '@proxytable/shared/tables';
import { button } from '../../progress/ui.js';
import { GOLD, WOOD, paint } from '../floor/kit.js';
import { fitText, painted } from '../floor/paint.js';
import { clack, flip, plop, rise, strike, womp } from '../sound.js';
import type { Thing, V3 } from './pieces.js';
import { fromAbove, fromSeat, COLOURS, Movers, box3, ring, tag, type Seen, type TableSet } from './set.js';
import { TOP, die, dieTurn, group3, halo, laid, printed, rounded, roundTable, spot, squareTable, twoSided } from './wares.js';

// ---- Chinese Checkers ----------------------------------------------------------------------------

const STEP = 0.088;
const BED = TOP + 0.035;
const hole = (i: number, y = BED): V3 => {
  const [q, r] = STAR[i]!;
  return [(q + r / 2) * STEP, y, r * STEP * 0.866];
};
/** Which way each point of the star looks. */
const POINT_YAW = CORNERS.map((c) => {
  const [x, z] = c.reduce(([a, b], i) => [a + hole(i)[0], b + hole(i)[2]], [0, 0]);
  return Math.atan2(x, z);
});
const WITH: Record<number, number[]> = { 2: [0, 3], 3: [0, 2, 4], 4: [0, 1, 3, 4], 6: [0, 1, 2, 3, 4, 5] };
const starYaw = (seat: number, n: number): number => POINT_YAW[(WITH[n] ?? WITH[2]!)[seat] ?? 0]!;
const MARBLES = new Movers();
const goes = (s: Seen<StarState>): Map<number, number[]> => (s.mine && s.ui.from !== undefined ? starMoves(s.v.cells, s.ui.from as number) : new Map());
export const CHINESE_SET: TableSet<StarState> = {
  kind: 'chinese',
  build(kit) {
    roundTable(kit, 1.05, '#2a2350', 6);
    kit.cylinder(0.78, 0.8, 0.03, WOOD, 0, TOP + 0.015, 0, 64);
    laid(kit, painted(1400, 1400, (g) => {
      const px = 1400 / 1.56;
      const at = (i: number): [number, number] => [700 + hole(i)[0] * px, 700 + hole(i)[2] * px];
      g.beginPath();
      g.arc(700, 700, 699, 0, 7);
      g.clip();
      rounded(g, 0, 0, 1400, 1400, 0, '#f3dfb4');
      // Each point in its own colour, the middle plain.
      CORNERS.forEach((c, k) => {
        const yaw = POINT_YAW[k]!;
        const p = (r: number, side: number): [number, number] => {
          const { x, z } = ring(yaw, r, side);
          return [700 + x * px, 700 + z * px];
        };
        g.fillStyle = COLOURS[k]!;
        g.globalAlpha = 0.6;
        g.beginPath();
        g.moveTo(...p(0.725, 0));
        g.lineTo(...p(0.345, 0.222));
        g.lineTo(...p(0.345, -0.222));
        g.fill();
        g.globalAlpha = 1;
      });
      g.strokeStyle = 'rgba(80, 45, 15, 0.45)';
      g.lineWidth = 3;
      STAR.forEach(([q, r], i) => STAR.forEach(([q2, r2], k) => {
        if (k < i || !([[1, 0], [0, 1], [-1, 1]] as const).some(([a, b]) => q2 - q === a && r2 - r === b)) return;
        g.beginPath();
        g.moveTo(...at(i));
        g.lineTo(...at(k));
        g.stroke();
      }));
      STAR.forEach((_, i) => {
        const [x, y] = at(i);
        const shade = g.createRadialGradient(x - 5, y - 8, 4, x, y, 25);
        shade.addColorStop(0, '#5b3510');
        shade.addColorStop(1, '#a8743a');
        g.fillStyle = shade;
        g.beginPath();
        g.arc(x, y, 24, 0, 7);
        g.fill();
      });
    }), 1.56, 1.56, TOP + 0.032);
    (kit.to.children.at(-1) as THREE.Mesh).geometry = new THREE.CircleGeometry(0.78, 64);
  },
  make(shape) {
    const [what, arg = '0'] = shape.split(':');
    if (what === 'ball') {
      const group = new THREE.Group();
      const ball = new THREE.Mesh(new THREE.SphereGeometry(0.034, 22, 16), paint(COLOURS[Number(arg)]!, 0.1, 0.15));
      ball.castShadow = true;
      group.add(ball);
      return group;
    }
    if (what === 'to') return spot(0.03, '#ffffff', 0.9);
    return what === 'pick' ? halo(0.044, '#ffffff') : tag(shape);
  },
  things(s) {
    const cells = s?.v.cells ?? STAR.map((_, h) => CORNERS.findIndex((c) => c.includes(h)) + 1);
    const out: Thing[] = [];
    for (let seat = 0; seat < 6; seat++) {
      const places = cells.flatMap((c, h) => (c === seat + 1 ? [h] : []));
      if (!places.length) continue;
      const names = MARBLES.name(seat, places);
      const { path = [] } = s?.v ?? {};
      places.forEach((h, i) => {
        const may = s?.mine && seat === s.seat;
        const up = s?.ui.from === h ? 0.05 : 0;
        out.push({
          id: `m${names[i]}`, shape: `ball:${seat}`, at: hole(h, BED + 0.022 + up), hop: 0.07, ...(path.at(-1) === h ? { by: path.slice(1, -1).map((p) => hole(p, BED + 0.022)) } : {}),
          press: may ? () => {
            s.ui.from = s.ui.from === h ? undefined : h;
            s.again();
          } : undefined,
        });
      });
    }
    if (!s) return out;
    for (const to of goes(s).keys()) out.push({ id: `to${to}`, shape: 'to', at: hole(to, BED + 0.006), press: () => s.play([s.ui.from, to]) });
    s.chairs.forEach((c, i) => {
      if (!c || i === s.seat) return;
      const { x, z } = ring(starYaw(i, s.n), 0.92);
      out.push({ id: `n${i}`, shape: `tag:${s.name(i)}||${s.turn.includes(i) ? '#ffd23f' : '#ffe9b0'}|0.36`, at: [x, TOP + 0.2, z] });
    });
    return out;
  },
  words: (s) => (s.mine ? (s.ui.from === undefined ? 'Your turn: pick a marble' : 'Click a white spot') : s.turn.length ? `${s.name(s.v.turn)} to play` : ''),
  view(s) {
    const yaw = starYaw(s.seat ?? 0, s.n || 2);
    const points = box3(-0.74, 0.74, TOP, TOP + 0.1, -0.74, 0.74);
    return s.angle === 'top' ? fromAbove(yaw, points) : fromSeat(yaw, 1.3, points, 1.9);
  },
  angles: ['top', 'seat'],
  place(seat, n) {
    const yaw = starYaw(seat, n);
    return { ...ring(yaw, 1.5), yaw };
  },
  rules: ['Bring all ten marbles to the point of the star across from yours. Move one step, or jump over any marble next to you, yours or not, and go on jumping as long as you can.', 'Nothing is ever taken. The first with all ten across wins.'],
  sound: () => clack(),
};

// ---- Candyland -----------------------------------------------------------------------------------

const SWEETS = ['#f0303e', '#8a4bd8', '#ffd21e', '#2f8fe8', '#ff8a1e', '#35b24a'] as const;
const LAND_W = 1.56;
const LAND_D = 1.2;
const LAND = TOP + 0.02;
/** Every place of the path, along one winding line of equal steps. */
const WAY: V3[] = ((): V3[] => {
  const rows = 6;
  const turns: THREE.Vector3[] = [new THREE.Vector3(-0.7, 0, 0.47)];
  for (let r = 0; r < rows; r++) {
    const z = 0.45 - r * 0.178;
    const way = r % 2 ? -1 : 1;
    for (let k = 0; k < 6; k++) turns.push(new THREE.Vector3(way * (-0.58 + k * 0.232), 0, z + Math.sin(k * 1.7 + r * 2) * 0.026));
    if (r < rows - 1) turns.push(new THREE.Vector3(way * 0.7, 0, z - 0.089));
  }
  return new THREE.CatmullRomCurve3(turns).getSpacedPoints(CANDY_END).map((p): V3 => [p.x, LAND, p.z]);
})();
const inLand = ([x, , z]: V3): [number, number] => [(x / LAND_W + 0.5) * 1560, (z / LAND_D + 0.5) * 1200];
function sweet(g: CanvasRenderingContext2D, kind: number, x: number, y: number, r: number): void {
  const dot = (px: number, py: number, pr: number, fill: string): void => {
    g.fillStyle = fill;
    g.beginPath();
    g.arc(px, py, pr, 0, 7);
    g.fill();
  };
  g.save();
  g.translate(x, y);
  if (kind === 0) for (const [dx, c] of [[-0.6, '#35b24a'], [0.6, '#ff8a1e'], [0, '#f0303e']] as const) {
    g.fillStyle = c;
    g.beginPath();
    g.ellipse(dx * r, 0.3 * r, r * 0.55, r * 0.85, 0, Math.PI, 0);
    g.fill();
    g.fillStyle = 'rgba(255, 255, 255, 0.6)';
    for (let i = 0; i < 7; i++) g.fillRect(dx * r + Math.sin(i * 9) * r * 0.35, -Math.abs(Math.cos(i * 5)) * r * 0.4, 4, 4);
  } else if (kind === 1) {
    g.fillStyle = '#ffffff';
    g.fillRect(-4, 0, 8, r * 1.5);
    SWEETS.forEach((c, i) => dot(0, -r * 0.15, r * (0.9 - i * 0.14), c));
  } else if (kind === 2) {
    dot(0, 0, r * 0.95, '#ffffff');
    g.fillStyle = '#e0202e';
    for (let i = 0; i < 6; i++) {
      g.beginPath();
      g.moveTo(0, 0);
      g.arc(0, 0, r * 0.95, (i * Math.PI) / 3, (i * Math.PI) / 3 + Math.PI / 6);
      g.fill();
    }
  } else if (kind === 3) for (let i = 0; i < 4; i++) {
    g.save();
    g.rotate((i - 1.5) * 0.3);
    rounded(g, -r * 0.8 + i * r * 0.35, -r * 0.5 + (i % 2) * r * 0.3, r * 0.75, r * 0.6, 6, '#c8792a');
    dot(-r * 0.5 + i * r * 0.35, -r * 0.2 + (i % 2) * r * 0.3, r * 0.12, '#f4d59a');
    g.restore();
  } else if (kind === 4) {
    g.fillStyle = '#c98b4a';
    g.beginPath();
    g.moveTo(-r * 0.5, r * 0.1);
    g.lineTo(r * 0.5, r * 0.1);
    g.lineTo(0, r * 1.2);
    g.fill();
    dot(-r * 0.25, -r * 0.1, r * 0.42, '#ffb8d6');
    dot(r * 0.25, -r * 0.1, r * 0.42, '#fff3c8');
    dot(0, -r * 0.5, r * 0.42, '#a9e6ff');
  } else {
    rounded(g, -r * 0.7, -r * 0.5, r * 1.3, r * 1.1, 14, '#e8f2ff');
    g.strokeStyle = '#e8f2ff';
    g.lineWidth = 9;
    g.beginPath();
    g.arc(r * 0.68, 0, r * 0.3, -1.5, 1.5);
    g.stroke();
    g.fillStyle = '#5a2c12';
    g.beginPath();
    g.ellipse(-r * 0.05, -r * 0.48, r * 0.6, r * 0.17, 0, 0, 7);
    g.fill();
    dot(-r * 0.2, -r * 0.52, r * 0.14, '#ffffff');
    dot(r * 0.12, -r * 0.48, r * 0.12, '#ffffff');
  }
  g.restore();
}
function candyBoard(): THREE.Texture {
  return painted(1560, 1200, (g) => {
    const sky = g.createLinearGradient(0, 0, 0, 1200);
    sky.addColorStop(0, '#ffd6ec');
    sky.addColorStop(0.5, '#fff0c9');
    sky.addColorStop(1, '#c9f2d0');
    g.fillStyle = sky;
    g.fillRect(0, 0, 1560, 1200);
    // Hills of sugar behind the path.
    for (let i = 0; i < 26; i++) {
      g.fillStyle = `hsla(${(i * 67) % 360}, 80%, 82%, 0.5)`;
      g.beginPath();
      g.ellipse((i * 263) % 1560, (i * 181) % 1200, 90 + (i % 5) * 26, 50 + (i % 4) * 18, 0, 0, 7);
      g.fill();
    }
    for (let i = 0; i < 160; i++) {
      g.fillStyle = `hsl(${(i * 47) % 360}, 90%, 65%)`;
      g.fillRect((i * 397) % 1560, (i * 229) % 1200, 9, 4);
    }
    // The shortcuts: a dotted trail from one place to another.
    for (const [from, to] of Object.entries(SHORTCUTS)) {
      const [x1, y1] = inLand(WAY[Number(from)]!);
      const [x2, y2] = inLand(WAY[to]!);
      g.strokeStyle = '#ff4fa0';
      g.lineWidth = 15;
      g.setLineDash([4, 26]);
      g.lineCap = 'round';
      g.beginPath();
      g.moveTo(x1, y1);
      g.quadraticCurveTo((x1 + x2) / 2 + 60, (y1 + y2) / 2, x2, y2);
      g.stroke();
      g.setLineDash([]);
    }
    WAY.forEach((p, i) => {
      const [x, y] = inLand(p);
      const a = inLand(WAY[Math.max(0, i - 1)]!);
      const b = inLand(WAY[Math.min(CANDY_END, i + 1)]!);
      g.save();
      g.translate(x, y);
      g.rotate(Math.atan2(b[1] - a[1], b[0] - a[0]));
      const treat = TREATS.findIndex((t) => t.at === i);
      const last = i === CANDY_END;
      rounded(g, -32, -47, 64, 94, 12, '#ffffff');
      rounded(g, -28, -43, 56, 86, 10, i === 0 ? '#ffffff' : treat >= 0 || last ? '#ff9ed0' : SWEETS[CANDY_PATH[i]!] ?? '#ffffff');
      if (STICKY.includes(i)) {
        g.fillStyle = '#4a2208';
        g.beginPath();
        g.ellipse(0, 0, 24, 32, 0, 0, 7);
        g.fill();
        g.fillStyle = 'rgba(255, 255, 255, 0.5)';
        g.fillRect(-10, -18, 7, 12);
      }
      g.restore();
      if (treat >= 0) sweet(g, treat, x, y, 42);
    });
    const words = (text: string, [x, y]: readonly [number, number], dy: number, size: number): void => {
      g.font = `800 ${size}px system-ui, sans-serif`;
      g.textAlign = 'center';
      g.lineWidth = 7;
      g.lineJoin = 'round';
      g.strokeStyle = '#ffffff';
      g.fillStyle = '#b0125e';
      const at = Math.min(1560 - g.measureText(text).width / 2 - 10, Math.max(g.measureText(text).width / 2 + 10, x));
      g.strokeText(text, at, y + dy);
      g.fillText(text, at, y + dy);
    };
    TREATS.forEach((t) => words(t.name, inLand(WAY[t.at]!), 78, 24));
    words('START', inLand(WAY[0]!), -58, 30);
  });
}
/** A little gingerbread man. */
const cookie = (colour: string): THREE.Object3D => group3(({ ball, cylinder, box }) => {
  const look = paint(colour, 0.3, 0.05);
  cylinder(0.032, 0.036, 0.014, look, 0, 0.007, 0);
  for (const x of [-0.014, 0.014]) cylinder(0.011, 0.012, 0.04, look, x, 0.032, 0, 12);
  ball(0.024, look, 0, 0.066, 0).scale.set(1, 1.15, 0.7);
  for (const x of [-1, 1]) ball(0.011, look, x * 0.03, 0.074, 0).scale.set(1.5, 0.8, 0.8);
  ball(0.022, look, 0, 0.108, 0);
  for (const x of [-0.008, 0.008]) ball(0.0035, paint('#ffffff'), x, 0.112, 0.02);
  box(0.012, 0.003, 0.003, paint('#ffffff'), 0, 0.1, 0.021);
  for (const y of [0.06, 0.074]) ball(0.004, paint('#ffffff'), 0, y, 0.017);
});
const candyCard = (shape: string): THREE.Object3D => {
  const [, kind = '', two] = shape.split(':');
  const back = printed(painted(200, 280, (g) => {
    rounded(g, 0, 0, 200, 280, 0, '#ff8ac0');
    sweet(g, 2, 100, 140, 66);
  }));
  if (kind === 'back') {
    const pack = twoSided(back, back, 0.19, 0.27);
    pack.scale.y = 14;
    return group3(({ to }) => void to.add(pack));
  }
  return twoSided(printed(painted(200, 280, (g) => {
    rounded(g, 0, 0, 200, 280, 0, '#ffffff');
    if (kind.startsWith('t')) {
      sweet(g, Number(kind.slice(1)), 100, 120, 62);
      g.fillStyle = '#b0125e';
      fitText(g, TREATS[Number(kind.slice(1))]!.name, 100, 246, 180, 30);
    } else for (const y of two ? [72, 208] : [140]) rounded(g, 46, y - 50, 108, 100, 18, SWEETS[Number(kind)]!);
  })), back, 0.19, 0.27);
};
type CandyView = Omit<CandyState, 'deck'> & { left: number };
const beside = (place: number, seat: number): V3 => {
  const [x, y, z] = WAY[place]!;
  return [x + (seat % 2 ? 0.016 : -0.016), y, z + (seat > 1 ? 0.022 : -0.018)];
};
export const CANDYLAND_SET: TableSet<CandyView> = {
  kind: 'candyland',
  build(kit) {
    squareTable(kit, 1.72, 1.66, '#b0386f', [[-0.62, 1.22], [0.62, 1.22], [-0.62, -1.22], [0.62, -1.22]]);
    kit.box(LAND_W + 0.04, 0.016, LAND_D + 0.04, paint('#ffffff', 0.6, 0), 0, TOP + 0.008, -0.16);
    laid(kit, candyBoard(), LAND_W, LAND_D, LAND - 0.001, 0, -0.16);
    // The castle at the end of the path.
    const [x, , z] = WAY[CANDY_END]!;
    const pink = paint('#ffb3d9', 0.4, 0);
    for (const [dx, h] of [[-0.1, 0.1], [-0.05, 0.15], [0, 0.11]] as const) {
      kit.cylinder(0.022, 0.025, h, pink, x + dx - 0.03, LAND + h / 2, z - 0.16 - 0.06, 16);
      kit.mesh(new THREE.ConeGeometry(0.03, 0.05, 16), paint('#8a4bd8', 0.3), x + dx - 0.03, LAND + h + 0.025, z - 0.16 - 0.06);
    }
  },
  make(shape) {
    const [what, arg = '0'] = shape.split(':');
    if (what === 'man') return cookie(COLOURS[Number(arg)]!);
    return what === 'card' ? candyCard(shape) : tag(shape);
  },
  things(s) {
    const shift = ([x, y, z]: V3): V3 => [x, y, z - 0.16];
    const out: Thing[] = [{ id: 'deck', shape: 'card:back', at: [-0.24, TOP + 0.03, 0.64], press: s?.mine ? () => s.play({ do: 'draw' }) : undefined }];
    const v = s?.v;
    if (v?.card) out.push({ id: `c${v.drawn}`, shape: `card:${v.card.treat !== undefined ? `t${v.card.treat}` : v.card.colour}${v.card.two ? ':2' : ''}`, at: [0.02, TOP + 0.006, 0.64], from: [-0.24, TOP + 0.1, 0.64] });
    const last = v && v.drawn ? (v.turn + v.at.length - 1) % v.at.length : -1;
    (v?.at ?? [0, 0, 0, 0]).forEach((place, i) => {
      const path: V3[] = [];
      if (v && i === last && place > v.from) {
        // Along the path, and over the shortcut if there was one.
        const to = v.via ?? place;
        const step = Math.max(1, Math.ceil((to - v.from) / 24));
        for (let k = v.from + step; k < to; k += step) path.push(shift(beside(k, i)));
        if (v.via !== null) path.push(shift(beside(v.via, i)));
      }
      out.push({ id: `p${i}`, shape: `man:${i}`, at: shift(beside(place, i)), by: path, hop: 0.02, wait: i === last ? 0.4 : 0, ...(path.length ? { slow: Math.min(1.5, 0.4 + path.length * 0.07) } : {}), ...(s && s.turn.includes(i) ? { size: 1.35 } : { size: 1.15 }) });
    });
    return out;
  },
  bar: (s) => (s.mine ? [button('ct-go', 'Draw a card', () => s.play({ do: 'draw' }))] : []),
  score: (s, i) => (s.v.stuck[i] ? 'stuck' : `${s.v.at[i]} of ${CANDY_END}`),
  // Everyone looks at it from the side it is painted for.
  view(s) {
    const points = box3(-LAND_W / 2, LAND_W / 2, TOP, TOP + 0.05, -LAND_D / 2 - 0.16, 0.78);
    return s.angle === 'top' ? fromAbove(0, points) : fromSeat(0, 1.25, points, 1.9);
  },
  angles: ['seat', 'top'],
  place(seat) {
    const x = seat % 2 ? 0.62 : -0.62;
    const back = seat > 1;
    return { x, z: back ? -1.24 : 1.24, yaw: back ? Math.PI : 0 };
  },
  rules: ['Draw a card and go on to the next place of its colour; with two squares on it, to the second one. A card with a sweet takes you to that sweet, forwards or back.', 'Stop at the start of a pink trail and you take the shortcut. Stop in syrup and you are stuck until you draw that place’s colour. First to the castle wins.'],
  sound: (a, b) => (b.v.card?.treat !== undefined || b.v.via !== null ? rise(3) : flip()),
};

// ---- Trouble -------------------------------------------------------------------------------------

type TroubleView = TroubleState & { can: number[] };
const PLATE = TOP + 0.05;
/** Round the square of the board; its corners are rounded off. */
const round28 = (yaw: number, r: number): number => r / (Math.abs(Math.sin(yaw)) ** 4 + Math.abs(Math.cos(yaw)) ** 4) ** 0.25;
function pegAt(seat: number, steps: number, peg: number): V3 {
  const side = (seat * Math.PI) / 2;
  if (steps < 0) {
    const { x, z } = ring(side, 0.645, (peg - 1.5) * 0.085);
    return [x, PLATE, z];
  }
  if (steps >= TRACK) {
    const { x, z } = ring(side, 0.43 - (steps - TRACK) * 0.066);
    return [x, PLATE, z];
  }
  const yaw = (trackPlace(seat, steps) / TRACK) * Math.PI * 2;
  const { x, z } = ring(yaw, round28(yaw, 0.52));
  return [x, PLATE, z];
}
export const TROUBLE_SET: TableSet<TroubleView> = {
  kind: 'trouble',
  build(kit) {
    squareTable(kit, 1.62, 1.62, '#1d3566', [[0, 1.1], [1.1, 0], [0, -1.1], [-1.1, 0]]);
    kit.box(1.44, 0.04, 1.44, paint('#16244a', 0.35), 0, TOP + 0.02, 0);
    laid(kit, painted(1200, 1200, (g) => {
      const at = ([x, , z]: V3): [number, number] => [(x / 1.4 + 0.5) * 1200, (z / 1.4 + 0.5) * 1200];
      rounded(g, 0, 0, 1200, 1200, 0, '#2a55b8');
      for (let i = 0; i < 4; i++) {
        g.save();
        g.translate(600, 600);
        g.rotate(-(i * Math.PI) / 2);
        g.fillStyle = COLOURS[i]!;
        rounded(g, -165, 508, 330, 90, 30, COLOURS[i]!);
        rounded(g, -34, 168, 68, 236, 30, COLOURS[i]!);
        g.restore();
      }
      const spot1 = (p: V3, fill: string, r: number): void => {
        const [x, y] = at(p);
        g.fillStyle = '#ffffff';
        g.beginPath();
        g.arc(x, y, r + 5, 0, 7);
        g.fill();
        g.fillStyle = fill;
        g.beginPath();
        g.arc(x, y, r, 0, 7);
        g.fill();
      };
      for (let k = 0; k < TRACK; k++) spot1(pegAt(0, k, 0), k % 7 ? '#dfe8ff' : COLOURS[k / 7]!, 26);
      for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
        spot1(pegAt(i, -1, j), '#12204a', 22);
        spot1(pegAt(i, TRACK + j, 0), '#12204a', 20);
      }
    }), 1.4, 1.4, PLATE - 0.008);
    kit.cylinder(0.17, 0.185, 0.03, GOLD, 0, PLATE, 0, 40);
    kit.cylinder(0.15, 0.15, 0.034, paint('#a9a292', 0.95, 0), 0, PLATE, 0, 40);
  },
  make(shape) {
    const [what, arg = '0'] = shape.split(':');
    if (what === 'peg') return group3(({ cylinder, ball }) => {
      const look = paint(COLOURS[Number(arg)]!, 0.25, 0.05);
      cylinder(0.014, 0.027, 0.075, look, 0, 0.037, 0, 20);
      ball(0.021, look, 0, 0.085, 0);
    });
    if (what === 'die') return die(0.085);
    if (what === 'dome') {
      const glass = new THREE.Mesh(new THREE.SphereGeometry(0.15, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#dff4ff', transparent: true, opacity: 0.16, roughness: 0.35, metalness: 0, depthWrite: false }));
      return new THREE.Group().add(glass);
    }
    return what === 'pop' ? halo(0.036, '#e0a11b') : what === 'pick' ? halo(0.036, '#ffffff') : what === 'to' ? halo(0.03, '#3dff8a') : tag(shape);
  },
  things(s) {
    const v = s?.v;
    const pop = s?.mine && v!.die === null;
    const out: Thing[] = [
      { id: 'dome', shape: 'dome', at: [0, PLATE + 0.012, 0], press: pop ? () => s.play({ do: 'pop' }) : undefined },
      { id: `die${v?.pops ?? 0}`, shape: 'die', at: [Math.sin((v?.pops ?? 0) * 5) * 0.04, PLATE + 0.06, Math.cos((v?.pops ?? 0) * 3) * 0.04], turn: dieTurn(v?.face ?? 6, (v?.pops ?? 0) * 1.1), from: [0, PLATE + 0.07, 0], hop: 0.09, slow: 0.35 },
    ];
    if (pop) out.push({ id: 'popping', shape: 'pop', at: [0, PLATE + 0.02, 0], size: 5 });
    (v?.pegs ?? [0, 1, 2, 3].map(() => [-1, -1, -1, -1])).forEach((pegs, seat) => pegs.forEach((steps, k) => {
      const may = s?.mine && seat === s.seat && v!.can.includes(k);
      const moved = v?.last && v.last.seat === seat && v.last.peg === k && v.last.from >= 0;
      const by: V3[] = [];
      if (moved) for (let i = v!.last!.from + 1; i < steps; i++) by.push(pegAt(seat, i, k));
      out.push({ id: `p${seat} ${k}`, shape: `peg:${seat}`, at: pegAt(seat, steps, k), by, hop: 0.05, press: may ? () => s.play({ peg: k }) : undefined });
      if (may) {
        out.push({ id: `c${k}`, shape: 'pick', at: pegAt(seat, steps, k) });
        const to = steps < 0 ? 0 : steps + v!.die!;
        if (s.ui.over === undefined || v!.can.length < 3) out.push({ id: `to${k}`, shape: 'to', at: pegAt(seat, to, k) });
      }
    }));
    return out;
  },
  bar: (s) => (s.mine && s.v.die === null ? [button('ct-go', 'Pop the bubble', () => s.play({ do: 'pop' }))] : []),
  score: (s, i) => `${s.v.pegs[i]!.filter((p) => p >= TRACK).length} of 4 home`,
  words: (s) => (s.mine ? (s.v.die === null ? 'Your turn' : `You popped ${s.v.die}: pick a peg`) : `${s.name(s.v.turn)} to play`),
  view(s) {
    const yaw = ((s.seat ?? 0) * Math.PI) / 2;
    const points = box3(-0.7, 0.7, TOP, TOP + 0.1, -0.7, 0.7);
    return s.angle === 'top' ? fromAbove(yaw, points) : fromSeat(yaw, 1.25, points, 1.9);
  },
  angles: ['top', 'seat'],
  place(seat) {
    const yaw = (seat * Math.PI) / 2;
    return { ...ring(yaw, 1.14), yaw };
  },
  rules: ['Pop the bubble to roll the die. A six brings a peg out of home and gives you another turn.', 'Land on someone’s peg to send it home. Go once round the board and into your own four places; all four pegs there wins.'],
  sound(a, b) {
    if (b.v.pops !== a.v.pops) return strike(0.7);
    if (b.v.said.startsWith('Trouble')) return womp();
    plop();
  },
};
