// The Gizmo: a brass contraption with eight things to work, that shouts for the one it wants.
import * as THREE from 'three';
import { NOTE_MS, PARTS, type GizmoState } from '@proxytable/shared/tables';
import { gainFor } from '../../audio/volumes.js';
import { GOLD, WOOD, glow, paint, type Kit } from '../floor/kit.js';
import { fitText, painted } from '../floor/paint.js';
import { clack, deny, horn, lever, ping, plop, rise, strike, swivel, whirl, womp, zing } from '../sound.js';
import type { Thing, V3 } from './pieces.js';
import { COLOURS, around, boxFrom, fromAbove, fromSeat, ring, tag, type Seen, type TableSet } from './set.js';
import { TOP, group3, roundTable } from './wares.js';

type View = Omit<GizmoState, 'level' | 'plan' | 'bots' | 'gone'> & { long: number };
const R = 0.98;
const place = around(1.5);
const HUES = ['#ff4a4a', '#ffb52e', '#ffe14a', '#4ade6a', '#39d5ff', '#4a7dff', '#b06bff', '#ff7ac8'];
/** Where each part is on the contraption, which faces towards +z. */
const SPOTS: readonly V3[] = [[0, 0.3, 0], [0.33, 0.14, 0.02], [-0.33, 0.16, 0.02], [0, 0.05, 0.2], [-0.15, 0.14, 0.175], [-0.19, 0.275, -0.02], [0.15, 0.14, 0.175], [0.19, 0.285, -0.02]];
const SOUNDS = [() => strike(0.8), swivel, () => horn(true), lever, () => ping(0.5), () => whirl(0.3), zing, () => plop()];

