// The Phase 10 table, in all four editions.
import * as THREE from 'three';
import { fits, phaseList, phaseWords, twistBoard, type Edition, type Face, type Group, type Part as PhasePart } from '@proxytable/shared/tables';
import { button, make } from '../../progress/ui.js';
import { fitText, painted } from '../floor/paint.js';
import { deal, flip, rise } from '../sound.js';
import type { Thing, V3 } from './pieces.js';
import { around, fromAbove, fromSeat, box3, held, tipOf, ring, tag, type Part, type Seen, type TableSet } from './set.js';
import { TOP, printed, rounded, roundTable, twoSided } from './wares.js';

interface Held extends Face { id: number }
interface View {
  ed: Edition; total: number; dark: boolean; hand: number; turn: number; drew: boolean; said: string; scores: number[]; done: number[][]; at: number[]; laid: boolean[]; skip: boolean[]; groups: Group[]; choosing: boolean; kept: boolean; ready: boolean;
  tally: { out: number; got: number[]; made: boolean[] } | null;
  now: ({ parts: PhasePart[] | null; n: number; twist?: boolean } | null)[];
  can: number[]; mine: Held[]; saved: Held[]; counts: number[]; savedCounts: number[]; backs: Face[][] | null; deck: number; deckBack: Face | null; piles: { many: number; top: Face | null }[];
}
const INKS = ['#d8323c', '#2f7fe0', '#2a9d54', '#eaa514'] as const;
const R = 1.42;
const LIFT = TOP + 0.01;
const keyOf = (f: Face): string => `${f.k ?? f.n},${f.c}`;
const faceFrom = (key: string): Face => {
  const [what = '0', c = '-1'] = key.split(',');
  return Number.isNaN(Number(what)) ? { n: -1, c: Number(c), k: what as 'skip' } : { n: Number(what), c: Number(c) };
};
function picture(f: Face, dark: boolean): THREE.Texture {
  return painted(240, 336, (g) => {
    rounded(g, 0, 0, 240, 336, 0, dark ? '#15121f' : '#fffdf7');
    const ink = f.k ? (f.k === 'flip' ? '#8a3fe0' : '#2b2f44') : f.c < 0 ? '#555a70' : INKS[f.c]!;
    if (f.n === 0 && f.c < 0) INKS.forEach((c, i) => rounded(g, i % 2 ? 122 : 14, i < 2 ? 14 : 170, 104, 152, 14, c));
    else rounded(g, 14, 14, 212, 308, 22, ink);
    rounded(g, 34, 78, 172, 180, 86, dark ? '#15121f' : '#fffdf7');
    g.fillStyle = f.n === 0 && f.c < 0 ? (dark ? '#ffffff' : '#15121f') : dark ? '#ffffff' : ink;
    const text = f.k === 'skip' ? 'SKIP' : f.k === 'flip' ? 'FLIP' : f.n === 0 ? 'WILD' : String(f.n);
    fitText(g, text, 120, 172, 150, 140);
    g.fillStyle = '#ffffff';
    const small = f.k ? (f.k === 'skip' ? '⊘' : '⇅') : f.n === 0 ? 'W' : String(f.n);
    fitText(g, small, 46, 48, 52, 48);
    g.translate(240, 336);
    g.rotate(Math.PI);
    fitText(g, small, 46, 48, 52, 48);
  });
}
const faces = new Map<string, THREE.Material>();
const faceOf = (key: string, dark: boolean): THREE.Material => {
  const id = `${key} ${dark}`;
  let it = faces.get(id);
  if (!it) faces.set(id, (it = printed(picture(faceFrom(key), dark))));
  return it;
};
let back: THREE.Material | undefined;
const backOf = (): THREE.Material => back ??= printed(painted(240, 336, (g) => {
  rounded(g, 0, 0, 240, 336, 0, '#fffdf7');
  rounded(g, 12, 12, 216, 312, 20, '#1b2a6b');
  INKS.forEach((c, i) => rounded(g, 34 + i * 45, 40, 36, 256, 10, c));
  rounded(g, 24, 112, 192, 112, 18, '#101736');
  g.fillStyle = '#ffffff';
  fitText(g, 'PHASE', 120, 142, 160, 42);
  g.fillStyle = '#ffd23f';
  fitText(g, '10', 120, 190, 160, 60);
}));

