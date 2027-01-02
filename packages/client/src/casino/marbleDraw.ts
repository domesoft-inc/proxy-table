// Painting a marble race: glass marbles that roll, chrome and neon contraptions that throw shadows on
// the board behind them, sparks and fireworks, a camera that eases after the leader, and the broadcast
// graphics of marbleHud.ts over the top. Drawn at the screen's own resolution, whatever the canvas's
// size there. Reads the race, never changes it (but takes the hits it has shown).
import { EXTRA, FORK, type Section } from './marbleCourse.js';
import { arcAt, beating, discR, aim, barAt, discAt, gone, type Race } from './marbleSim.js';
import { blank, cap, glow, iron, marble, shell, skin, stud, type Sprite } from './marbleArt.js';
import { drawBanner, drawHud } from './marbleHud.js';

/** The canvas's size before the screen has said how big it is. */
export const WIDE = 1280;
export const HIGH = 720;
/** As many pixels as are ever painted across. */
const MOST_PIXELS = 3840;
/** As many rows as are painted for the hall's screen. */
const MOST_HALL = 1440;
/** A picture that takes longer than this, again and again, is painted with fewer pixels. */
const SLOW_MS = 14;

/** Someone's marble in a race: what it is called on the course, and its colour. */
export interface Backer { marble: number; label: string; colour: string }

const HUES = 16;
/** Dots across a marble of a crowd. */
const CELL = 64;
/** More marbles than this are a crowd: drawn plainer, or there are too many to draw in time. */
const CROWD = 200;
const hueOf = (i: number): number => Math.round((i * 137.5) % 360);
const colourOf = (i: number): string => `hsl(${hueOf(i % HUES)},88%,52%)`;
const accentOf = (i: number): string => `hsl(${(hueOf(i % HUES) + 45) % 360},100%,72%)`;
/** What the contraptions of the other files are called, or lit. */
const from = <T>(pick: (c: (typeof EXTRA)[string]) => T): Record<string, T> =>
  Object.fromEntries(Object.entries(EXTRA).map(([kind, c]) => [kind, pick(c)]));
const TITLES: Record<Section, string> = { ...from((c) => c.title), [FORK]: 'THE FORK: LEFT OR RIGHT?', pegs: 'PEG FOREST', ramps: 'THE SLIDES', windmills: 'WINDMILLS', bumpers: 'BUMPER ALLEY', hammers: 'HAMMER TIME', belts: 'CONVEYORS', springs: 'SPRINGBOARDS', fans: 'WIND TUNNEL', vortex: 'WHIRLPOOL', sliders: 'SHIFTING FLOORS',
  gears: 'GEAR WORKS', funnel: 'THE FUNNEL', flippers: 'FLIPPERS', seesaws: 'SEESAWS', bumpercars: 'BUMPER CARS', orbits: 'ORBITERS', roulette: 'ROULETTE', pistons: 'PISTONS', boosters: 'BOOST PADS', repulsors: 'REPULSORS',
  goo: 'SLIME PIT', moon: 'MOON GRAVITY', cannons: 'CANNONS', trampolines: 'TRAMPOLINES', giantwheel: 'THE BIG WHEEL', trapdoors: 'TRAPDOORS', diamonds: 'DIAMOND FIELD', sawblades: 'BUZZSAWS', pachinko: 'PACHINKO' };
/** Each section's light, as a hue. */
const LIGHT: Record<Section, number> = { ...from((c) => c.hue), [FORK]: 52, pegs: 42, ramps: 205, windmills: 14, bumpers: 320, hammers: 0, belts: 130, springs: 80, fans: 185, vortex: 235, sliders: 25,
  gears: 35, funnel: 210, flippers: 340, seesaws: 160, bumpercars: 55, orbits: 290, roulette: 355, pistons: 15, boosters: 95, repulsors: 5,
  goo: 110, moon: 250, cannons: 20, trampolines: 195, giantwheel: 300, trapdoors: 30, diamonds: 175, sawblades: 0, pachinko: 45 };

const TURN = Math.PI * 2;
const FONT = '"Segoe UI", system-ui, sans-serif';

/** A spark flies, a bit of confetti flutters, a ring spreads. Positions are on the course. */
interface Bit { x: number; y: number; vx: number; vy: number; life: number; hue: number; size: number; kind: 'spark' | 'confetti' | 'ring' }

export interface Painter {
  /** `banner`: words over the middle (the countdown, the winner). `idle`: the course on show before a race, with no graphics over it. */
  paint(race: Race, backers: readonly Backer[], banner?: string, idle?: boolean): void;
  /** Fireworks and confetti where the winner crossed. */
  celebrate(race: Race): void;
  /** Whether that height on the course was on screen at the last paint. */
  shows(y: number): boolean;
}

