// Ogre Stomp on its machine: the reels, the buildings, the bonus wheel and the jackpots, painted on
// the glass for whoever plays and whoever looks on.
import * as THREE from 'three';
import { ANVIL, JACKPOTS, OGRE_CELLS, OGRE_REELS, OGRE_ROWS, OGRE_SYMBOLS, WHEEL } from '@proxytable/shared';
import { ART, BUILDINGS, FIRST_STOP_MS, NEXT_STOP_MS, WEDGE_COLOURS, WEDGE_NAMES, WHEEL_MS, openOgre, type OgreLook } from '../ogre.js';
import { n } from '../room.js';
import { flat } from './flat.js';
import { bezier, spray } from './motion.js';
import { fitText } from './paint.js';
import { isNumbers, live, straightOn, type Stand } from './play.js';
import { art, screenOn, smeared } from './screen.js';

const W = 2048;
const PASSING = 14;
const roll = bezier(0.2, 0.7, 0.3, 1.05);
const turn = bezier(0.15, 0.65, 0.1, 1);

function readLook(raw: object | null): OgreLook | null {
  const l = (raw ?? {}) as Partial<Record<keyof OgreLook, unknown>>;
  if (!isNumbers(l.grid, OGRE_CELLS) || l.grid.some((s) => !OGRE_SYMBOLS[s])) return null;
  const words = Array.isArray(l.words) ? l.words : null;
  return {
    grid: l.grid,
    roll: Number(l.roll) || 0,
    pace: Number(l.pace) || 0,
    hits: isNumbers(l.hits) ? l.hits : [],
    levels: isNumbers(l.levels) ? l.levels : [],
    prizes: Array.isArray(l.prizes) ? l.prizes.filter((p): p is [number, number] => isNumbers(p, 2)).slice(0, 40) : [],
    words: words ? [String(words[0]).slice(0, 40), String(words[1]).slice(0, 80)] : null,
    wheel: typeof l.wheel === 'number' && WHEEL[l.wheel] ? l.wheel : null,
    bonus: String(l.bonus ?? '').slice(0, 40),
    bet: Number(l.bet) || 0,
    total: Number(l.total) || 0,
  };
}

