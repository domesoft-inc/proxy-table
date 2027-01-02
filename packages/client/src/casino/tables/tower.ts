// The Quizzard's Tower: wizards fly up it on their carpets, and the questions hang in the air before
// whoever is asked. The tower itself is in towerShape.ts.
import * as THREE from 'three';
import { BELL, DOOR, SUBJECTS, doorAt, type TowerView } from '@proxytable/shared/tables';
import { GOLD, WOOD, glow, paint } from '../floor/kit.js';
import { fitText } from '../floor/paint.js';
import { motionLevel } from '../../ui/motion.js';
import { bell, deny, flip, plop, register, rise } from '../sound.js';
import { lines, paper, parchment } from './paper.js';
import type { Thing, V3 } from './pieces.js';
import { COLOURS, around, boxFrom, fromSeat, ring, tag, type Seen, type TableSet } from './set.js';
import { LANE, floorAt, tower, windOf } from './towerShape.js';
import { TOP, group3, roundTable } from './wares.js';

const R = 1.12;
const place = around(1.62);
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
  const star = (px: number, py: number, pr: number): [number, number][] => Array.from({ length: 10 }, (_, i) => {
    const far = pr * (i % 2 ? 0.42 : 1);
    return [px + Math.sin((i * Math.PI) / 5) * far, py - Math.cos((i * Math.PI) / 5) * far];
  });
  g.save();
  g.fillStyle = SUBJECTS[subject]!.colour;
  disc(0, 0, 1);
  g.fill();
  g.strokeStyle = g.fillStyle = '#1d1024';
  g.lineWidth = r * 0.1;
  g.lineJoin = g.lineCap = 'round';
  if (subject === 'america') {
    for (const dy of [-0.05, 0.25, 0.55]) path([[-0.62 + Math.abs(dy) * 0.25, dy], [0.62 - Math.abs(dy) * 0.25, dy]], false), g.stroke();
    path(star(0, -0.42, 0.34));
    g.fill();
  } else if (subject === 'eighties') {
    // A cassette.
    g.beginPath();
    g.roundRect(...at(-0.66, -0.42), 1.32 * r, 0.86 * r, r * 0.1);
    g.stroke();
    for (const dx of [-0.28, 0.28]) {
      disc(dx, -0.06, 0.15);
      g.stroke();
    }
    path([[-0.36, 0.42], [-0.26, 0.22], [0.26, 0.22], [0.36, 0.42]]);
    g.fill();
  } else if (subject === 'nineties') {
    // A pad with a cross and two buttons.
    g.beginPath();
    g.roundRect(...at(-0.7, -0.34), 1.4 * r, 0.72 * r, r * 0.34);
    g.fill();
    g.strokeStyle = g.fillStyle = SUBJECTS[subject]!.colour;
    path([[-0.54, 0.02], [-0.14, 0.02]], false);
    g.stroke();
    path([[-0.34, -0.18], [-0.34, 0.22]], false);
    g.stroke();
    for (const [dx, dy] of [[0.2, 0.12], [0.46, -0.08]] as const) {
      disc(dx, dy, 0.11);
      g.fill();
    }
  } else if (subject === 'noughties') {
    // A music player with a wheel.
    g.beginPath();
    g.roundRect(...at(-0.42, -0.7), 0.84 * r, 1.4 * r, r * 0.12);
    g.stroke();
    g.fillRect(...at(-0.28, -0.56), 0.56 * r, 0.42 * r);
    disc(0, 0.3, 0.25);
    g.stroke();
  } else if (subject === 'tens') {
    // A phone with a heart on it.
    g.beginPath();
    g.roundRect(...at(-0.38, -0.72), 0.76 * r, 1.44 * r, r * 0.14);
    g.stroke();
    path([[0, 0.24], [-0.24, -0.04], [-0.2, -0.2], [-0.06, -0.22], [0, -0.1], [0.06, -0.22], [0.2, -0.2], [0.24, -0.04]]);
    g.fill();
  } else if (subject === 'internet') {
    path([[-0.34, -0.66], [-0.34, 0.42], [-0.08, 0.18], [0.1, 0.6], [0.28, 0.52], [0.1, 0.12], [0.44, 0.1]]);
    g.fill();
  } else if (subject === 'magic') {
    path(star(0, 0, 0.68));
    g.fill();
  } else if (subject === 'scrolls') {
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
  }
  g.restore();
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
    // The carpet under it, a little wavy, with a fringe.
    const rug = new THREE.BoxGeometry(0.096, 0.004, 0.13, 1, 1, 8);
    const at = rug.getAttribute('position');
    for (let i = 0; i < at.count; i++) at.setY(i, at.getY(i) + Math.sin(at.getZ(i) * 62) * 0.0035);
    rug.computeVertexNormals();
    kit.mesh(rug, paint('#7a1f4a', 0.8, 0), 0, -0.004, 0);
    kit.box(0.066, 0.0056, 0.094, paint(colour, 0.7, 0), 0, -0.0035, 0);
    for (const side of [-1, 1]) for (let i = -3; i <= 3; i++) kit.box(0.004, 0.003, 0.014, GOLD, i * 0.014, -0.005, side * 0.07);
  });
}

