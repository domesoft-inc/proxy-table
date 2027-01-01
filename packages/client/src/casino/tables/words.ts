// Spellwright: bone letters on a board of runes.
import * as THREE from 'three';
import { LETTERS, RACK, SPELLS, runesOf, weigh, type Rune, type Spell, type Tile, type WordsView } from '@proxytable/shared/tables';
import { button, make } from '../../progress/ui.js';
import { GOLD, WOOD, paint } from '../floor/kit.js';
import { fitText, painted } from '../floor/paint.js';
import { clack, deny, register, rise, strike, tick, uncover } from '../sound.js';
import type { Thing, V3 } from './pieces.js';
import { COLOURS, box3, boxFrom, fromAbove, fromSeat, onLevel, ring, tag, type Part, type Seen, type TableSet } from './set.js';
import { TOP, group3, laid, printed, rounded, squareTable } from './wares.js';

const BOARD = 1.16;
const DECK = TOP + 0.032;
const WIDE = 1.82;
const turnOf = (seat: number, n: number): number => (n === 2 ? seat * Math.PI : (seat * Math.PI) / 2);
const yawOf = (s: Seen | null): number => (s ? turnOf(s.seat ?? 0, s.n) : 0);

const LOOK: Record<Rune, readonly [ground: string, ink: string, words: string, under: string]> = {
  0: ['#2f5a50', '#24483f', '', ''], 2: ['#5aa0c8', '#0c2b3e', '×2', 'LETTER'], 3: ['#2f62b8', '#e4efff', '×3', 'LETTER'], 4: ['#d98a5c', '#451a08', '×2', 'WORD'], 5: ['#b8303c', '#ffe9d8', '×3', 'WORD'],
};
function board(name: string, wide: number): THREE.Object3D {
  return group3((kit) => laid(kit, painted(1500, 1500, (g) => {
    const c = 1500 / wide;
    g.fillStyle = '#17302a';
    g.fillRect(0, 0, 1500, 1500);
    runesOf(name, wide).forEach((rune, i) => {
      const [x, y] = [(i % wide) * c, Math.floor(i / wide) * c];
      const [ground, ink, words, under] = LOOK[rune];
      rounded(g, x + 2.5, y + 2.5, c - 5, c - 5, 8, ground);
      if (!rune) {
        g.fillStyle = ink;
        g.beginPath();
        g.arc(x + c / 2, y + c / 2, c * 0.07, 0, 7);
        g.fill();
        return;
      }
      // Four small cuts round the edge, as on a rune stone.
      g.strokeStyle = ink;
      g.globalAlpha = 0.4;
      g.lineWidth = 3;
      g.strokeRect(x + 9, y + 9, c - 18, c - 18);
      g.globalAlpha = 1;
      g.fillStyle = ink;
      fitText(g, words, x + c / 2, y + c * 0.43, c * 0.7, c * 0.42);
      fitText(g, under, x + c / 2, y + c * 0.75, c * 0.72, c * 0.2);
    });
    // The middle: a star over whatever is there.
    const m = 750;
    rounded(g, m - c / 2 + 2.5, m - c / 2 + 2.5, c - 5, c - 5, 8, '#e0b040');
    g.fillStyle = '#5a2d08';
    g.beginPath();
    for (let k = 0; k < 16; k++) {
      const r = c * (k % 2 ? 0.17 : 0.4);
      g.lineTo(m + Math.cos((k * Math.PI) / 8) * r, m + Math.sin((k * Math.PI) / 8) * r);
    }
    g.fill();
  }), BOARD, BOARD, 0, 0, 0, 0.1));
}
const block = new THREE.BoxGeometry(1, 0.24, 1);
const BONE = paint('#dcc79a', 0.75, 0);
/** One square wide. */
function letter(c: string, look: string): THREE.Object3D {
  const wild = c === '?' || c < 'a';
  const face = c === '' ? BONE : printed(painted(160, 160, (g) => {
    g.fillStyle = look === 'new' ? '#ffe7a0' : look === 'last' ? '#f9dfa8' : '#f4e6c4';
    g.fillRect(0, 0, 160, 160);
    g.strokeStyle = 'rgba(120, 80, 30, 0.3)';
    g.lineWidth = 6;
    g.strokeRect(3, 3, 154, 154);
    g.fillStyle = wild ? '#a0303c' : '#2b1a10';
    if (c !== '?') {
      g.font = '700 116px Georgia, serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(c.toUpperCase(), c === 'q' || c === 'm' || c === 'w' ? 74 : 72, 84);
    }
    if (!wild) fitText(g, String(LETTERS[c]![0]), 136, 138, 40, 34);
  }), 0.3);
  const mesh = new THREE.Mesh(block, [BONE, BONE, face, BONE, BONE, BONE]);
  mesh.scale.set(0.93, 1, 0.93);
  mesh.position.y = 0.12;
  return new THREE.Group().add(mesh);
}

