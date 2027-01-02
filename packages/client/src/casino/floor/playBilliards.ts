// The billiards table, played where it stands: you walk round it, point along the cloth and draw the
// cue back. The game itself is poolDesk.ts.
import * as THREE from 'three';
import { BALL_R, FRAME_S, POCKETS, TABLE, freeSpot, groupFor, groupOf, rack, roll, type Ball, type Frame, type PoolAim } from '@proxytable/shared';
import { make } from '../../progress/ui.js';
import { COLOURS, openDesk, reachOf, type PoolFace, type PoolTable, type Spot } from '../poolDesk.js';
import { BULB, FELT, GOLD, WOOD, paint, type Kit } from './kit.js';
import type { Moving } from './machines.js';
import { fitText, painted } from './paint.js';
import type { Station } from './plan.js';
import { isNumbers, live, type Host, type Offer, type Played, type View } from './play.js';

/** Metres for one table unit: the cloth is 2.1 by 4.2, its length away from the front. */
const M = 0.021;
const R = BALL_R * M;
const CLOTH = 0.875;
/** The bottom of the pockets, the top of the rail, and how far behind the cushions' edge the rail begins. */
const FLOOR = 0.79;
const RAIL_TOP = CLOTH + 0.08;
const RAIL = 0.05;
const HALF = { w: (TABLE.height * M) / 2, d: (TABLE.width * M) / 2 };
/** Breaking is done from the front: the table's x runs away from it. */
const place = (x: number, y: number, up = R): THREE.Vector3 => new THREE.Vector3((y - TABLE.height / 2) * M, CLOTH + up, (TABLE.width / 2 - x) * M);
/** How far the pointer is drawn back for the hardest shot, as a part of the picture's height. */
const PULL = 0.32;
/** Less than this and the shot is called off. */
const LEAST = 0.05;

/** What can be seen of a game, for those who look on. They roll a shot again for themselves. */
interface PoolLook {
  id: string;
  shots: number;
  /** x and y of each ball in turn; null for one that is down or in somebody's hand. */
  balls: ([number, number] | null)[];
  shot: { vx: number; vy: number } | null;
  /** Which way the cue points, and how far it is drawn back. */
  aim: { x: number; y: number; pull: number } | null;
}

function readLook(raw: object | null): PoolLook | null {
  const { id, shots, balls, shot, aim } = (raw ?? {}) as Partial<PoolLook>;
  if (typeof id !== 'string' || typeof shots !== 'number' || !Array.isArray(balls) || balls.length !== 16 || !balls.every((b) => b === null || isNumbers(b, 2))) return null;
  return {
    id,
    shots,
    balls,
    shot: shot && isNumbers([shot.vx, shot.vy]) ? shot : null,
    aim: aim && isNumbers([aim.x, aim.y, aim.pull]) && Math.hypot(aim.x, aim.y) > 0 ? aim : null,
  };
}