export function ogreStand(group: THREE.Group, glass: THREE.Group, w: number, h: number, idle: (on: boolean) => void): Stand {
  const H = Math.round((W * h) / w);
  const CELL = Math.floor((H - 24) / OGRE_ROWS);
  const X = (W - CELL * OGRE_REELS) / 2;
  const Y = (H - CELL * OGRE_ROWS) / 2;
  const mesh = live(new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial()));
  mesh.position.z = 0.055;
  mesh.visible = false;
  glass.add(mesh);
  const rolls = spray(group, new THREE.Vector3(0, 0.75, 0.6));

  let was: OgreLook | null = null;
  let now: OgreLook | null = null;
  let before: readonly number[] = [];
  let into = 99;
  let wheeling = 99;
  let clock = 0;

  const symbol = (g: CanvasRenderingContext2D, s: number, x: number, y: number): boolean => {
    const ground = g.createLinearGradient(0, y, 0, y + CELL);
    ground.addColorStop(0, s === ANVIL ? '#5a3a08' : '#2c3a22');
    ground.addColorStop(1, '#10160c');
    g.fillStyle = ground;
    g.fillRect(x + 2, y + 2, CELL - 4, CELL - 4);
    return art(g, ART[s]!, x + CELL * 0.08, y + CELL * 0.08, CELL * 0.84, CELL * 0.84);
  };

  const screen = screenOn<OgreLook>(mesh, W, H, (g, look, dt) => {
    into += dt;
    wheeling += dt;
    clock += dt;
    let ready = true;
    let moving = false;
    g.fillStyle = look.bonus ? '#3a0d2a' : '#0f1a0b';
    g.fillRect(0, 0, W, H);

    // ---- the reels
    g.save();
    g.beginPath();
    g.rect(X, Y, CELL * OGRE_REELS, CELL * OGRE_ROWS);
    g.clip();
    for (let r = 0; r < OGRE_REELS; r++) {
      const x = X + r * CELL;
      const ms = (FIRST_STOP_MS + NEXT_STOP_MS * r) * look.pace;
      const part = ms ? Math.min(1, (into * 1000) / ms) : 1;
      const last = ms ? Math.min(1, Math.max(0, (into - dt) * 1000) / ms) : 1;
      if (part < 1) moving = true;
      // The new three at the top of a strip, what goes by, and the old three at its foot.
      const passing = part < 1 ? PASSING + 4 * r : 0;
      const down = (at: number): number => (part < 1 ? (passing + OGRE_ROWS) * (1 - roll(at)) : 0);
      smeared(g, down(last), down(part), (from) => {
        for (let k = Math.max(0, Math.floor(from)); k < Math.floor(from) + OGRE_ROWS + 1; k++) {
          const s = k < OGRE_ROWS ? look.grid[r * OGRE_ROWS + k] : k < OGRE_ROWS + passing ? (k * 7 + r * 5 + look.roll) % ANVIL : before[r * OGRE_ROWS + k - OGRE_ROWS - passing];
          if (s !== undefined && !symbol(g, s, x, Y + (k - from) * CELL)) ready = false;
        }
      });
    }
    g.restore();

    const at = (c: number): [number, number] => [X + Math.floor(c / OGRE_ROWS) * CELL, Y + (c % OGRE_ROWS) * CELL];
    if (!moving) {
      look.levels.forEach((level, c) => {
        const what = BUILDINGS[level - 1];
        if (!what || c >= OGRE_CELLS) return;
        const [x, y] = at(c);
        g.fillStyle = 'rgba(10, 6, 2, 0.6)';
        g.fillRect(x, y, CELL, CELL);
        if (!art(g, what, x + 8, y + 8, CELL - 16, CELL - 16)) ready = false;
      });
      if (look.hits.length) moving = true;
      g.lineWidth = 12;
      g.strokeStyle = `rgba(255, 215, 94, ${0.6 + 0.4 * Math.sin(clock * 9)})`;
      for (const c of look.hits) if (c < OGRE_CELLS) g.strokeRect(at(c)[0] + 8, at(c)[1] + 8, CELL - 16, CELL - 16);
      for (const [c, win] of look.prizes) {
        const [x, y] = at(c);
        g.fillStyle = 'rgba(0, 0, 0, 0.7)';
        g.fillRect(x + 10, y + CELL * 0.62, CELL - 20, CELL * 0.28);
        g.fillStyle = '#ffe58a';
        fitText(g, n(win), x + CELL / 2, y + CELL * 0.77, CELL - 40, 52);
      }
    }

    // ---- the jackpots at one side, the round's win at the other
    const side = X - 40;
    (['grand', 'major', 'minor', 'mini'] as const).forEach((name, i) => {
      const high = (H - 40) / 4;
      const y = 20 + i * high;
      g.fillStyle = WEDGE_COLOURS[name];
      g.beginPath();
      g.roundRect(20, y, side, high - 14, 20);
      g.fill();
      g.fillStyle = '#ffffff';
      fitText(g, name.toUpperCase(), 20 + side / 2, y + high * 0.24, side - 40, 40);
      fitText(g, n(JACKPOTS[name] * look.bet), 20 + side / 2, y + high * 0.6, side - 40, 68);
    });
    const right = W - 20 - side;
    g.fillStyle = '#050a03';
    g.beginPath();
    g.roundRect(right, 20, side, H - 40, 20);
    g.fill();
    g.fillStyle = '#8dff4a';
    fitText(g, look.bonus || 'OGRE STOMP', right + side / 2, 90, side - 40, 54);
    g.fillStyle = '#ffd23f';
    fitText(g, look.total ? 'WIN' : 'BET', right + side / 2, H * 0.42, side - 40, 72);
    fitText(g, n(look.total || look.bet), right + side / 2, H * 0.64, side - 40, 130);

    // ---- the bonus wheel and the banners, over it all
    if (look.wheel !== null) {
      g.fillStyle = 'rgba(6, 3, 10, 0.82)';
      g.fillRect(X, 0, CELL * OGRE_REELS, H);
      const step = (Math.PI * 2) / WHEEL.length;
      const part = Math.min(1, (wheeling * 1000) / WHEEL_MS);
      if (part < 1) moving = true;
      const radius = H / 2 - 30;
      g.save();
      g.translate(W / 2, H / 2 + 8);
      g.rotate((Math.PI * 12 - (look.wheel + 0.5) * step) * turn(part));
      WHEEL.forEach(({ wedge }, i) => {
        g.beginPath();
        g.moveTo(0, 0);
        g.arc(0, 0, radius, i * step - Math.PI / 2, (i + 1) * step - Math.PI / 2);
        g.fillStyle = WEDGE_COLOURS[wedge];
        g.fill();
        g.save();
        g.rotate((i + 0.5) * step - Math.PI / 2);
        g.fillStyle = '#fff';
        fitText(g, WEDGE_NAMES[wedge], radius * 0.64, 0, radius * 0.6, 40);
        g.restore();
      });
      g.restore();
      g.fillStyle = '#ffffff';
      g.beginPath();
      g.moveTo(W / 2 - 26, 0);
      g.lineTo(W / 2 + 26, 0);
      g.lineTo(W / 2, 60);
      g.fill();
    }
    if (look.words) {
      g.fillStyle = 'rgba(6, 3, 10, 0.86)';
      g.fillRect(X, H * 0.2, CELL * OGRE_REELS, H * 0.6);
      g.fillStyle = '#ffd23f';
      fitText(g, look.words[0], W / 2, H * 0.42, CELL * OGRE_REELS - 80, 130);
      g.fillStyle = '#ffffff';
      fitText(g, look.words[1], W / 2, H * 0.65, CELL * OGRE_REELS - 80, 58);
    }
    return moving || !ready;
  });

  return {
    show(raw) {
      was = now;
      now = readLook(raw);
      idle(!now);
      if (now && now.roll !== was?.roll) {
        before = was?.grid ?? now.grid;
        into = was ? 0 : 99;
      }
      if (now && now.wheel !== null && was?.wheel !== now.wheel) wheeling = was ? 0 : 99;
      if (now?.words?.[0].includes('WIN') || now?.words?.[0].includes('JACKPOT')) rolls.go(90);
      screen.show(now);
    },
    move(dt, away) {
      rolls.move(dt);
      screen.move(dt, away);
    },
    sit: (host) => flat(host, openOgre, () => ({
      view: () => straightOn(glass, w, h, host.aspect(), host.below(), 1.25),
      stand: () => ({ x: -0.7, z: 1.5, yaw: -0.35 }),
    })),
  };
}