type Put = Tile & { i: number };
interface Ui { put?: Put[]; at?: number; down?: boolean; order?: number[]; swap?: number[] | null; spell?: Spell | undefined; conjure?: boolean; over?: number | null; rackWas?: string }
const ui = (s: Seen<WordsView>): Ui => s.ui as Ui;
/** The player's tiles and where they are to go, put right when the rack is another. */
function hand(s: Seen<WordsView>): Required<Pick<Ui, 'put' | 'order'>> {
  const u = ui(s);
  const now = s.v.rack.join('');
  if (u.rackWas !== now) Object.assign(u, { rackWas: now, put: [], at: undefined, swap: null, spell: undefined, conjure: false, order: s.v.rack.map((_, i) => i) });
  // A spell that is spent is not picked any more, even where the new tiles are the same letters.
  if (u.spell && !s.v.spells[s.seat!]?.includes(u.spell)) u.spell = undefined;
  // Somebody has laid where a word was being tried.
  if (u.put!.some((p) => s.v.cells[p.at] !== '.')) u.put = [];
  return { put: u.put!, order: u.order! };
}
const cellAt = (wide: number, i: number, yaw: number, up = 0): V3 => {
  const c = BOARD / wide;
  const { x, z } = ring(yaw, (Math.floor(i / wide) - (wide - 1) / 2) * c, ((i % wide) - (wide - 1) / 2) * c);
  return [x, DECK + up, z];
};
/** The next free square after the cursor. */
function onward(s: Seen<WordsView>, from: number): number | undefined {
  const { wide, cells } = s.v;
  const put = hand(s).put;
  const step = ui(s).down ? wide : 1;
  for (let i = from + step; i < cells.length && (step > 1 || i % wide); i += step) if (cells[i] === '.' && !put.some((p) => p.at === i)) return i;
  return undefined;
}
function tap(s: Seen<WordsView>, i: number): void {
  const u = ui(s);
  const { put } = hand(s);
  const c = s.v.rack[i]!;
  if (u.conjure) {
    if (c === '?') return deny();
    return s.play({ do: 'conjure', letter: c });
  }
  if (u.swap) {
    u.swap = u.swap.includes(i) ? u.swap.filter((x) => x !== i) : [...u.swap, i];
    tick();
    return s.again();
  }
  const had = put.find((p) => p.i === i);
  if (had) {
    u.put = put.filter((p) => p !== had);
    u.at = had.at;
  } else {
    // With no square picked, the first word starts left of the middle.
    if (u.at === undefined) {
      if (/[^.]/.test(s.v.cells)) {
        deny();
        return s.tell('First click the square where your word goes.');
      }
      u.at = (s.v.cells.length - 1) / 2 - 1;
    }
    put.push({ i, at: u.at, letter: c === '?' ? '' : c, ...(c === '?' ? { wild: true } : {}) });
    u.at = onward(s, u.at);
  }
  clack();
  s.again();
}
const SHELF = 0.725;
const rackAt = (k: number, n: number, yaw: number, size: number): { at: V3; turn: V3 } => {
  const { x, z } = ring(yaw, SHELF, (k - (n - 1) / 2) * size * 1.08);
  return { at: [x, TOP + 0.052, z], turn: [0.62, yaw, 0] };
};
const ready = (s: Seen<WordsView>): ReturnType<typeof weigh> | null => {
  const { put } = hand(s);
  return put.length ? (put.some((p) => !p.letter) ? 'Pick a letter for the blank.' : weigh(s.v, put)) : null;
};

