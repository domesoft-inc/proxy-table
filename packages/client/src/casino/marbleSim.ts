// The marble course and its physics: marbles fall past ramps, pegs and spinning bars, and knock into
// each other. No screen in here, so a race can be run by a test.

export const STEP = 1 / 120;
/** The most marbles that are really raced; beyond it each one on the course stands for a pack. */
export const MOST_SHOWN = 3000;

export interface Peg { x: number; y: number; r: number }
export interface Ramp { x1: number; y1: number; x2: number; y2: number }
export interface Spinner { x: number; y: number; half: number; speed: number; phase: number }

export interface Race {
  width: number;
  finish: number;
  seconds: number;
  r: number;
  count: number;
  x: Float64Array;
  y: Float64Array;
  vx: Float64Array;
  vy: Float64Array;
  pegs: Peg[];
  ramps: Ramp[];
  spinners: Spinner[];
  time: number;
  /** The furthest any marble has got, and which. */
  lead: number;
  leader: number;
  winner: number | null;
  random: () => number;
  /** Obstacles by height, so a marble only tries those near it. */
  bands: { pegs: Peg[]; ramps: Ramp[]; spinners: Spinner[] }[];
}

const BAND = 200;
const GRAVITY = 700;
/** Height a race covers in a second, when nothing holds it back or pushes it on. */
const PACE = 150;

function build(race: Race): void {
  const { width, finish, random } = race;
  const units = Math.max(1, Math.round(width / 600));
  const unit = width / units;
  let last = -1;
  for (let y = 120; y < finish - 120; ) {
    let kind = Math.floor(random() * 3);
    if (kind === last) kind = (kind + 1) % 3;
    last = kind;
    if (kind === 0) {
      for (let row = 0; row < 4; row++) {
        for (let x = 30 + (row % 2) * 35; x < width - 20; x += 70) {
          race.pegs.push({ x: x + (random() - 0.5) * 24, y: y + row * 55 + (random() - 0.5) * 18, r: 5 });
        }
      }
      y += 260;
    } else if (kind === 1) {
      for (let tier = 0; tier < 2; tier++) {
        const turn = random() < 0.5 ? -1 : 1;
        for (let u = 0; u < units; u++) {
          const long = unit * (0.45 + random() * 0.2);
          const at = u * unit + (tier === (turn > 0 ? 0 : 1) ? 0 : unit - long);
          const down = long * (0.22 + random() * 0.16);
          const top = y + tier * 170;
          const falls = at === u * unit ? 1 : -1;
          race.ramps.push({ x1: at, y1: falls > 0 ? top : top + down, x2: at + long, y2: falls > 0 ? top + down : top });
        }
      }
      y += 440;
    } else {
      for (let x = 100 + random() * 60; x < width - 80; x += 190) {
        race.spinners.push({ x, y: y + 40 + random() * 70, half: 42 + random() * 20, speed: (random() < 0.5 ? -1 : 1) * (1.2 + random() * 1.6), phase: random() * Math.PI });
      }
      y += 230;
    }
  }
  for (let i = 0; i <= Math.ceil(finish / BAND) + 1; i++) race.bands.push({ pegs: [], ramps: [], spinners: [] });
  const file = (top: number, bottom: number, put: (band: Race['bands'][number]) => void): void => {
    for (let i = Math.max(0, Math.floor((top - 20) / BAND)); i <= Math.floor((bottom + 20) / BAND); i++) {
      const band = race.bands[i];
      if (band) put(band);
    }
  };
  for (const p of race.pegs) file(p.y - p.r, p.y + p.r, (b) => b.pegs.push(p));
  for (const s of race.ramps) file(Math.min(s.y1, s.y2), Math.max(s.y1, s.y2), (b) => b.ramps.push(s));
  for (const s of race.spinners) file(s.y - s.half, s.y + s.half, (b) => b.spinners.push(s));
}

export function makeRace(marbles: number, seconds: number, random: () => number): Race {
  const count = Math.min(MOST_SHOWN, marbles);
  const r = count <= 60 ? 9 : count <= 200 ? 8 : count <= 600 ? 6.5 : count <= 1500 ? 5.5 : 4.5;
  const width = count <= 60 ? 600 : count <= 200 ? 760 : count <= 600 ? 900 : count <= 1500 ? 1200 : 1600;
  const race: Race = {
    width, r, count, seconds, random,
    finish: PACE * seconds,
    x: new Float64Array(count), y: new Float64Array(count), vx: new Float64Array(count), vy: new Float64Array(count),
    pegs: [], ramps: [], spinners: [], bands: [],
    time: 0, lead: 0, leader: 0, winner: null,
  };
  build(race);
  // Who starts where is shuffled, so no number is favoured.
  const places = Array.from({ length: count }, (_, i) => i);
  for (let i = count - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [places[i], places[j]] = [places[j]!, places[i]!];
  }
  const across = Math.min(count, Math.floor(width / (r * 2 + 2)));
  for (let i = 0; i < count; i++) {
    const place = places[i]!;
    race.x[i] = ((place % across) + 0.5) * (width / across) + (random() - 0.5) * 2;
    race.y[i] = -r - Math.floor(place / across) * (r * 2 + 1);
    race.vx[i] = (random() - 0.5) * 30;
  }
  return race;
}