function part(i: number, on: boolean): (kit: Kit) => void {
  const hue = paint(HUES[i]!, 0.5, 0);
  const pale = paint('#fff4dc', 0.6, 0);
  const dark = paint('#2a2230', 0.7, 0);
  return (kit) => {
    const { box, cylinder, ball, mesh } = kit;
    if (i === 0) {
      const y = on ? 0.02 : 0.075;
      cylinder(0.05, 0.06, 0.03, dark, 0, 0.005, 0);
      cylinder(0.016, 0.016, y + 0.02, GOLD, 0, y / 2, 0, 14);
      cylinder(0.062, 0.066, 0.036, hue, 0, y + 0.03, 0, 32);
      ball(0.058, hue, 0, y + 0.046, 0).scale.set(1, 0.32, 1);
    }
    if (i === 1) {
      const wheel = group3((k) => {
        k.cylinder(0.02, 0.02, 0.07, GOLD, 0, 0.02, 0, 16);
        const rim = k.mesh(new THREE.TorusGeometry(0.066, 0.013, 12, 32), hue, 0, 0.055, 0);
        rim.rotation.x = Math.PI / 2;
        for (let n = 0; n < 3; n++) k.box(0.13, 0.01, 0.014, hue, 0, 0.055, 0).rotation.y = (n * Math.PI) / 3;
        k.cylinder(0.014, 0.017, 0.07, pale, 0.066, 0.095, 0, 16);
      });
      wheel.rotation.set(0, on ? 2.6 : 0.4, -Math.PI / 2, 'ZYX');
      kit.to.add(wheel);
    }
    if (i === 2) {
      const bell = group3((k) => {
        k.mesh(new THREE.LatheGeometry([[0.012, 0], [0.016, 0.04], [0.026, 0.075], [0.062, 0.11], [0.066, 0.113], [0.02, 0.07]].map(([x, y]) => new THREE.Vector2(x, y)), 28), paint('#d8a23a', 0.55, 0.2), 0, 0.03, 0);
        const bulb = k.ball(0.046, hue, 0, 0, 0);
        bulb.scale.set(on ? 1.25 : 1, on ? 0.62 : 1, on ? 1.25 : 1);
      });
      bell.rotation.z = 0.9;
      kit.to.add(bell);
    }
    if (i === 3) {
      const pull = on ? 0.03 : 0;
      for (let n = 0; n < 5; n++) ball(0.0095, GOLD, 0, 0.055 - n * 0.018 - pull * (n / 4), 0.012 + n * 0.006);
      ball(0.033, hue, 0, -0.03 - pull, 0.045);
    }
    if (i === 4) {
      const face = cylinder(0.056, 0.06, 0.022, pale, 0, 0, 0, 36);
      face.rotation.x = Math.PI / 2;
      const knob = cylinder(0.036, 0.04, 0.036, hue, 0, 0, 0.024, 24);
      knob.rotation.x = Math.PI / 2;
      const needle = box(0.008, 0.034, 0.006, pale, Math.sin(on ? 1.7 : -0.5) * 0.016, Math.cos(on ? 1.7 : -0.5) * 0.016, 0.045);
      needle.rotation.z = -(on ? 1.7 : -0.5);
      for (let n = 0; n < 9; n++) ball(0.0035, dark, Math.cos(n * 0.7) * 0.048, Math.sin(n * 0.7) * 0.048, 0.012);
    }
    if (i === 5) {
      const folds = 5;
      const high = on ? 0.008 : 0.0165;
      for (let n = 0; n < folds; n++) {
        cylinder(0.05, 0.036, high / 2, hue, 0, 0.012 + n * high + high * 0.25, 0, 24);
        cylinder(0.036, 0.05, high / 2, hue, 0, 0.012 + n * high + high * 0.75, 0, 24);
      }
      cylinder(0.054, 0.054, 0.014, WOOD, 0, 0.018 + folds * high, 0, 24);
      mesh(new THREE.TorusGeometry(0.02, 0.006, 8, 20, Math.PI), GOLD, 0, 0.024 + folds * high, 0);
    }
    if (i === 6) {
      box(0.085, 0.105, 0.018, pale, 0, 0, 0);
      cylinder(0.02, 0.02, 0.016, dark, 0, 0, 0.012, 18).rotation.x = Math.PI / 2;
      const arm = group3((k) => {
        k.cylinder(0.008, 0.011, 0.056, GOLD, 0, 0.028, 0, 12);
        k.ball(0.019, hue, 0, 0.062, 0);
      });
      arm.position.z = 0.016;
      arm.rotation.x = on ? 2.2 : 0.9;
      kit.to.add(arm);
    }
    if (i === 7) {
      const yellow = hue;
      const squash = on ? 0.62 : 1;
      const body = ball(0.05, yellow, 0, 0.036 * squash, 0);
      body.scale.set(1.15 + (on ? 0.15 : 0), 0.78 * squash, 1.3);
      ball(0.033, yellow, 0, 0.036 + 0.05 * squash, 0.03);
      const beak = ball(0.017, paint('#ff8a1f', 0.6, 0), 0, 0.03 + 0.05 * squash, 0.064);
      beak.scale.set(1.2, 0.5, 1);
      for (const side of [-1, 1]) ball(0.0055, dark, side * 0.016, 0.046 + 0.05 * squash, 0.056);
    }
  };
}
function body(kit: Kit): void {
  const teal = paint('#1f6f78', 0.6, 0.05);
  const deep = paint('#174a56', 0.7, 0);
  // A barrel on its side, in a wooden cradle.
  const barrel = kit.cylinder(0.17, 0.17, 0.54, teal, 0, 0.14, 0, 44);
  barrel.rotation.z = Math.PI / 2;
  for (const x of [-0.25, -0.09, 0.09, 0.25]) kit.mesh(new THREE.TorusGeometry(0.171, 0.011, 10, 48), GOLD, x, 0.14, 0).rotation.y = Math.PI / 2;
  for (const side of [-1, 1]) {
    kit.ball(0.17, deep, side * 0.27, 0.14, 0).scale.set(0.28, 1, 1);
    kit.box(0.05, 0.1, 0.42, WOOD, side * 0.2, 0.02, 0);
    for (let n = 0; n < 8; n++) kit.ball(0.009, GOLD, side * 0.25 + side * 0.014, 0.14 + Math.sin(n * 0.785) * 0.155, Math.cos(n * 0.785) * 0.155);
  }
  // Pipes out of the back.
  for (const side of [-1, 1]) {
    const pipe = new THREE.CatmullRomCurve3([new THREE.Vector3(side * 0.12, 0.2, -0.13), new THREE.Vector3(side * 0.14, 0.3, -0.2), new THREE.Vector3(side * 0.07, 0.38, -0.19), new THREE.Vector3(side * 0.07, 0.46, -0.17)]);
    kit.mesh(new THREE.TubeGeometry(pipe, 24, 0.019, 12), paint('#c07a3a', 0.55, 0.2), 0, 0, 0);
    kit.cylinder(0.034, 0.022, 0.03, GOLD, side * 0.07, 0.47, -0.17, 20);
  }
  // The mouthpiece it calls out of.
  const mouth = kit.cylinder(0.056, 0.05, 0.02, GOLD, 0, 0.19, 0.165, 32);
  mouth.rotation.x = Math.PI / 2 - 0.25;
  const grille = kit.cylinder(0.045, 0.045, 0.006, paint('#17121c', 0.9, 0), 0, 0.1925, 0.177, 28);
  grille.rotation.x = Math.PI / 2 - 0.25;
}
/** It says it aloud too, where there is a voice. */
function shout(words: string): void {
  try {
    const volume = gainFor('cards');
    if (!volume || typeof speechSynthesis === 'undefined') return;
    speechSynthesis.cancel();
    const it = new SpeechSynthesisUtterance(words);
    Object.assign(it, { volume: Math.min(1, volume * 1.3), rate: 1.5, pitch: 1.5, lang: 'en-US' });
    speechSynthesis.speak(it);
  } catch {
    // It is still written over the contraption.
  }
}
const since = (s: Seen<View>): number => performance.now() - ((s.ui.beat as { n: number; at: number } | undefined)?.at ?? performance.now());
/** The note of the tune that is being shown. */
const note = (s: Seen<View>): number => {
  const t = since(s) - 300;
  const i = Math.floor(t / NOTE_MS);
  return s.v.phase === 'show' && t > 0 && t % NOTE_MS < NOTE_MS * 0.72 ? (s.v.want[i] ?? -1) : -1;
};
/** It faces whoever looks, so that everyone can follow; it goes towards whose turn it is. */
const yawFor = (s: Seen<View> | null): number => (s ? place(s.seat ?? 0, s.n).yaw : 0);
const BIG = 1.5;
function use(s: Seen<View>, i: number): void {
  if (s.seat === null || i >= s.v.parts || s.phase !== 'playing') return;
  s.ui.work = { part: i, at: performance.now() };
  SOUNDS[i]!();
  if (s.mine && s.v.phase === 'call') s.play({ part: i });
  s.again();
  setTimeout(() => s.again(), 190);
}

