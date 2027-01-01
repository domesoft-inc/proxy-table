// The Uno table.
import * as THREE from 'three';
import { SKIP, REVERSE, DRAW2, WILD, WILD4, UNO_CARDS, type UnoState } from '@proxytable/shared/tables';
import { button, make } from '../../progress/ui.js';
import { fitText, painted } from '../floor/paint.js';
import { bell, deal, flip } from '../sound.js';
import type { Thing } from './pieces.js';
import { around, fromAbove, fromSeat, box3, held, ring, tipOf, tag, turnArrow, type Part, type Seen, type TableSet } from './set.js';
import { TOP, printed, rounded, roundTable, twoSided } from './wares.js';

export const INKS = ['#e0262f', '#1f6fe0', '#1fa84a', '#f5b800'] as const;
const NAMES = ['Red', 'Blue', 'Green', 'Yellow'] as const;
type View = Pick<UnoState, 'turn' | 'way' | 'owed' | 'drew' | 'silent' | 'calls' | 'scores' | 'target' | 'swap' | 'round' | 'said' | 'colour'> & { hand: number[]; counts: number[]; top: number[]; deck: number; doubt: { by: number } | null; can: number[] };
const R = 1.3;
const LIFT = TOP + 0.01;

function mark(g: CanvasRenderingContext2D, kind: number, x: number, y: number, size: number, ink: string): void {
  g.save();
  g.translate(x, y);
  g.strokeStyle = g.fillStyle = ink;
  g.lineWidth = size * 0.16;
  if (kind === SKIP) {
    g.beginPath();
    g.arc(0, 0, size * 0.4, 0, 7);
    g.moveTo(-size * 0.28, size * 0.28);
    g.lineTo(size * 0.28, -size * 0.28);
    g.stroke();
  } else if (kind === REVERSE) {
    for (const turn of [0, Math.PI]) {
      g.save();
      g.rotate(turn + 0.6);
      g.beginPath();
      g.moveTo(-size * 0.34, -size * 0.16);
      g.lineTo(size * 0.14, -size * 0.16);
      g.stroke();
      g.beginPath();
      g.moveTo(size * 0.1, -size * 0.4);
      g.lineTo(size * 0.44, -size * 0.16);
      g.lineTo(size * 0.1, size * 0.06);
      g.fill();
      g.restore();
    }
  } else fitText(g, kind < 10 ? String(kind) : kind === DRAW2 ? '+2' : kind === WILD4 ? '+4' : '★', 0, 0, size * 1.2, size);
  g.restore();
}
function face(card: number): THREE.Texture {
  const { colour, kind } = UNO_CARDS[card]!;
  return painted(240, 336, (g) => {
    rounded(g, 0, 0, 240, 336, 0, '#fffdf7');
    rounded(g, 12, 12, 216, 312, 20, colour < 0 ? '#17121c' : INKS[colour]!);
    g.save();
    g.translate(120, 168);
    g.rotate(0.5);
    g.beginPath();
    g.ellipse(0, 0, 82, 132, 0, 0, 7);
    g.clip();
    if (colour < 0) INKS.forEach((ink, i) => {
      g.fillStyle = ink;
      g.fillRect(i % 2 ? 0 : -140, i < 2 ? -140 : 0, 140, 140);
    });
    else {
      g.fillStyle = '#fffdf7';
      g.fillRect(-140, -140, 280, 280);
    }
    g.restore();
    mark(g, kind, 120, 172, 128, colour < 0 ? '#ffffff' : INKS[colour]!);
    mark(g, kind, 42, 46, 46, '#ffffff');
    g.translate(240, 336);
    g.rotate(Math.PI);
    mark(g, kind, 42, 46, 46, '#ffffff');
  });
}
const faces = new Map<number, THREE.Material>();
let back: THREE.Material | undefined;
function backOf(): THREE.Material {
  return back ??= printed(painted(240, 336, (g) => {
    rounded(g, 0, 0, 240, 336, 0, '#fffdf7');
    rounded(g, 12, 12, 216, 312, 20, '#17121c');
    g.translate(120, 168);
    g.rotate(-0.5);
    g.fillStyle = '#e0262f';
    g.beginPath();
    g.ellipse(0, 0, 130, 78, 0, 0, 7);
    g.fill();
    g.rotate(0.2);
    g.fillStyle = '#ffd23f';
    fitText(g, 'UNO', 0, 4, 200, 104);
  }));
}

