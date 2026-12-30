// Painting a marble race: glossy rolling marbles, lit metal and neon contraptions, sparks, a camera
// that eases after the leader, and a scoreboard over the top. Reads the race, never changes it.
import type { Section } from './marbleCourse.js';
import { beating, discR, aim, barAt, discAt, gone, type Race } from './marbleSim.js';
import { MORE } from './marbleMore.js';

export const WIDE = 960;
export const HIGH = 720;

/** Someone's marble in a race: what it is called on the course, and its colour. */
export interface Backer { marble: number; label: string; colour: string }

const HUES = 16;
const hueOf = (i: number): number => ((i * 137.5) % 360);
/** What the contraptions of marbleMore.ts are called, or lit. */
const from = <T>(pick: (c: (typeof MORE)[keyof typeof MORE]) => T): Record<keyof typeof MORE, T> =>
  Object.fromEntries(Object.entries(MORE).map(([kind, c]) => [kind, pick(c)])) as Record<keyof typeof MORE, T>;
const TITLES: Record<Section, string> = { ...from((c) => c.title), pegs: 'PEG FOREST', ramps: 'THE SLIDES', windmills: 'WINDMILLS', bumpers: 'BUMPER ALLEY', hammers: 'HAMMER TIME', belts: 'CONVEYORS', springs: 'SPRINGBOARDS', portals: 'PORTALS', fans: 'WIND TUNNEL', vortex: 'WHIRLPOOL', sliders: 'SHIFTING FLOORS',
  gears: 'GEAR WORKS', funnel: 'THE FUNNEL', flippers: 'FLIPPERS', seesaws: 'SEESAWS', bumpercars: 'BUMPER CARS', orbits: 'ORBITERS', roulette: 'ROULETTE', pistons: 'PISTONS', boosters: 'BOOST PADS', repulsors: 'REPULSORS',
  goo: 'SLIME PIT', moon: 'MOON GRAVITY', cannons: 'CANNONS', trampolines: 'TRAMPOLINES', giantwheel: 'THE BIG WHEEL', trapdoors: 'TRAPDOORS', diamonds: 'DIAMOND FIELD', sawblades: 'BUZZSAWS', pachinko: 'PACHINKO' };
/** Each section's light, as a hue. */
const LIGHT: Record<Section, number> = { ...from((c) => c.hue), pegs: 42, ramps: 205, windmills: 14, bumpers: 320, hammers: 0, belts: 130, springs: 80, portals: 270, fans: 185, vortex: 235, sliders: 25,
  gears: 35, funnel: 210, flippers: 340, seesaws: 160, bumpercars: 55, orbits: 290, roulette: 355, pistons: 15, boosters: 95, repulsors: 5,
  goo: 110, moon: 250, cannons: 20, trampolines: 195, giantwheel: 300, trapdoors: 30, diamonds: 175, sawblades: 0, pachinko: 45 };

interface Spark { x: number; y: number; vx: number; vy: number; life: number; hue: number; size: number }

/** A lit glass ball of one colour, drawn once and stamped wherever wanted. */
function sprite(colour: string, stripe: boolean): HTMLCanvasElement | null {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext?.('2d');
  if (!g) return null;
  g.beginPath();
  g.arc(32, 32, 31, 0, Math.PI * 2);
  g.clip();
  g.fillStyle = colour;
  g.fillRect(0, 0, 64, 64);
  if (stripe) {
    // A swirl inside the glass, so the rolling shows.
    g.strokeStyle = 'rgba(255,255,255,0.75)';
    g.lineWidth = 7;
    g.beginPath();
    g.moveTo(2, 40);
    g.bezierCurveTo(20, 8, 44, 58, 62, 22);
    g.stroke();
  }
  const shade = g.createRadialGradient(22, 20, 2, 32, 32, 34);
  shade.addColorStop(0, 'rgba(255,255,255,0.55)');
  shade.addColorStop(0.35, 'rgba(255,255,255,0)');
  shade.addColorStop(0.8, 'rgba(0,0,0,0.35)');
  shade.addColorStop(1, 'rgba(0,0,0,0.7)');
  g.fillStyle = shade;
  g.fillRect(0, 0, 64, 64);
  return c;
}