export const GIZMO_SET: TableSet<View> = {
  kind: 'gizmo',
  keeps: true,
  build: (kit) => roundTable(kit, R, '#4a2468', 6),
  make(shape) {
    const [what, a = '0', on] = shape.split(':');
    if (shape.startsWith('tag:')) return tag(shape);
    if (what === 'body') return group3(body);
    if (what === 'part') return group3(part(Number(a), !!on));
    if (what === 'lamp') return group3((k) => {
      const lamp = k.cylinder(0.011, 0.011, 0.012, on ? glow(Number(a) > 5 ? '#ff4a3a' : Number(a) > 3 ? '#ffb52e' : '#7dff9a', 1.1) : paint('#2a2230', 0.7, 0), 0, 0, 0, 16);
      lamp.rotation.x = Math.PI / 2;
    });
    if (what === '~call') {
      const words = shape.slice(6).split('|');
      const map = painted(1024, 256, (g) => {
        g.fillStyle = 'rgba(16, 6, 20, 0.9)';
        g.beginPath();
        g.roundRect(8, 8, 1008, 240, 90);
        g.fill();
        g.strokeStyle = words[1]!;
        g.lineWidth = 14;
        g.stroke();
        g.fillStyle = words[1]!;
        fitText(g, words[0]!, 512, 136, 920, 156);
      });
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false }));
      sprite.scale.set(0.72, 0.18, 1);
      return new THREE.Group().add(sprite);
    }
    return group3((k) => k.cylinder(0.05, 0.05, 0.004, paint('#4a4050', 0.9, 0), 0, 0, 0));
  },
  things(s) {
    const v = s?.v ?? null;
    const yaw = yawFor(s);
    const out: Thing[] = [];
    const round = v && v.mode !== 'all' && v.phase !== 'over' && s!.n > 1;
    const middle = ring(round ? place(v.turn, s!.n).yaw : 0, round ? 0.24 : 0);
    const at = ([x, y, z]: V3): V3 => {
      const p = ring(yaw, z * BIG, x * BIG);
      return [middle.x + p.x, TOP + 0.02 + y * BIG, middle.z + p.z];
    };
    const turn: V3 = [0, yaw, 0];
    out.push({ id: 'body', shape: 'body', at: at([0, 0, 0]), turn, hop: 0.12, size: BIG });
    const ui = s?.ui ?? {};
    const worked = ui.work && performance.now() - ui.work.at < 180 ? ui.work.part : -1;
    const played = s ? note(s) : -1;
    SPOTS.slice(0, v?.parts ?? 4).forEach((p, i) => {
      const on = worked === i || played === i;
      out.push({ id: `p${i}`, shape: `part:${i}${on ? ':on' : ''}`, at: at(p), turn, hop: 0.12, size: BIG * (played === i ? 1.25 : 1), ...(s?.seat !== null && s ? { press: () => use(s, i) } : {}) });
    });
    // Its patience: eight lamps that go out one by one.
    const left = s && v?.phase === 'call' ? Math.max(0, Math.ceil((1 - since(s) / v.ms) * 8)) : 0;
    for (let i = 0; i < 8; i++) out.push({ id: `lamp${i}`, shape: `lamp:${7 - i}${i < left ? ':on' : ''}`, at: at([(i - 3.5) * 0.034, 0.262, 0.132]), turn, hop: 0.12, size: BIG });
    if (!v || !s) return out;
    // In front of it, low, where the eyes are.
    const front = ring(yaw, 0.84);
    const over: V3 = [front.x, TOP + 0.05, front.z];
    const say = (words: string, colour: string): void => void out.push({ id: 'call', shape: `~call:${words}|${colour}`, at: over, quick: true });
    if (v.phase === 'ready') say('Get ready…', '#ffe9b0');
    else if (v.phase === 'show') say('Watch!', '#ffe9b0');
    else if (v.phase === 'call' && v.mode === 'tune') say(`${v.done} of ${v.long}`, '#ffe14a');
    else if (v.phase === 'call') say(PARTS[v.want[0]!]!.call, HUES[v.want[0]!]!);
    for (let i = 0; i < s.n; i++) {
      if (i === s.seat) continue;
      const own = place(i, s.n).yaw;
      const p = ring(own, 1.02);
      // Who sits behind it is named over it.
      const far = Math.cos(own - yaw) < -0.4;
      const now = s.turn.includes(i) && v.mode !== 'all';
      out.push({ id: `n${i}`, shape: `tag:${s.name(i)}|${v.alive[i] ? `${v.points[i]}` : 'out'}|${!v.alive[i] ? '#8a8a94' : now ? '#ffd23f' : COLOURS[i]}|0.34${now ? '|now' : ''}`, at: [p.x, TOP + (far ? 0.86 : 0.3), p.z] });
    }
    return out;
  },
  frame(s, dt) {
    if (!s.v) return;
    const had = s.ui.beat as { n: number; at: number } | undefined;
    if (had?.n !== s.v.beat) {
      s.ui.beat = { n: s.v.beat, at: performance.now() };
      if (s.v.phase === 'call' && s.v.mode !== 'tune') shout(PARTS[s.v.want[0]!]!.call);
    }
    // Only what moves by the clock is drawn again.
    s.ui.tock = (s.ui.tock ?? 0) + dt;
    const now = note(s);
    if (now !== s.ui.note) {
      s.ui.note = now;
      if (now >= 0) SOUNDS[now]!();
      s.again();
    } else if (s.v.phase === 'call' && s.ui.tock > 0.09) {
      s.ui.tock = 0;
      s.again();
    }
  },
  keys: ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'Digit7', 'Digit8'],
  key: (s, code) => use(s, Number(code.slice(5)) - 1),
  score: (s, i) => (s.v.alive[i] ? String(s.v.points[i]) : `${s.v.points[i]} · out`),
  words(s) {
    const { v } = s;
    if (s.seat !== null && !v.alive[s.seat]) return 'You are out. Watch the others';
    if (v.phase === 'show') return 'Watch the tune';
    if (v.phase !== 'call') return v.mode === 'all' ? 'Hands ready' : v.turn === s.seat ? 'You are next' : `${s.name(v.turn)} is next`;
    return s.mine ? (v.mode === 'tune' ? 'Play the tune' : 'Now!') : v.mode === 'all' ? 'Done. Wait for the others' : `${s.name(v.turn)}…`;
  },
  view(s) {
    const yaw = place(s.seat ?? 0, s.n || 1).yaw;
    if (s.angle === 'top') return fromAbove(yaw, boxFrom(yaw, -0.6, 0.6, TOP, TOP + 0.66, -0.45, 0.75), 0.6);
    return fromSeat(yaw, 1.4, boxFrom(yaw, -0.56, 0.56, TOP, TOP + 0.62, -0.3, 0.86), 1.75);
  },
  angles: ['seat', 'top'],
  place,
  rules: [
    'The Gizmo shouts for one of its parts. Work that part, and only that one, before its lamps go out: click it, or press its number from 1 up. Every call is quicker than the last.',
    'Hand it round: it comes to each of you in turn; get it wrong or be too late and you are out. Everyone at once: you all work the same call. The last one left wins. On your own, see how many you can answer.',
    'Remember the tune: it plays a tune on its parts, one longer each time, and you play it back.',
    'Parts 1 to 4 are the plunger, the crank, the horn and the chain. The workshop add-on brings the dial and the bellows, the electric one the switch and the duck.',
  ],
  sound(before, now) {
    const { last } = now.v;
    if (last && JSON.stringify(last) + now.v.beat !== JSON.stringify(before.v.last) + before.v.beat && last.seat !== now.seat) {
      now.ui.work = { part: last.part, at: performance.now() };
      SOUNDS[last.part]!();
      setTimeout(() => now.again(), 190);
    }
    const fell = now.v.alive.some((a, i) => !a && before.v.alive[i]);
    if (fell) (now.seat !== null && !now.v.alive[now.seat] && before.v.alive[now.seat] ? womp : deny)();
    else if (now.v.phase === 'rest' && before.v.phase === 'call') rise(Math.min(8, now.v.round / 3));
    else if (now.v.phase === 'call' && before.v.phase !== 'call') clack();
  },
};