/** Puts marble `i` outside whatever is at (px, py) within `reach`, and bounces it off a surface moving at (sx, sy). */
function bounce(race: Race, i: number, px: number, py: number, reach: number, sx: number, sy: number): void {
  const dx = race.x[i]! - px;
  const dy = race.y[i]! - py;
  const far = dx * dx + dy * dy;
  if (far >= reach * reach) return;
  const d = Math.sqrt(far) || 0.01;
  const nx = dx / d;
  const ny = dy / d || -1;
  race.x[i] = px + nx * reach;
  race.y[i] = py + ny * reach;
  const into = (race.vx[i]! - sx) * nx + (race.vy[i]! - sy) * ny;
  if (into < 0) {
    race.vx[i] = race.vx[i]! - 1.55 * into * nx;
    race.vy[i] = race.vy[i]! - 1.55 * into * ny;
  }
}

function nearest(x: number, y: number, x1: number, y1: number, x2: number, y2: number): [number, number] {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const t = Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / (dx * dx + dy * dy)));
  return [x1 + dx * t, y1 + dy * t];
}

/** Marbles pushing each other apart, found through a grid of marble-sized squares. */
function jostle(race: Race): void {
  const { count, r, x, y, vx, vy } = race;
  const size = r * 2;
  const squares = new Map<number, number[]>();
  for (let i = 0; i < count; i++) {
    const cx = Math.floor(x[i]! / size);
    const cy = Math.floor(y[i]! / size);
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        for (const j of squares.get((cy + dy) * 4096 + cx + dx) ?? []) {
          const ox = x[i]! - x[j]!;
          const oy = y[i]! - y[j]!;
          const far = ox * ox + oy * oy;
          if (far >= size * size) continue;
          const d = Math.sqrt(far) || 0.01;
          const nx = ox / d || 1;
          const ny = oy / d;
          const apart = (size - d) / 2;
          x[i] = x[i]! + nx * apart;
          y[i] = y[i]! + ny * apart;
          x[j] = x[j]! - nx * apart;
          y[j] = y[j]! - ny * apart;
          const closing = (vx[i]! - vx[j]!) * nx + (vy[i]! - vy[j]!) * ny;
          if (closing >= 0) continue;
          const push = closing * 0.8;
          vx[i] = vx[i]! - push * nx;
          vy[i] = vy[i]! - push * ny;
          vx[j] = vx[j]! + push * nx;
          vy[j] = vy[j]! + push * ny;
        }
      }
    }
    const key = cy * 4096 + cx;
    const square = squares.get(key);
    if (square) square.push(i);
    else squares.set(key, [i]);
  }
}

/** One 120th of a second. */
export function step(race: Race): void {
  const { count, r, x, y, vx, vy, width, random } = race;
  race.time += STEP;
  // Ahead of time the air thickens, behind it thins, for every marble alike: a race takes about as
  // long as it says.
  const ahead = (race.lead - (race.finish * race.time) / race.seconds) / 250;
  const drag = 1 - 2.4 * Math.max(0.15, Math.min(3, 1 + ahead)) * STEP;
  const fastest = r * 100;
  for (let i = 0; i < count; i++) {
    vy[i] = vy[i]! + GRAVITY * STEP;
    vx[i] = vx[i]! * drag;
    vy[i] = vy[i]! * drag;
    const speed = Math.hypot(vx[i]!, vy[i]!);
    if (speed > fastest) {
      vx[i] = (vx[i]! / speed) * fastest;
      vy[i] = (vy[i]! / speed) * fastest;
    } else if (speed < 6) {
      // Balanced on something: a nudge.
      vx[i] = vx[i]! + (random() - 0.5) * 90;
      vy[i] = vy[i]! - random() * 40;
    }
    x[i] = x[i]! + vx[i]! * STEP;
    y[i] = y[i]! + vy[i]! * STEP;
  }
  jostle(race);
  for (let i = 0; i < count; i++) {
    const band = race.bands[Math.floor(y[i]! / BAND)];
    if (band) {
      for (const p of band.pegs) bounce(race, i, p.x, p.y, p.r + r, 0, 0);
      for (const s of band.ramps) {
        const [px, py] = nearest(x[i]!, y[i]!, s.x1, s.y1, s.x2, s.y2);
        bounce(race, i, px, py, r + 3, 0, 0);
      }
      for (const s of band.spinners) {
        const turn = s.phase + s.speed * race.time;
        const ax = Math.cos(turn) * s.half;
        const ay = Math.sin(turn) * s.half;
        const [px, py] = nearest(x[i]!, y[i]!, s.x - ax, s.y - ay, s.x + ax, s.y + ay);
        bounce(race, i, px, py, r + 4, -(py - s.y) * s.speed, (px - s.x) * s.speed);
      }
    }
    if (x[i]! < r) {
      x[i] = r;
      vx[i] = Math.abs(vx[i]!) * 0.5;
    } else if (x[i]! > width - r) {
      x[i] = width - r;
      vx[i] = -Math.abs(vx[i]!) * 0.5;
    }
  }
  let best = -Infinity;
  for (let i = 0; i < count; i++) {
    if (y[i]! > best) {
      best = y[i]!;
      race.leader = i;
    }
  }
  race.lead = Math.max(race.lead, best);
  if (race.winner === null && best >= race.finish) race.winner = race.leader;
}
