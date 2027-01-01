// Mystery Guest: two little theatres face to face, a guest in every box, and one card kept to yourself.
import * as THREE from 'three';
import { GUESTS, PARTIES, cleanOptions, understand, type GuestsState, type PartyId } from '@proxytable/shared/tables';
import { button, make } from '../../progress/ui.js';
import { GOLD, WOOD, paint, type Kit } from '../floor/kit.js';
import { painted } from '../floor/paint.js';
import { bell, deny, flip, rise, tick } from '../sound.js';
import type { Thing, V3 } from './pieces.js';
import { FACE_H, FACE_W, cardBack, portrait } from './portraits.js';
import { boxFrom, fromAbove, fromSeat, ring, sides, type Part, type Seen, type TableSet } from './set.js';
import { TOP, group3, halo, printed, squareTable, twoSided } from './wares.js';

type View = Omit<GuestsState, 'level'>;
const W = 0.148;
const H = (W * FACE_H) / FACE_W;
const GAP = 0.168;
const ROWS = 4;
const STEP_Y = 0.104;
const STEP_Z = 0.142;
/** How far the cards lean back from lying flat: a quarter turn would be upright. */
const LEAN = 0.98;
const FRONT = 0.72;
const DEEP = 1.92;
const place = sides(1.3);
const yawOf = (seat: number): number => (seat ? Math.PI : 0);
const columns = (many: number): number => Math.ceil(many / ROWS);

/** Where a guest stands on a player's side; `sunk` where they have been turned down. */
function standAt(i: number, many: number, seat: number, sunk: boolean): { at: V3; turn: V3 } {
  const cols = columns(many);
  const row = Math.floor(i / cols);
  const back = ROWS - 1 - row;
  // Turned down it stands up straight and drops behind the front of its tier, all but the top edge.
  const { x, z } = ring(yawOf(seat), FRONT - back * STEP_Z + (sunk ? 0.03 : -0.02), ((i % cols) - (cols - 1) / 2) * GAP);
  return { at: [x, TOP + 0.05 + back * STEP_Y + (sunk ? 0.022 - H / 2 : (Math.sin(LEAN) * H) / 2), z], turn: [sunk ? Math.PI / 2 : LEAN, yawOf(seat), 0] };
}
function theatre(kit: Kit, seat: number): void {
  const yaw = yawOf(seat);
  const group = new THREE.Group();
  group.rotation.y = yaw;
  kit.to.add(group);
  const wide = GAP * 6 + 0.06;
  const own = group3((k) => {
    for (let back = 0; back < ROWS; back++) {
      // The front of each tier hides whoever has sunk behind it.
      const z = FRONT - back * STEP_Z + 0.046;
      const high = 0.05 + back * STEP_Y;
      k.box(wide, high, 0.016, paint('#5a1226', 0.8, 0), 0, TOP + high / 2, z + 0.008);
      k.box(wide + 0.01, 0.012, 0.026, GOLD, 0, TOP + high, z + 0.008);
      if (back) for (let i = 0; i < 12; i++) k.cylinder(0.005, 0.005, 0.004, GOLD, (i - 5.5) * 0.085, TOP + high - 0.03, z + 0.017, 8).rotation.x = Math.PI / 2;
    }
    const rear = FRONT - ROWS * STEP_Z - 0.03;
    const tall = 0.05 + (ROWS - 1) * STEP_Y + H * Math.sin(LEAN) + 0.02;
    k.box(wide + 0.05, tall, 0.022, WOOD, 0, TOP + tall / 2, rear);
    for (const side of [-1, 1]) {
      const wall = new THREE.Shape();
      for (const [a, b] of [[FRONT + 0.07, 0], [FRONT + 0.07, 0.09], [rear, tall], [rear, 0]] as const) wall.lineTo(a, b);
      const panel = k.mesh(new THREE.ExtrudeGeometry(wall, { depth: 0.02, bevelEnabled: false }), WOOD, side * (wide / 2 + 0.005) + (side < 0 ? -0.02 : 0) + 0.02, TOP, 0);
      panel.rotation.y = -Math.PI / 2;
    }
  });
  group.add(own);
}
const lineUp = (): View => GUESTS.deal(2, cleanOptions(GUESTS, {})!, ((n) => () => (n = (n * 16807) % 2147483647) / 2147483647)(41)) as View;
let shown: View | null = null;
const shapeOf = (v: View, i: number): string => `guest:${v.party}:${v.guests[i]!.looks.join('')}:${v.guests[i]!.name}`;

