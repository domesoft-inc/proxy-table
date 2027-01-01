// The four poker tables: an oval of felt with six chairs.
import * as THREE from 'three';
import { POKER_CHAIRS, pokerPot, raiseLimits, type PokerKind, type PokerSeat, type PokerState } from '@proxytable/shared/tables';
import { button, make } from '../../progress/ui.js';
import { cardFace3d } from '../floor/cards.js';
import { GOLD, WOOD, paint, stool, type Kit } from '../floor/kit.js';
import { fitText, painted } from '../floor/paint.js';
import { chips, clink, deal, register } from '../sound.js';
import type { Thing, V3 } from './pieces.js';
import { fromAbove, box3, tag, type Part, type Seen, type TableSet } from './set.js';
import { TOP, chipStack, printed, twoSided } from './wares.js';

type View = Pick<PokerState, 'kind' | 'hand' | 'phase' | 'street' | 'board' | 'button' | 'high' | 'raise' | 'dead' | 'shown' | 'said'> & { p: (Omit<PokerSeat, 'cards'> & { cards: (number | null)[] } | null)[] };
const LONG = 1.62;
const DEEP = 1.05;
const yawOf = (seat: number): number => (seat / POKER_CHAIRS) * Math.PI * 2;
/** On an oval `part` as large as the table, and the way in from there. */
const oval = (seat: number, part: number, side = 0): { x: number; z: number; yaw: number } => {
  const a = yawOf(seat);
  const x = Math.sin(a) * LONG * part;
  const z = Math.cos(a) * DEEP * part;
  // Square to the rail there.
  const yaw = Math.atan2(Math.sin(a) / LONG, Math.cos(a) / DEEP);
  return { x: x + Math.cos(yaw) * side, z: z - Math.sin(yaw) * side, yaw };
};
const SHOE: V3 = [0, TOP + 0.06, -0.62];

function build(kit: Kit, title: string, felt: string): void {
  const slab = (k: number, h: number, material: THREE.Material, y: number): void => {
    const it = kit.cylinder(1, 1, h, material, 0, y, 0, 64);
    it.scale.set(LONG + k, 1, DEEP + k);
  };
  slab(0, 0.1, WOOD, TOP - 0.07);
  slab(0.03, 0.05, paint('#2a1216', 0.6), TOP - 0.01);
  slab(-0.1, 0.03, GOLD, TOP + 0.005);
  slab(-0.12, 0.03, paint(felt, 0.95, 0), TOP + 0.007);
  for (const x of [-0.75, 0.75]) {
    kit.cylinder(0.13, 0.2, TOP - 0.1, WOOD, x, (TOP - 0.1) / 2, 0, 20);
    kit.cylinder(0.34, 0.38, 0.05, GOLD, x, 0.03, 0, 28);
  }
  const words = kit.plane(1.5, 0.2, new THREE.MeshStandardMaterial({ transparent: true, map: painted(1024, 136, (g) => {
    g.fillStyle = 'rgba(255, 216, 115, 0.75)';
    fitText(g, title, 512, 72, 980, 100);
  }) }), 0, TOP + 0.024, 0.42);
  words.rotation.x = -Math.PI / 2;
  words.castShadow = false;
  for (let i = 0; i < POKER_CHAIRS; i++) {
    const { x, z } = oval(i, 1.32);
    stool(kit, x, z, paint(felt, 0.6));
  }
}
const faces = new Map<number | null, THREE.Material>();
/** The pictures of the other card tables, without their shine: here the lamps hang right over the cards. */
const face = (card: number | null): THREE.Material => {
  let look = faces.get(card);
  if (!look) faces.set(card, (look = printed((cardFace3d(card) as THREE.MeshStandardMaterial).map!)));
  return look;
};
const card3d = (card: number | null): THREE.Object3D => twoSided(face(card), face(null), 0.2, 0.28);
const LIFT = TOP + 0.03;