/** The glint that stays put while the ball turns under it. */
function gleam(): HTMLCanvasElement | null {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext?.('2d');
  if (!g) return null;
  const spot = g.createRadialGradient(22, 18, 0, 22, 18, 13);
  spot.addColorStop(0, 'rgba(255,255,255,0.95)');
  spot.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = spot;
  g.fillRect(0, 0, 64, 64);
  return c;
}

export interface Painter {
  /** `banner`: words over the middle (the countdown, the winner). */
  paint(race: Race, backers: readonly Backer[], banner?: string): void;
  /** Confetti where the winner crossed. */
  celebrate(race: Race): void;
  /** Whether that height on the course was on screen at the last paint. */
  shows(y: number): boolean;
}

export function createPainter(canvas: HTMLCanvasElement): Painter {
  const g = canvas.getContext?.('2d') ?? null;
  const balls = g ? Array.from({ length: HUES }, (_, i) => sprite(`hsl(${hueOf(i)} 85% 52%)`, true)) : [];
  const own = new Map<string, HTMLCanvasElement | null>();
  const shine = g ? gleam() : null;
  let sparks: Spark[] = [];
  let camera: number | null = null;
  let shown: Race | null = null;
  const trails = new Map<number, [number, number][]>();

  const burst = (x: number, y: number, hue: number, many: number, speed: number): void => {
    for (let i = 0; i < many; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = speed * (0.3 + Math.random());
      sparks.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - speed * 0.3, life: 0.5 + Math.random() * 0.5, hue: hue + Math.random() * 40 - 20, size: 2 + Math.random() * 3 });
    }
    if (sparks.length > 500) sparks = sparks.slice(-500);
  };

  /** A thick glowing line: a wide faint one, the body, and a bright edge. Far cheaper than a blur. */
  function beam(x1: number, y1: number, x2: number, y2: number, thick: number, hue: number, lit = 0): void {
    const c = g!;
    c.lineCap = 'round';
    for (const [width, colour] of [
      [thick * 2.4, `hsla(${hue},95%,60%,${0.13 + lit * 0.3})`],
      [thick + 3, `hsl(${hue},45%,16%)`],
      [thick, `hsl(${hue},${55 + lit * 40}%,${44 + lit * 30}%)`],
    ] as const) {
      c.strokeStyle = colour;
      c.lineWidth = width;
      c.beginPath();
      c.moveTo(x1, y1);
      c.lineTo(x2, y2);
      c.stroke();
    }
    c.strokeStyle = `hsla(${hue},100%,88%,0.75)`;
    c.lineWidth = thick * 0.22;
    c.beginPath();
    c.moveTo(x1, y1 - thick * 0.25);
    c.lineTo(x2, y2 - thick * 0.25);
    c.stroke();
  }

  function orb(x: number, y: number, r: number, hue: number, lit: number): void {
    const c = g!;
    const body = c.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r);
    body.addColorStop(0, `hsl(${hue},100%,${86 + lit * 10}%)`);
    body.addColorStop(0.5, `hsl(${hue},85%,${48 + lit * 30}%)`);
    body.addColorStop(1, `hsl(${hue},80%,18%)`);
    c.fillStyle = body;
    c.beginPath();
    c.arc(x, y, r, 0, Math.PI * 2);
    c.fill();
  }

  function ring(x: number, y: number, r: number, colour: string, width: number, from = 0, to = Math.PI * 2): void {
    const c = g!;
    c.strokeStyle = colour;
    c.lineWidth = width;
    c.beginPath();
    c.arc(x, y, r, from, to);
    c.stroke();
  }

  function backdrop(race: Race, from: number, view: number): void {
    const c = g!;
    c.setTransform(1, 0, 0, 1, 0, 0);
    const here = race.sections.find((s) => from + view / 2 < s.y + s.height) ?? race.sections.at(-1);
    const hue = here ? LIGHT[here.kind] : 220;
    const sky = c.createLinearGradient(0, 0, 0, HIGH);
    sky.addColorStop(0, `hsl(${hue},45%,10%)`);
    sky.addColorStop(1, `hsl(${hue + 40},55%,5%)`);
    c.fillStyle = sky;
    c.fillRect(0, 0, WIDE, HIGH);
    // Two layers of distant lights sliding past at their own speeds.
    for (const [layer, depth] of [[0.25, 0.25], [0.55, 0.45]] as const) {
      c.fillStyle = `hsla(${hue},80%,70%,${depth * 0.35})`;
      for (let i = 0; i < 40; i++) {
        const x = (i * 263 + depth * 700) % WIDE;
        const y = (((i * 419) % (HIGH + 80)) - ((from * layer) % (HIGH + 80)) + (HIGH + 80)) % (HIGH + 80) - 40;
        c.beginPath();
        c.arc(x, y, 1 + (i % 3) * depth * 3, 0, Math.PI * 2);
        c.fill();
      }
    }
    // Girders, at half the course's pace.
    c.strokeStyle = 'rgba(255,255,255,0.045)';
    c.lineWidth = 3;
    const drop = (from * 0.5) % 120;
    c.beginPath();
    for (let y = -drop; y < HIGH + 120; y += 120) {
      c.moveTo(0, y);
      c.lineTo(WIDE, y);
      for (let x = 0; x < WIDE; x += 240) {
        c.moveTo(x, y);
        c.lineTo(x + 120, y + 120);
        c.lineTo(x + 240, y);
      }
    }
    c.stroke();
  }

  function contraptions(race: Race, near: (y: number, by?: number) => boolean): void {
    const c = g!;
    const t = race.time;
    const hueAt = new Map(race.sections.map((s) => [s.kind, LIGHT[s.kind]]));
    for (const s of race.sections) {
      if (!near(s.y)) continue;
      c.fillStyle = `hsla(${hueAt.get(s.kind)},100%,75%,0.5)`;
      c.font = '900 26px system-ui, sans-serif';
      c.textAlign = 'center';
      c.fillText(TITLES[s.kind], race.width / 2, s.y + 4);
      c.fillRect(20, s.y - 14, race.width - 40, 2);
    }
    for (const z of race.zones) {
      // A pulsing one shows faintly while it rests.
      c.globalAlpha = 'beat' in z && !beating(z, t) ? 0.18 : 1;
      if (z.kind === 'magnet') {
        if (!near(z.y, z.r)) continue;
        c.fillStyle = 'rgba(255,70,90,0.1)';
        c.beginPath();
        c.arc(z.x, z.y, z.r, 0, Math.PI * 2);
        c.fill();
        // Rings drawing inward.
        for (let k = 0; k < 3; k++) ring(z.x, z.y, z.r * (1 - ((t * 0.9 + k / 3) % 1)) + 4, 'rgba(255,120,140,0.7)', 3);
        continue;
      }
      if (z.kind === 'boost') {
        if (!near(z.y, z.h + 20)) continue;
        const lit = Math.max(0, 1 - (t - z.struck) / 0.25);
        c.fillStyle = `rgba(160,255,90,${0.16 + lit * 0.35})`;
        c.fillRect(z.x, z.y, z.w, z.h);
        c.strokeStyle = '#d6ff9a';
        c.lineWidth = 4;
        c.beginPath();
        // Chevrons running the way it throws.
        const way = Math.atan2(z.fy, z.fx);
        for (let k = 0; k < 3; k++) {
          const run = ((t * 2 + k / 3) % 1) - 0.5;
          const x = z.x + z.w / 2 + Math.cos(way) * run * 50;
          const y = z.y + z.h / 2 + Math.sin(way) * run * 30;
          for (const side of [2.4, -2.4]) {
            c.moveTo(x, y);
            c.lineTo(x + Math.cos(way + side) * 16, y + Math.sin(way + side) * 16);
          }
        }
        c.stroke();
        continue;
      }
      if (z.kind === 'goo') {
        if (!near(z.y, z.h + 20)) continue;
        c.fillStyle = 'rgba(90,230,60,0.28)';
        c.fillRect(z.x, z.y, z.w, z.h);
        c.fillStyle = 'rgba(190,255,150,0.6)';
        for (let i = 0; i < 26; i++) {
          c.beginPath();
          c.arc(z.x + ((i * 97) % z.w), z.y + z.h - ((t * (10 + (i % 5) * 7) + i * 31) % z.h), 2 + (i % 4), 0, Math.PI * 2);
          c.fill();
        }
        beam(z.x, z.y, z.x + z.w, z.y, 5, 105);
        continue;
      }
      if (z.kind === 'moon') {
        if (!near(z.y, z.h + 20)) continue;
        c.fillStyle = 'rgba(120,120,255,0.1)';
        c.fillRect(z.x, z.y, z.w, z.h);
        c.fillStyle = '#fff';
        for (let i = 0; i < 40; i++) {
          c.globalAlpha = 0.2 + 0.6 * Math.abs(Math.sin(t * 2 + i));
          c.fillRect(z.x + ((i * 131) % z.w), z.y + z.h - ((t * 24 + i * 47) % z.h), 3, 3);
        }
        c.globalAlpha = 1;
        continue;
      }
      if (z.kind === 'push') {
        if (!near(z.y, z.r)) continue;
        for (let k = 0; k < 3; k++) {
          const run = (t * 0.9 + k / 3) % 1;
          ring(z.x, z.y, 12 + run * (z.r - 12), `rgba(255,90,90,${0.7 * (1 - run)})`, 4);
        }
        continue;
      }
      if (z.kind === 'cannon') {
        if (!near(z.y, 80)) continue;
        const way = aim(z, t);
        const lit = Math.max(0, 1 - (t - z.struck) / 0.25);
        beam(z.x, z.y, z.x + Math.cos(way) * 52, z.y + Math.sin(way) * 52, 26, 28, lit);
        orb(z.x, z.y, z.r, 215, lit);
        ring(z.x, z.y, z.r * 0.5, '#ffd75e', 4);
        continue;
      }
      if (z.kind === 'fan') {
        if (!near(z.y, 200)) continue;
        c.fillStyle = 'rgba(120,230,255,0.07)';
        c.fillRect(z.x, z.y, z.w, z.h);
        c.strokeStyle = 'rgba(190,245,255,0.55)';
        c.lineWidth = 2;
        c.beginPath();
        for (let i = 0; i < 18; i++) {
          const run = (t * 1.6 + i * 0.137) % 1;
          if (z.fx) {
            const x = z.x + (z.fx > 0 ? run : 1 - run) * z.w;
            const y = z.y + ((i * 37) % z.h);
            c.moveTo(x, y);
            c.lineTo(x - Math.sign(z.fx) * 34, y);
          } else {
            const x = z.x + ((i * 53) % z.w);
            const y = z.y + (1 - run) * z.h;
            c.moveTo(x, y);
            c.lineTo(x, y + 24);
          }
        }
        c.stroke();
        if (!z.fx) beam(z.x, z.y + z.h + 6, z.x + z.w, z.y + z.h + 6, 10, 190);
      } else if (z.kind === 'vortex') {
        if (!near(z.y, z.r)) continue;
        const glow = c.createRadialGradient(z.x, z.y, 4, z.x, z.y, z.r);
        glow.addColorStop(0, 'rgba(20,0,60,0.95)');
        glow.addColorStop(0.25, 'rgba(110,80,255,0.5)');
        glow.addColorStop(1, 'rgba(80,60,255,0)');
        c.fillStyle = glow;
        c.beginPath();
        c.arc(z.x, z.y, z.r, 0, Math.PI * 2);
        c.fill();
        for (let arm = 0; arm < 5; arm++) {
          const a = (arm * Math.PI * 2) / 5 + t * 2.4 * z.turn;
          c.strokeStyle = 'rgba(170,160,255,0.45)';
          c.lineWidth = 4;
          c.beginPath();
          for (let k = 0; k <= 16; k++) {
            const d = 10 + (k / 16) * (z.r - 20);
            const b = a - (k / 16) * 2.6 * z.turn;
            if (k) c.lineTo(z.x + Math.cos(b) * d, z.y + Math.sin(b) * d);
            else c.moveTo(z.x + Math.cos(b) * d, z.y + Math.sin(b) * d);
          }
          c.stroke();
        }
      } else {
        for (const [x, y, hue] of [[z.x, z.y, 275], [z.tx, z.ty, 28]] as const) {
          if (!near(y, 60)) continue;
          const glow = c.createRadialGradient(x, y, 2, x, y, z.r * 1.5);
          glow.addColorStop(0, `hsla(${hue},100%,85%,0.95)`);
          glow.addColorStop(0.45, `hsla(${hue},100%,55%,0.55)`);
          glow.addColorStop(1, `hsla(${hue},100%,50%,0)`);
          c.fillStyle = glow;
          c.beginPath();
          c.arc(x, y, z.r * 1.5, 0, Math.PI * 2);
          c.fill();
          for (let k = 0; k < 3; k++) ring(x, y, z.r - k * 8, `hsla(${hue},100%,78%,0.9)`, 3, t * (3 + k) + k * 2, t * (3 + k) + k * 2 + 4);
        }
      }
    }
    c.globalAlpha = 1;
    for (const bar of race.bars) {
      if (!near(bar.y, bar.half + (bar.bob?.reach ?? 0) + 20)) continue;
      const at = barAt(bar, t);
      const lit = Math.max(0, 1 - (t - bar.struck) / 0.25);
      if (bar.kind === 'blade') {
        beam(at.x1, at.y1, at.x2, at.y2, 13, 14);
        orb(at.x1, at.y1, 9, 45, 0);
        orb(at.x2, at.y2, 9, 45, 0);
        orb(at.x, at.y, 17, 45, 0);
        ring(at.x, at.y, 7, 'rgba(60,30,0,0.8)', 3);
      } else if (bar.kind === 'belt') {
        beam(at.x1, at.y1, at.x2, at.y2, 14, 130);
        c.strokeStyle = '#eaffd8';
        c.lineWidth = 3;
        c.beginPath();
        const length = bar.half * 2;
        const ux = (at.x2 - at.x1) / length;
        const uy = (at.y2 - at.y1) / length;
        for (let k = 0; k < length / 34; k++) {
          const along = ((((k * 34 + t * bar.carry) % length) + length) % length);
          const x = at.x1 + ux * along;
          const y = at.y1 + uy * along;
          const way = Math.sign(bar.carry);
          c.moveTo(x - way * (ux * 7 - uy * 5), y - way * (uy * 7 + ux * 5));
          c.lineTo(x, y);
          c.lineTo(x - way * (ux * 7 + uy * 5), y - way * (uy * 7 - ux * 5));
        }
        c.stroke();
        orb(at.x1, at.y1, 11, 130, 0);
        orb(at.x2, at.y2, 11, 130, 0);
      } else if (bar.kind === 'door') {
        if (gone(bar, t)) {
          c.setLineDash([8, 10]);
          c.strokeStyle = 'rgba(255,190,90,0.35)';
          c.lineWidth = 4;
          c.beginPath();
          c.moveTo(at.x1, at.y1);
          c.lineTo(at.x2, at.y2);
          c.stroke();
          c.setLineDash([]);
        } else beam(at.x1, at.y1, at.x2, at.y2, 12, 34);
      } else if (bar.kind === 'flipper') {
        beam(at.x1, at.y1, at.x2, at.y2, 13, 345);
        orb(at.x, at.y, 11, 45, 0);
      } else if (bar.kind === 'piston') {
        beam(at.x1, at.y1, at.x2, at.y2, 20, 15);
        orb(at.x1, at.y1, 11, 45, 0);
        orb(at.x2, at.y2, 11, 45, 0);
      } else if (bar.kind === 'spring') {
        // Coils under the pad, squashed for a moment when struck.
        const low = 30 - lit * 14;
        c.strokeStyle = '#aab3c4';
        c.lineWidth = 3;
        c.beginPath();
        for (let k = 0; k <= 8; k++) c.lineTo(at.x + (k % 2 ? 14 : -14), at.y + 6 + (k / 8) * low);
        c.stroke();
        beam(at.x - 22, at.y + low + 8, at.x + 22, at.y + low + 8, 6, 220);
        beam(at.x1, at.y1, at.x2, at.y2, 14, 80, lit);
      } else {
        beam(at.x1, at.y1, at.x2, at.y2, bar.kind === 'slider' ? 15 : 11, bar.kind === 'slider' ? 25 : 205);
        orb(at.x1, at.y1, 6, 205, 0);
        orb(at.x2, at.y2, 6, 205, 0);
      }
    }
    for (const d of race.discs) {
      if (!near(d.y, (d.swing?.length ?? 0) + (d.orbit?.r ?? 0) + (d.bob?.reach ?? 0) + (d.grow?.by ?? 0) + 60)) continue;
      const [x, y] = discAt(d, t);
      const size = discR(d, t);
      // A pane of nothing while it is gone: it says where it will be back.
      if (gone(d, t)) {
        ring(x, y, size, 'rgba(255,255,255,0.18)', 2);
        continue;
      }
      const lit = Math.max(0, 1 - (t - d.struck) / 0.3);
      if (d.kind === 'saw') {
        if (d.swing) beam(d.x, d.y - d.swing.length, x, y, 5, 215);
        c.fillStyle = '#c9d2df';
        c.beginPath();
        for (let k = 0; k <= 32; k++) {
          const a = (k / 32) * Math.PI * 2 + t * 9;
          const out = k % 2 ? size + 7 : size - 3;
          c.lineTo(x + Math.cos(a) * out, y + Math.sin(a) * out);
        }
        c.fill();
        orb(x, y, size * 0.7, 215, lit);
        orb(x, y, 6, 0, lit);
      } else if (d.kind === 'hammer') {
        const top = d.y - d.swing!.length;
        beam(d.x, top, x, y, 7, 215);
        orb(d.x, top, 10, 215, 0);
        orb(x, y, size, 0, lit);
        for (let k = 0; k < 8; k++) {
          const a = (k * Math.PI) / 4;
          orb(x + Math.cos(a) * size, y + Math.sin(a) * size, 5, 40, 0);
        }
      } else if (d.kind === 'bumper') {
        c.fillStyle = `hsla(320,100%,65%,${0.16 + lit * 0.4})`;
        c.beginPath();
        c.arc(x, y, size * (1.5 + lit * 0.4), 0, Math.PI * 2);
        c.fill();
        orb(x, y, size + lit * 3, 320, lit);
        ring(x, y, size * 0.62, '#fff', 3);
        ring(x, y, size * 0.3, `hsl(50,100%,${60 + lit * 35}%)`, 5);
      } else orb(x, y, size + 1, 42, 0);
    }
  }

  function finishGate(race: Race): void {
    const c = g!;
    for (let row = 0; row < 3; row++) {
      for (let x = 0, k = 0; x < race.width; x += 20, k++) {
        c.fillStyle = (k + row) % 2 ? '#111' : '#fff';
        c.fillRect(x, race.finish + row * 12, 20, 12);
      }
    }
    c.fillStyle = '#ffd75e';
    c.font = '900 40px system-ui, sans-serif';
    c.textAlign = 'center';
    c.fillText('FINISH', race.width / 2, race.finish - 16);
  }

  function marbles(race: Race, backers: readonly Backer[], near: (y: number) => boolean, scale: number): void {
    const c = g!;
    const { r, count, x, y } = race;
    const stamp = (img: HTMLCanvasElement | null | undefined, i: number, size: number, turn: boolean): void => {
      if (!img) return;
      if (!turn) return void c.drawImage(img, x[i]! - size, y[i]! - size, size * 2, size * 2);
      c.save();
      c.translate(x[i]!, y[i]!);
      // Rolled as far as it has gone across.
      c.rotate(x[i]! / r + i);
      c.drawImage(img, -size, -size, size * 2, size * 2);
      c.restore();
    };
    // Trails for the leader and the backed marbles.
    const followed = [...backers.map((b) => [b.marble, b.colour] as const), [race.leader, '#ffffff'] as const];
    for (const [i, colour] of followed) {
      const trail = trails.get(i) ?? [];
      trail.push([x[i]!, y[i]!]);
      if (trail.length > 16) trail.shift();
      trails.set(i, trail);
      c.strokeStyle = colour;
      c.lineCap = 'round';
      for (let k = 1; k < trail.length; k++) {
        const [ax, ay] = trail[k - 1]!;
        const [bx, by] = trail[k]!;
        if (Math.hypot(bx - ax, by - ay) > 60) continue;
        c.globalAlpha = (k / trail.length) * 0.45;
        c.lineWidth = (k / trail.length) * r * 1.6;
        c.beginPath();
        c.moveTo(ax, ay);
        c.lineTo(bx, by);
        c.stroke();
      }
    }
    c.globalAlpha = 1;
    const turning = count <= 250;
    for (let i = 0; i < count; i++) {
      if (!near(y[i]!)) continue;
      stamp(balls[i % HUES], i, r, turning);
      if (turning) stamp(shine, i, r, false);
    }
    c.textAlign = 'center';
    if (count <= 30) {
      c.font = `900 ${r}px system-ui, sans-serif`;
      c.fillStyle = '#fff';
      c.strokeStyle = 'rgba(0,0,0,0.7)';
      c.lineWidth = 2.5;
      for (let i = 0; i < count; i++) {
        c.strokeText(String(i + 1), x[i]!, y[i]! + r * 0.36);
        c.fillText(String(i + 1), x[i]!, y[i]! + r * 0.36);
      }
    }
    for (const { marble: i, label, colour } of backers) {
      if (!own.has(colour)) own.set(colour, sprite(colour, false));
      const big = Math.max(r, 7 / scale);
      stamp(own.get(colour), i, big, false);
      stamp(shine, i, big, false);
      ring(x[i]!, y[i]!, big + 3 / scale, '#fff', 2.5 / scale);
      c.fillStyle = colour;
      c.strokeStyle = 'rgba(0,0,0,0.85)';
      c.lineWidth = 4 / scale;
      c.font = `900 ${15 / scale}px system-ui, sans-serif`;
      c.strokeText(`${label} ▼`, x[i]!, y[i]! - big - 9 / scale);
      c.fillText(`${label} ▼`, x[i]!, y[i]! - big - 9 / scale);
    }
  }

  function scoreboard(race: Race, backers: readonly Backer[], banner: string): void {
    const c = g!;
    c.setTransform(1, 0, 0, 1, 0, 0);
    const edge = c.createRadialGradient(WIDE / 2, HIGH / 2, HIGH * 0.45, WIDE / 2, HIGH / 2, HIGH * 0.85);
    edge.addColorStop(0, 'rgba(0,0,0,0)');
    edge.addColorStop(1, 'rgba(0,0,0,0.6)');
    c.fillStyle = edge;
    c.fillRect(0, 0, WIDE, HIGH);
    // The first five.
    const top: number[] = [];
    for (let i = 0; i < race.count; i++) {
      let at = top.length;
      while (at > 0 && race.y[top[at - 1]!]! < race.y[i]!) at--;
      if (at < 5) {
        top.splice(at, 0, i);
        if (top.length > 5) top.pop();
      }
    }
    c.textAlign = 'left';
    c.font = '800 17px system-ui, sans-serif';
    c.fillStyle = 'rgba(0,0,0,0.55)';
    c.fillRect(12, 12, 168, 14 + top.length * 26);
    top.forEach((i, place) => {
      const backer = backers.find((b) => b.marble === i);
      const img = backer ? own.get(backer.colour) : balls[i % HUES];
      if (img) c.drawImage(img, 44, 21 + place * 26, 18, 18);
      c.fillStyle = place === 0 ? '#ffd75e' : '#fff';
      c.fillText(`${place + 1}`, 22, 36 + place * 26);
      c.fillStyle = backer?.colour ?? '#fff';
      c.fillText(backer?.label ?? `No. ${i + 1}`, 70, 36 + place * 26);
    });
    // How far down the course: the leader, and each backer.
    c.fillStyle = 'rgba(0,0,0,0.55)';
    c.fillRect(WIDE - 26, 14, 12, HIGH - 28);
    const mark = (y: number, colour: string, size: number): void => {
      c.fillStyle = colour;
      c.beginPath();
      c.arc(WIDE - 20, 14 + Math.max(0, Math.min(1, y / race.finish)) * (HIGH - 28), size, 0, Math.PI * 2);
      c.fill();
    };
    mark(race.y[race.leader]!, '#fff', 8);
    for (const b of backers) mark(race.y[b.marble]!, b.colour, 6);
    if (!banner) return;
    c.textAlign = 'center';
    c.font = `900 ${banner.length > 14 ? 54 : 130}px system-ui, sans-serif`;
    c.lineWidth = 12;
    c.strokeStyle = 'rgba(0,0,0,0.85)';
    c.strokeText(banner, WIDE / 2, HIGH / 2, WIDE - 80);
    const gold = c.createLinearGradient(0, HIGH / 2 - 60, 0, HIGH / 2 + 20);
    gold.addColorStop(0, '#fff6c8');
    gold.addColorStop(1, '#f5a514');
    c.fillStyle = gold;
    c.fillText(banner, WIDE / 2, HIGH / 2, WIDE - 80);
  }

  let was = 0;
  return {
    shows(y) {
      if (camera === null || !shown) return true;
      const view = HIGH / (WIDE / shown.width);
      return y > camera - 40 && y < camera + view + 40;
    },
    paint(race, backers, banner = '') {
      if (!g) return;
      if (race !== shown) {
        shown = race;
        camera = null;
        sparks = [];
        trails.clear();
      }
      const scale = WIDE / race.width;
      const view = HIGH / scale;
      const want = Math.max(-view * 0.45, Math.min(race.finish - view * 0.66, race.y[race.leader]! - view * 0.55));
      camera = camera === null ? want : camera + (want - camera) * 0.09;
      const from = camera;
      const near = (y: number, by = 40): boolean => y > from - by - 60 && y < from + view + by + 60;
      const now = Date.now();
      const dt = Math.min(0.05, (now - (was || now)) / 1000);
      was = now;
      for (const hit of race.hits.splice(0)) {
        if (near(hit.y)) burst(hit.x, hit.y, hit.kind === 'portal' ? 280 : hit.kind === 'spring' || hit.kind === 'boost' ? 80 : hit.kind === 'hammer' || hit.kind === 'cannon' ? 20 : hit.kind === 'saw' ? 200 : 320, hit.kind === 'portal' ? 14 : 8, 150);
      }
      backdrop(race, from, view);
      g.setTransform(scale, 0, 0, scale, 0, -from * scale);
      contraptions(race, near);
      if (near(race.finish, 80)) finishGate(race);
      marbles(race, backers, near, scale);
      for (const s of sparks) {
        s.life -= dt;
        s.vy += 260 * dt;
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        if (s.life <= 0) continue;
        g.globalAlpha = Math.min(1, s.life * 2);
        g.fillStyle = `hsl(${s.hue},100%,68%)`;
        g.fillRect(s.x - s.size / 2, s.y - s.size / 2, s.size, s.size);
      }
      g.globalAlpha = 1;
      sparks = sparks.filter((s) => s.life > 0);
      scoreboard(race, backers, banner);
    },
    celebrate(race) {
      for (let k = 0; k < 8; k++) burst((race.width * (k + 0.5)) / 8, race.finish - 40, k * 45, 30, 260);
    },
  };
}