export const WORDS_SET: TableSet<WordsView> = {
  kind: 'words',
  colours: COLOURS,
  keeps: true,
  build(kit) {
    squareTable(kit, WIDE, WIDE, '#3d2550', [[0, 1.24], [0, -1.24], [1.24, 0], [-1.24, 0]]);
  },
  make(shape) {
    if (shape.startsWith('tag:')) return tag(shape);
    const [what, a = '', b = ''] = shape.split(':');
    if (what === 'board') return board(a, Number(b));
    if (what === 'frame') return group3((kit) => {
      const half = BOARD / 2;
      kit.box(BOARD + 0.03, 0.03, BOARD + 0.03, paint('#14261f', 0.8, 0), 0, 0.015, 0);
      for (const side of [-1, 1]) {
        kit.box(BOARD + 0.09, 0.046, 0.034, WOOD, 0, 0.023, side * (half + 0.026));
        kit.box(0.034, 0.046, BOARD + 0.09, WOOD, side * (half + 0.026), 0.023, 0);
        for (const z of [-1, 1]) kit.cylinder(0.026, 0.026, 0.05, GOLD, side * (half + 0.026), 0.025, z * (half + 0.026), 20);
      }
    });
    if (what === 'rack') return group3((kit) => {
      kit.box(0.72, 0.02, 0.1, WOOD, 0, 0.01, 0);
      kit.box(0.72, 0.045, 0.014, WOOD, 0, 0.022, 0.05);
      const back = kit.box(0.72, 0.075, 0.014, WOOD, 0, 0.045, -0.035);
      back.rotation.x = -0.5;
    });
    if (what === 'bag') return group3((kit) => {
      kit.mesh(new THREE.LatheGeometry([[0.001, 0], [0.075, 0.004], [0.088, 0.045], [0.07, 0.1], [0.03, 0.125], [0.052, 0.155], [0.045, 0.155], [0.001, 0.13]].map(([x, y]) => new THREE.Vector2(x, y)), 24), paint('#7a2a6a', 0.9, 0), 0, 0, 0);
      const cord = kit.mesh(new THREE.TorusGeometry(0.032, 0.006, 8, 24), GOLD, 0, 0.124, 0);
      cord.rotation.x = Math.PI / 2;
    });
    if (what === 'cursor') return group3((kit) => {
      const ink = new THREE.MeshBasicMaterial({ color: '#7dff9a' });
      for (const side of [-1, 1]) {
        kit.box(1, 0.04, 0.09, ink, 0, 0.02, side * 0.455);
        kit.box(0.09, 0.04, 1, ink, side * 0.455, 0.02, 0);
      }
      const tip = new THREE.Shape();
      for (const [x, y] of [[-0.16, 0.24], [0.24, 0], [-0.16, -0.24]] as const) tip.lineTo(x, y);
      kit.mesh(new THREE.ShapeGeometry(tip), ink, 0, 0.03, 0).rotation.x = -Math.PI / 2;
    });
    return letter(a, b);
  },
  things(s) {
    const v = s?.v ?? null;
    const wide = v?.wide ?? 15;
    const yaw = yawOf(s);
    const size = BOARD / wide;
    const turn: V3 = [0, yaw, 0];
    const out: Thing[] = [{ id: 'frame', shape: 'frame', at: [0, TOP, 0] }, { id: 'board', shape: `board:${v?.board ?? 'star'}:${wide}`, at: [0, DECK, 0], turn }];
    if (!v || !s) return out;
    [...v.cells].forEach((c, i) => {
      if (c !== '.') out.push({ id: `c${i}`, shape: `tile:${c}:${v.last.includes(i) ? 'last' : ''}`, at: cellAt(wide, i, yaw), turn, size, from: cellAt(wide, i, yaw, 0.35), hop: 0, wait: Math.max(0, v.last.indexOf(i)) * 0.09 });
    });
    for (let seat = 0; seat < s.n; seat++) {
      const own = turnOf(seat, s.n);
      const p = ring(own, SHELF);
      out.push({ id: `r${seat}`, shape: 'rack', at: [p.x, TOP, p.z], turn: [0, own, 0] });
      if (seat === s.seat) continue;
      const shown = v.ends?.[seat];
      for (let k = 0; k < v.counts[seat]!; k++) out.push({ id: `o${seat}-${k}`, shape: `tile:${shown?.[k] ?? ''}:`, ...rackAt(k, v.counts[seat]!, own, 0.078), size: 0.078 });
      // Beside the rack, so that the board may fill the picture.
      const name = ring(own, SHELF, 0.56);
      const now = s.turn.includes(seat);
      out.push({ id: `n${seat}`, shape: `tag:${s.name(seat)}|${v.scores[seat]}|${now ? '#ffd23f' : COLOURS[seat]}|0.3${now ? '|now' : ''}`, at: [name.x, TOP + 0.1, name.z] });
    }
    const corner = ring(yaw, 0.74, 0.74);
    out.push({ id: 'bag', shape: 'bag', at: [corner.x, TOP, corner.z] }, { id: 'left', shape: `tag:${v.bag}|tiles left|#ffe9b0|0.17`, at: [corner.x, TOP + 0.24, corner.z] });
    if (s.seat === null) return out;
    const { put, order } = hand(s);
    const u = ui(s);
    const big = 0.084;
    order.forEach((i, k) => {
      const c = v.rack[i];
      if (c === undefined) return;
      const on = put.find((p) => p.i === i);
      const up = u.swap?.includes(i) ? 0.05 : 0;
      const place = rackAt(k, v.rack.length, yaw, big);
      out.push({
        id: `m${i}`, shape: `tile:${on?.wild && on.letter ? on.letter.toUpperCase() : c}:${on ? 'new' : ''}`, size: on ? size : big, ...(on ? { at: cellAt(wide, on.at, yaw, 0.002), turn } : { at: [place.at[0], place.at[1] + up, place.at[2]] as V3, turn: place.turn }),
        ...(s.phase === 'playing' ? { press: () => tap(s, i) } : {}),
      });
    });
    if (s.mine && u.at !== undefined && !u.swap) out.push({ id: 'cursor', shape: 'cursor', at: cellAt(wide, u.at, yaw, 0.002), turn: [0, yaw - (u.down ? Math.PI / 2 : 0), 0], size, quick: true });
    return out;
  },
  hit(s, ray) {
    if (s.seat === null || s.phase !== 'playing') return null;
    const p = onLevel(ray, DECK);
    if (!p) return null;
    const yaw = yawOf(s);
    const c = BOARD / s.v.wide;
    const x = Math.floor((p.x * Math.cos(yaw) - p.z * Math.sin(yaw)) / c + s.v.wide / 2);
    const y = Math.floor((p.x * Math.sin(yaw) + p.z * Math.cos(yaw)) / c + s.v.wide / 2);
    if (x < 0 || y < 0 || x >= s.v.wide || y >= s.v.wide) return null;
    const at = y * s.v.wide + x;
    if (s.v.cells[at] !== '.') return null;
    return { key: at, act: () => {
      const u = ui(s);
      hand(s);
      if (u.at === at) u.down = !u.down;
      u.at = at;
      u.swap = null;
      tick();
      s.again();
    } };
  },
  bar(s) {
    if (s.seat === null || s.phase !== 'playing') return [];
    const u = ui(s);
    const { put, order } = hand(s);
    const mix = button('st-btn', 'Mix my tiles', () => {
      u.order = [...order].sort(() => Math.random() - 0.5);
      tick();
      s.again();
    });
    if (!s.mine) return [mix];
    if (u.swap) return [
      make('span', 'ct-note', 'Click the tiles you want to change.'),
      button('ct-go', `Change ${u.swap.length || ''}`.trim(), () => u.swap!.length && s.play({ do: 'swap', letters: u.swap!.map((i) => s.v.rack[i]) })),
      button('st-btn', 'Never mind', () => {
        u.swap = null;
        s.again();
      }),
    ];
    const blank = put.find((p) => p.wild && !p.letter);
    if (blank) {
      const all = make('div', 'ct-letters');
      for (const c of 'abcdefghijklmnopqrstuvwxyz') all.append(button('st-btn', c.toUpperCase(), () => {
        blank.letter = c;
        s.again();
      }));
      return [make('span', 'ct-note', 'The blank is:'), all];
    }
    const got = ready(s);
    const out: Part[] = [];
    if (put.length) {
      const fine = got !== null && typeof got !== 'string';
      const go = button('ct-go', fine ? `Lay it: ${got.points * (u.spell === 'echo' ? 2 : 1)} points` : 'Lay it', () => s.play({ do: 'lay', tiles: put.map(({ i: _, ...t }) => t), ...(u.spell ? { spell: u.spell } : {}) }));
      go.disabled = !fine;
      out.push(go, button('st-btn', 'Take back', () => {
        Object.assign(u, { at: put[0]!.at, put: [] });
        s.again();
      }));
    } else {
      out.push(mix);
      if (s.v.bag >= RACK) out.push(button('st-btn', 'Change tiles', () => {
        u.swap = [];
        s.again();
      }));
      out.push(button('st-btn', 'Pass', () => s.play({ do: 'pass' })));
    }
    for (const spell of s.v.spells[s.seat]!) {
      const on = spell === 'conjure' ? u.conjure : u.spell === spell;
      const it = button('st-btn ct-spell', SPELLS[spell].name, () => {
        if (spell === 'conjure') u.conjure = !u.conjure;
        else u.spell = on ? undefined : spell;
        s.again();
      });
      it.title = SPELLS[spell].does;
      it.setAttribute('aria-pressed', String(!!on));
      out.push(it);
    }
    return out;
  },
  score: (s, i) => String(s.v.scores[i]),
  words(s) {
    if (!s.mine) return `${s.name(s.v.turn)} to play`;
    const u = ui(s);
    if (u.conjure) return 'Click the tile that is to turn blank';
    const got = ready(s);
    if (typeof got === 'string') return got;
    if (got) return got.words.map((w) => w.toUpperCase()).join(', ');
    return u.at === undefined ? 'Click a square, then your tiles' : 'Click your tiles in order. Click the square again to go the other way';
  },
  view(s) {
    const yaw = yawOf(s);
    const points = [...box3(-BOARD / 2, BOARD / 2, TOP, DECK, -BOARD / 2, BOARD / 2), ...boxFrom(yaw, -0.36, 0.36, TOP, TOP + 0.08, SHELF, SHELF + 0.08)];
    return s.angle === 'top' ? fromAbove(yaw, points) : fromSeat(yaw, 1.14, points, 2);
  },
  angles: ['top', 'seat'],
  place: (seat, n) => ({ ...ring(turnOf(seat, n), 1.4), yaw: turnOf(seat, n) }),
  rules: [
    'Lay words across or down, like a crossword. Each new word has to join what lies there, and every word you make has to be in the word list. The first one goes over the star.',
    'Click the square where you start, and again to go down instead of across; then click your tiles in order. Click a tile on the board to take it back. What it will be worth is on the button.',
    'Each letter counts the number on it. A rune under a new tile makes that letter, or the whole word, count two or three times. A blank can be any letter and counts nothing. All seven tiles at once: 40 more.',
    'The game ends when the bag is empty and somebody has laid their last tile, or when nobody can go on. What you have left is taken off, and goes to whoever finished.',
    'Spells add-on, each once: Echo counts your turn twice, Conjure turns a tile blank, Haste gives you another turn.',
  ],
  sound(before, now) {
    if (now.v.count !== before.v.count) {
      now.v.last.forEach((_, k) => setTimeout(() => strike(0.15), 300 + k * 90));
      const got = now.v.lately!.points;
      setTimeout(() => (got > 40 ? register() : rise(Math.min(8, got / 6))), 420 + now.v.last.length * 90);
    } else if (now.v.idle !== before.v.idle) uncover(1);
    else if (now.v.said !== before.v.said) tick();
  },
};