function things(s: Seen<View> | null): Thing[] {
  const out: Thing[] = [{ id: 'deck', shape: '~pack', at: [0, LIFT + 0.02, -0.62] }];
  if (!s) return [...out, ...[39 + 12, 26, 10].map((c, i): Thing => ({ id: `lie${i}`, shape: `card:${c}`, at: [(i - 1) * 0.24, LIFT, 0] })), { id: 'c1', shape: '~chips:740', at: [0.9, LIFT, 0.1] }, { id: 'c2', shape: '~chips:385', at: [-0.95, LIFT, -0.1] }];
  const { v } = s;
  v.board.forEach((c, i) => out.push({ id: `b${v.hand} ${i}`, shape: `card:${c}`, at: [(i - 2) * 0.25, LIFT, -0.08], size: 1.15, from: SHOE, wait: (v.board.length > 3 ? 0 : i * 0.15) }));
  const pot = pokerPot(v as unknown as PokerState);
  const bets = v.p.reduce((sum, p) => sum + (p?.bet ?? 0), 0);
  const inPot = v.phase === 'show' ? 0 : pot - bets;
  if (inPot > 0) out.push({ id: 'pot', shape: `~chips:${inPot}`, at: [0.02, LIFT, 0.24] });
  if (pot && v.phase !== 'wait') out.push({ id: 'pott', shape: `tag:Pot ${pot}||#ffd23f|0.34`, at: [0, LIFT + 0.06, v.kind === 'holdem' || v.kind === 'omaha' ? -0.34 : 0.02] });
  const me = s.seat;
  v.p.forEach((p, i) => {
    if (!p) return;
    const won = v.phase === 'show' && p.won > 0;
    const own = i === me;
    const all = p.cards.length;
    p.cards.forEach((c, k) => {
      if (!p.live && v.phase !== 'show') return;
      if (!p.live) return;
      const id = `p${v.hand} ${i} ${k}`;
      const wait = v.street === 0 || v.kind === 'draw' ? k * 0.16 + i * 0.05 : 0;
      if (own) {
        // Your own are held up to you; picked ones of draw stand higher.
        const picked = (s.ui.change as number[] | undefined)?.includes(k);
        const gap = all > 5 ? 0.155 : 0.215;
        const at = oval(i, 0.83, (k - (all - 1) / 2) * gap);
        const swap = v.phase === 'draw' && s.mine;
        out.push({
          id, shape: `card:${c}`, at: [at.x, LIFT + 0.15 + (picked ? 0.08 : 0) + (p.up[k] ? 0.03 : 0), at.z], turn: [s.angle === 'top' ? 0.3 : 1, at.yaw, 0], from: SHOE, wait, size: 1,
          press: swap ? () => {
            const had = (s.ui.change as number[] | undefined) ?? [];
            s.ui.change = had.includes(k) ? had.filter((x) => x !== k) : [...had, k];
            s.again();
          } : undefined,
        });
      } else {
        const gap = all > 5 ? 0.11 : all > 2 ? 0.13 : 0.16;
        const at = oval(i, 0.68, (k - (all - 1) / 2) * gap);
        out.push({ id, shape: `card:${c}`, at: [at.x, LIFT + k * 0.005, at.z], turn: [0, at.yaw, 0], from: SHOE, wait, size: won ? 1.05 : 0.85 });
      }
    });
    const stack = oval(i, 0.8, own ? 0.78 : 0.42);
    if (p.chips) out.push({ id: `s${i}`, shape: `~chips:${p.chips}`, at: [stack.x, LIFT, stack.z], turn: [0, stack.yaw, 0] });
    if (p.bet) {
      const bet = oval(i, 0.47);
      out.push({ id: `w${i}`, shape: `~chips:${p.bet}`, at: [bet.x, LIFT, bet.z], from: [stack.x, LIFT + 0.1, stack.z] });
    }
    if (won) out.push({ id: `win${v.hand} ${i}`, shape: `~chips:${p.won}`, at: [oval(i, 0.5).x, LIFT, oval(i, 0.5).z], from: [0, LIFT, 0.24] });
    if (!own) {
      const name = oval(i, 1.02);
      const said = won ? `Wins ${p.won}${p.hand ? `: ${p.hand}` : ''}` : v.shown && p.live ? p.hand : p.said || `${p.chips} chips`;
      out.push({ id: `n${i}`, shape: `tag:${s.name(i)}|${said}|${won ? '#7dff9a' : s.turn.includes(i) ? '#ffd23f' : p.live ? '#ffe9b0' : '#9a8f9a'}|0.5`, at: [name.x, LIFT + 0.34, name.z] });
    }
  });
  if (v.p[v.button]) {
    const d = oval(v.button, 0.6, -0.33);
    out.push({ id: 'button', shape: 'dealer', at: [d.x, LIFT, d.z] });
  }
  return out;
}

