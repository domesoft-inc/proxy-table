// The Quizzard's Tower: a winding stair round a tower in the middle of the table, wizards on its steps,
// and the question on a scroll before you.
import * as THREE from 'three';
import { BELL, DOOR, SUBJECTS, doorAt, isBell, type TowerView } from '@proxytable/shared/tables';
import { GOLD, WOOD, glow, paint, type Kit } from '../floor/kit.js';
import { fitText } from '../floor/paint.js';
import { bell, deny, flip, plop, register, rise } from '../sound.js';
import { lines, paper, parchment } from './paper.js';
import type { Thing, V3 } from './pieces.js';
import { COLOURS, around, boxFrom, fromAbove, fromSeat, ring, tag, type Seen, type TableSet } from './set.js';
import { TOP, group3, roundTable } from './wares.js';

const R = 1.12;
const place = around(1.62);
const PER_TURN = 13;
const FOOT = 0.6;
const PEAK = 0.17;
/** Where a step is: round and round, inwards and up. */
function stepAt(step: number, top: number): { x: number; y: number; z: number; r: number; a: number } {
  const part = step / (top + 1);
  const r = FOOT - (FOOT - PEAK) * part;
  const a = (step / PER_TURN) * Math.PI * 2 + 0.25;
  return { x: Math.sin(a) * r, y: TOP + 0.15 + part * 0.56, z: Math.cos(a) * r, r, a };
}
const STONE = ['#8d8494', '#81788a', '#9a90a0'];
type G = CanvasRenderingContext2D;
/** A small sign for each subject, in a circle of `r`. */
function sign(g: G, subject: string, x: number, y: number, r: number): void {
  const at = (px: number, py: number): readonly [number, number] => [x + px * r, y + py * r];
  const path = (points: readonly (readonly [number, number])[], close = true): void => {
    g.beginPath();
    for (const [px, py] of points) g.lineTo(...at(px, py));
    if (close) g.closePath();
  };
  const disc = (px: number, py: number, pr: number): void => {
    g.beginPath();
    g.arc(...at(px, py), pr * r, 0, Math.PI * 2);
  };
  g.save();
  g.fillStyle = SUBJECTS[subject]!.colour;
  disc(0, 0, 1);
  g.fill();
  g.strokeStyle = g.fillStyle = '#1d1024';
  g.lineWidth = r * 0.1;
  g.lineJoin = g.lineCap = 'round';
  if (subject === 'world') {
    disc(0, 0, 0.62);
    g.stroke();
    for (const w of [0.26, 0.62]) {
      g.beginPath();
      g.ellipse(x, y, w * r, 0.62 * r, 0, 0, Math.PI * 2);
      g.stroke();
    }
    path([[-0.6, 0], [0.6, 0]], false);
    g.stroke();
  } else if (subject === 'screen') {
    for (const dx of [-0.32, 0.36]) {
      disc(dx, 0.42, 0.18);
      g.fill();
    }
    path([[-0.16, 0.42], [-0.16, -0.5], [0.52, -0.62], [0.52, 0.4]], false);
    g.stroke();
  } else if (subject === 'history') {
    path([[-0.42, -0.6], [0.42, -0.6], [0.04, 0], [0.42, 0.6], [-0.42, 0.6], [-0.04, 0]]);
    g.stroke();
    path([[-0.28, 0.54], [0.28, 0.54], [0, 0.2]]);
    g.fill();
  } else if (subject === 'words') {
    path([[-0.5, 0.62], [-0.28, 0.1], [0.5, -0.66], [0.42, -0.2], [0, 0.3]]);
    g.fill();
  } else if (subject === 'nature') {
    g.beginPath();
    g.moveTo(...at(-0.52, 0.56));
    g.bezierCurveTo(...at(-0.7, -0.5), ...at(0.2, -0.66), ...at(0.6, -0.56));
    g.bezierCurveTo(...at(0.66, 0.2), ...at(0.2, 0.62), ...at(-0.52, 0.56));
    g.fill();
    g.strokeStyle = SUBJECTS[subject]!.colour;
    path([[-0.52, 0.56], [0.3, -0.28]], false);
    g.stroke();
  } else if (subject === 'play') {
    g.beginPath();
    g.roundRect(...at(-0.5, -0.5), r, r, r * 0.18);
    g.stroke();
    for (const [dx, dy] of [[-0.22, -0.22], [0.22, 0.22], [0, 0], [0.22, -0.22], [-0.22, 0.22]] as const) {
      disc(dx, dy, 0.09);
      g.fill();
    }
  } else if (subject === 'magic') {
    path(Array.from({ length: 10 }, (_, i) => [Math.sin((i * Math.PI) / 5) * (i % 2 ? 0.28 : 0.68), -Math.cos((i * Math.PI) / 5) * (i % 2 ? 0.28 : 0.68)] as const));
    g.fill();
  } else if (subject === 'north') {
    path([[-0.72, 0.46], [-0.2, -0.5], [0.06, -0.06], [0.24, -0.3], [0.72, 0.46]]);
    g.fill();
  } else if (subject === 'hoops') {
    disc(0, 0, 0.64);
    g.stroke();
    path([[-0.64, 0], [0.64, 0]], false);
    g.stroke();
    path([[0, -0.64], [0, 0.64]], false);
    g.stroke();
    for (const side of [-1, 1]) {
      g.beginPath();
      g.arc(...at(side * 0.86, 0), 0.6 * r, side < 0 ? -0.9 : Math.PI - 0.9, side < 0 ? 0.9 : Math.PI + 0.9);
      g.stroke();
    }
  } else {
    path([[-0.58, -0.46], [0.58, -0.46], [0, 0.68]]);
    g.fill();
    g.fillStyle = SUBJECTS[subject]!.colour;
    for (const [dx, dy] of [[-0.2, -0.22], [0.2, -0.18], [0, 0.14]] as const) {
      disc(dx, dy, 0.11);
      g.fill();
    }
  }
  g.restore();
}
function tower(kit: Kit, top: number, doors: readonly string[]): void {
  // The hill of stone the stair winds round: each step a wedge that reaches down to the one a turn below.
  for (let step = 0; step <= top; step++) {
    const { x, y, z, a } = stepAt(step, top);
    const lower = Math.max(TOP, stepAt(Math.max(0, step - PER_TURN), top).y - 0.02);
    const wide = ((FOOT - PEAK) / (top + 1)) * PER_TURN + 0.05;
    const long = (stepAt(step, top).r * Math.PI * 2) / PER_TURN + 0.02;
    const colour = step === 0 ? '#c9b27a' : isBell(step, top) ? '#d8a83a' : STONE[step % 3]!;
    const slab = kit.box(long, y - lower, wide, paint(colour, 0.9, 0), x, (y + lower) / 2, z);
    slab.rotation.y = a;
    if (step && step % DOOR === 0) {
      // A door across the stair, in the colour of what it asks about.
      const hue = SUBJECTS[doors[step / DOOR - 1] ?? 'world']!.colour;
      const arch = group3((k) => {
        for (const side of [-1, 1]) k.box(0.026, 0.13, 0.03, paint('#5a5266', 0.9, 0), 0, 0.065, side * (wide / 2 - 0.02));
        const bow = k.mesh(new THREE.TorusGeometry(wide / 2 - 0.02, 0.015, 8, 20, Math.PI), paint(hue, 0.6, 0), 0, 0.13, 0);
        bow.rotation.y = Math.PI / 2;
        k.ball(0.019, glow(hue, 0.9), 0, 0.13 + wide / 2, 0);
      });
      // Between this step and the one below it.
      const b = a - Math.PI / PER_TURN;
      const { r } = stepAt(step - 0.5, top);
      arch.position.set(Math.sin(b) * r, y - 0.004, Math.cos(b) * r);
      arch.rotation.y = b;
      kit.to.add(arch);
    }
    if (isBell(step, top)) {
      const k = kit.mesh(new THREE.LatheGeometry([[0.001, 0.04], [0.012, 0.037], [0.017, 0.012], [0.027, 0], [0.022, 0]].map(([px, py]) => new THREE.Vector2(px, py)), 18), GOLD, Math.sin(a) * (stepAt(step, top).r - wide * 0.33), y + 0.02, Math.cos(a) * (stepAt(step, top).r - wide * 0.33));
      k.castShadow = false;
    }
  }
  // The keep at the top: walls, a cone of slate and a light that never goes out.
  const y = stepAt(top, top).y;
  kit.cylinder(0.115, 0.13, y - TOP + 0.13, paint('#6d6478', 0.9, 0), 0, (y + 0.13 + TOP) / 2, 0, 20);
  for (let i = 0; i < 8; i++) kit.box(0.036, 0.034, 0.03, paint('#857b90', 0.9, 0), Math.sin(i * 0.785) * 0.108, y + 0.145, Math.cos(i * 0.785) * 0.108).rotation.y = i * 0.785;
  kit.cylinder(0.07, 0.075, 0.12, paint('#7d7388', 0.9, 0), 0, y + 0.19, 0, 16);
  for (let i = 0; i < 4; i++) kit.box(0.024, 0.05, 0.01, glow('#ffcf5a', 1), Math.sin(i * 1.57) * 0.073, y + 0.2, Math.cos(i * 1.57) * 0.073).rotation.y = i * 1.57;
  kit.mesh(new THREE.ConeGeometry(0.105, 0.17, 20), paint('#3a2a78', 0.7, 0), 0, y + 0.335, 0);
  kit.ball(0.02, glow('#ffe58a', 1.4), 0, y + 0.43, 0);
}
function wizard(colour: string): THREE.Object3D {
  return group3((kit) => {
    const robe = paint(colour, 0.6, 0);
    kit.mesh(new THREE.LatheGeometry([[0.034, 0], [0.036, 0.008], [0.026, 0.04], [0.016, 0.062], [0.001, 0.066]].map(([x, y]) => new THREE.Vector2(x, y)), 22), robe, 0, 0, 0);
    kit.ball(0.0165, paint('#f2cfa8', 0.8, 0), 0, 0.074, 0);
    const beard = kit.mesh(new THREE.ConeGeometry(0.0135, 0.036, 12), paint('#f4f0e8', 0.9, 0), 0, 0.056, 0.0125);
    beard.rotation.x = Math.PI - 0.25;
    kit.cylinder(0.031, 0.031, 0.004, robe, 0, 0.083, 0, 22);
    const hat = kit.mesh(new THREE.ConeGeometry(0.019, 0.058, 16), robe, 0.002, 0.112, 0);
    hat.rotation.z = -0.12;
    kit.ball(0.005, GOLD, 0.006, 0.142, 0);
    kit.cylinder(0.0028, 0.0028, 0.09, WOOD, 0.034, 0.045, 0.008, 8);
    kit.ball(0.0075, glow('#9fe8ff', 1), 0.034, 0.094, 0.008);
  });
}

