// Minesweeper on the arcade machine's own screen: the field and its buttons are painted on it, for
// whoever plays and whoever looks on, and the pointer presses what it points at.
import * as THREE from 'three';
import { MINE_SIZES } from '@proxytable/shared';
import { make } from '../../progress/ui.js';
import { motionLevel } from '../../ui/motion.js';
import { mineGame, type MineGame } from '../mineGame.js';
import { n } from '../room.js';
import { fitText, painted } from './paint.js';
import { num, straightOn, type Host, type Played, type Stand } from './play.js';

/** The screen's dots. The field is a square in the middle, its buttons at both sides. */
const W = 2048;
const FIELD = 1290;
const X = (W - FIELD) / 2;
const SIDE = X - 60;
const COLOURS = ['', '#1d4ed8', '#15803d', '#dc2626', '#6d28d9', '#92400e', '#0e7490', '#111111', '#555555'];

/** What can be seen of a game: a letter for each place, and nothing of what is still shut. */
interface MineLook {
  side: number;
  /** '.' shut, 'F' a flag, '0' to '8' open, 'X' the mine that went off, '*' another mine. */
  cells: string;
  left: number;
  flagging: boolean;
}

function lookOf(game: MineGame): MineLook {
  const { field, open, flags, over, size } = game;
  const cells = open.map((is, at) => {
    const mine = !!field?.mines[at];
    if (is) return mine ? 'X' : String(field!.counts[at]);
    if (flags.has(at) || (mine && over === 'won')) return 'F';
    return mine && over === 'lost' ? '*' : '.';
  }).join('');
  return { side: size.side, cells, left: size.mines - flags.size, flagging: game.flagging };
}

function readLook(raw: object | null): MineLook | null {
  const { side, cells, left, flagging } = (raw ?? {}) as Partial<MineLook>;
  if (!MINE_SIZES.some((s) => s.side === side) || typeof cells !== 'string' || cells.length !== side! * side! || /[^.F0-8X*]/.test(cells)) return null;
  return { side: side!, cells, left: num(left), flagging: !!flagging };
}

interface Key {
  x: number;
  y: number;
  w: number;
  h: number;
  words: (look: MineLook) => string;
  small?: (look: MineLook) => string;
  on?: (look: MineLook) => boolean;
  press?: (game: MineGame) => void;
}