function things(s: Seen<View> | null): Thing[] {
  const out: Thing[] = [{ id: 'deck', shape: 'pack', at: [-0.34, LIFT + 0.03, 0], press: s?.mine && s.v.drew === null ? () => s.play({ do: 'draw' }) : undefined }];
  if (!s) {
    for (const [i, c] of [0, 27, 55, 82, 100].entries()) out.push({ id: `f${i}`, shape: `card:${c}`, at: [0.3 + (i - 2) * 0.07, LIFT + i * 0.005, 0.02 * i], turn: [0, 0.5 - i * 0.22, 0] });
    return out;
  }
  const { v } = s;
  const pass = around(R);
  v.top.forEach((c, i) => out.push({ id: `c${c}`, shape: `card:${c}`, at: [0.16, LIFT + i * 0.005, 0], turn: [0, Math.sin(c * 12.9) * 0.45, 0], size: 1.15, hop: 0.25 }));
  out.push({ id: 'ring', shape: `ring:${v.colour}`, at: [0.16, LIFT, 0] });
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + 0.4;
    out.push({ id: `way${i}`, shape: 'arrow', at: [Math.sin(a) * 0.72, LIFT + 0.01, Math.cos(a) * 0.72], turn: [0, a + (v.way > 0 ? 0 : Math.PI), 0], hop: 0 });
  }
  v.counts.forEach((count, i) => {
    const { yaw } = pass(i, s.n);
    const turn = s.turn.includes(i) && s.phase === 'playing';
    if (i === s.seat) {
      const where = held(v.hand.length, yaw, { r: 1.02, y: LIFT + 0.16, gap: 0.19, most: 1.9, tip: tipOf(s), rows: v.hand.length > 14 ? 2 : 1 });
      // In order of colour, so that they are found again.
      [...v.hand].sort((a, b) => a - b).forEach((c, k) => {
        const can = v.can.includes(c);
        const { at, turn } = where[k]!;
        out.push({ id: `c${c}`, shape: `card:${c}`, at: [at[0], at[1] + (can ? 0.05 : 0) + (s.ui.card === c ? 0.06 : 0), at[2]], turn, from: [-0.34, LIFT + 0.1, 0], press: can ? () => choose(s, c) : undefined });
      });
      return;
    }
    const shown = Math.min(count, 16);
    held(shown, yaw, { r: 1.08, y: LIFT + 0.13, gap: 0.07, most: 0.8 }).forEach(({ at, turn }, k) => out.push({ id: `h${i} ${k}`, shape: 'back', at, turn, size: 0.8, from: [-0.34, LIFT + 0.1, 0] }));
    const name = pass(i, s.n);
    if (turn) {
      // Over the name, as it is seen: from above that is further up the table.
      const top = s.angle === 'top';
      const mine = pass(s.seat ?? 0, s.n).yaw;
      const up = ring(mine, top ? -0.12 : 0);
      out.push({ id: 'turn', shape: '~turn', at: [name.x * 0.98 + up.x, LIFT + 0.42 + (top ? 0.02 : 0.1), name.z * 0.98 + up.z], hop: 0.15, slow: 0.4 });
    }
    out.push({ id: `n${i}`, shape: `tag:${s.name(i)}|${count} card${count === 1 ? '' : 's'}${v.calls[i] || (count === 1 && v.silent !== i) ? ' · UNO!' : ''}|${turn ? '#ffd23f' : '#ffe9b0'}|0.44${turn ? '|now' : ''}`, at: [name.x * 0.98, LIFT + 0.42, name.z * 0.98] });
  });
  return out;
}
function choose(s: Seen<View>, card: number): void {
  const { colour, kind } = UNO_CARDS[card]!;
  const swaps = s.v.swap && kind === 7 && s.v.hand.length > 1;
  if (colour >= 0 && !swaps) return s.play({ do: 'play', card });
  if (swaps && s.n === 2) return s.play({ do: 'play', card, with: 1 - s.seat! });
  // Clicked again, it goes back.
  s.ui.card = s.ui.card === card ? undefined : card;
  s.again();
}
function bar(s: Seen<View>): Part[] {
  const { v } = s;
  if (s.phase === 'over' || s.seat === null) return [];
  const out: Part[] = [];
  const card = s.ui.card as number | undefined;
  if (card !== undefined && v.hand.includes(card)) {
    if (UNO_CARDS[card]!.kind >= WILD) out.push(make('span', '', 'Which colour?'), ...NAMES.map((name, i) => {
      const it = button('ct-dot', '', () => s.play({ do: 'play', card, colour: i }));
      it.setAttribute('style', `background: ${INKS[i]}`);
      it.setAttribute('aria-label', name);
      it.title = name;
      return it;
    }));
    else out.push(make('span', '', 'Swap hands with'), ...v.counts.flatMap((count, i) => (i === s.seat ? [] : [button('st-btn', `${s.name(i)} (${count})`, () => s.play({ do: 'play', card, with: i }))])));
  }
  if (v.silent !== null && v.silent !== s.seat) out.push(button('ct-go', `Catch ${s.name(v.silent)}!`, () => s.play({ do: 'catch' })));
  if ((s.mine && v.hand.length === 2 && !v.calls[s.seat]) || v.silent === s.seat) out.push(button('ct-go', 'Uno!', () => s.play({ do: 'uno' })));
  if (s.mine) {
    if (v.doubt) out.push(button('st-btn', `Challenge ${s.name(v.doubt.by)}`, () => s.play({ do: 'doubt' })));
    if (v.drew !== null) out.push(button('st-btn', 'Keep it', () => s.play({ do: 'keep' })));
    else out.push(button(v.can.length ? 'st-btn' : 'ct-go', v.owed ? `Take ${v.owed}` : 'Draw a card', () => s.play({ do: 'draw' })));
  }
  return out;
}
const flat = (shape: THREE.BufferGeometry, colour: string): THREE.Mesh => new THREE.Mesh(shape, new THREE.MeshBasicMaterial({ color: colour }));
export const UNO_SET: TableSet<View> = {
  kind: 'uno',
  build: (kit) => roundTable(kit, R, '#1c2f6b', 8),
  make(shape) {
    const [what, arg = ''] = shape.split(':');
    if (what === 'card') {
      const card = Number(arg);
      if (!faces.has(card)) faces.set(card, printed(face(card)));
      return twoSided(faces.get(card)!, backOf());
    }
    // Whose front nobody may know: from behind it shows a back too.
    if (what === 'back') return twoSided(backOf(), backOf());
    if (what === '~turn') return turnArrow();
    if (what === 'pack') {
      const pack = twoSided(backOf(), backOf());
      pack.scale.y = 14;
      const group = new THREE.Group();
      group.add(pack);
      return group;
    }
    if (what === 'ring') {
      const group = new THREE.Group();
      const ring = flat(new THREE.TorusGeometry(0.3, 0.018, 8, 44), INKS[Number(arg)] ?? '#ffffff');
      ring.rotation.x = Math.PI / 2;
      group.add(ring);
      return group;
    }
    if (what === 'arrow') {
      const group = new THREE.Group();
      const tip = new THREE.Shape([new THREE.Vector2(0.09, 0), new THREE.Vector2(-0.06, 0.07), new THREE.Vector2(-0.02, 0), new THREE.Vector2(-0.06, -0.07)]);
      const arrow = flat(new THREE.ShapeGeometry(tip), '#8fb0ff');
      arrow.rotation.x = -Math.PI / 2;
      group.add(arrow);
      return group;
    }
    return tag(shape);
  },
  things,
  bar,
  score: (s, i) => (s.v.target ? `${s.v.scores[i]}` : ''),
  words(s) {
    const { v } = s;
    if (v.round) return 'The next round comes in a moment';
    const colour = `${NAMES[v.colour]} to follow`;
    return s.mine ? (v.owed ? `Your turn: ${v.can.length ? 'pass it on, or ' : ''}take ${v.owed}` : `Your turn: ${colour.toLowerCase()}`) : `${colour} · ${s.name(v.turn)} to play`;
  },
  view(s) {
    const { yaw } = around(R)(s.seat ?? 0, s.n || 2);
    const points = box3(-R * 0.86, R * 0.86, LIFT, LIFT + 0.3, -R * 0.86, R * 0.86);
    // With room for the arrow over the name across the table.
    const far = ring(yaw, -R * 0.98);
    points.push(new THREE.Vector3(far.x, LIFT + 0.76, far.z));
    return s.angle === 'top' ? fromAbove(yaw, points, 0.2) : fromSeat(yaw, R + 0.5, points, 1.95);
  },
  angles: ['seat', 'top'],
  place: around(R + 0.46),
  rules: [
    'Get rid of all your cards. Play one that matches the colour, the number or the sign of the card on the pile, or a black one. If none fits, draw a card.',
    'Skip passes over the next player, the arrows turn the way round, +2 and +4 make the next player draw and lose their turn. A black card lets you pick the colour.',
    'Press Uno! before you play your last card but one. If you forget, anyone can catch you, and you draw two.',
    'A +4 may only be played when you have none of the colour. The next player can challenge it: if you had one you draw the four, if not they draw six.',
  ],
  sound(before, now) {
    if (now.v.top.at(-1) !== before.v.top.at(-1)) flip();
    else deal(1);
    if (now.v.silent !== null && before.v.silent === null) bell();
  },
};