function ask(s: Seen<View>): Part[] {
  const { traits } = PARTIES[s.v.party];
  const list = make('select', 'ct-question') as HTMLSelectElement;
  list.setAttribute('aria-label', 'Question');
  const asked = new Set(s.v.asked.filter((a) => a.seat === s.seat).map((a) => `${a.trait}:${a.value}`));
  traits.forEach((t, trait) => t.values.forEach((q, value) => {
    if (asked.has(`${trait}:${value}`)) return;
    const it = make('option', '', q.ask);
    it.value = `${trait}:${value}`;
    if (s.ui.q === it.value) it.setAttribute('selected', '');
    list.append(it);
  }));
  list.addEventListener('change', () => void (s.ui.q = list.value));
  const go = (q: { trait: number; value: number }): void => s.play({ do: 'ask', ...q });
  const own = make('input', 'ct-words') as HTMLInputElement;
  own.type = 'text';
  own.maxLength = 80;
  own.placeholder = 'or ask in your own words';
  own.setAttribute('aria-label', 'Ask in your own words');
  const say = (): void => {
    const q = understand(s.v.party, own.value);
    if (!q) {
      deny();
      return s.tell('Ask about something you can see on the cards.');
    }
    go(q);
  };
  own.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') say();
  });
  own.addEventListener('input', () => void (s.ui.words = own.value));
  return [
    list,
    button('ct-go', 'Ask', () => {
      // What is on the screen may be older than these buttons, and is what the player means.
      const words = (document.querySelector<HTMLInputElement>('.ct-bar .ct-words') ?? own).value.trim();
      if (words) {
        const q = understand(s.v.party, words);
        if (!q) {
          deny();
          return s.tell('Ask about something you can see on the cards.');
        }
        return go(q);
      }
      const q = (document.querySelector<HTMLSelectElement>('.ct-bar .ct-question') ?? list).value;
      const [trait, value] = String(q && !asked.has(q) ? q : list.options[0]?.value).split(':').map(Number);
      go({ trait: trait!, value: value! });
    }),
    own,
    button('st-btn', s.ui.naming ? 'No, ask instead' : 'Name the guest…', () => {
      s.ui.naming = !s.ui.naming;
      s.again();
    }),
  ];
}

export const GUESTS_SET: TableSet<View> = {
  kind: 'guests',
  colours: ['#ffb52e', '#39d5ff'],
  build(kit) {
    squareTable(kit, 1.5, DEEP, '#3a1430', [[0, 1.3], [0, -1.3]]);
    for (const seat of [0, 1]) theatre(kit, seat);
  },
  make(shape) {
    const [what, party = 'ball', looks = '', name = ''] = shape.split(':');
    if (what === 'halo') {
      const it = halo(0.1, '#3dff8a');
      it.rotation.x = 0;
      return it;
    }
    const back = printed(painted(FACE_W, FACE_H, (g) => cardBack(g, party as PartyId)));
    const front = what === 'back' ? back : printed(painted(FACE_W, FACE_H, (g) => portrait(g, party as PartyId, [...looks].map(Number), name)), 0.35);
    return new THREE.Group().add(twoSided(front, back, W, H));
  },
  things(s) {
    const v = s?.v ?? (shown ??= lineUp());
    const many = v.guests.length;
    const out: Thing[] = [];
    for (const seat of [0, 1]) {
      const yaw = yawOf(seat);
      v.guests.forEach((_, i) => {
        const mine = s?.seat === seat && s.phase === 'playing';
        const naming = mine && s!.ui.naming && s!.mine;
        out.push({
          id: `g${seat}-${i}`, shape: shapeOf(v, i), ...standAt(i, many, seat, v.down[seat]![i]!), hop: 0,
          ...(mine ? { press: () => s!.play(naming ? { do: 'guess', at: i } : { do: 'flip', at: i }) } : {}),
        });
      });
      const secret = s ? v.secret[seat] : null;
      const known = typeof secret === 'number';
      const { x, z } = ring(yaw, FRONT + 0.16, 0);
      // Yours leans towards you; of the other's you see the back.
      out.push({ id: `secret${seat}`, shape: known ? shapeOf(v, secret) : `back:${v.party}`, at: [x, TOP + 0.05, z], turn: [0.55, yaw, 0], size: 0.94 });
    }
    return out;
  },
  bar(s) {
    return s.mine ? ask(s) : [];
  },
  score: (s, i) => `${s.v.down[i]!.filter((d) => !d).length} left`,
  words(s) {
    if (s.mine) return s.ui.naming ? 'Click the one you think it is. Wrong, and your turn is over' : 'Your question';
    return `${s.name(s.v.turn)} to ask`;
  },
  view(s) {
    const yaw = yawOf(s.seat ?? 0);
    const points = boxFrom(yaw, -0.53, 0.53, TOP, TOP + 0.5, FRONT - 0.56, FRONT + 0.24);
    return s.angle === 'top' ? fromAbove(yaw, points, 0.75) : fromSeat(yaw, 1.36, points, 1.9);
  },
  angles: ['seat', 'top'],
  place,
  rules: [
    'Each of you keeps one guest secret: yours is the card right in front of you. Find out whose card the other holds before they find yours.',
    'On your turn ask one thing that can be seen on the cards, from the list or in your own words. The game answers truthfully for both of you, and turns down everyone it cannot be. Click a guest to turn them down or back up yourself.',
    'Sure of it? Press “Name the guest” and click. Right, and you win; wrong, and your turn is over.',
    'Extra guest lists: the Masked Ball, Monsters of the Lagoon, and the Tinker’s Robots.',
  ],
  sound(before, now) {
    if (now.v.asked.length > before.v.asked.length) {
      now.v.asked.at(-1)!.yes ? rise(2) : deny();
      setTimeout(flip, 220);
    } else if (now.v.turn !== before.v.turn) bell();
    else tick();
  },
};