export function createPainter(canvas: HTMLCanvasElement): Painter {
  const context = canvas.getContext?.('2d') ?? null;
  let g = context!;
  /** The share of the screen's pixels painted: less on a machine that cannot keep up. */
  let detail = 1;
  let pace = 8;
  /** The soft parts of the sky, the board's honeycomb and the dark corners, painted small or once. */
  const haze = context ? blank(320, 180) : null;
  const honey = context ? honeycomb() : null;
  const dusk = context ? corners() : null;
  let bits: Bit[] = [];
  let camera: number | null = null;
  let zoom = 1;
  let shake = 0;
  let shown: Race | null = null;
  let banner = '';
  let bannerSince = 0;
  let party = false;
  let was = 0;
  /** What is on screen now, on the course. */
  let view = { top: 0, height: HIGH };
  const trails = new Map<number, [number, number][]>();
  /** For a crowd: each colour of marble once, small, and at the end a shadow, all on one sheet. */
  let sheet: Sprite = null;
  function crowdSheet(): Sprite {
    const made = blank(CELL * (HUES + 1), CELL);
    if (!made) return null;
    const [c, pen] = made;
    for (let k = 0; k < HUES; k++) {
      const one = marble(colourOf(k), accentOf(k), k);
      if (one) pen.drawImage(one, k * CELL + 1, 1, CELL - 2, CELL - 2);
    }
    pen.fillStyle = 'rgba(0,0,0,0.36)';
    pen.beginPath();
    pen.arc((HUES + 0.5) * CELL, CELL / 2, CELL / 2 - 1, 0, TURN);
    pen.fill();
    return c;
  }
  const fromSheet = (cell: number, x: number, y: number, r: number): void => g.drawImage(sheet!, cell * CELL, 0, CELL, CELL, x - r, y - r, r * 2, r * 2);

  /** Adds a soft light over whatever is there. */
  function light(x: number, y: number, r: number, hue: number, strength = 1): void {
    const sprite = glow(hue);
    if (!sprite) return;
    g.globalCompositeOperation = 'lighter';
    g.globalAlpha = Math.min(1, strength);
    g.drawImage(sprite, x - r, y - r, r * 2, r * 2);
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'source-over';
  }

  function stamp(sprite: Sprite, x: number, y: number, r: number, turn = 0): void {
    if (!sprite) return;
    if (!turn) return void g.drawImage(sprite, x - r, y - r, r * 2, r * 2);
    g.save();
    g.translate(x, y);
    g.rotate(turn);
    g.drawImage(sprite, -r, -r, r * 2, r * 2);
    g.restore();
  }

  function line(x1: number, y1: number, x2: number, y2: number, width: number, style: string | CanvasGradient): void {
    g.strokeStyle = style;
    g.lineWidth = width;
    g.beginPath();
    g.moveTo(x1, y1);
    g.lineTo(x2, y2);
    g.stroke();
  }

  function circle(x: number, y: number, r: number, style: string | CanvasGradient): void {
    g.fillStyle = style;
    g.beginPath();
    g.arc(x, y, r, 0, TURN);
    g.fill();
  }

  function ring(x: number, y: number, r: number, style: string, width: number, start = 0, end = TURN): void {
    g.strokeStyle = style;
    g.lineWidth = width;
    g.beginPath();
    g.arc(x, y, r, start, end);
    g.stroke();
  }

  /** A solid rail: its shadow on the board, a glow, a rounded metal body and a lit edge. */
  function rail(x1: number, y1: number, x2: number, y2: number, thick: number, hue: number, lit = 0): void {
    g.lineCap = 'round';
    line(x1 + 6, y1 + 11, x2 + 6, y2 + 11, thick + 2, 'rgba(0,0,0,0.42)');
    g.globalCompositeOperation = 'lighter';
    line(x1, y1, x2, y2, thick * 2.6, `hsla(${hue},100%,58%,${0.11 + lit * 0.3})`);
    line(x1, y1, x2, y2, thick * 1.7, `hsla(${hue},100%,60%,${0.14 + lit * 0.3})`);
    g.globalCompositeOperation = 'source-over';
    line(x1, y1, x2, y2, thick + 3, `hsl(${hue},60%,12%)`);
    line(x1, y1, x2, y2, thick, `hsl(${hue},${62 + lit * 30}%,${34 + lit * 32}%)`);
    line(x1, y1 - thick * 0.14, x2, y2 - thick * 0.14, thick * 0.56, `hsl(${hue},${78 + lit * 20}%,${54 + lit * 30}%)`);
    line(x1, y1 - thick * 0.29, x2, y2 - thick * 0.29, thick * 0.17, `hsla(${hue},100%,93%,0.92)`);
  }

  /** A rail bent round (x, y): a curved ramp, or what is left of a drum. */
  function bend(x: number, y: number, r: number, from: number, to: number, thick: number, hue: number, lit = 0): void {
    g.lineCap = 'round';
    ring(x + 6, y + 11, r, 'rgba(0,0,0,0.42)', thick + 2, from, to);
    g.globalCompositeOperation = 'lighter';
    ring(x, y, r, `hsla(${hue},100%,58%,${0.12 + lit * 0.3})`, thick * 2.4, from, to);
    g.globalCompositeOperation = 'source-over';
    ring(x, y, r, `hsl(${hue},60%,12%)`, thick + 3, from, to);
    ring(x, y, r, `hsl(${hue},${62 + lit * 30}%,${34 + lit * 32}%)`, thick, from, to);
    ring(x, y - thick * 0.14, r, `hsl(${hue},${78 + lit * 20}%,${54 + lit * 30}%)`, thick * 0.56, from, to);
    ring(x, y - thick * 0.29, r, `hsla(${hue},100%,93%,0.92)`, thick * 0.17, from, to);
  }

  function arcs(race: Race, near: (y: number, by?: number) => boolean, hueAt: (y: number) => number): void {
    const t = race.time;
    for (const arc of race.arcs) {
      if (!near(arc.y, arc.r + (arc.bob?.reach ?? 0) + 30)) continue;
      const at = arcAt(arc, t);
      const hue = arc.kind === 'spring' ? 84 : hueAt(arc.y);
      const [from, to] = [at.angle - arc.half, at.angle + arc.half];
      if (gone(arc, t)) {
        g.setLineDash([8, 10]);
        ring(at.x, at.y, arc.r, 'rgba(255,200,110,0.35)', 4, from, to);
        g.setLineDash([]);
        continue;
      }
      bend(at.x, at.y, arc.r, from, to, arc.kind === 'drum' ? 14 : 12, hue, Math.max(0, 1 - (t - arc.struck) / 0.25));
      // Studs at the cuts, so that the way in is seen coming.
      for (const end of [from, to]) knob(at.x + Math.cos(end) * arc.r, at.y + Math.sin(end) * arc.r, arc.kind === 'drum' ? 9 : 6.5, arc.kind === 'drum' ? 45 : hue);
    }
  }

  /** A round knob of metal, with its shadow. */
  function knob(x: number, y: number, r: number, hue: number): void {
    circle(x + 5, y + 9, r, 'rgba(0,0,0,0.4)');
    stamp(stud(hue), x, y, r * 1.04);
  }

  function burst(x: number, y: number, hue: number, many: number, speed: number, kind: Bit['kind'] = 'spark'): void {
    for (let i = 0; i < many; i++) {
      const a = Math.random() * TURN;
      const v = speed * (0.3 + Math.random());
      const life = kind === 'confetti' ? 2 + Math.random() * 1.6 : 0.45 + Math.random() * 0.6;
      bits.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - speed * 0.3, life, hue: hue + Math.random() * 40 - 20, size: 2 + Math.random() * 3, kind });
    }
    if (bits.length > 900) bits = bits.slice(-900);
  }

  const shockwave = (x: number, y: number, hue: number, size: number): void => void bits.push({ x, y, vx: 0, vy: 0, life: 0.35, hue, size, kind: 'ring' });

  /** One piece of the honeycomb pressed into the board, to be repeated. */
  function honeycomb(): CanvasPattern | null {
    const made = blank(92, 160);
    if (!made) return null;
    const [tile, pen] = made;
    pen.strokeStyle = 'rgba(190,200,255,0.085)';
    pen.lineWidth = 2;
    for (const [cx, cy] of [[0, 0], [92, 0], [46, 80], [0, 160], [92, 160]] as const) {
      pen.beginPath();
      for (let k = 0; k <= 6; k++) pen.lineTo(cx + Math.cos((k * Math.PI) / 3 + Math.PI / 6) * 52, cy + Math.sin((k * Math.PI) / 3 + Math.PI / 6) * 52);
      pen.stroke();
    }
    return context!.createPattern?.(tile, 'repeat') ?? null;
  }

  function corners(): Sprite {
    const made = blank(160, 90);
    if (!made) return null;
    const [c, pen] = made;
    const edge = pen.createRadialGradient(80, 45, 45, 80, 45, 100);
    edge.addColorStop(0, 'rgba(0,0,0,0)');
    edge.addColorStop(1, 'rgba(0,0,0,0.55)');
    pen.fillStyle = edge;
    pen.fillRect(0, 0, 160, 90);
    return c;
  }

  // ---- the scenery behind -------------------------------------------------------------------------

  const wrap = (value: number, span: number): number => ((value % span) + span) % span;

  /** Clouds of colour and sweeping lights: all soft, so painted small and stretched. */
  function clouds(w: number, h: number, hue: number, at: number, time: number): void {
    if (!haze) return;
    const [small, pen] = haze;
    const screen = g;
    g = pen;
    g.setTransform(small.width / w, 0, 0, small.height / h, 0, 0);
    const sky = g.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, `hsl(${hue},62%,11%)`);
    sky.addColorStop(0.55, `hsl(${hue + 28},58%,7%)`);
    sky.addColorStop(1, `hsl(${hue + 60},65%,10%)`);
    g.fillStyle = sky;
    g.fillRect(0, 0, w, h);
    // Great soft clouds of colour, drifting.
    for (let i = 0; i < 5; i++) {
      const span = h * 2;
      light(wrap(i * 0.618 * w + Math.sin(time * 0.11 + i) * w * 0.05, w), wrap(i * 0.431 * span - at * 0.12, span) - h * 0.5, h * (0.42 + (i % 3) * 0.12), hue + i * 34 - 60, 0.3);
    }
    // Sweeping spotlights.
    g.globalCompositeOperation = 'lighter';
    for (const [side, late] of [[0, 0], [1, 2.4]] as const) {
      const lean = Math.sin(time * 0.45 + late) * 0.22 + 0.32;
      const x = side * w;
      const reach = (side ? -1 : 1) * lean;
      const beam = g.createLinearGradient(x, 0, x + reach * h, h);
      beam.addColorStop(0, `hsla(${hue + side * 80},100%,70%,0.13)`);
      beam.addColorStop(1, `hsla(${hue + side * 80},100%,70%,0)`);
      g.fillStyle = beam;
      g.beginPath();
      g.moveTo(x, -20);
      g.lineTo(x + reach * h - h * 0.2, h);
      g.lineTo(x + reach * h + h * 0.2, h);
      g.fill();
    }
    g.globalCompositeOperation = 'source-over';
    g = screen;
    g.drawImage(small, 0, 0, w, h);
  }

  function backdrop(w: number, h: number, hue: number, at: number, time: number): void {
    g.setTransform(1, 0, 0, 1, 0, 0);
    clouds(w, h, hue, at, time);
    // Stars, three deep.
    for (const [depth, many, size] of [[0.08, 90, 1], [0.18, 50, 1.7], [0.34, 24, 2.6]] as const) {
      g.fillStyle = `hsla(${hue},90%,88%,${0.25 + depth})`;
      for (let i = 0; i < many; i++) {
        const x = wrap(i * 263.7 + many * 41, w);
        const y = wrap(i * 419.3 + many * 17 - at * depth * 2, h);
        const twinkle = 0.7 + 0.5 * Math.sin(time * 2 + i * 1.7);
        g.fillRect(x, y, size * twinkle * (h / 800), size * twinkle * (h / 800));
      }
    }
    // Two rows of towers far off, their windows lit.
    for (const [depth, shade, wide, step] of [[0.2, 5, 0.05, 0.085], [0.38, 3, 0.07, 0.13]] as const) {
      const span = h * 1.6;
      for (let i = 0; i * step < 1; i++) {
        const bw = w * wide;
        const x = i * step * w + ((i * 53) % 29);
        const tall = h * (0.18 + ((i * 37) % 23) / 70);
        const y = wrap(i * 0.73 * span - at * depth, span) - h * 0.3;
        g.fillStyle = `hsla(${hue + 20},50%,${shade}%,0.75)`;
        g.fillRect(x, y, bw, tall);
        g.fillStyle = `hsla(${hue + (i % 2) * 120},100%,74%,${depth})`;
        for (let k = 0; k * 17 < tall - 14; k++) g.fillRect(x + 7 + ((k * 13 + i * 7) % Math.max(1, bw - 20)), y + 9 + k * 17, 6, 4);
      }
    }
  }

  /** The board the course is built on, and the walls with their running lights. In course units. */
  function board(race: Race, hue: number): void {
    const { top, height } = view;
    const glass = g.createLinearGradient(0, 0, race.width, 0);
    glass.addColorStop(0, `hsla(${hue},55%,7%,0.94)`);
    glass.addColorStop(0.5, `hsla(${hue},45%,15%,0.82)`);
    glass.addColorStop(1, `hsla(${hue},55%,7%,0.94)`);
    g.fillStyle = glass;
    g.fillRect(0, top - 20, race.width, height + 40);
    if (honey) {
      g.fillStyle = honey;
      g.fillRect(0, top - 20, race.width, height + 40);
    }
    // A pool of light that travels with the race.
    light(race.width / 2, top + height * 0.55, height * 0.65, hue, 0.2);
    for (const side of [0, 1]) {
      const x = side ? race.width : -18;
      const metal = g.createLinearGradient(x, 0, x + 18, 0);
      metal.addColorStop(0, side ? '#c9d2e6' : '#10141f');
      metal.addColorStop(0.5, '#5d677f');
      metal.addColorStop(1, side ? '#10141f' : '#c9d2e6');
      g.fillStyle = metal;
      g.fillRect(x, top - 20, 18, height + 40);
      for (let k = Math.floor(top / 34); k * 34 < top + height; k++) {
        const on = wrap(k - race.time * 9, 6) < 2;
        circle(x + 9, k * 34, 4, on ? `hsl(${hue + side * 60},100%,82%)` : '#1a2032');
        if (on) light(x + 9, k * 34, 20, hue + side * 60, 0.8);
      }
    }
  }

  /** A section's name, as a neon sign over it. */
  function signs(race: Race, near: (y: number, by?: number) => boolean): void {
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    for (const s of race.sections) {
      if (!near(s.y, 60)) continue;
      const hue = LIGHT[s.kind]!;
      const x = race.width / 2;
      g.font = `900 italic 28px ${FONT}`;
      const half = Math.min(race.width - 60, g.measureText(TITLES[s.kind]!).width) / 2 + 28;
      light(x, s.y, half, hue, 0.35);
      for (const way of [-1, 1]) {
        const fadeOut = g.createLinearGradient(x + way * half, 0, way < 0 ? 0 : race.width, 0);
        fadeOut.addColorStop(0, `hsla(${hue},100%,72%,0.9)`);
        fadeOut.addColorStop(1, `hsla(${hue},100%,60%,0)`);
        line(x + way * half, s.y, way < 0 ? 8 : race.width - 8, s.y, 3, fadeOut);
      }
      g.lineJoin = 'round';
      g.strokeStyle = `hsla(${hue},100%,55%,0.35)`;
      g.lineWidth = 9;
      g.strokeText(TITLES[s.kind]!, x, s.y, race.width - 60);
      g.strokeStyle = `hsl(${hue},90%,45%)`;
      g.lineWidth = 3.5;
      g.strokeText(TITLES[s.kind]!, x, s.y, race.width - 60);
      g.fillStyle = `hsl(${hue},100%,93%)`;
      g.fillText(TITLES[s.kind]!, x, s.y, race.width - 60);
    }
  }

  // ---- what marbles go through --------------------------------------------------------------------

  /** A soft-edged field of light over a box. */
  function field(x: number, y: number, w: number, h: number, hue: number, strength: number): void {
    const wash = g.createLinearGradient(0, y, 0, y + h);
    wash.addColorStop(0, `hsla(${hue},100%,65%,0)`);
    wash.addColorStop(0.5, `hsla(${hue},100%,65%,${strength})`);
    wash.addColorStop(1, `hsla(${hue},100%,65%,0)`);
    g.fillStyle = wash;
    g.beginPath();
    g.roundRect(x, y, w, h, 18);
    g.fill();
  }

  function zones(race: Race, near: (y: number, by?: number) => boolean): void {
    const t = race.time;
    g.lineCap = 'round';
    for (const z of race.zones) {
      // A pulsing one shows faintly while it rests.
      const rest = 'beat' in z && !beating(z, t) ? 0.2 : 1;
      g.globalAlpha = rest;
      if (z.kind === 'magnet') {
        if (!near(z.y, z.r)) continue;
        light(z.x, z.y, z.r, 355, 0.45 * rest);
        g.globalAlpha = rest;
        for (let k = 0; k < 4; k++) {
          const run = 1 - ((t * 0.8 + k / 4) % 1);
          ring(z.x, z.y, z.r * run + 6, `rgba(255,130,150,${0.8 * (1 - run)})`, 2 + 3 * (1 - run));
        }
        // Lines of force curling in.
        for (let k = 0; k < 8; k++) {
          const a = (k / 8) * TURN + t * 0.6;
          g.strokeStyle = 'rgba(255,170,190,0.3)';
          g.lineWidth = 2;
          g.beginPath();
          g.moveTo(z.x + Math.cos(a) * z.r, z.y + Math.sin(a) * z.r);
          g.quadraticCurveTo(z.x + Math.cos(a + 0.7) * z.r * 0.55, z.y + Math.sin(a + 0.7) * z.r * 0.55, z.x, z.y);
          g.stroke();
        }
      } else if (z.kind === 'boost') {
        if (!near(z.y, z.h + 20)) continue;
        const lit = Math.max(0, 1 - (t - z.struck) / 0.25);
        g.fillStyle = `rgba(20,60,20,0.75)`;
        g.beginPath();
        g.roundRect(z.x, z.y, z.w, z.h, 10);
        g.fill();
        g.strokeStyle = `rgba(200,255,140,${0.6 + lit * 0.4})`;
        g.lineWidth = 3;
        g.stroke();
        light(z.x + z.w / 2, z.y + z.h / 2, z.w * 0.8, 95, 0.4 + lit * 0.6);
        // Chevrons running the way it throws.
        const way = Math.atan2(z.fy, z.fx);
        for (let k = 0; k < 3; k++) {
          const run = ((t * 2 + k / 3) % 1) - 0.5;
          const x = z.x + z.w / 2 + Math.cos(way) * run * z.w * 0.6;
          const y = z.y + z.h / 2 + Math.sin(way) * run * z.h * 0.6;
          g.globalAlpha = 1 - Math.abs(run) * 1.6;
          for (const side of [2.4, -2.4]) line(x, y, x + Math.cos(way + side) * 15, y + Math.sin(way + side) * 15, 5, '#eaffc4');
        }
      } else if (z.kind === 'goo') {
        if (!near(z.y, z.h + 20)) continue;
        const slime = g.createLinearGradient(0, z.y, 0, z.y + z.h);
        slime.addColorStop(0, 'rgba(150,255,90,0.55)');
        slime.addColorStop(1, 'rgba(30,140,40,0.35)');
        g.fillStyle = slime;
        g.beginPath();
        g.moveTo(z.x, z.y + z.h);
        for (let k = 0; k <= 24; k++) g.lineTo(z.x + (k / 24) * z.w, z.y + Math.sin(k * 0.9 + t * 3) * 4);
        g.lineTo(z.x + z.w, z.y + z.h);
        g.fill();
        g.strokeStyle = 'rgba(220,255,190,0.8)';
        g.lineWidth = 2.5;
        g.stroke();
        for (let i = 0; i < 22; i++) {
          const x = z.x + ((i * 97) % z.w);
          const y = z.y + z.h - ((t * (10 + (i % 5) * 7) + i * 31) % z.h);
          ring(x, y, 2 + (i % 4), 'rgba(225,255,200,0.75)', 1.5);
        }
      } else if (z.kind === 'moon') {
        if (!near(z.y, z.h + 20)) continue;
        field(z.x, z.y, z.w, z.h, 245, 0.2);
        for (let i = 0; i < 42; i++) {
          g.globalAlpha = 0.25 + 0.65 * Math.abs(Math.sin(t * 2 + i));
          const x = z.x + ((i * 131) % z.w);
          const y = z.y + z.h - ((t * 24 + i * 47) % z.h);
          line(x - 3, y, x + 3, y, 1.5, '#dfe4ff');
          line(x, y - 3, x, y + 3, 1.5, '#dfe4ff');
        }
      } else if (z.kind === 'push') {
        if (!near(z.y, z.r)) continue;
        light(z.x, z.y, z.r * 0.8, 10, 0.4 * rest);
        g.globalAlpha = rest;
        for (let k = 0; k < 3; k++) {
          const run = (t * 0.9 + k / 3) % 1;
          ring(z.x, z.y, 12 + run * (z.r - 12), `rgba(255,120,100,${0.85 * (1 - run)})`, 2 + 5 * (1 - run));
        }
      } else if (z.kind === 'fan') {
        if (!near(z.y, z.h + 20)) continue;
        if (z.fx) field(z.x, z.y, z.w, z.h, 188, 0.16 * rest);
        else {
          const lift = g.createLinearGradient(0, z.y + z.h, 0, z.y);
          lift.addColorStop(0, 'rgba(110,235,255,0.26)');
          lift.addColorStop(1, 'rgba(110,235,255,0)');
          g.fillStyle = lift;
          g.fillRect(z.x, z.y, z.w, z.h);
        }
        // Streaks of air, bright at the front and tailing off.
        for (let i = 0; i < 26; i++) {
          const run = (t * (1.3 + (i % 3) * 0.3) + i * 0.137) % 1;
          g.globalAlpha = rest * Math.sin(run * Math.PI) * 0.85;
          const long = 22 + (i % 4) * 12;
          if (z.fx) {
            const way = Math.sign(z.fx);
            const x = z.x + (way > 0 ? run : 1 - run) * z.w;
            const y = z.y + 6 + ((i * 37) % (z.h - 12)) + Math.sin(run * 9 + i) * 3;
            line(x, y, x - way * long, y, 2.5, '#d5fbff');
            line(x - way * long, y, x - way * long * 2, y, 1.2, 'rgba(150,235,255,0.5)');
          } else {
            const x = z.x + ((i * 53) % z.w) + Math.sin(run * 8 + i) * 4;
            const y = z.y + (1 - run) * z.h;
            line(x, y, x, y + long, 2.5, '#d5fbff');
            line(x, y + long, x, y + long * 2, 1.2, 'rgba(150,235,255,0.5)');
          }
        }
        g.globalAlpha = 1;
        if (!z.fx) {
          // The blower underneath, its blades spinning.
          const low = z.y + z.h + 8;
          rail(z.x + 8, low, z.x + z.w - 8, low, 12, 190);
          for (let x = z.x + 24; x < z.x + z.w - 12; x += 34) line(x - Math.cos(t * 18 + x) * 13, low, x + Math.cos(t * 18 + x) * 13, low, 4, '#eafdff');
        }
      } else if (z.kind === 'vortex') {
        if (!near(z.y, z.r)) continue;
        const pit = g.createRadialGradient(z.x, z.y, 2, z.x, z.y, z.r);
        pit.addColorStop(0, 'rgba(0,0,10,0.98)');
        pit.addColorStop(0.22, 'rgba(70,30,190,0.75)');
        pit.addColorStop(0.65, 'rgba(70,90,255,0.24)');
        pit.addColorStop(1, 'rgba(80,60,255,0)');
        circle(z.x, z.y, z.r, pit);
        g.globalCompositeOperation = 'lighter';
        for (let arm = 0; arm < 6; arm++) {
          const a = (arm * TURN) / 6 + t * 2.4 * z.turn;
          for (const [width, colour] of [[11, 'rgba(120,90,255,0.2)'], [3, 'rgba(190,200,255,0.55)']] as const) {
            g.strokeStyle = colour;
            g.lineWidth = width;
            g.beginPath();
            for (let k = 0; k <= 16; k++) {
              const d = 10 + (k / 16) * (z.r - 20);
              const b = a - (k / 16) * 2.6 * z.turn;
              if (k) g.lineTo(z.x + Math.cos(b) * d, z.y + Math.sin(b) * d);
              else g.moveTo(z.x + Math.cos(b) * d, z.y + Math.sin(b) * d);
            }
            g.stroke();
          }
        }
        g.globalCompositeOperation = 'source-over';
        light(z.x, z.y, 34, 265, 0.9);
      } else {
        if (!near(z.y, 90)) continue;
        const way = aim(z, t);
        const lit = Math.max(0, 1 - (t - z.struck) / 0.25);
        const long = 58 - lit * 10;
        const tx = z.x + Math.cos(way) * long;
        const ty = z.y + Math.sin(way) * long;
        g.lineCap = 'butt';
        line(z.x + 6, z.y + 11, tx + 6, ty + 11, 30, 'rgba(0,0,0,0.4)');
        line(z.x, z.y, tx, ty, 31, '#141926');
        line(z.x, z.y, tx, ty, 26, '#56617a');
        const across = [Math.cos(way - Math.PI / 2) * 6, Math.sin(way - Math.PI / 2) * 6] as const;
        line(z.x + across[0], z.y + across[1], tx + across[0], ty + across[1], 6, '#c4cde0');
        line(tx - Math.cos(way) * 9, ty - Math.sin(way) * 9, tx, ty, 36, '#e8b64a');
        g.lineCap = 'round';
        stamp(iron(), z.x, z.y, z.r);
        ring(z.x, z.y, z.r * 0.55, '#e8b64a', 4);
        light(z.x, z.y, 22, 20, 0.6 + lit);
        if (lit) light(tx + Math.cos(way) * 14, ty + Math.sin(way) * 14, 70 * lit, 35, 1);
      }
    }
    g.globalAlpha = 1;
  }

  function bars(race: Race, near: (y: number, by?: number) => boolean, hueAt: (y: number) => number): void {
    const t = race.time;
    for (const bar of race.bars) {
      if (!near(bar.y, bar.half + (bar.bob?.reach ?? 0) + 30)) continue;
      const at = barAt(bar, t);
      const lit = Math.max(0, 1 - (t - bar.struck) / 0.25);
      const hue = hueAt(bar.y);
      if (bar.kind === 'blade') {
        // A faint arc behind each end, where it has just been.
        if (bar.spin) {
          const now = bar.angle + bar.spin * t;
          const way = Math.sign(bar.spin);
          for (const half of [0, Math.PI]) ring(at.x, at.y, bar.half, `hsla(${hue},100%,75%,0.2)`, 9, now + half - (way > 0 ? 0.55 : 0), now + half + (way < 0 ? 0.55 : 0));
        }
        rail(at.x1, at.y1, at.x2, at.y2, 13, hue);
        knob(at.x1, at.y1, 9, 45);
        knob(at.x2, at.y2, 9, 45);
        knob(at.x, at.y, 17, hue);
      } else if (bar.kind === 'belt') {
        rail(at.x1, at.y1, at.x2, at.y2, 18, 135);
        const length = bar.half * 2;
        const ux = (at.x2 - at.x1) / length;
        const uy = (at.y2 - at.y1) / length;
        const way = Math.sign(bar.carry);
        for (let k = 0; k < length / 30; k++) {
          const along = wrap(k * 30 + t * bar.carry, length);
          const x = at.x1 + ux * along;
          const y = at.y1 + uy * along;
          for (const side of [1, -1]) line(x, y, x - way * (ux * 7 - side * uy * 6), y - way * (uy * 7 + side * ux * 6), 3, '#eaffd8');
        }
        for (const [x, y] of [[at.x1, at.y1], [at.x2, at.y2]] as const) {
          knob(x, y, 13, 130);
          const spin = (t * bar.carry) / 13;
          for (let k = 0; k < 3; k++) line(x, y, x + Math.cos(spin + (k * TURN) / 3) * 10, y + Math.sin(spin + (k * TURN) / 3) * 10, 2.5, '#20283a');
        }
      } else if (bar.kind === 'door') {
        if (gone(bar, t)) {
          g.setLineDash([8, 10]);
          line(at.x1, at.y1, at.x2, at.y2, 4, 'rgba(255,200,110,0.35)');
          g.setLineDash([]);
        } else {
          rail(at.x1, at.y1, at.x2, at.y2, 13, 36);
          g.lineCap = 'butt';
          // Warning stripes.
          g.setLineDash([10, 10]);
          line(at.x1, at.y1 + 1, at.x2, at.y2 + 1, 6, '#1c1406');
          g.setLineDash([]);
          g.lineCap = 'round';
        }
        knob(bar.x < race.width / 2 ? at.x1 : at.x2, bar.x < race.width / 2 ? at.y1 : at.y2, 8, 36);
      } else if (bar.kind === 'flipper') {
        rail(at.x1, at.y1, at.x2, at.y2, 15, 345);
        knob(at.x, at.y, 12, 45);
      } else if (bar.kind === 'piston') {
        const wall = bar.x < race.width / 2 ? 0 : race.width;
        line(wall, at.y, at.x, at.y, 9, '#8d98b0');
        line(wall, at.y - 2, at.x, at.y - 2, 3, '#e8edf7');
        rail(at.x1, at.y1, at.x2, at.y2, 22, 18);
        knob(at.x1, at.y1, 11, 45);
        knob(at.x2, at.y2, 11, 45);
      } else if (bar.kind === 'spring') {
        // Coils under the pad, squashed for a moment when struck.
        const low = 30 - lit * 14;
        g.strokeStyle = '#c3cce0';
        g.lineWidth = 3.5;
        g.beginPath();
        for (let k = 0; k <= 8; k++) g.lineTo(at.x + (k % 2 ? 14 : -14), at.y + 6 + (k / 8) * low);
        g.stroke();
        rail(at.x - 22, at.y + low + 8, at.x + 22, at.y + low + 8, 7, 220);
        rail(at.x1, at.y1, at.x2, at.y2, 15, 84, lit);
        if (lit) light(at.x, at.y, 70 * lit, 84, lit);
      } else {
        rail(at.x1, at.y1, at.x2, at.y2, bar.kind === 'slider' ? 16 : 12, hue);
        knob(at.x1, at.y1, 6.5, hue);
        knob(at.x2, at.y2, 6.5, hue);
      }
    }
  }

  function discs(race: Race, near: (y: number, by?: number) => boolean, hueAt: (y: number) => number): void {
    const t = race.time;
    for (const d of race.discs) {
      if (!near(d.y, (d.swing?.length ?? 0) + (d.orbit?.r ?? 0) + (d.bob?.reach ?? 0) + (d.grow?.by ?? 0) + 60)) continue;
      const [x, y] = discAt(d, t);
      const size = discR(d, t);
      const hue = hueAt(d.y);
      // A pane of nothing while it is gone: it says where it will be back.
      if (gone(d, t)) {
        g.setLineDash([5, 6]);
        ring(x, y, size, 'rgba(255,255,255,0.28)', 2);
        g.setLineDash([]);
        continue;
      }
      const lit = Math.max(0, 1 - (t - d.struck) / 0.3);
      if (d.orbit) ring(d.x, d.y, d.orbit.r, `hsla(${hue},100%,75%,0.1)`, 2);
      if (d.kind === 'saw') {
        if (d.swing) {
          line(d.x, d.y - d.swing.length, x, y, 5, '#6b7590');
          knob(d.x, d.y - d.swing.length, 9, 0);
        }
        light(x, y, size * 1.8, 0, 0.4 + lit * 0.5);
        for (const [dx, dy, colour] of [[5, 9, 'rgba(0,0,0,0.4)'], [0, 0, '#dfe5f2']] as const) {
          g.fillStyle = colour;
          g.beginPath();
          for (let k = 0; k <= 28; k++) {
            const a = (k / 28) * TURN + t * 9;
            const out = k % 2 ? size + 8 : size - 4;
            g.lineTo(x + dx + Math.cos(a) * out, y + dy + Math.sin(a) * out);
          }
          g.fill();
        }
        circle(x, y, size * 0.72, '#8b96ad');
        for (let k = 0; k < 4; k++) circle(x + Math.cos(t * 9 + (k * TURN) / 4) * size * 0.46, y + Math.sin(t * 9 + (k * TURN) / 4) * size * 0.46, size * 0.13, '#2b3244');
        stamp(stud(0), x, y, size * 0.3);
      } else if (d.kind === 'hammer') {
        const top = d.y - d.swing!.length;
        line(d.x + 5, top + 9, x + 5, y + 9, 8, 'rgba(0,0,0,0.35)');
        // A chain.
        g.setLineDash([9, 5]);
        line(d.x, top, x, y, 9, '#aeb8cc');
        g.setLineDash([]);
        line(d.x, top, x, y, 3, '#4a5368');
        knob(d.x, top, 11, 205);
        circle(x + 8, y + 13, size, 'rgba(0,0,0,0.42)');
        light(x, y, size * 1.7, hue, 0.35 + lit * 0.6);
        stamp(iron(), x, y, size + 1);
        ring(x, y, size * 0.42, `hsl(${hue},100%,${62 + lit * 30}%)`, 4);
      } else if (d.kind === 'bumper') {
        light(x, y, size * (2 + lit), hue, 0.45 + lit * 0.55);
        circle(x + 5, y + 9, size, 'rgba(0,0,0,0.42)');
        stamp(cap(Math.round(hue / 20) * 20, lit > 0.35), x, y, size + lit * 4);
      } else knob(x, y, size + 1.5, hue);
    }
  }

  function finishGate(race: Race): void {
    const y = race.finish;
    const flag = g.createLinearGradient(0, y - 260, 0, y);
    flag.addColorStop(0, 'rgba(255,215,94,0)');
    flag.addColorStop(1, 'rgba(255,215,94,0.28)');
    g.fillStyle = flag;
    g.fillRect(0, y - 260, race.width, 260);
    for (let row = 0; row < 3; row++) {
      for (let x = 0, k = 0; x < race.width; x += 20, k++) {
        g.fillStyle = (k + row) % 2 ? '#14121c' : '#f7f7ff';
        g.fillRect(x, y + row * 13, 20, 13);
      }
    }
    rail(0, y - 2, race.width, y - 2, 8, 45);
    for (const x of [14, race.width - 14]) {
      rail(x, y - 150, x, y, 12, 45);
      knob(x, y - 156, 15, 45);
      light(x, y - 156, 90, 45, 0.7 + 0.3 * Math.sin(race.time * 7));
    }
    g.font = `900 italic 54px ${FONT}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineJoin = 'round';
    light(race.width / 2, y - 66, 190, 45, 0.5);
    g.strokeStyle = '#3a1d00';
    g.lineWidth = 10;
    g.strokeText('FINISH', race.width / 2, y - 66);
    g.fillStyle = '#ffe58a';
    g.fillText('FINISH', race.width / 2, y - 66);
  }

  // ---- the marbles --------------------------------------------------------------------------------

  function marbles(race: Race, backers: readonly Backer[], near: (y: number) => boolean, scale: number): void {
    const { r, count, x, y, vy } = race;
    const big = r * 1.12;
    // Trails for the leader and the backed marbles: light added, thinning to nothing.
    const followed = [...backers.map((b) => [b.marble, b.colour] as const), [race.leader, '#bfe9ff'] as const];
    g.globalCompositeOperation = 'lighter';
    // Square ends, so that the pieces do not bead where they meet.
    g.lineCap = 'butt';
    for (const [i, colour] of followed) {
      const trail = trails.get(i) ?? [];
      trail.push([x[i]!, y[i]!]);
      if (trail.length > 22) trail.shift();
      trails.set(i, trail);
      for (let k = 1; k < trail.length; k++) {
        const [ax, ay] = trail[k - 1]!;
        const [bx, by] = trail[k]!;
        if (Math.hypot(bx - ax, by - ay) > 60) continue;
        g.globalAlpha = (k / trail.length) * 0.4;
        line(ax, ay, bx, by, (k / trail.length) * r * 2, colour);
      }
    }
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'source-over';
    const rolling = count <= CROWD;
    if (!rolling) sheet ??= crowdSheet();
    const over = shell();
    // Every shadow first, so that none lies on another marble.
    if (rolling) {
      g.fillStyle = 'rgba(0,0,0,0.36)';
      g.beginPath();
      for (let i = 0; i < count; i++) {
        if (!near(y[i]!)) continue;
        g.moveTo(x[i]! + 4 + big, y[i]! + 7);
        g.arc(x[i]! + 4, y[i]! + 7, big, 0, TURN);
      }
      g.fill();
    } else if (sheet && count <= 1500) {
      for (let i = 0; i < count; i++) if (near(y[i]!)) fromSheet(HUES, x[i]! + 3, y[i]! + 5, big);
    }
    for (let i = 0; i < count; i++) {
      if (!near(y[i]!)) continue;
      const kind = i % HUES;
      // Falling hard, it glows.
      if (count <= 60 && vy[i]! > 260) light(x[i]!, y[i]!, big * 2.6, hueOf(kind), Math.min(0.6, (vy[i]! - 260) / 500));
      if (rolling) {
        stamp(skin(colourOf(kind), accentOf(kind), kind), x[i]!, y[i]!, big, race.turn[i]! + i);
        stamp(over, x[i]!, y[i]!, big * 1.03);
      } else if (sheet) fromSheet(kind, x[i]!, y[i]!, big);
    }
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    if (count <= 30) {
      g.font = `900 ${r * 0.82}px ${FONT}`;
      for (let i = 0; i < count; i++) {
        if (!near(y[i]!)) continue;
        circle(x[i]!, y[i]!, r * 0.56, 'rgba(255,255,255,0.95)');
        g.fillStyle = '#151226';
        g.fillText(String(i + 1), x[i]!, y[i]! + 0.5);
      }
    }
    for (const { marble: i, label, colour } of backers) {
      if (!near(y[i]!)) continue;
      const size = Math.max(big, 9 / scale);
      light(x[i]!, y[i]!, size * 3.4, 45, 0.55);
      stamp(skin(colour, '#ffffff', 1), x[i]!, y[i]!, size, race.turn[i]! + i);
      stamp(over, x[i]!, y[i]!, size * 1.03);
      // A turning ring marks it out in any crowd.
      for (let k = 0; k < 3; k++) ring(x[i]!, y[i]!, size + 5 / scale, colour, 3 / scale, race.time * 3 + (k * TURN) / 3, race.time * 3 + (k * TURN) / 3 + 1.4);
      g.font = `900 ${13 / scale}px ${FONT}`;
      const half = g.measureText(label).width / 2 + 9 / scale;
      const tag = y[i]! - size - (24 + Math.sin(race.time * 5) * 2) / scale;
      g.fillStyle = 'rgba(10,8,22,0.9)';
      g.strokeStyle = colour;
      g.lineWidth = 2 / scale;
      g.beginPath();
      g.roundRect(x[i]! - half, tag - 10 / scale, half * 2, 20 / scale, 10 / scale);
      g.fill();
      g.stroke();
      g.fillStyle = colour;
      g.fillText(label, x[i]!, tag + 0.5 / scale);
      g.beginPath();
      g.moveTo(x[i]! - 5 / scale, tag + 10 / scale);
      g.lineTo(x[i]! + 5 / scale, tag + 10 / scale);
      g.lineTo(x[i]!, tag + 16 / scale);
      g.fill();
    }
  }

  // ---- what flies about ---------------------------------------------------------------------------

  function fly(dt: number): void {
    g.lineCap = 'round';
    g.globalCompositeOperation = 'lighter';
    for (const s of bits) {
      s.life -= dt;
      if (s.life <= 0 || s.kind === 'confetti') continue;
      if (s.kind === 'ring') {
        const run = 1 - s.life / 0.35;
        ring(s.x, s.y, s.size * (0.6 + run * 1.8), `hsla(${s.hue},100%,75%,${1 - run})`, 5 * (1 - run) + 1);
        continue;
      }
      s.vy += 300 * dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      g.globalAlpha = Math.min(1, s.life * 2);
      line(s.x, s.y, s.x - s.vx * 0.03, s.y - s.vy * 0.03, s.size, `hsl(${s.hue},100%,70%)`);
    }
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'source-over';
    for (const s of bits) {
      if (s.kind !== 'confetti' || s.life <= 0) continue;
      s.vx *= 1 - 1.4 * dt;
      s.vy += (110 - s.vy * 1.3) * dt;
      s.x += (s.vx + Math.sin(s.life * 7 + s.size * 9) * 40) * dt;
      s.y += s.vy * dt;
      g.save();
      g.translate(s.x, s.y);
      g.rotate(s.life * 5 + s.size);
      g.scale(1, Math.abs(Math.sin(s.life * 9 + s.size)));
      g.globalAlpha = Math.min(1, s.life);
      g.fillStyle = `hsl(${s.hue},100%,62%)`;
      g.fillRect(-s.size * 1.6, -s.size, s.size * 3.2, s.size * 2);
      g.restore();
    }
    g.globalAlpha = 1;
    bits = bits.filter((s) => s.life > 0);
  }

  /** Where your marble is, when the camera has left it behind (or it has run ahead). */
  function finder(race: Race, you: Backer | undefined, w: number, h: number, left: number, scale: number): void {
    if (!you) return;
    const y = (race.y[you.marble]! - view.top) * scale;
    if (y > -10 && y < h + 10) return;
    const u = Math.max(0.6, Math.min(2.4, h / 800));
    const x = Math.max(40 * u, Math.min(w - 90 * u, left + race.x[you.marble]! * scale));
    const above = y < 0;
    const at = above ? 100 * u : h - 40 * u;
    g.fillStyle = you.colour;
    g.beginPath();
    g.moveTo(x, at + (above ? -26 : 26) * u);
    g.lineTo(x - 13 * u, at + (above ? -10 : 10) * u);
    g.lineTo(x + 13 * u, at + (above ? -10 : 10) * u);
    g.fill();
    g.font = `900 ${15 * u}px ${FONT}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.strokeStyle = 'rgba(0,0,0,0.85)';
    g.lineWidth = 4 * u;
    g.lineJoin = 'round';
    g.strokeText(you.label, x, at);
    g.fillText(you.label, x, at);
  }

  return {
    shows(y) {
      if (camera === null || !shown) return true;
      return y > view.top - 40 && y < view.top + view.height + 40;
    },
    paint(race, backers, words = '', idle = false) {
      if (!context) return;
      const now = Date.now();
      const dt = Math.min(0.05, (now - (was || now)) / 1000);
      was = now;
      const began = performance.now();
      if (race !== shown) {
        shown = race;
        camera = null;
        zoom = 1;
        shake = 0;
        party = false;
        bits = [];
        trails.clear();
      }
      // The picture is as sharp as the screen showing it.
      const ratio = typeof devicePixelRatio === 'number' ? devicePixelRatio : 1;
      // On the hall's great screen the canvas itself is not laid out: as many dots as the window is high.
      const hall = !canvas.clientWidth;
      const tall = hall ? Math.max(HIGH, Math.min(MOST_HALL, innerHeight * ratio)) / ratio : 0;
      const cssW = hall ? (tall * WIDE) / HIGH : canvas.clientWidth;
      const cssH = hall ? tall : canvas.clientHeight;
      if (pace > SLOW_MS && detail > 0.5) {
        detail = Math.max(0.5, detail - 0.15);
        pace = 8;
      }
      const sharp = Math.min(ratio, MOST_PIXELS / cssW) * detail;
      const w = Math.round(cssW * sharp);
      const h = Math.round(cssH * sharp);
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
        // A finished race may be painted only this once more: the camera goes straight to where it belongs.
        if (race.winner !== null) {
          camera = null;
          zoom = 1.25;
        }
      }
      // Thousands of tiny stamps are not worth the finest smoothing.
      g.imageSmoothingQuality = race.count > 400 ? 'low' : 'high';

      // Over the line, the camera closes in.
      const over = race.winner !== null;
      zoom += ((over ? 1.25 : 1) - zoom) * Math.min(1, dt * 2.5);
      // Fit the course across, with room for the graphics, showing no more of it than is needed.
      const fit = Math.min((w * 0.96) / (race.width + 40), Math.max(h / 560, (w * 0.5) / (race.width + 40)));
      const scale = fit * zoom;
      const height = h / scale;
      const lead = race.y[race.leader]!;
      const want = Math.max(-height * 0.45, Math.min(race.finish - height * 0.66, lead - height * 0.52));
      camera = camera === null ? want : camera + (want - camera) * Math.min(1, dt * 6);
      view = { top: camera, height };
      // Closing in, it turns to the winner.
      // Never so far that a wall comes in from the edge while the course is wider than the screen.
      const room = Math.max(0, (race.width - w / scale) / 2);
      const focus = race.width / 2 + (over ? Math.max(-room, Math.min(room, race.x[race.winner!]! - race.width / 2)) : 0);
      const across = w / 2 - focus * scale;
      const near = (y: number, by = 40): boolean => y > view.top - by - 60 && y < view.top + view.height + by + 60;

      const middle = view.top + height / 2;
      const here = race.sections.find((s) => middle < s.y + s.height) ?? race.sections.at(-1);
      const hue = here ? LIGHT[here.kind]! : 225;
      const sectionAt = (y: number): number => {
        for (const s of race.sections) if (y < s.y + s.height) return LIGHT[s.kind]!;
        return 45;
      };

      for (const hit of race.hits.splice(0)) {
        if (!near(hit.y)) continue;
        const colour = hit.kind === 'spring' || hit.kind === 'boost' ? 85 : hit.kind === 'hammer' || hit.kind === 'cannon' ? 28 : hit.kind === 'saw' ? 200 : 320;
        burst(hit.x, hit.y, colour, hit.kind === 'cannon' ? 18 : 9, 170);
        shockwave(hit.x, hit.y, colour, 26);
        if (hit.kind === 'hammer' || hit.kind === 'cannon') shake = 1;
      }
      if (party && Math.random() < dt * 5) {
        const x = Math.random() * race.width;
        const y = view.top + height * (0.15 + Math.random() * 0.5);
        const colour = Math.random() * 360;
        burst(x, y, colour, 36, 230);
        shockwave(x, y, colour, 50);
      }
      shake = Math.max(0, shake - dt * 4);

      backdrop(w, h, hue, view.top * scale * 0.5, race.time + now / 1000);
      const jolt = shake * 5 * sharp;
      g.setTransform(scale, 0, 0, scale, across + (Math.random() - 0.5) * jolt, -view.top * scale + (Math.random() - 0.5) * jolt);
      board(race, hue);
      signs(race, near);
      zones(race, near);
      if (near(race.finish, 280)) finishGate(race);
      arcs(race, near, sectionAt);
      bars(race, near, sectionAt);
      discs(race, near, sectionAt);
      marbles(race, backers, near, scale / sharp);
      fly(dt);

      g.setTransform(1, 0, 0, 1, 0, 0);
      if (dusk) g.drawImage(dusk, 0, 0, w, h);
      if (idle) return;
      // The painting's own time: how often it is asked for says nothing of this machine.
      pace += (performance.now() - began - pace) * 0.05;

      const backed = (i: number): Backer | undefined => backers.find((b) => b.marble === i);
      drawHud({
        g, w, h, race, backers,
        left: across,
        name: (i) => backed(i)?.label ?? `No. ${i + 1}`,
        colour: (i) => backed(i)?.colour ?? colourOf(i),
        icon: (i) => {
          const b = backed(i);
          return b ? marble(b.colour, '#ffffff', 1) : marble(colourOf(i), accentOf(i), i % HUES);
        },
        section: here ? { title: TITLES[here.kind]!, hue } : null,
        hueOf: (kind) => LIGHT[kind]!,
      });
      finder(race, backers[0], w, h, across, scale);
      if (words !== banner) {
        banner = words;
        bannerSince = now;
      }
      if (words) drawBanner(g, w, h, words, (now - bannerSince) / 1000);
    },
    celebrate(race) {
      party = true;
      for (let k = 0; k < 10; k++) {
        burst((race.width * (k + 0.5)) / 10, race.finish - 30, k * 36, 34, 340, 'confetti');
        burst((race.width * (k + 0.5)) / 10, race.finish - 150, k * 36 + 18, 14, 250);
      }
    },
  };
}