function ballFace(i: number): THREE.Material {
  const colour = COLOURS[i > 8 ? i - 8 : i]!;
  const map = painted(256, 128, (g) => {
    g.fillStyle = i > 8 ? COLOURS[0]! : colour;
    g.fillRect(0, 0, 256, 128);
    if (i > 8) {
      g.fillStyle = colour;
      g.fillRect(0, 34, 256, 60);
    }
    for (const x of [64, 192]) {
      g.fillStyle = i ? '#ffffff' : '#d7262f';
      g.beginPath();
      g.arc(x, 64, i ? 21 : 6, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#111111';
      if (i) fitText(g, String(i), x, 66, 30, 30);
    }
  });
  return new THREE.MeshStandardMaterial({ map, roughness: 0.12, metalness: 0 });
}

export function billiards(kit: Kit, s: Station, offer: Offer): Moving {
  // ---- the table
  const w = HALF.w * 2 + 0.4;
  const d = HALF.d * 2 + 0.4;
  for (const x of [-1, 1]) for (const z of [-1, 1]) kit.cylinder(0.13, 0.17, 0.62, WOOD, x * (w / 2 - 0.25), 0.31, z * (d / 2 - 0.3));
  kit.box(w, 0.2, d, WOOD, 0, FLOOR - 0.1, 0);
  // Drawn flat and laid down: a shape's y runs away from the front.
  const laid = (geometry: THREE.BufferGeometry, material: THREE.Material, y: number): THREE.Mesh => kit.mesh(geometry.rotateX(-Math.PI / 2), material, 0, y, 0);
  const outline = (hw: number, hd: number): THREE.Shape => new THREE.Shape([[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]].map(([x, y]) => new THREE.Vector2(x, y)));
  /** The pockets the way round the table, each with the way it lies from the middle and how much of it the rail goes round. */
  const pockets = [0, 45, 135, 180, 225, 315].map((deg) => {
    const way = (deg * Math.PI) / 180;
    const p = POCKETS.map((q) => ({ r: q.r * M, x: place(q.x, q.y).x, y: -place(q.x, q.y).z })).find((q) => (deg % 90 ? Math.sign(q.x) === Math.sign(Math.cos(way)) && Math.abs(q.y) > 0.1 && Math.sign(q.y) === Math.sign(Math.sin(way)) : Math.abs(q.y) < 0.1 && Math.sign(q.x) === Math.sign(Math.cos(way))))!;
    const inside = Math.acos((HALF.w + RAIL - Math.abs(p.x)) / p.r);
    return { ...p, way, half: deg % 90 ? Math.PI / 4 + inside : inside };
  });
  const cloth = outline(w / 2 - 0.01, d / 2 - 0.01);
  for (const p of pockets) cloth.holes.push(new THREE.Path().absarc(p.x, p.y, p.r, 0, Math.PI * 2, true) as THREE.Path);
  laid(new THREE.ShapeGeometry(cloth, 40), FELT, CLOTH).castShadow = false;
  const rail = outline(w / 2, d / 2);
  rail.holes.push(new THREE.Path(pockets.flatMap((p) => Array.from({ length: 25 }, (_, i) => {
    const a = p.way + p.half * (i / 12 - 1);
    return new THREE.Vector2(p.x + Math.cos(a) * p.r, p.y + Math.sin(a) * p.r);
  }))));
  laid(new THREE.ExtrudeGeometry(rail, { depth: RAIL_TOP - FLOOR, bevelEnabled: false }), WOOD, FLOOR);
  const cushion = paint('#0c5a31', 0.9, 0);
  /** A cushion from `a` to `b` along a side `out` from the middle, its ends cut back towards the pockets. */
  const bank = (a: number, b: number, out: number, turn: number): void => {
    const sunk = 0.045;
    const shape = new THREE.Shape([[a, -out - RAIL], [b, -out - RAIL], [b - sunk, -out], [a + sunk, -out]].map(([x, y]) => new THREE.Vector2(x, y)));
    const mesh = laid(new THREE.ExtrudeGeometry(shape, { depth: 0.06, bevelEnabled: false }), cushion, CLOTH);
    mesh.rotation.y = turn;
    mesh.castShadow = false;
  };
  for (const side of [0, 1]) {
    bank(-HALF.w + 0.105, HALF.w - 0.105, HALF.d, side * Math.PI);
    for (const half of [-1, 1]) bank(half < 0 ? -HALF.d + 0.105 : 0.1, half < 0 ? -0.1 : HALF.d - 0.105, HALF.w, Math.PI / 2 + side * Math.PI);
  }
  for (const side of [-1, 1]) for (let i = 1; i < 8; i++) if (i !== 4) kit.cylinder(0.011, 0.011, 0.004, paint('#f6e3a6', 0.3), side * (HALF.w + 0.13), RAIL_TOP + 0.001, (i / 4 - 1) * HALF.d, 10);
  const leather = new THREE.MeshStandardMaterial({ color: '#14100e', roughness: 0.85, side: THREE.DoubleSide });
  const hole = new THREE.MeshBasicMaterial({ color: '#000000' });
  for (const p of pockets) {
    // Down into the table, and up the rail behind it.
    const well = kit.mesh(new THREE.CylinderGeometry(p.r, p.r, CLOTH - FLOOR, 32, 1, true), leather, p.x, (CLOTH + FLOOR) / 2, -p.y);
    const floor = kit.cylinder(p.r, p.r, 0.002, hole, p.x, FLOOR + 0.002, -p.y, 32);
    const behind = kit.mesh(new THREE.CylinderGeometry(p.r - 0.002, p.r - 0.002, RAIL_TOP - CLOTH, 32, 1, true, p.way - p.half + Math.PI / 2, p.half * 2), leather, p.x, (RAIL_TOP + CLOTH) / 2, -p.y);
    const lip = kit.mesh(new THREE.TorusGeometry(p.r + 0.004, 0.011, 8, 32, p.half * 2).rotateZ(p.way - p.half).rotateX(-Math.PI / 2), GOLD, p.x, RAIL_TOP, -p.y);
    for (const part of [well, floor, behind, lip]) part.castShadow = false;
  }
  // The lamp over it.
  kit.box(0.5, 0.04, 3, GOLD, 0, 3.02, 0).castShadow = false;
  for (const z of [-1.2, 0, 1.2]) {
    const shade = kit.mesh(new THREE.ConeGeometry(0.42, 0.34, 28, 1, true), new THREE.MeshStandardMaterial({ color: '#0d6b3a', roughness: 0.3, metalness: 0.2, side: THREE.DoubleSide }), 0, 2.72, z);
    shade.castShadow = false;
    kit.ball(0.12, BULB, 0, 2.62, z).castShadow = false;
    kit.cylinder(0.012, 0.012, 1.4, GOLD, 0, 3.55, z, 6).castShadow = false;
  }

  // ---- the balls and the cue, which move when someone plays
  const round = new THREE.SphereGeometry(R, 32, 24);
  const under = new THREE.CircleGeometry(R * 1.05, 24).rotateX(-Math.PI / 2);
  const dark = new THREE.MeshBasicMaterial({ color: '#000000', transparent: true, opacity: 0.4, depthWrite: false });
  const balls = Array.from({ length: 16 }, (_, i) => {
    const mesh = live(kit.mesh(round, ballFace(i), 0, 0, 0));
    const shadow = live(kit.mesh(under, dark, 0, 0, 0));
    mesh.castShadow = shadow.castShadow = shadow.receiveShadow = false;
    mesh.rotation.set(i, i * 2, 0);
    return { mesh, shadow, x: NaN, y: NaN, fell: 0 };
  });
  const axis = new THREE.Vector3();
  const turned = new THREE.Quaternion();
  /** Puts a ball there, rolling it over the cloth in between when `rolled`. */
  function put(i: number, x: number, y: number, rolled: boolean): void {
    const b = balls[i]!;
    const at = place(x, y);
    const far = Math.hypot(x - b.x, y - b.y);
    if (rolled && far > 0) b.mesh.quaternion.premultiply(turned.setFromAxisAngle(axis.set(at.z - b.mesh.position.z, 0, b.mesh.position.x - at.x).normalize(), far / BALL_R));
    b.mesh.position.copy(at);
    b.shadow.position.set(at.x + 0.008, CLOTH + 0.0025, at.z + 0.008);
    b.mesh.visible = b.shadow.visible = true;
    b.x = x;
    b.y = y;
    b.fell = 0;
  }
  function lay(from: readonly Ball[]): void {
    from.forEach((b, i) => {
      if (!b.down) return put(i, b.x, b.y, false);
      balls[i]!.shadow.visible = false;
      if (!balls[i]!.fell) balls[i]!.mesh.visible = false;
    });
  }
  lay(rack().balls);

  const cue = new THREE.Group();
  const stick = (from: number, to: number, thin: number, thick: number, material: THREE.Material): void => {
    const part = new THREE.Mesh(new THREE.CylinderGeometry(thin, thick, to - from, 14), material);
    // Lying along +z, its tip at the middle.
    part.rotation.x = -Math.PI / 2;
    part.position.z = (from + to) / 2;
    cue.add(part);
  };
  stick(0, 0.012, 0.0062, 0.0064, paint('#3f7fd0', 0.9, 0));
  stick(0.012, 0.04, 0.0064, 0.0068, paint('#f3ead6', 0.4, 0));
  stick(0.04, 0.95, 0.0068, 0.0105, paint('#d9a765', 0.35, 0));
  stick(0.95, 1.5, 0.0105, 0.015, paint('#3a1408', 0.3, 0));
  live(cue);
  kit.to.add(cue);
  const resting = (): void => {
    cue.visible = true;
    cue.position.set(0.32, CLOTH + 0.1, 1.45);
    cue.rotation.set(-0.045, -0.2, 0);
  };
  resting();
  /** The cue behind the ball at `at`, pointing along (x, y), a direction of length 1. */
  function pointCue(at: Spot, u: Spot, pull: number): void {
    const way = new THREE.Vector3(u.y, 0, -u.x);
    cue.visible = true;
    cue.position.copy(place(at.x, at.y)).addScaledVector(way, -(R + 0.012 + pull * 0.3)).setY(CLOTH + R + 0.006 + pull * 0.035);
    cue.rotation.set(-0.11, Math.atan2(-way.x, -way.z), 0, 'YXZ');
  }
  /** A moment of a rolling shot. */
  function rolledTo({ at }: Frame): void {
    for (let i = 0; i < 16; i++) {
      const x = at[i * 2]!;
      if (!Number.isNaN(x)) put(i, x, at[i * 2 + 1]!, true);
      else if (balls[i]!.shadow.visible) {
        balls[i]!.shadow.visible = false;
        balls[i]!.fell = 0.001;
      }
    }
  }

  // ---- another's game, looked on at
  let seen: PoolLook | null = null;
  /** The shot being rolled, and the last one that was. */
  let film: { frames: readonly Frame[]; time: number } | null = null;
  let filmed = '';
  let playing = false;
  function showSeen(): void {
    if (!seen) return;
    lay(seen.balls.map((b) => (b ? { x: b[0], y: b[1], down: false } : { x: 0, y: 0, down: true })));
    const white = seen.balls[0];
    cue.visible = false;
    if (seen.aim && white) {
      const far = Math.hypot(seen.aim.x, seen.aim.y);
      pointCue({ x: white[0]!, y: white[1]! }, { x: seen.aim.x / far, y: seen.aim.y / far }, seen.aim.pull);
    }
  }
  function clearTable(): void {
    lay(rack().balls);
    resting();
  }

  offer({
    show(raw) {
      if (playing) return;
      const next = readLook(raw);
      if (!next) {
        if (seen) clearTable();
        seen = film = null;
        return;
      }
      const shot = `${next.id} ${next.shots}`;
      // Come upon in the middle, a shot is not rolled from its start.
      const fresh = seen?.id === next.id;
      seen = next;
      if (next.shot && shot !== filmed) {
        filmed = shot;
        if (fresh) {
          cue.visible = false;
          film = { frames: roll(next.balls.map((b) => (b ? { x: b[0], y: b[1], down: false } : { x: 0, y: 0, down: true })), next.shot.vx, next.shot.vy, true).frames, time: 0 };
        }
      }
      // What comes in while the balls roll is shown when they have stopped.
      if (!film && !next.shot) showSeen();
    },
    move(dt) {
      // What went down a pocket drops out of sight.
      for (const b of balls) {
        if (!b.fell) continue;
        b.fell += dt;
        b.mesh.position.y -= dt * 0.9;
        if (b.fell > 0.25) {
          b.mesh.visible = false;
          b.fell = 0;
        }
      }
      if (!film) return;
      film.time += dt;
      const frame = film.frames[Math.floor(film.time / FRAME_S)];
      if (frame) return rolledTo(frame);
      film = null;
      if (!seen?.shot) showSeen();
    },
    sit(host) {
      playing = true;
      seen = film = null;
      filmed = '';
      clearTable();
      return play(host);
    },
  });

  function play(host: Host): Played {
    // ---- what helps to aim
    const white = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.55, depthWrite: false });
    const strip = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    const line = new THREE.Mesh(strip, white);
    const onward = new THREE.Mesh(strip, new THREE.MeshBasicMaterial({ color: '#ffe58a', transparent: true, opacity: 0.6, depthWrite: false }));
    const ring = new THREE.Mesh(new THREE.RingGeometry(R * 0.86, R, 32).rotateX(-Math.PI / 2), white);
    const helps = [line, onward, ring];
    kit.to.add(...helps);
    const stretch = (mesh: THREE.Mesh, a: Spot, b: Spot, wide: number): void => {
      const from = place(a.x, a.y, 0.004);
      const to = place(b.x, b.y, 0.004);
      mesh.position.copy(from).lerp(to, 0.5);
      mesh.rotation.y = Math.atan2(to.x - from.x, to.z - from.z);
      mesh.scale.set(wide, 1, from.distanceTo(to));
    };

    /** The line of a shot, the ball it would meet and the cue behind it. */
    function aimAlong(all: readonly Ball[], at: Spot, u: Spot, back: number): void {
      const reach = reachOf(all, at, u.x, u.y);
      const stop = { x: at.x + u.x * reach.far, y: at.y + u.y * reach.far };
      if (reach.far > BALL_R) {
        line.visible = true;
        stretch(line, { x: at.x + u.x * BALL_R, y: at.y + u.y * BALL_R }, stop, 0.006);
      }
      ring.visible = true;
      ring.position.copy(place(stop.x, stop.y, 0.005));
      if (reach.ball !== null) {
        // Which way the ball that is hit sets off.
        const hit = all[reach.ball]!;
        onward.visible = true;
        stretch(onward, hit, { x: hit.x + (hit.x - stop.x) * 3, y: hit.y + (hit.y - stop.y) * 3 }, 0.007);
      }
      pointCue(at, u, back);
    }

    // ---- where you stand and what you point at
    let table: PoolTable | null = null;
    /** Which way you look along the cloth, in the table's own directions; and from how high and far. */
    let turn = 0;
    let height = 0.5;
    let near = 1;
    let aim: Spot = { x: 1, y: 0 };
    let ghost: Spot | null = null;
    /** Where the button went down, and how far the cue is drawn back from there. */
    let from: number | null = null;
    let pull = 0;
    let walking = false;
    /** Another player's aim as it is drawn, and how long the balls have rolled. */
    let watched: PoolAim | null = null;
    let struck = 0;
    let mine = false;
    const held = new Set<string>();
    /** The way of the cue as last worked out. */
    let way: Spot = { x: 1, y: 0 };
    function showOthers(): void {
      const state = table?.state;
      if (!table || !state) return;
      const { shot } = table;
      const white = table.placing() ? ghost : table.cue();
      const look: PoolLook = {
        id: table.id,
        ...(table.id.startsWith('practice') ? {} : { table: table.id }),
        shots: state.shots,
        balls: (shot?.from ?? state.balls).map((b, i) => (i === 0 && !shot ? white && [white.x, white.y] : b.down ? null : [b.x, b.y])),
        shot: shot && { vx: shot.vx, vy: shot.vy },
        aim: mine ? { ...way, pull } : null,
      };
      host.show(look);
    }

    const controls = make('div', 'cs-3d-row');
    const meter = make('i');
    const bar = make('div', 'cs-3d-pull');
    bar.append(meter);
    controls.append(bar, make('span', 'pg-dim', 'A and D walk round the table, W and S look from higher or lower.'));
    const said = make('div', 'cs-pool');

    function pointed(): Spot | null {
      const sight = host.sight();
      if (sight.direction.y >= -0.001) return null;
      const t = (CLOTH + R - sight.origin.y) / sight.direction.y;
      const at = sight.at(t, new THREE.Vector3());
      return { x: TABLE.width / 2 - at.z / M, y: TABLE.height / 2 + at.x / M };
    }
    function drop(): void {
      from = null;
      pull = 0;
      meter.style.width = '0';
    }
    /** To the nearest ball that may be hit, as you come to the table for a shot. */
    function stepUp(): void {
      const state = table?.state;
      const at = table?.cue();
      if (!state || !at) return;
      const group = groupFor(state, state.turn);
      const own = state.balls.flatMap((b, i) => (i && !b.down && i !== 8 && (!group || groupOf(i) === group) ? [b] : []));
      const aims = state.shots === 0 ? [state.balls[1]!] : own.length ? own : [state.balls[8]!];
      const best = aims.reduce((a, b) => (Math.hypot(b.x - at.x, b.y - at.y) < Math.hypot(a.x - at.x, a.y - at.y) ? b : a));
      turn = Math.atan2(best.y - at.y, best.x - at.x);
      aim = { x: best.x - at.x, y: best.y - at.y };
    }

    const look = (sat: PoolTable): PoolFace => {
      table = sat;
      return {
        controls,
        how: { place: 'click the cloth to put the cue ball down.', shoot: 'point where to shoot, hold the button, pull back and let go.' },
        paint() {
          if (!sat.state) return;
          const { rolling } = sat;
          if (rolling) rolledTo(rolling);
          else {
            lay(sat.state.balls);
            const at = sat.cue();
            if (at) put(0, at.x, at.y, false);
          }
          const now = sat.myShot() && !sat.placing();
          if (now && !mine) stepUp();
          mine = now;
        },
        gone() {
          table = null;
          mine = false;
          drop();
          clearTable();
        },
      };
    };
    const waiting = (host.here() as { table?: unknown } | null)?.table;
    const desk = openDesk(said, look, typeof waiting === 'string' ? waiting : undefined);
    const panel = make('div');
    panel.append(said);

    return {
      panel,
      held,
      turns: () => mine,
      view(): View {
        const at = table?.cue();
        if (mine && at) {
          const way = new THREE.Vector3(Math.sin(turn), 0, -Math.cos(turn));
          const ball = place(at.x, at.y);
          const back = (0.75 + height * 0.75) * near;
          return { from: ball.clone().addScaledVector(way, -back).setY(CLOTH + (0.28 + height * 0.9) * near), to: ball.clone().addScaledVector(way, 0.42 - pull * 0.05).setY(CLOTH - 0.12) };
        }
        // The whole table, from its front end.
        return { from: new THREE.Vector3(0, 2.75, 4.15), to: new THREE.Vector3(0, CLOTH - 0.35, 0.35) };
      },
      stand() {
        const at = table?.cue();
        if (!mine || !at) return { x: 0.75, z: HALF.d + 0.75, yaw: 0.25 };
        // Behind the cue, at the table's edge.
        const ball = place(at.x, at.y);
        const back = { x: -Math.sin(turn), z: Math.cos(turn) };
        const edge = { x: HALF.w + 0.6, z: HALF.d + 0.6 };
        const far = Math.min(back.x ? (Math.sign(back.x) * edge.x - ball.x) / back.x : Infinity, back.z ? (Math.sign(back.z) * edge.z - ball.z) / back.z : Infinity);
        return { x: ball.x + back.x * far, z: ball.z + back.z * far, yaw: -turn };
      },
      move(dt) {
        const has = (...codes: string[]): number => (codes.some((c) => held.has(c)) ? 1 : 0);
        turn += (has('KeyD', 'ArrowRight') - has('KeyA', 'ArrowLeft')) * dt * 1.3;
        height = Math.min(1.1, Math.max(0, height + (has('KeyW', 'ArrowUp') - has('KeyS', 'ArrowDown')) * dt));
        showOthers();
        const state = table?.state;
        const at = table?.cue();
        for (const help of helps) help.visible = false;
        if (!state || !table) return;
        struck = table.rolling ? struck + dt : 0;
        const { shot, theirs } = table;
        // The cue goes through the ball, whoever holds it, and then out of the way.
        if (shot && struck < 0.3) {
          const far = Math.hypot(shot.vx, shot.vy);
          const white = shot.from[0]!;
          return pointCue(white, { x: shot.vx / far, y: shot.vy / far }, -0.12 * Math.min(1, struck / 0.08));
        }
        if (theirs) {
          // What is told ten times a second, seen as one movement.
          const part = watched ? 1 - Math.exp(-dt * 14) : 1;
          const was = watched ?? theirs;
          watched = { x: was.x + (theirs.x - was.x) * part, y: was.y + (theirs.y - was.y) * part, dx: was.dx + (theirs.dx - was.dx) * part, dy: was.dy + (theirs.dy - was.dy) * part, pull: was.pull + (theirs.pull - was.pull) * part };
          put(0, watched.x, watched.y, false);
          const far = Math.hypot(watched.dx, watched.dy);
          cue.visible = far > 0.01;
          if (far > 0.01) aimAlong(state.balls, watched, { x: watched.dx / far, y: watched.dy / far }, watched.pull);
          return;
        }
        watched = null;
        if (table.placing()) {
          ghost = pointed();
          const free = !!ghost && freeSpot(state.balls, ghost.x, ghost.y);
          if (ghost && free) put(0, ghost.x, ghost.y, false);
          else {
            ghost = null;
            balls[0]!.mesh.visible = balls[0]!.shadow.visible = false;
          }
          cue.visible = false;
          if (ghost) table.aiming({ ...ghost, dx: 0, dy: 0, pull: 0 });
          return;
        }
        cue.visible = mine && !!at;
        if (!mine || !at) return;
        // The aim holds still while the cue is drawn back or you walk round.
        if (from === null && !walking) {
          const to = pointed();
          if (to && Math.hypot(to.x - at.x, to.y - at.y) > BALL_R) aim = { x: to.x - at.x, y: to.y - at.y };
        }
        const far = Math.hypot(aim.x, aim.y);
        const u = { x: aim.x / far, y: aim.y / far };
        way = u;
        table.aiming({ x: at.x, y: at.y, dx: u.x, dy: u.y, pull });
        aimAlong(state.balls, at, u, pull);
      },
      press(e) {
        if (!table) return;
        if (e.button === 2) return void (walking = mine);
        if (e.button !== 0) return;
        if (table.placing()) {
          const at = pointed();
          if (at) table.put(at);
        } else if (mine) {
          from = e.clientY;
          pull = 0;
        }
      },
      point(e) {
        if (walking) {
          turn += e.movementX * 0.005;
          height = Math.min(1.1, Math.max(0, height + e.movementY * 0.003));
        } else if (from !== null) {
          pull = Math.min(1, Math.max(0, (e.clientY - from) / (innerHeight * PULL)));
          meter.style.width = `${pull * 100}%`;
        }
      },
      release(e) {
        walking = false;
        if (from === null) return;
        const power = e.type === 'pointerup' ? pull : 0;
        drop();
        if (power >= LEAST) table?.strike(aim, power);
      },
      wheel: (e) => void (near = Math.min(1.8, Math.max(0.6, near * (e.deltaY < 0 ? 0.9 : 1.1)))),
      close() {
        desk.leave();
        playing = false;
        clearTable();
        for (const help of helps) help.removeFromParent();
        strip.dispose();
        ring.geometry.dispose();
        white.dispose();
        (onward.material as THREE.Material).dispose();
      },
    };
  }
  return () => {};
}