/** Where a player's laid cards start, and the row they run along. */
function groupPlace(s: Seen<View>, by: number, nth: number, k: number, count: number): { at: V3; yaw: number } {
  const { yaw } = around(R)(by, s.n);
  const gap = Math.min(0.062, 0.62 / count);
  const { x, z } = ring(yaw, 0.84 - nth * 0.2, -0.32 + k * gap);
  return { at: [x, LIFT + k * 0.003 + nth * 0.004, z], yaw };
}
function things(s: Seen<View> | null): Thing[] {
  const plain = (f: Face, dark: boolean): string => `card:${keyOf(f)}:${dark ? 1 : 0}`;
  if (!s) return [{ id: 'deck', shape: 'pack', at: [0.16, LIFT + 0.03, 0] }, ...[3, 4, 5, 6].map((v, i): Thing => ({ id: `f${i}`, shape: plain({ n: v, c: i }, false), at: [-0.4 + i * 0.1, LIFT + i * 0.005, 0.05], turn: [0, 0.3 - i * 0.2, 0] }))];
  const { v } = s;
  const my = s.mine && !v.choosing && !v.tally;
  const out: Thing[] = [{ id: 'deck', shape: v.deckBack ? plain(v.deckBack, !v.dark) : 'pack', at: [-0.24, LIFT + 0.03, 0], press: my && !v.drew ? () => s.play({ do: 'draw', from: 'deck' }) : undefined }];
  const card = s.ui.card as number | undefined;
  v.piles.forEach((p, i) => {
    const at: V3 = [0.02 + i * 0.27, LIFT, 0];
    const press = !my ? undefined : !v.drew ? () => s.play({ do: 'draw', from: i }) : card !== undefined ? () => discard(s, card, i) : undefined;
    out.push({ id: `mat${i}`, shape: 'mat', at, press: p.top ? undefined : press });
    if (p.top) out.push({ id: `pile${i} ${p.many} ${keyOf(p.top)}`, shape: plain(p.top, v.dark), at: [at[0], LIFT + 0.01, 0], press, from: [ring(around(R)(v.turn, s.n).yaw, 0.9).x, LIFT + 0.2, ring(around(R)(v.turn, s.n).yaw, 0.9).z] });
  });
  const nth = new Map<number, number>();
  const picked = card === undefined ? undefined : v.mine.find((c) => c.id === card);
  v.groups.forEach((g, i) => {
    const row = nth.get(g.by) ?? 0;
    nth.set(g.by, row + 1);
    const takes = my && v.drew && v.laid[s.seat!] && picked && fits(g, picked);
    g.cards.forEach((f, k) => {
      const { at, yaw } = groupPlace(s, g.by, row, k, g.cards.length);
      out.push({ id: `g${v.hand} ${i} ${g.low} ${k}`, shape: plain(f, v.dark), at, turn: [0, yaw, 0], size: 0.62, press: takes ? () => hit(s, i) : undefined });
    });
    if (takes) {
      const { at } = groupPlace(s, g.by, row, g.cards.length + 1, g.cards.length);
      out.push({ id: `to${i}`, shape: 'glow', at: [at[0], LIFT + 0.01, at[2]], press: () => hit(s, i) });
    }
  });
  v.counts.forEach((count, i) => {
    const { yaw } = around(R)(i, s.n);
    if (i === s.seat) {
      const order = [...v.mine].sort(s.ui.byColour ? (a, b) => a.c - b.c || a.n - b.n : (a, b) => (a.n || 99) - (b.n || 99) || a.c - b.c);
      held(order.length, yaw, { r: 1.14, y: LIFT + 0.15, gap: 0.2, most: 2, tip: tipOf(s) }).forEach(({ at, turn }, k) => {
        const c = order[k]!;
        out.push({
          id: `m${c.id}`, shape: plain(c, v.dark), at: [at[0], at[1] + (card === c.id ? 0.09 : 0), at[2]], turn, from: [-0.24, LIFT + 0.1, 0],
          press: my && v.drew ? () => {
            s.ui.card = card === c.id ? undefined : c.id;
            s.ui.skip = false;
            s.ui.end = undefined;
            s.again();
          } : undefined,
        });
      });
      v.saved.forEach((c, k) => {
        const { x, z } = ring(yaw, 1.02, 1 + k * 0.05);
        out.push({ id: `m${c.id}`, shape: plain(c, v.dark), at: [x, LIFT + 0.01 + k * 0.005, z], turn: [0, yaw, 0], size: 0.8, press: my && !v.drew ? () => s.play({ do: 'saved', card: c.id }) : undefined });
      });
      return;
    }
    held(count, yaw, { r: 1.18, y: LIFT + 0.12, gap: 0.075, most: 0.85 }).forEach(({ at, turn }, k) => {
      const side = v.backs?.[i]?.[k];
      // A two-sided card is seen from behind by the others.
      out.push({ id: `h${i} ${k}`, shape: side ? `card:${keyOf(side)}:${v.dark ? 0 : 1}` : 'back', at, turn: side ? [turn[0] + Math.PI, turn[1], 0] : turn, size: 0.78, from: [-0.24, LIFT + 0.1, 0] });
    });
    const name = around(R)(i, s.n);
    const now = v.now[i];
    const doing = v.skip[i] ? 'Skipped' : now ? `${now.twist || !now.n ? 'Twist' : `Phase ${now.n}`}${v.laid[i] ? ' ✓' : ''}` : 'Picking a phase';
    out.push({ id: `n${i}`, shape: `tag:${s.name(i)}|${doing} · ${count}|${s.turn.includes(i) ? '#ffd23f' : '#ffe9b0'}|0.46`, at: [name.x, LIFT + 0.42, name.z] });
  });
  return out;
}
function hit(s: Seen<View>, group: number): void {
  const card = s.v.mine.find((c) => c.id === s.ui.card);
  const g = s.v.groups[group]!;
  if (!card) return;
  // A wild card fits at either end of a run.
  if (card.n === 0 && (g.t === 'r' || g.t === 'f') && g.low > 1 && g.high < 12) {
    s.ui.end = group;
    return s.again();
  }
  s.play({ do: 'hit', card: card.id, group });
}
function discard(s: Seen<View>, card: number, pile = 0): void {
  const face = s.v.mine.find((c) => c.id === card);
  if (face?.k === 'skip' && s.n > 2) {
    s.ui.skip = true;
    return s.again();
  }
  s.play({ do: 'discard', card, pile });
}
function bar(s: Seen<View>): Part[] {
  const { v, seat } = s;
  if (seat === null || v.tally || s.phase === 'over') return [];
  if (v.can.length) {
    const list = phaseList(v.ed, v.total);
    return [make('span', '', 'Pick your phase for this hand:'), ...v.can.map((n) => button('st-btn ct-small', n ? `${n}: ${phaseWords(list[n - 1]!)}` : 'A surprise twist phase', () => s.play({ do: 'choose', n })))];
  }
  const goal = v.now[seat]?.parts;
  const out: Part[] = [make('span', 'ct-note', goal && !v.laid[seat] ? `You need ${phaseWords(goal)}` : v.laid[seat] ? 'Your phase is down: add cards to any group.' : '')];
  if (s.mine && !v.choosing) {
    const card = s.ui.card as number | undefined;
    const picked = v.mine.find((c) => c.id === card);
    if (s.ui.end !== undefined && picked) return [make('span', '', 'At which end?'), ...['Low', 'High'].map((end) => button('st-btn', `${end} end`, () => s.play({ do: 'hit', card, group: s.ui.end, low: end === 'Low' })))];
    if (s.ui.skip && picked) return [make('span', '', 'Who is skipped?'), ...v.counts.flatMap((_, i) => (i === seat || v.skip[i] ? [] : [button('st-btn', s.name(i), () => s.play({ do: 'discard', card, to: i }))]))];
    if (!v.drew) out.push(button('ct-go', 'Draw a card', () => s.play({ do: 'draw', from: 'deck' })));
    if (v.ready) out.push(button('ct-go', 'Lay down your phase', () => s.play({ do: 'lay' })));
    if (v.drew && picked) {
      if (v.ed !== 'twist' || picked.k === 'skip') out.push(button('st-btn', picked.k === 'skip' ? 'Play the skip' : 'Discard it', () => discard(s, picked.id)));
      if (v.ed === 'masters' && !v.kept) out.push(button('st-btn', 'Save it', () => s.play({ do: 'save', card })));
    }
  }
  out.push(button('st-btn ct-small', s.ui.byColour ? 'Sort by number' : 'Sort by colour', () => {
    s.ui.byColour = !s.ui.byColour;
    s.again();
  }));
  return out;
}
export const PHASE10_SET: TableSet<View> = {
  kind: 'phase10',
  build: (kit) => roundTable(kit, R, '#5b1f6e', 6),
  make(shape) {
    const [what, arg = '', dark] = shape.split(':');
    if (what === 'card') return twoSided(faceOf(arg, dark === '1'), backOf(), 0.23, 0.32);
    if (what === 'back') return twoSided(backOf(), backOf(), 0.23, 0.32);
    if (what === 'pack') {
      const group = new THREE.Group();
      const pack = twoSided(backOf(), backOf(), 0.23, 0.32);
      pack.scale.y = 14;
      group.add(pack);
      return group;
    }
    if (what === 'mat' || what === 'glow') return new THREE.Mesh(new THREE.BoxGeometry(what === 'mat' ? 0.25 : 0.1, 0.004, what === 'mat' ? 0.34 : 0.18), new THREE.MeshBasicMaterial({ color: what === 'mat' ? '#3a1248' : '#7dff9a', transparent: true, opacity: 0.8 }));
    return tag(shape);
  },
  things,
  bar,
  keeps: true,
  score: (s, i) => (s.v.ed === 'twist' ? `place ${s.v.at[i]! + 1} of ${twistBoard(s.v.total).length}` : `${s.v.done[i]!.length} of ${s.v.total} · ${s.v.scores[i]}`),
  words(s) {
    const { v } = s;
    if (v.tally) return `${v.tally.got.map((g, i) => `${s.name(i)} +${g}${v.tally!.made[i] ? ' ✓' : ''}`).join(', ')} · the next hand comes in a moment`;
    if (v.choosing) return v.can.length ? 'Everyone picks a phase' : 'The others are picking a phase';
    return s.mine ? (v.drew ? 'Your turn: lay down, add cards, and end with a discard' : 'Your turn: draw from the deck or take the top of a pile') : `${s.name(v.turn)} to play`;
  },
  view(s) {
    const { yaw } = around(R)(s.seat ?? 0, s.n || 2);
    const points = box3(-R * 0.86, R * 0.86, LIFT, LIFT + 0.3, -R * 0.86, R * 0.86);
    return s.angle === 'top' ? fromAbove(yaw, points, 0.2) : fromSeat(yaw, R + 0.5, points, 1.95);
  },
  angles: ['seat', 'top'],
  place: around(R + 0.46),
  rules: [
    'Be the first to make every phase, in order. A phase is a few groups of cards: a set is the same number, a run is numbers in a row.',
    'Each turn: draw a card, lay down your phase if you have it, and discard one. Once your phase is down you can add cards to anyone’s groups. Whoever runs out first ends the hand; cards still held count against you.',
    'Masters: pick any phase you have not done yet, and save one card a hand for later. Flip: every card has another side, and a Flip card turns them all over; you see the backs of everyone’s hand. Twist: three discard piles and a board to race along, where a surprise twist phase moves you twice as far.',
    'Play to 10 phases, or go on to 20, 30, 40 or 50.',
  ],
  sound(before, now) {
    const [a, b] = [before.v, now.v];
    if (b.hand !== a.hand) deal(6);
    else if (b.laid.some((l, i) => l && !a.laid[i])) rise(4);
    else if (b.dark !== a.dark) flip();
    else deal(1);
    // What was picked up is gone once it is played.
    const { ui } = now;
    if (ui.card !== undefined && !b.mine.some((c) => c.id === ui.card)) Object.assign(ui, { card: undefined, skip: false, end: undefined });
  },
};