const DARES = ['', 'Easy', 'Tricky', 'Hard'];
/** Before whoever looks: `side` to the right, `up` from the table, leaning towards them. */
const before = (yaw: number, r: number, side: number, up: number): V3 => {
  const { x, z } = ring(yaw, r, side);
  return [x, TOP + up, z];
};
/** The papers hang in the air, nearly upright, and go up with the one who is asked. */
const LEAN = 1.12;
/** Whose climb is watched. */
const climber = (s: Seen<TowerView>): number => (s.v.phase === 'bell' && s.seat !== null ? s.seat : s.v.turn);
/** A wizard's place round the tower: everyone begins on their own side of it and winds up from there. */
const windsAt = (s: Seen<TowerView>, i: number): number => place(i, s.n || s.v.at.length).yaw + windOf(s.v.at[i]!, s.v.top);
/** Seconds an answer is looked at before the climb begins, and how long the climb takes. */
const READ_S = 0.9;
const CLIMB_S = 1.6;
/** Where the papers hang: before the climber, with whom they go up and round. */
const papersAt = (s: Seen<TowerView>): { yaw: number; up: number } => {
  const who = climber(s);
  return { yaw: windsAt(s, who), up: Math.max(0, floorAt(s.v.at[who]!, s.v.top).y - floorAt(0, s.v.top).y) };
};
/** The eyes go after them, softly. */
interface Follow { yaw: number; up: number; still: number; to: string }
const nearest = (from: number, to: number): number => from + Math.atan2(Math.sin(to - from), Math.cos(to - from));
function ask(s: Seen<TowerView>): Thing[] {
  const { v } = s;
  const { yaw, up } = papersAt(s);
  const turn: V3 = [LEAN, yaw, 0];
  const papers: Thing[] = [];
  // Together round the tower, and not before the answer has been seen.
  const out = { push: (t: Thing): void => void papers.push({ ...t, wind: yaw, slow: CLIMB_S, wait: READ_S, hop: 0 }) };
  if (v.phase === 'pick') {
    const mine = s.mine;
    v.offer.forEach((subject, k) => {
      const side = (k - (v.offer.length - 1) / 2) * 0.43;
      out.push({ id: `offer${v.n}-${k}`, shape: `~offer:${subject}`, at: before(yaw, 0.8, side, up + 0.27), turn });
      if (mine) for (let level = 1; level <= 3; level++) out.push({ id: `dare${v.n}-${k}-${level}`, shape: `~dare:${level}:${SUBJECTS[subject]!.colour}`, at: before(yaw, 0.86, side + (level - 2) * 0.128, up + 0.13), turn, press: () => s.play({ subject, level }) });
    });
    return papers;
  }
  if (!v.q) return papers;
  const { q } = v;
  out.push({ id: `q${q.n}`, shape: `~ask:${JSON.stringify([q.subject, q.level, q.ask, v.phase === 'show' && !v.told.some((a) => a >= 0) ? 0 : v.phase === 'bell' ? 1 : 0])}`, at: before(yaw, 0.76, 0, up + 0.305), turn });
  const told = v.phase === 'bell' && s.seat !== null ? v.told[s.seat]! : v.answer ?? -1;
  q.choices.forEach((words, i) => {
    const look = q.right === i ? 'right' : told === i ? (q.right < 0 ? 'mine' : 'wrong') : '';
    out.push({
      id: `a${q.n}-${i}`, shape: `~answer:${JSON.stringify(['ABCD'[i], words, look])}`, at: before(yaw, i < 2 ? 0.83 : 0.87, i % 2 ? 0.315 : -0.315, up + (i < 2 ? 0.145 : 0.05)), turn,
      ...(s.mine && (v.phase === 'ask' || v.phase === 'bell') ? { press: () => s.play({ answer: i }) } : {}),
    });
  });
  return papers;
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
      const [top = '100', doors = ''] = rest.split(':');
      return tower(Number(top), doors.split(',').map((d) => SUBJECTS[d]?.colour ?? '#ffd23f'));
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
      return paper(1.24, 0.25, 1488, (g, W, H) => {
        parchment(g, W, H, 40);
        sign(g, subject, 118, H / 2 - 26, 68);
        g.fillStyle = '#7a4a1c';
        fitText(g, all ? 'Everyone!' : DARES[level]!, 118, H - 56, 180, 44);
        g.fillStyle = '#2b1a10';
        lines(g, text, W / 2 + 96, H / 2, W - 330, 80, 2, 'Georgia, serif', 700);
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
    // With nobody there the highest of them stands on the table.
    const top = v?.top ?? 100;
    const out: Thing[] = [{ id: 'tower', shape: `tower:${top}:${(v?.doors ?? Object.keys(SUBJECTS)).join(',')}`, at: [0, 0, 0] }];
    const at = v?.at ?? [0, 0, 0];
    const mine = s?.seat ?? null;
    const many = at.length;
    const taken: V3[] = [];
    // Whose climb is watched keeps to the wall; who would fly into another flies farther out.
    const first = s && v ? climber(s) : 0;
    const order = at.map((_, i) => (i + first) % many);
    for (const i of order) {
      const floor = at[i]!;
      const yaw = place(i, many).yaw + windOf(floor, top);
      const { y } = floorAt(floor, top);
      let r = floorAt(floor, top).r + LANE;
      while (taken.some(([x, h, z]) => Math.hypot(ring(yaw, r).x - x, (y - h) * 0.7, ring(yaw, r).z - z) < 0.13)) r += 0.04;
      const { x, z } = ring(yaw, r);
      taken.push([x, y, z]);
      const climb = { wind: yaw, slow: CLIMB_S, wait: s ? READ_S : 0, hop: 0.02 };
      const now = !!s && !!v && v.phase !== 'bell' && s.turn.includes(i);
      out.push({ id: `w${i}`, shape: `wizard:${i}`, at: [x, y, z], turn: [0, yaw, 0], ...climb, size: now ? 1.25 : 1.05 });
      if (s && v && i !== mine) out.push({ id: `n${i}`, shape: `tag:${s.name(i)}|floor ${floor}|${now ? '#ffd23f' : COLOURS[i]}|0.17`, at: [ring(yaw, r + 0.03).x, y + 0.205, ring(yaw, r + 0.03).z], ...climb });
    }
    if (s && v && s.phase === 'playing') out.push(...ask(s));
    return out;
  },
  score: (s, i) => `${s.v.at[i]} of ${s.v.top}`,
  words(s) {
    const { v } = s;
    if (v.phase === 'bell') return s.mine ? 'Everyone answers: a step for each who knows' : 'Waiting for the others';
    if (v.phase === 'show') return '';
    if (!s.mine) return v.phase === 'pick' ? `${s.name(v.turn)} picks a subject` : `${s.name(v.turn)} is thinking`;
    if (v.phase === 'ask') return 'Pick your answer';
    if (v.at[s.seat!] === v.top - 1) return 'The last door: what you know least. Get it right and you win';
    return doorAt(v, s.seat!) === null ? 'Pick a subject, and how much you dare' : 'A door: it only opens to a right answer';
  },
  view(s) {
    const { top } = s.v;
    const home = place(s.seat ?? 0, s.n || 1).yaw;
    if (s.angle === 'far') return { points: boxFrom(home, -0.45, 0.45, TOP, floorAt(top, top).y + 0.42, -0.45, 0.45), way: new THREE.Vector3(Math.sin(home), 0.16, Math.cos(home)) };
    const { yaw, up } = (s.ui.follow as Follow | undefined) ?? (s.phase === 'playing' ? papersAt(s) : { yaw: home, up: 0 });
    const points = [...boxFrom(yaw, -0.62, 0.62, TOP + up, TOP + up + 0.3, 0.8, 0.9), ...boxFrom(yaw, -0.25, 0.25, TOP + up + 0.35, TOP + up + 1, 0.3, 0.3)];
    return fromSeat(yaw, 2, points, TOP + up + 0.72);
  },
  angles: ['seat', 'far'],
  // The eyes keep their place from one answer to the next.
  keeps: true,
  frame(s, dt) {
    if (!s.v) return;
    const to = s.phase === 'playing' ? papersAt(s) : { yaw: place(s.seat ?? 0, s.n || 1).yaw, up: 0 };
    const key = `${to.yaw} ${to.up}`;
    const now = (s.ui.follow ??= { ...to, still: 0, to: key }) as Follow;
    if (motionLevel() !== 'full') return void Object.assign(now, to);
    if (now.to !== key) {
      // They wait as long as the climber does.
      now.still = s.v.phase === 'show' ? READ_S : 0;
      now.to = key;
    }
    now.still -= dt;
    if (now.still > 0) return;
    const part = 1 - Math.exp(-dt * 3.4);
    now.yaw += (nearest(now.yaw, to.yaw) - now.yaw) * part;
    now.up += (to.up - now.up) * part;
  },
  place,
  rules: [
    `Fly up the tower by answering questions. On your turn pick one of three subjects and how hard the question may be: the harder, the more floors you climb if you are right. If you are wrong you sink back, except after an easy one. In a tower of 50 or 100 floors every answer counts for more.`,
    `Every ${DOOR}th floor has a door that asks about one subject, the colour of its lamps. You stop before it, and it opens only to a right answer. Once through, you never fall back below it.`,
    `Pass the ${BELL}th floor after a door and a bell rings: everyone answers the same question, and each who knows climbs.`,
    'Before the top floor waits one last question, from the subject you have done worst in. Get it right and the tower is yours.',
    'The tower has 20, 30, 50 or 100 floors. Question packs: Magic, The Elder Scrolls, the NBA, America, the 80s, the 90s, the 2000s, the 2010s and the internet of the early 2010s. Play with all, some or one of them.',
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