const DARES = ['', 'Easy', 'Tricky', 'Hard'];
/** Before whoever looks: `side` to the right, `up` from the table, leaning towards them. */
const before = (yaw: number, r: number, side: number, up: number): V3 => {
  const { x, z } = ring(yaw, r, side);
  return [x, TOP + up, z];
};
const LEAN = 0.82;
function ask(s: Seen<TowerView>, yaw: number): Thing[] {
  const { v } = s;
  const out: Thing[] = [];
  const turn: V3 = [LEAN, yaw, 0];
  if (v.phase === 'pick') {
    const mine = s.mine;
    v.offer.forEach((subject, k) => {
      const side = (k - (v.offer.length - 1) / 2) * 0.43;
      out.push({ id: `offer${v.n}-${k}`, shape: `~offer:${subject}`, at: before(yaw, 0.84, side, 0.2), turn });
      if (mine) for (let level = 1; level <= 3; level++) out.push({ id: `dare${v.n}-${k}-${level}`, shape: `~dare:${level}:${SUBJECTS[subject]!.colour}`, at: before(yaw, 0.99, side + (level - 2) * 0.128, 0.08), turn, press: () => s.play({ subject, level }) });
    });
    return out;
  }
  if (!v.q) return out;
  const { q } = v;
  out.push({ id: `q${q.n}`, shape: `~ask:${JSON.stringify([q.subject, q.level, q.ask, v.phase === 'show' && !v.told.some((a) => a >= 0) ? 0 : v.phase === 'bell' ? 1 : 0])}`, at: before(yaw, 0.74, 0, 0.285), turn });
  const told = v.phase === 'bell' && s.seat !== null ? v.told[s.seat]! : v.answer ?? -1;
  q.choices.forEach((words, i) => {
    const look = q.right === i ? 'right' : told === i ? (q.right < 0 ? 'mine' : 'wrong') : '';
    out.push({
      id: `a${q.n}-${i}`, shape: `~answer:${JSON.stringify(['ABCD'[i], words, look])}`, at: before(yaw, i < 2 ? 0.93 : 1.0, i % 2 ? 0.315 : -0.315, i < 2 ? 0.135 : 0.055), turn,
      ...(s.mine && (v.phase === 'ask' || v.phase === 'bell') ? { press: () => s.play({ answer: i }) } : {}),
    });
  });
  return out;
}
const MARK: Record<string, readonly [string, string]> = { '': ['#fff6dc', '#2b1a10'], mine: ['#ffe27a', '#2b1a10'], right: ['#43c96a', '#06240f'], wrong: ['#e05246', '#fff4ec'] };