function bar(s: Seen<View>): Part[] {
  const { v } = s;
  const me = s.seat === null ? null : v.p[s.seat];
  if (!me || !s.mine) return me?.hand ? [make('span', 'ct-note', `You have ${me.hand.toLowerCase()}`)] : [];
  if (v.phase === 'draw') {
    const change = (s.ui.change as number[] | undefined) ?? [];
    return [make('span', '', 'Click the cards to change.'), button('ct-go', change.length ? `Change ${change.length}` : 'Keep them all', () => s.play({ do: 'draw', cards: change }))];
  }
  const owed = Math.min(me.chips, v.high - me.bet);
  const { least, most } = raiseLimits(v as unknown as PokerState, s.seat!);
  const out: Part[] = [];
  if (owed) out.push(button('st-btn', 'Fold', () => s.play({ do: 'fold' })));
  out.push(button('ct-go', owed ? `Call ${owed}` : 'Check', () => s.play({ do: 'call' })));
  if (most > v.high && me.chips > owed) {
    const to = Math.max(least, Math.min(most, Number(s.ui.to ?? least)));
    const go = button('st-btn', `${v.high ? 'Raise to' : 'Bet'} ${to}${to === me.bet + me.chips ? ' (all in)' : ''}`, () => s.play({ do: 'raise', to: Math.max(least, Math.min(most, Number(s.ui.to ?? least))) }));
    if (most > least) {
      const slide = make('input', 'ct-slide');
      Object.assign(slide, { type: 'range', min: String(least), max: String(most), step: '5', value: String(to) });
      slide.setAttribute('aria-label', 'How much');
      slide.addEventListener('input', () => {
        // The last step may not be a whole five.
        s.ui.to = Number(slide.value) + 5 > most ? most : Number(slide.value);
        go.textContent = `${v.high ? 'Raise to' : 'Bet'} ${s.ui.to}${s.ui.to === me.bet + me.chips ? ' (all in)' : ''}`;
      });
      out.push(slide);
    }
    out.push(go);
  }
  return out;
}

const pokerSet = (kind: PokerKind, title: string, felt: string, rules: readonly string[]): TableSet<View> => ({
  kind,
  build: (kit) => build(kit, title, felt),
  make(shape) {
    const [what, arg = ''] = shape.split(/:(.*)/s);
    if (what === 'card') return card3d(arg === 'null' ? null : Number(arg));
    if (what === '~chips') return chipStack(Number(arg));
    if (what === 'dealer') {
      const map = painted(128, 128, (g) => {
        g.fillStyle = '#fffdf5';
        g.fillRect(0, 0, 128, 128);
        g.fillStyle = '#1a1420';
        fitText(g, 'DEALER', 64, 66, 104, 34);
      });
      const white = paint('#fffdf5', 0.5, 0);
      return new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.02, 24), [white, printed(map), white]);
    }
    if (what === '~pack') {
      const pack = twoSided(face(null), face(null), 0.2, 0.28);
      pack.scale.y = 10;
      return pack;
    }
    return tag(shape);
  },
  things,
  bar,
  score: (s, i) => (s.v.p[i] ? `${s.v.p[i]!.chips}` : ''),
  words(s) {
    const { v } = s;
    if (v.phase === 'show' || v.phase === 'wait') return v.phase === 'show' ? 'The next hand comes in a moment' : 'Or add a computer player';
    const pot = `Pot ${pokerPot(v as unknown as PokerState)}`;
    return `${pot} · ${s.mine ? 'your turn' : s.turn.length ? `${s.name(s.turn[0]!)} to act` : 'dealing'}`;
  },
  view(s) {
    const { yaw } = oval(s.seat ?? 0, 1);
    const points = box3(-LONG * 0.92, LONG * 0.92, LIFT, LIFT + 0.2, -DEEP * 0.9, DEEP * 0.95);
    if (s.angle === 'top') return fromAbove(yaw, points, 0.2);
    const { x, z } = oval(s.seat ?? 0, 1.35);
    return { points, eye: new THREE.Vector3(x, 1.95, z) };
  },
  angles: ['seat', 'top'],
  place(seat) {
    return oval(seat, 1.34);
  },
  rules: [...rules, 'You buy chips with Pizza Rolls. What is in front of you when you get up is paid back. Getting up during a hand gives up what you have already bet.'],
  sound(before, now) {
    const [a, b] = [before.v, now.v];
    if (a.hand !== b.hand) deal(4);
    else if (b.phase === 'show' && a.phase !== 'show') b.p[now.seat ?? -1]?.won ? register() : chips(4);
    else if (b.board.length > a.board.length || b.street > a.street) deal(Math.max(1, b.board.length - a.board.length));
    else if (b.p.some((p, i) => (p?.put ?? 0) > (a.p[i]?.put ?? 0))) chips(3);
    else clink();
  },
});
export const POKER_SETS = [
  pokerSet('holdem', 'TEXAS HOLD’EM', '#12613a', ['Everyone gets two cards, and five come face up in the middle: three, then one, then one. The best five out of the seven win. You bet after each step: check or call to stay in, raise to ask for more, fold to give up.']),
  pokerSet('omaha', 'OMAHA', '#14507c', ['Like Hold’em, but you get four cards and must use exactly two of them, with exactly three from the middle. The most you can raise is the size of the pot.']),
  pokerSet('stud', 'SEVEN-CARD STUD', '#6a1f2e', ['Nothing in the middle: everyone gets seven cards of their own, four of them face up for all to see. The lowest card showing starts, then the best cards showing. Bets go up by 10, and by 20 in the last three rounds.']),
  pokerSet('draw', 'FIVE-CARD DRAW', '#4a2a78', ['Five cards each, all hidden. After a round of bets you can change as many as you like, then there is one more round.']),
];