export function minesStand(screen: THREE.Mesh, w: number, h: number): Stand {
  const H = Math.round((W * h) / w);
  const Y = (H - FIELD) / 2;
  const idle = screen.material;
  let look: MineLook | null = null;
  let dirty = false;
  /** Made when someone first plays. */
  let painting: { g: CanvasRenderingContext2D; texture: THREE.Texture; material: THREE.Material } | null = null;

  const keys: Key[] = [
    ...MINE_SIZES.map((s, i): Key => ({ x: 30, y: Y + i * 262, w: SIDE, h: 242, words: () => `${s.side}×${s.side}`, small: () => `pays ${n(s.pays)}`, on: (l) => l.side === s.side, press: (game) => game.start(s.id) })),
    { x: W - 30 - SIDE, y: Y, w: SIDE, h: 330, words: (l) => n(l.left), small: () => 'mines left' },
    { x: W - 30 - SIDE, y: Y + 480, w: SIDE, h: 330, words: () => 'FLAG', small: (l) => (l.flagging ? 'on' : 'off'), on: (l) => l.flagging, press: (game) => game.toggleFlagging() },
    { x: W - 30 - SIDE, y: Y + 960, w: SIDE, h: 330, words: () => 'NEW', small: () => 'game', press: (game) => game.start(game.size.id) },
  ];

  function flag(g: CanvasRenderingContext2D, x: number, y: number, s: number): void {
    g.fillStyle = '#16181d';
    g.fillRect(x + s * 0.28, y + s * 0.16, s * 0.09, s * 0.68);
    g.fillStyle = '#e11d48';
    g.beginPath();
    g.moveTo(x + s * 0.37, y + s * 0.16);
    g.lineTo(x + s * 0.82, y + s * 0.35);
    g.lineTo(x + s * 0.37, y + s * 0.54);
    g.fill();
  }

  function paint(g: CanvasRenderingContext2D, now: MineLook): void {
    g.fillStyle = '#0a1420';
    g.fillRect(0, 0, W, H);
    for (const k of keys) {
      const on = k.on?.(now);
      g.fillStyle = on ? '#ffb52e' : k.press ? '#22344c' : '#050a10';
      g.beginPath();
      g.roundRect(k.x, k.y, k.w, k.h, 28);
      g.fill();
      g.strokeStyle = k.press ? '#ffb52e' : '#3b4554';
      g.lineWidth = 6;
      g.stroke();
      g.fillStyle = on ? '#241300' : k.press ? '#fff4d6' : '#ff4a4a';
      fitText(g, k.words(now), k.x + k.w / 2, k.y + k.h * 0.4, k.w - 40, 92);
      if (k.small) fitText(g, k.small(now), k.x + k.w / 2, k.y + k.h * 0.76, k.w - 40, 46);
    }
    const { side, cells } = now;
    const s = FIELD / side;
    const edge = Math.max(1, s * 0.08);
    g.fillStyle = '#7d8a9c';
    g.fillRect(X - 8, Y - 8, FIELD + 16, FIELD + 16);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = `900 ${s * 0.7}px system-ui, sans-serif`;
    [...cells].forEach((what, at) => {
      const x = X + (at % side) * s;
      const y = Y + Math.floor(at / side) * s;
      if (what === 'X' || (what >= '0' && what <= '8')) {
        g.fillStyle = what === 'X' ? '#ff5a3c' : '#f4ecd8';
        g.fillRect(x + 0.5, y + 0.5, s - 1, s - 1);
        if (what > '0' && what <= '8') {
          g.fillStyle = COLOURS[Number(what)]!;
          g.fillText(what, x + s / 2, y + s * 0.54);
        }
      } else {
        g.fillStyle = '#f4f7fb';
        g.fillRect(x + 0.5, y + 0.5, s - 1, s - 1);
        g.fillStyle = '#8b98aa';
        g.fillRect(x + edge, y + edge, s - edge - 0.5, s - edge - 0.5);
        g.fillStyle = '#c3ccd8';
        g.fillRect(x + edge, y + edge, s - edge * 2, s - edge * 2);
      }
      if (what === 'X' || what === '*') {
        g.fillStyle = '#16181d';
        g.beginPath();
        g.arc(x + s / 2, y + s / 2, s * 0.3, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = '#aab4c4';
        g.beginPath();
        g.arc(x + s * 0.41, y + s * 0.4, s * 0.07, 0, Math.PI * 2);
        g.fill();
      } else if (what === 'F') flag(g, x, y, s);
    });
  }

  return {
    show(raw) {
      look = readLook(raw);
      dirty = !!look;
      if (!look) return void (screen.material = idle);
      if (!painting) {
        const texture = painted(W, H, () => {});
        painting = { g: (texture.image as HTMLCanvasElement).getContext('2d')!, texture, material: new THREE.MeshBasicMaterial({ map: texture, color: '#d9d9d9' }) };
      }
      screen.material = painting.material;
    },
    move() {
      if (dirty && look && painting) paint(painting.g, look);
      if (dirty && painting) painting.texture.needsUpdate = true;
      dirty = false;
    },
    sit: (host) => play(host, screen, { w, h, H, Y, keys }),
  };
}

function play(host: Host, screen: THREE.Mesh, { w, h, H, Y, keys }: { w: number; h: number; H: number; Y: number; keys: readonly Key[] }): Played {
  const said = make('p', 'cs-said');
  said.setAttribute('aria-live', 'polite');
  const panel = make('div');
  panel.append(said, make('p', 'cs-said cs-3d-hint', 'Click to open, right click to flag, wheel to look closer.'));

  // What the pointer is on, laid over the screen: cheaper than painting it all again.
  const mark = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color: '#ffe58a', transparent: true, opacity: 0.4, depthWrite: false }));
  mark.position.z = 0.002;
  mark.visible = false;
  screen.add(mark);

  let dirty = true;
  let shake = 0;
  const later = (): void => void (dirty = true);
  const game = mineGame({
    fresh: later,
    opened: later,
    marked: later,
    ended(won) {
      if (!won && motionLevel() === 'full') shake = 0.5;
      later();
    },
    say: (text) => void (said.textContent = text),
    draw: later,
  });

  /** What the pointer is on: a place in the field or a button, and where it is on the screen. */
  function under(): { at?: number; key?: Key; x: number; y: number; w: number; h: number } | null {
    const uv = host.on(screen)?.uv;
    if (!uv) return null;
    const x = uv.x * W;
    const y = (1 - uv.y) * H;
    const { side } = game.size;
    const s = FIELD / side;
    const col = Math.floor((x - X) / s);
    const row = Math.floor((y - Y) / s);
    if (col >= 0 && row >= 0 && col < side && row < side) return { at: row * side + col, x: X + col * s, y: Y + row * s, w: s, h: s };
    const key = keys.find((k) => k.press && x >= k.x && x <= k.x + k.w && y >= k.y && y <= k.y + k.h);
    return key ? { key, x: key.x, y: key.y, w: key.w, h: key.h } : null;
  }

  /** How near you lean in, and to where on the screen. */
  let zoom = 1;
  const lean = new THREE.Vector2();
  game.start(game.size.id);

  return {
    panel,
    view() {
      const view = straightOn(screen, w, h, host.aspect(), 0.12, 1.22);
      if (zoom > 1) {
        // Closer in, and over to the place leaned towards.
        const at = new THREE.Vector3(lean.x, lean.y, 0).applyQuaternion(screen.quaternion).add(screen.position);
        const away = view.from.clone().sub(view.to);
        view.to.lerp(at, 1 - 1 / zoom);
        view.from.copy(view.to).addScaledVector(away, 1 / zoom);
      }
      if (shake > 0) view.from.add(new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, 0).multiplyScalar(shake * 0.12));
      return view;
    },
    // To the left of it, for others to see past.
    stand: () => ({ x: -0.42, z: 1.35, yaw: -0.3 }),
    move(dt) {
      shake = Math.max(0, shake - dt);
      if (dirty) host.show(lookOf(game));
      dirty = false;
      const place = under();
      mark.visible = !!place && !(place.at !== undefined && (game.over || game.open[place.at]));
      if (!place) return;
      mark.scale.set((place.w / W) * w, (place.h / H) * h, 1);
      mark.position.x = ((place.x + place.w / 2) / W - 0.5) * w;
      mark.position.y = (0.5 - (place.y + place.h / 2) / H) * h;
    },
    press(e) {
      const place = under();
      if (!place) return;
      if (place.key) {
        if (e.button === 0) place.key.press?.(game);
      } else if (e.button === 2) game.mark(place.at!);
      else if (e.button === 0) game.press(place.at!);
    },
    wheel(e) {
      const uv = host.on(screen)?.uv;
      const next = Math.min(6, Math.max(1, zoom * (e.deltaY < 0 ? 1.25 : 0.8)));
      // The place under the pointer stays under it: the lean moves by what the zoom changes.
      if (uv && next > zoom) {
        const to = new THREE.Vector2((uv.x - 0.5) * w, (uv.y - 0.5) * h);
        lean.lerp(to, zoom === 1 ? 1 : 0.35);
      }
      zoom = next;
    },
    close() {
      screen.remove(mark);
      mark.geometry.dispose();
      (mark.material as THREE.Material).dispose();
    },
  };
}