export const TOWER_SET: TableSet<TowerView> = {
  kind: 'quiz',
  colours: COLOURS,
  build: (kit) => roundTable(kit, R, '#26305c', 6),
  make(shape) {
    if (shape.startsWith('tag:')) return tag(shape);
    const cut = shape.indexOf(':');
    const [what, rest] = [shape.slice(0, cut), shape.slice(cut + 1)];
    if (what === 'tower') {
      const [top = '27', doors = ''] = rest.split(':');
      return group3((kit) => tower(kit, Number(top), doors.split(',')));
    }
    if (what === 'wizard') return wizard(COLOURS[Number(rest)]!);
    if (what === '~offer') return paper(0.4, 0.2, 560, (g, W, H) => {
      parchment(g, W, H);
      sign(g, rest, W * 0.19, H / 2, H * 0.31);
      g.fillStyle = '#2b1a10';
      lines(g, SUBJECTS[rest]!.name, W * 0.65, H / 2, W * 0.58, 66, 2, 'Georgia, serif');
    });
    if (what === '~dare') return paper(0.118, 0.1, 236, (g, W, H) => {
      const [level = '1', colour = '#fff'] = rest.split(':');
      g.fillStyle = '#1a0f22';
      g.beginPath();
      g.roundRect(4, 4, W - 8, H - 8, 34);
      g.fill();
      g.strokeStyle = colour;
      g.lineWidth = 9;
      g.stroke();
      g.fillStyle = colour;
      fitText(g, `+${level}`, W / 2, H * 0.4, W * 0.7, 100);
      g.fillStyle = '#fff4d6';
      fitText(g, DARES[Number(level)]!, W / 2, H * 0.78, W * 0.8, 40);
    });
    if (what === '~ask') {
      const [subject, level, text, all] = JSON.parse(rest) as [string, number, string, number];
      return paper(1.24, 0.32, 1488, (g, W, H) => {
        parchment(g, W, H, 40);
        sign(g, subject, 118, H / 2 - 22, 76);
        g.fillStyle = '#7a4a1c';
        fitText(g, all ? 'Everyone!' : DARES[level]!, 118, H - 62, 180, 44);
        g.fillStyle = '#2b1a10';
        lines(g, text, W / 2 + 96, H / 2, W - 330, 86, 3, 'Georgia, serif', 700);
      });
    }
    const [letter, words, look] = JSON.parse(rest) as [string, string, string];
    const [ground, ink] = MARK[look]!;
    return paper(0.6, 0.096, 900, (g, W, H) => {
      g.fillStyle = ground;
      g.beginPath();
      g.roundRect(4, 4, W - 8, H - 8, 44);
      g.fill();
      g.strokeStyle = '#7a4a1c';
      g.lineWidth = 7;
      g.stroke();
      g.fillStyle = ink;
      fitText(g, letter, 74, H / 2 + 4, 60, 78);
      fitText(g, words, W / 2 + 46, H / 2 + 4, W - 220, 70);
    });
  },
  things(s) {
    const v = s?.v ?? null;
    const top = v?.top ?? 27;
    const out: Thing[] = [{ id: 'tower', shape: `tower:${top}:${(v?.doors ?? ['world', 'history', 'nature', 'play']).join(',')}`, at: [0, 0, 0] }];
    const at = v?.at ?? [0, 0];
    const yaw = place(s?.seat ?? 0, s?.n || 2).yaw;
    at.forEach((step, i) => {
      const here = at.map((a, k) => (a === step ? k : -1)).filter((k) => k >= 0);
      const k = here.indexOf(i) - (here.length - 1) / 2;
      const spread = Math.min(0.055, 0.2 / here.length);
      const { x, y, z, a } = stepAt(step, top);
      out.push({ id: `w${i}`, shape: `wizard:${i}`, at: [x + Math.cos(a) * k * spread, y, z - Math.sin(a) * k * spread], turn: [0, yaw, 0], hop: 0.12, slow: 1.1, size: step === top ? 1.1 : 1 });
      if (!s || i === s.seat) return;
      // Whoever sits behind the tower is named beside it.
      const facing = Math.cos(place(i, s.n).yaw - yaw);
      const p = facing < -0.9 ? ring(yaw, -0.9, 0.7) : ring(place(i, s.n).yaw, R + 0.04);
      const now = s.turn.includes(i) && v!.phase !== 'bell';
      out.push({ id: `n${i}`, shape: `tag:${s.name(i)}|step ${step}|${now ? '#ffd23f' : COLOURS[i]}|0.32${now ? '|now' : ''}`, at: [p.x, TOP + 0.28, p.z] });
    });
    if (s && v && s.phase === 'playing') out.push(...ask(s, yaw));
    return out;
  },
  score: (s, i) => `${s.v.at[i]} of ${s.v.top}`,
  words(s) {
    const { v } = s;
    if (v.phase === 'bell') return s.mine ? 'Everyone answers: a step for each who knows' : 'Waiting for the others';
    if (v.phase === 'show') return '';
    if (!s.mine) return v.phase === 'pick' ? `${s.name(v.turn)} picks a subject` : `${s.name(v.turn)} is thinking`;
    if (v.phase === 'ask') return 'Pick your answer';
    if (v.at[s.seat!] === v.top) return 'The last door: what you know least. Get it right and you win';
    return doorAt(v, s.seat!) === null ? 'Pick a subject, and how much you dare' : 'A door: it only opens to a right answer';
  },
  view(s) {
    const yaw = place(s.seat ?? 0, s.n || 1).yaw;
    const points = [...boxFrom(yaw, -0.6, 0.6, TOP, TOP + 0.5, -0.45, 0.2), ...boxFrom(yaw, -0.15, 0.15, TOP + 1.02, TOP + 1.02, 0, 0), ...boxFrom(yaw, -0.62, 0.62, TOP, TOP + 0.3, 0.7, 1.04)];
    return s.angle === 'top' ? fromAbove(yaw, points, 0.62) : fromSeat(yaw, 1.75, points, 2);
  },
  angles: ['seat', 'top'],
  place,
  rules: [
    `Climb the tower by answering questions. On your turn pick one of three subjects and how hard the question may be: one, two or three steps up if you are right. If you are wrong you slip back one step less than that, so an easy one costs nothing.`,
    `Every ${DOOR}th step is behind a door, in the colour of its subject. You stop before it, and it opens only to a right answer. Once through, you never fall back behind it.`,
    `On the golden steps, the ${BELL}th after each door, a bell rings: everyone answers the same question, and each who knows climbs a step.`,
    'At the top waits one last question, from the subject you have done worst in. Get it right and the tower is yours.',
    'Question packs: Magic, Skyrim, the NBA and food, one of them or all.',
  ],
  sound(was, now) {
    const { v } = now;
    if (v.phase === 'show' && was.v.phase !== 'show') {
      const mine = was.v.phase === 'bell' ? now.seat !== null && v.told[now.seat] === v.q!.right : v.answer === v.q!.right;
      mine ? rise(3) : deny();
      setTimeout(plop, 700);
    } else if (v.phase === 'bell' && was.v.phase !== 'bell') bell();
    else if (v.phase === 'over') register();
    else flip();
  },
};
