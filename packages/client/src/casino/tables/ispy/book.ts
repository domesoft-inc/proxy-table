// The I Spy table: a great picture book that everyone round it looks into.
import * as THREE from 'three';
import { SPY_PAGES } from '@proxytable/shared/tables';
import { button, make } from '../../../progress/ui.js';
import { WOOD, paint } from '../../floor/kit.js';
import { fitText, painted } from '../../floor/paint.js';
import { deal, rise } from '../../sound.js';
import type { Thing, V3 } from '../pieces.js';
import { COLOURS, box3, onTilted, tilted, type Part, type Seen, type TableSet } from '../set.js';
import { TOP, group3, halo, printed, rounded, squareTable } from '../wares.js';
import { BOOKS, PAGE_H, PAGE_W, findAt, findsOf, layOut, type Lying } from './pages.js';

interface View { book: number; page: number; count: number; found: (number | null)[]; pages: number[] }
const W = 1.42;
const H = (W * PAGE_H) / PAGE_W;
const AT: V3 = [0, TOP + 0.37, -0.05];
const TILT: V3 = [0.85, 0, 0];

/** What the things lie on. */
function ground(g: CanvasRenderingContext2D, what: string): void {
  const [kind = '', colour = '#888888'] = what.split(' ');
  const shade = (dark: number): string => `rgba(0, 0, 0, ${dark})`;
  const light = (a: number): string => `rgba(255, 255, 255, ${a})`;
  g.fillStyle = colour;
  g.fillRect(0, 0, PAGE_W, PAGE_H);
  const some = (n: number, each: (a: number, b: number, c: number, i: number) => void): void => {
    for (let i = 0; i < n; i++) each((Math.sin(i * 127.1) * 43758.5 % 1 + 1) % 1, (Math.sin(i * 311.7) * 24634.6 % 1 + 1) % 1, (Math.sin(i * 74.7) * 12345.6 % 1 + 1) % 1, i);
  };
  if (['wood', 'boards', 'crate'].includes(kind)) {
    const wide = kind === 'crate' ? 130 : 174;
    for (let y = 0; y < PAGE_H; y += wide) {
      g.fillStyle = shade(0.06 + ((y * 7) % 5) * 0.02);
      g.fillRect(0, y, PAGE_W, wide);
      g.fillStyle = shade(0.45);
      g.fillRect(0, y, PAGE_W, 6);
    }
    some(260, (a, b, c) => {
      g.fillStyle = shade(0.05 + c * 0.07);
      g.fillRect(a * PAGE_W, b * PAGE_H, 120 + c * 380, 3);
    });
  } else if (kind === 'grid' || kind === 'check') {
    const size = kind === 'grid' ? 80 : 130;
    for (let y = 0; y * size < PAGE_H; y++) for (let x = 0; x * size < PAGE_W; x++) {
      if (kind === 'check' && (x + y) % 2) {
        g.fillStyle = light(0.5);
        g.fillRect(x * size, y * size, size, size);
      } else if (kind === 'grid') {
        g.strokeStyle = light(0.5);
        g.lineWidth = 3;
        g.strokeRect(x * size, y * size, size, size);
      }
    }
  } else if (kind === 'shelf') {
    for (let y = 0; y < PAGE_H; y += 260) {
      const back = g.createLinearGradient(0, y, 0, y + 260);
      back.addColorStop(0, shade(0.6));
      back.addColorStop(1, shade(0.15));
      g.fillStyle = back;
      g.fillRect(0, y, PAGE_W, 260);
      g.fillStyle = colour;
      g.fillRect(0, y + 222, PAGE_W, 38);
      g.fillStyle = light(0.14);
      g.fillRect(0, y + 222, PAGE_W, 7);
    }
  } else if (['stars', 'night', 'dawn', 'rain'].includes(kind)) {
    const sky = g.createLinearGradient(0, 0, 0, PAGE_H);
    sky.addColorStop(0, shade(0.5));
    sky.addColorStop(1, kind === 'dawn' ? 'rgba(255, 225, 150, 0.7)' : light(0.1));
    g.fillStyle = sky;
    g.fillRect(0, 0, PAGE_W, PAGE_H);
    some(kind === 'dawn' ? 40 : 240, (a, b, c) => {
      g.fillStyle = light(0.3 + c * 0.5);
      if (kind === 'rain') g.fillRect(a * PAGE_W, b * PAGE_H, 2, 26 + c * 30);
      else {
        g.beginPath();
        g.arc(a * PAGE_W, b * PAGE_H, 1 + c * 3, 0, 7);
        g.fill();
      }
    });
  } else if (['sea', 'deep', 'kelp'].includes(kind)) {
    const water = g.createLinearGradient(0, 0, 0, PAGE_H);
    water.addColorStop(0, light(kind === 'deep' ? 0.1 : 0.35));
    water.addColorStop(1, shade(0.5));
    g.fillStyle = water;
    g.fillRect(0, 0, PAGE_W, PAGE_H);
    for (let i = 0; i < 9; i++) {
      g.fillStyle = light(0.05);
      g.beginPath();
      g.moveTo(i * 190, 0);
      g.lineTo(i * 190 + 80, 0);
      g.lineTo(i * 220 - 120, PAGE_H);
      g.lineTo(i * 220 - 330, PAGE_H);
      g.fill();
    }
    some(90, (a, b, c) => {
      g.strokeStyle = light(0.35);
      g.lineWidth = 2;
      g.beginPath();
      g.arc(a * PAGE_W, b * PAGE_H, 4 + c * 15, 0, 7);
      g.stroke();
    });
    if (kind === 'kelp') for (let i = 0; i < 26; i++) {
      g.strokeStyle = 'rgba(20, 110, 60, 0.6)';
      g.lineWidth = 22;
      g.beginPath();
      g.moveTo(i * 64, PAGE_H);
      g.bezierCurveTo(i * 64 + 70, 700, i * 64 - 70, 400, i * 64 + 20, (i * 97) % 300);
      g.stroke();
    }
  } else if (kind === 'road') {
    for (let y = 150; y < PAGE_H; y += 350) for (let x = 20; x < PAGE_W; x += 190) {
      g.fillStyle = light(0.8);
      g.fillRect(x, y, 100, 14);
    }
    some(900, (a, b, c) => {
      g.fillStyle = c > 0.5 ? light(0.08) : shade(0.12);
      g.fillRect(a * PAGE_W, b * PAGE_H, 4, 4);
    });
  } else if (['stone', 'cobble', 'cave'].includes(kind)) {
    for (let y = -1; y < 11; y++) for (let x = -1; x < 14; x++) {
      g.fillStyle = (x * 5 + y * 3) % 4 ? light(0.03 + ((x * 7 + y * 11 + 90) % 6) * 0.025) : shade(0.12);
      g.beginPath();
      g.roundRect(x * 124 + (y % 2) * 62 + 4, y * 102 + 4, 116, 94, 34);
      g.fill();
    }
  } else if (kind === 'dots') some(70, (a, b, c, i) => {
    g.fillStyle = `hsla(${(i * 53) % 360}, 80%, 65%, 0.4)`;
    g.beginPath();
    g.arc(a * PAGE_W, b * PAGE_H, 50 + c * 50, 0, 7);
    g.fill();
  });
  else {
    // Cloth, paper, grass, sand and the like: a weave, and soft folds.
    some(2200, (a, b, c) => {
      g.fillStyle = c > 0.5 ? light(0.07) : shade(0.08);
      g.fillRect(a * PAGE_W, b * PAGE_H, kind === 'grass' ? 4 : 7, kind === 'grass' ? 26 : 5);
    });
    some(9, (a, b, c) => {
      const fold = g.createRadialGradient(a * PAGE_W, b * PAGE_H, 10, a * PAGE_W, b * PAGE_H, 260 + c * 200);
      fold.addColorStop(0, c > 0.5 ? light(0.16) : shade(0.2));
      fold.addColorStop(1, 'rgba(0, 0, 0, 0)');
      g.fillStyle = fold;
      g.fillRect(0, 0, PAGE_W, PAGE_H);
    });
  }
}
function spread(book: number, nth: number): THREE.Texture {
  return painted(PAGE_W, PAGE_H, (g) => {
    const page = BOOKS[book]!.pages[nth]!;
    ground(g, page.ground);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    for (const { sign, x, y, size, turn, item } of layOut(book, nth)) {
      g.save();
      g.translate(x, y);
      g.rotate(turn);
      g.shadowColor = 'rgba(0, 0, 0, 0.6)';
      g.shadowBlur = 9;
      g.shadowOffsetX = 4;
      g.shadowOffsetY = 7;
      g.fillStyle = '#1a1420';
      // Some lie deeper in the heap than others.
      g.globalAlpha = item < 0 && size < 74 ? 0.88 : 1;
      g.font = `${Math.round(size)}px "Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", sans-serif`;
      g.fillText(sign, 0, 0);
      g.restore();
    }
    // The fold between the two pages.
    const fold = g.createLinearGradient(PAGE_W / 2 - 70, 0, PAGE_W / 2 + 70, 0);
    fold.addColorStop(0, 'rgba(0, 0, 0, 0)');
    fold.addColorStop(0.5, 'rgba(0, 0, 0, 0.42)');
    fold.addColorStop(1, 'rgba(0, 0, 0, 0)');
    g.fillStyle = fold;
    g.fillRect(PAGE_W / 2 - 70, 0, 140, PAGE_H);
  });
}
let known: { key: string; lying: Lying[] } = { key: '', lying: [] };
const lyingOn = (book: number, page: number): Lying[] => {
  const key = `${book} ${page}`;
  if (known.key !== key) known = { key, lying: layOut(book, page) };
  return known.lying;
};
const places = (seat: number): number => [0, -1, 1, 1.5][seat] ?? 0;
export const ISPY_SET: TableSet<View> = {
  kind: 'ispy',
  build(kit) {
    squareTable(kit, 2.1, 1.1, '#3a2a5a', [[0, 1], [-1, 1], [1, 1], [1.55, -0.05]]);
    // The stand that holds the book up.
    const back = kit.box(W + 0.14, 0.04, H + 0.1, WOOD, ...tilted(AT, TILT, 0, -0.045, 0));
    back.rotation.order = 'YXZ';
    back.rotation.x = TILT[0];
    for (const x of [-0.5, 0.5]) kit.box(0.05, 0.6, 0.05, WOOD, x, TOP + 0.3, -0.34);
    // The five books, on the corner of the table.
    BOOKS.forEach((b, i) => {
      const it = kit.box(0.34, 0.032, 0.24, paint(b.cover, 0.5), -0.84, TOP + 0.02 + i * 0.034, -0.3);
      it.rotation.y = Math.sin(i * 3) * 0.2;
    });
  },
  make(shape) {
    const [what, a = '0', b = '0'] = shape.split(':');
    if (what === '~page') {
      const sheet = new THREE.Mesh(new THREE.PlaneGeometry(W, H), printed(spread(Number(a), Number(b)), 0.34));
      sheet.rotation.x = -Math.PI / 2;
      sheet.userData.own = true;
      return new THREE.Group().add(sheet, group3(({ box }) => {
        for (const way of [-1, 1]) box(W / 2 - 0.004, 0.024, H + 0.012, paint('#fbf6ea', 0.7, 0), way * (W / 4), -0.014, 0);
      }));
    }
    if (what === 'name') return group3(({ to }) => {
      const book = BOOKS[Number(a)]!;
      const label = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 0.11), printed(painted(1180, 100, (g) => {
        rounded(g, 0, 0, 1180, 100, 0, book.cover);
        g.fillStyle = book.ink;
        fitText(g, `I SPY: ${book.name.toUpperCase()} · ${book.pages[Number(b)]!.name}`, 590, 52, 1120, 62);
      }), 0.3));
      label.rotation.x = -Math.PI / 2;
      to.add(label);
    });
    return halo(0.055, COLOURS[Number(a)]!);
  },
  things(s) {
    const { book, page, found } = s?.v ?? { book: 0, page: 0, found: [] as (number | null)[] };
    const out: Thing[] = [
      { id: 'page', shape: `~page:${book}:${page}`, at: AT, turn: TILT },
      { id: 'name', shape: `name:${book}:${page}`, at: tilted(AT, TILT, 0, 0.004, -H / 2 - 0.07), turn: TILT },
    ];
    for (const it of lyingOn(book, page)) {
      const by = it.item < 0 ? null : found[it.item];
      if (by !== null && by !== undefined) out.push({ id: `f${book} ${page} ${it.item}`, shape: `ring:${by}`, at: tilted(AT, TILT, (it.x / PAGE_W - 0.5) * W, 0.006, (it.y / PAGE_H - 0.5) * H), turn: TILT });
    }
    return out;
  },
  hit(s, ray) {
    if (s.seat === null) return null;
    const p = onTilted(ray, AT, TILT);
    if (!p || Math.abs(p.x) > W / 2 || Math.abs(p.z) > H / 2) return null;
    return {
      key: 'page',
      act() {
        const item = findAt(lyingOn(s.v.book, s.v.page), (p.x / W + 0.5) * PAGE_W, (p.z / H + 0.5) * PAGE_H);
        if (item < 0) s.tell('That is not one of them. Keep looking!');
        else if (s.v.found[item] === null) s.play({ do: 'found', item });
      },
    };
  },
  bar(s) {
    if (s.seat === null) return [];
    const { book, page, found, pages } = s.v;
    const it = BOOKS[book]!.pages[page]!;
    const riddle = make('p', 'ct-riddle');
    let nth = 0;
    for (const part of it.riddle.split(/(\[[^\]]+\])/)) {
      if (!part.startsWith('[')) riddle.append(part);
      else {
        riddle.append(make('b', found[nth] === null ? '' : 'found', part.slice(1).split('|')[0]!));
        nth++;
      }
    }
    const turn = make('div', 'ct-bar');
    const go = (label: string, to: number): void => {
      const b = button('st-btn', label, () => s.play({ do: 'page', page: to }));
      b.disabled = to < 0 || to >= SPY_PAGES;
      turn.append(b);
    };
    go('← Page back', page - 1);
    turn.append(make('span', '', `Page ${page + 1} of ${SPY_PAGES}: ${found.filter((f) => f !== null).length} of ${findsOf(it).length} found`));
    go('Next page →', page + 1);
    const shelf = make('div', 'ct-bar');
    shelf.append(...BOOKS.map((b, i) => {
      const el = button('st-btn ct-small', i === book ? `${b.name} (${pages.reduce((x, y) => x + y, 0)} of ${SPY_PAGES * 8})` : b.name, () => s.play({ do: 'book', book: i }));
      el.setAttribute('aria-pressed', String(i === book));
      return el;
    }));
    return [riddle, turn, shelf] satisfies Part[];
  },
  score: (s, i) => `${s.v.found.filter((f) => f === i).length} on this page`,
  words: (s: Seen<View>) => (s.v.found.every((f) => f !== null) ? 'All found! Turn the page.' : 'Find the things in the riddle and click them'),
  view(s) {
    const book = [-1, 1].flatMap((x) => [-H / 2 - 0.12, H / 2].map((z) => new THREE.Vector3(...tilted(AT, TILT, (x * W) / 2, 0, z))));
    if (s.angle === 'near') return { points: book, way: new THREE.Vector3(0, Math.cos(TILT[0]), Math.sin(TILT[0])) };
    return { points: [...book, ...box3(-1, 1, TOP, TOP, -0.4, 0.5)], eye: new THREE.Vector3(places(s.seat ?? 0) * 0.5, 1.7, 1.35) };
  },
  angles: ['seat', 'near'],
  // The fourth sits at the end.
  place: (seat) => (seat === 3 ? { x: 1.6, z: -0.05, yaw: Math.PI / 2 } : { x: places(seat), z: 1.05, yaw: 0 }),
  rules: ['Read the riddle and find the eight things it names in the picture. Click each one. Everyone at the table looks at the same page and can find things.', 'There are five books with ten pages each. Turn the pages and change the book whenever you like; what you have found stays found.'],
  sound(before, now) {
    if (now.v.count !== before.v.count) rise(now.v.found.filter((f) => f !== null).length);
    else deal(1);
  },
};
