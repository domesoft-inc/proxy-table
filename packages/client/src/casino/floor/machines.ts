// The machines and tables on the casino floor. Each is built about its own middle, its front looking
// towards +z, inside the size the plan gives it.
import * as THREE from 'three';
import { ANVIL, OGRE_SYMBOLS, SYMBOLS } from '@proxytable/shared';
import minesArt from '../art/mines.svg';
import pokerArt from '../art/poker.svg';
import { ART } from '../ogre.js';
import { pictureUrl } from '../pictures.js';
import scratchArt from '../art/scratch.svg';
import { CHASE, CHROME, DARK, FELT, GOLD, WOOD, glow, lit, make3d, paint, stool, type Kit } from './kit.js';
import { figure } from './people.js';
import { fitText, neon, painted, picture, playingCard, reel } from './paint.js';
import type { Station } from './plan.js';
import { live, type Offer } from './play.js';
import { SEATS, blackjackStand, hiloStand } from './playCards.js';
import { clawMachine } from './playClaw.js';
import { pokerStand } from './playPoker.js';
import { roulette } from './playRoulette.js';
import { plinkoStand } from './playPlinko.js';
import { raceStand } from './playRace.js';
import { minesStand } from './playMines.js';
import { scratchStand } from './playScratch.js';
import { billiards } from './playBilliards.js';
import { airHockey } from './playHockey.js';
import { noughts } from './playNoughts.js';
import { ogreStand } from './playOgre.js';
import { battleship } from './playSea.js';
import { reelAt, reelStrip, slotsStand } from './playSlots.js';
import { arcadeMachine } from './arcade/index.js';
import { jukebox } from './jukebox.js';
import { wheel } from './playWheel.js';
import { art } from './screen.js';
import { tvSet } from './tv.js';
import { TABLES } from '../tables/index.js';
import { openTable } from '../tables/stand.js';

/** What a machine does by itself, given the time in seconds. */
export type Moving = (t: number) => void;

/** A cabinet cut from its outline as seen from the side: [forward, up] points. */
function cabinet(kit: Kit, outline: readonly (readonly [number, number])[], w: number, material: THREE.Material): void {
  const shape = new THREE.Shape(outline.map(([z, y]) => new THREE.Vector2(z, y)));
  const geometry = new THREE.ExtrudeGeometry(shape, { depth: w - 0.06, bevelEnabled: true, bevelThickness: 0.03, bevelSize: 0.03, bevelSegments: 3 });
  // Drawn in x and y, and drawn out along z: turned so that forward is +z.
  geometry.rotateY(-Math.PI / 2);
  kit.mesh(geometry, material, (w - 0.06) / 2, 0, 0);
}

function bulbArch(kit: Kit, w: number, y: number, rise: number, z: number, count: number): void {
  for (let i = 0; i < count; i++) {
    const a = Math.PI * (i / (count - 1));
    kit.mesh(new THREE.SphereGeometry(0.038, 8, 6), CHASE[i % 3]!, -Math.cos(a) * w * 0.5, y + Math.sin(a) * rise, z);
  }
}

/** The machine's pay table: each symbol, and how many times the bet it brings. */
const tables = new Map<number, THREE.CanvasTexture>();
function payTable(reels: number): THREE.CanvasTexture {
  const made = tables.get(reels);
  if (made) return made;
  const rows = reels === 3 ? SYMBOLS.map((s) => ({ url: pictureUrl(s.icon), pays: `${s.pays}×` })) : OGRE_SYMBOLS.slice(0, ANVIL).map((s, i) => ({ url: ART[i]!, pays: s.pays.join(' / ') }));
  const W = 1024;
  const H = 440;
  const texture = painted(W, H, () => {});
  const g = (texture.image as HTMLCanvasElement).getContext('2d')!;
  const paintIt = (): void => {
    g.fillStyle = '#1a0508';
    g.fillRect(0, 0, W, H);
    g.fillStyle = '#ffd23f';
    fitText(g, reels === 3 ? 'THREE ALIKE PAY · TWO GIVE THE BET BACK' : '3 / 4 / 5 REELS IN A ROW PAY', W / 2, 38, W - 60, 40);
    const deep = (H - 76) / Math.ceil(rows.length / 2);
    const drawn = rows.map((row, i) => {
      const x = 40 + (i % 2) * (W / 2);
      const y = 72 + Math.floor(i / 2) * deep;
      g.fillStyle = 'rgba(255, 255, 255, 0.07)';
      g.fillRect(x - 14, y + 4, W / 2 - 50, deep - 8);
      g.fillStyle = '#fff6dc';
      fitText(g, row.pays, x + 290, y + deep / 2 + 3, 300, deep * 0.62);
      return art(g, row.url, x, y + 8, deep - 16, deep - 16);
    });
    texture.needsUpdate = true;
    if (drawn.includes(false)) setTimeout(paintIt, 150);
  };
  paintIt();
  tables.set(reels, texture);
  return texture;
}

// ---- the slot machines -----------------------------------------------------------------------

function slotMachine(kit: Kit, s: Station, at: number, group: THREE.Group, offer: Offer, o: { body: string; title: string; neon: string; reels: number }): Moving {
  const w = s.w - 0.16;
  const body = paint(o.body, 0.22, 0.25);
  cabinet(kit, [[-0.55, 0], [0.42, 0], [0.42, 0.85], [0.6, 0.98], [0.6, 1.06], [0.3, 1.18], [0.16, 2.0], [0.16, 2.1], [-0.55, 2.1]], w, body);
  // The arched sign over it.
  const arch = new THREE.Shape();
  arch.moveTo(-w / 2, 0);
  arch.lineTo(w / 2, 0);
  arch.lineTo(w / 2, 0.22);
  arch.quadraticCurveTo(0, 0.86, -w / 2, 0.22);
  arch.closePath();
  kit.mesh(new THREE.ExtrudeGeometry(arch, { depth: 0.5, bevelEnabled: true, bevelSize: 0.03, bevelThickness: 0.03, bevelSegments: 2 }), GOLD, 0, 2.12, -0.4);
  kit.plane(w * 0.86, 0.32, lit(neon(o.title, o.neon, (w * 0.86) / 0.32), 0.95), 0, 2.3, 0.145);
  bulbArch(kit, w * 0.96, 2.34, 0.33, 0.14, 13);
  // The window, tilted back, with the reels behind it.
  const window3d = new THREE.Group();
  window3d.position.set(0, 1.58, 0.262);
  window3d.rotation.x = -0.169;
  const face = make3d(window3d);
  face.box(w * 0.92, 0.66, 0.05, GOLD, 0, 0, 0);
  face.box(w * 0.86, 0.58, 0.05, DARK, 0, 0, 0.012);
  const cell = (w * 0.82) / o.reels;
  const strips = Array.from({ length: o.reels }, (_, i) => {
    const map = o.reels === 3 ? reelStrip() : reel();
    map.offset.y = o.reels === 3 ? reelAt((i * 3 + at) % 6) : ((i * 3 + at) % 8) / 8;
    face.plane(cell * 0.92, 0.54, new THREE.MeshStandardMaterial({ map, emissive: '#ffffff', emissiveMap: map, emissiveIntensity: 0.3, roughness: 0.6 }), (i - (o.reels - 1) / 2) * cell, 0, 0.04);
    return map;
  });
  const line = glow('#ff2d3d', 2.5).clone();
  face.box(w * 0.84, 0.012, 0.01, line, 0, 0, 0.048);
  kit.to.add(window3d);
  // The deck of buttons, and the belly glass under it.
  ['#ffd23f', '#ff4a5e', '#4ac8ff', '#5cf08a'].forEach((c, i) => {
    const b = kit.cylinder(0.055, 0.06, 0.05, glow(c, 1.1), (i - 1.5) * w * 0.2, 1.135, 0.46);
    b.rotation.x = 0.38;
  });
  kit.box(w * 0.82, 0.5, 0.03, GOLD, 0, 0.5, 0.45);
  // What it pays, there for all to read.
  kit.plane(w * 0.78, 0.46, lit(payTable(o.reels), 0.9), 0, 0.5, 0.468);
  for (const side of [-1, 1]) kit.box(0.05, 2.05, 0.05, GOLD, side * (w / 2 - 0.02), 1.05, -0.5);
  // The lever.
  // It moves whoever plays: never joined to the building, even where it happens to hang still.
  const lever = live(new THREE.Group());
  lever.position.set(w / 2 + 0.06, 1.1, 0);
  const arm = make3d(lever);
  arm.cylinder(0.022, 0.022, 0.55, CHROME, 0, 0.28, 0, 10);
  arm.ball(0.075, paint('#e0122c', 0.15), 0, 0.58, 0);
  kit.ball(0.07, CHROME, w / 2 + 0.05, 1.1, 0);
  kit.to.add(lever);
  stool(kit, 0, 1.15, paint('#8d1430', 0.6));
  // Now and then it spins by itself, to be noticed.
  const period = 9;
  let alone = true;
  const idle = (on: boolean): void => void (alone = on);
  offer(o.reels === 3 ? slotsStand(group, { glass: window3d, w, strips, line, lever, idle }) : ogreStand(group, window3d, w * 0.86, 0.58, idle));
  return (t) => {
    if (!alone) return;
    const into = (t + at * 2.7) % period;
    lever.rotation.x = into < 0.5 ? Math.sin((into / 0.5) * Math.PI) * 1.1 : 0;
    const cells = o.reels === 3 ? 6 : 8;
    strips.forEach((map, i) => {
      const ends = 1.6 + i * 0.35;
      const part = Math.min(1, Math.max(0, (into - 0.25) / ends));
      const turns = Math.floor((t + at * 2.7) / period);
      const rest = ((i * 3 + at + turns * (i + 2)) % cells) / cells;
      const next = ((i * 3 + at + (turns + 1) * (i + 2)) % cells) / cells;
      map.offset.y = part >= 1 ? next : rest + (3 + i + next - rest) * (1 - (1 - part) ** 2);
    });
  };
}

function ogreHead(to: THREE.Object3D): THREE.Group {
  const head = new THREE.Group();
  head.position.set(0, 3.02, -0.1);
  to.add(head);
  const kit = make3d(head);
  const skin = paint('#6fa83a', 0.6, 0);
  kit.ball(0.42, skin, 0, 0, 0).scale.set(1.1, 0.95, 0.9);
  const jaw = kit.ball(0.33, skin, 0, -0.2, 0.09);
  jaw.scale.set(1.2, 0.7, 1);
  for (const side of [-1, 1]) {
    const ear = kit.mesh(new THREE.ConeGeometry(0.12, 0.45, 14), skin, side * 0.58, 0.08, 0);
    ear.rotation.z = -side * 1.25;
    kit.ball(0.075, glow('#ffd84a', 1.5), side * 0.16, 0.09, 0.33);
    kit.ball(0.03, DARK, side * 0.16, 0.09, 0.4);
    const brow = kit.box(0.2, 0.05, 0.08, paint('#3d2614', 0.9), side * 0.17, 0.2, 0.36);
    brow.rotation.z = side * 0.35;
    kit.mesh(new THREE.ConeGeometry(0.045, 0.17, 10), paint('#fff6dc', 0.4), side * 0.17, -0.12, 0.37);
  }
  kit.ball(0.09, paint('#5b8f2d', 0.6, 0), 0, -0.02, 0.4);
  kit.box(0.4, 0.035, 0.05, DARK, 0, -0.2, 0.37);
  return head;
}

// ---- the big ones along the far wall ---------------------------------------------------------


function board(kit: Kit, s: Station, title: string, colour: string, ground: string, h: number): void {
  kit.box(s.w, 0.8, s.d * 0.9, WOOD, 0, 0.4, 0);
  kit.box(s.w + 0.06, 0.07, s.d * 0.9 + 0.06, GOLD, 0, 0.82, 0);
  kit.box(s.w, h, 0.2, GOLD, 0, 0.85 + h / 2, -0.2);
  kit.box(s.w - 0.24, h - 0.24, 0.1, paint(ground, 0.5), 0, 0.85 + h / 2, -0.12);
  kit.box(s.w * 0.86, 0.72, 0.14, GOLD, 0, 1.28 + h, -0.1);
  kit.plane(s.w * 0.82, 0.62, lit(neon(title, colour, (s.w * 0.82) / 0.62), 0.95), 0, 1.28 + h, -0.02);
}

function plinko(kit: Kit, s: Station, group: THREE.Group, offer: Offer): Moving {
  board(kit, s, 'PLINKO', '#ffb52e', '#2b1360', 4);
  return plinkoStand(kit, group, offer);
}

function marbles(kit: Kit, s: Station, group: THREE.Group, offer: Offer): Moving {
  board(kit, s, 'MARBLE RACE', '#5ff2ff', '#0d2a3c', 3.6);
  const rail = paint('#8fd6ff', 0.2, 0.6);
  // What stands there while nobody races.
  const decor = live(new THREE.Group());
  group.add(decor);
  const on = make3d(decor);
  raceStand(group, 2.88, 2.65, (still) => void (decor.visible = !still), offer);
  // Four slopes, left and right by turns.
  const run: THREE.Vector2[] = [];
  for (let i = 0; i < 4; i++) {
    const side = i % 2 ? 1 : -1;
    const y = 4 - i * 0.78;
    const slope = on.box(4.2, 0.07, 0.3, rail, 0.25 * side, y - 0.2, 0.05);
    slope.rotation.z = side * 0.09;
    run.push(new THREE.Vector2(side * 2.05, y + 0.14), new THREE.Vector2(-side * 1.95, y - 0.24));
  }
  run.push(new THREE.Vector2(-2.1, 1.05));
  const lengths = run.slice(1).map((p, i) => p.distanceTo(run[i]!));
  const whole = lengths.reduce((a, b) => a + b, 0);
  const racers = ['#ff3d4d', '#3d8bff', '#ffd23f', '#5cf08a', '#c86bff'].map((c, i) => ({ mesh: on.ball(0.105, glow(c, 0.45), 0, 1, 0.08), pace: 1.05 + i * 0.05, lag: i * 0.24 }));
  return (t) => {
    for (const { mesh, pace, lag } of racers) {
      let d = ((t * pace + 40 - lag) % (whole + 1.5)) % whole;
      let i = 0;
      while (i < lengths.length - 1 && d > lengths[i]!) d -= lengths[i++]!;
      const p = run[i]!.clone().lerp(run[i + 1]!, Math.min(1, d / lengths[i]!));
      mesh.position.x = p.x;
      mesh.position.y = p.y;
    }
  };
}

// ---- the counter and the arcade --------------------------------------------------------------

function scratch(kit: Kit, s: Station, group: THREE.Group): Moving {
  kit.box(s.w, 1.05, s.d * 0.7, WOOD, 0, 0.525, 0.15);
  kit.box(s.w + 0.1, 0.08, s.d * 0.7 + 0.14, GOLD, 0, 1.09, 0.15);
  for (let i = -2; i <= 2; i++) kit.box(0.78, 0.66, 0.03, paint('#8d1430', 0.5), i * 0.95, 0.52, 0.58);
  const map = picture(scratchArt, 512, 512, '#2a0a18');
  kit.box(4.6, 2.2, 0.1, GOLD, 0, 2.7, -0.52);
  kit.box(4.4, 2, 0.12, paint('#2a0a18', 0.6), 0, 2.7, -0.51);
  kit.plane(1.95, 1.95, new THREE.MeshStandardMaterial({ map, emissive: '#ffffff', emissiveMap: map, emissiveIntensity: 0.5 }), 0, 2.7, -0.44);
  // Cards on show, in their colours.
  ['#c3122f', '#2a63d6', '#e0a11b', '#1d8f4d', '#7a2bc0', '#0f8f96'].forEach((c, i) => {
    const side = i < 3 ? -1 : 1;
    kit.box(0.36, 0.54, 0.02, paint(c, 0.25, 0.3), side * (1.12 + (i % 3) * 0.42), 2.72, -0.42);
    kit.box(0.24, 0.2, 0.02, CHROME, side * (1.12 + (i % 3) * 0.42), 2.62, -0.41);
  });
  const clerk = figure(26, true);
  clerk.group.rotation.y = Math.PI;
  clerk.group.position.set(1.1, 0, -0.32);
  group.add(clerk.group);
  return (t) => clerk.tend(t);
}

function arcade(kit: Kit, s: Station, url: string, title: string, colour: string, play?: (screen: THREE.Mesh, w: number, h: number) => void): Moving {
  const w = s.w - 0.2;
  cabinet(kit, [[-0.6, 0], [0.4, 0], [0.4, 0.9], [0.6, 1], [0.6, 1.08], [0.24, 1.18], [0.06, 1.95], [0.36, 2.08], [0.36, 2.45], [-0.6, 2.45]], w, paint('#1b1630', 0.35, 0.2));
  const trim = glow(colour, 1.5);
  for (const side of [-1, 1]) {
    kit.box(0.03, 2.3, 0.03, trim, side * (w / 2 + 0.01), 1.2, -0.3);
    kit.box(0.03, 0.8, 0.03, trim, side * (w / 2 + 0.01), 0.45, 0.42);
  }
  const map = picture(url, 640, 480, '#0a1420');
  const picture3d = lit(map, 1);
  const screen = kit.plane(w * 0.86, 0.68, picture3d, 0, 1.57, 0.185);
  screen.rotation.x = -0.229;
  play?.(screen, w * 0.86, 0.68);
  kit.plane(w * 0.92, 0.3, lit(neon(title, colour, (w * 0.92) / 0.3), 0.95), 0, 2.27, 0.395);
  const stick = kit.cylinder(0.015, 0.015, 0.16, CHROME, -0.25, 1.18, 0.44, 8);
  kit.ball(0.045, glow(colour, 0.7), -0.25, 1.27, 0.44);
  [0, 1, 2].forEach((i) => void (kit.cylinder(0.04, 0.045, 0.04, glow(['#ff4a5e', '#ffd23f', '#5cf08a'][i]!, 1), 0.08 + i * 0.13, 1.12, 0.45).rotation.x = 0.27));
  kit.plane(w * 0.7, 0.5, paint('#0c0a16', 0.6), 0, 0.45, 0.435);
  return (t) => {
    picture3d.emissiveIntensity = 0.95 + Math.sin(t * 9 + s.z) * 0.06;
    stick.rotation.z = Math.sin(t * 2 + s.z) * 0.1;
  };
}

// ---- the tables ------------------------------------------------------------------------------

const cardShape = new THREE.BoxGeometry(0.2, 0.004, 0.28);
/** A card lying on a table, or standing where `flat` is false. */
function card(kit: Kit, rank: string, suit: string, x: number, y: number, z: number, turn = 0): void {
  const face = new THREE.MeshStandardMaterial({ map: playingCard(rank, suit), roughness: 0.4 });
  const white = paint('#fffdf5', 0.5, 0);
  const m = new THREE.Mesh(cardShape, [white, white, face, white, white, white]);
  m.position.set(x, y, z);
  m.rotation.y = turn;
  kit.to.add(m);
}
function chips(kit: Kit, colour: string, count: number, x: number, y: number, z: number): void {
  const edge = paint('#fff6e0', 0.5, 0);
  const side = paint(colour, 0.4, 0);
  for (let i = 0; i < count; i++) kit.cylinder(0.06, 0.06, 0.018, i % 2 ? edge : side, x + Math.sin(i * 9 + x) * 0.004, y + i * 0.019, z, 18);
}

function blackjack(kit: Kit, s: Station, group: THREE.Group, offer: Offer): Moving {
  // A half-round top: straight on the dealer's side, round on the players'.
  const half = (r: number, rz: number): THREE.Shape => {
    const shape = new THREE.Shape();
    shape.moveTo(-r, 0);
    shape.lineTo(r, 0);
    shape.absellipse(0, 0, r, rz, 0, Math.PI, false);
    return shape;
  };
  const slab = (r: number, rz: number, h: number, material: THREE.Material, y: number): void => {
    const geometry = new THREE.ExtrudeGeometry(half(r, rz), { depth: h, bevelEnabled: false, curveSegments: 40 });
    geometry.rotateX(Math.PI / 2);
    kit.mesh(geometry, material, 0, y, -0.75);
  };
  slab(2.2, 2.1, 0.16, WOOD, 0.98);
  slab(2.23, 2.13, 0.03, GOLD, 0.95);
  slab(2.02, 1.92, 0.02, FELT, 1);
  for (const side of [-1, 1]) kit.cylinder(0.14, 0.24, 0.85, WOOD, side * 1.15, 0.42, 0);
  const words = new THREE.MeshStandardMaterial({ transparent: true, map: painted(1024, 160, (g) => {
    g.fillStyle = '#ffd873';
    fitText(g, 'BLACKJACK PAYS 3 TO 2', 512, 84, 960, 90);
  }) });
  const line = kit.plane(1.9, 0.3, words, 0, 1.006, 0.0);
  line.rotation.x = -Math.PI / 2;
  line.castShadow = false;
  // A hand laid out, until someone plays.
  const decor = live(new THREE.Group());
  group.add(decor);
  const laid = make3d(decor);
  card(laid, 'A', '♠', -0.14, 1.008, 0.62, 0.1);
  card(laid, 'K', '♥', 0.12, 1.012, 0.62, -0.08);
  card(laid, '9', '♦', -0.12, 1.008, -0.35);
  card(laid, '7', '♣', 0.12, 1.008, -0.35);
  card(laid, 'Q', '♦', -1.05, 1.008, 0.3, 0.5);
  card(laid, '8', '♠', -0.86, 1.012, 0.4, 0.5);
  [['#c3122f', 9], ['#2a63d6', 7], ['#1a1a22', 11], ['#1d8f4d', 5]].forEach(([c, count], i) => chips(kit, c as string, count as number, 0.62 + i * 0.15, 1.02, -0.48));
  chips(laid, '#c3122f', 4, 0.45, 1.02, 0.72);
  chips(laid, '#2a63d6', 6, -1.25, 1.02, 0.55);
  blackjackStand(group, decor, offer);
  for (const a of SEATS) stool(kit, Math.sin(a) * 2.55, -0.75 + Math.cos(a) * 2.5, paint('#8d1430', 0.6));
  const dealer = figure(9, true);
  dealer.group.rotation.y = Math.PI;
  dealer.group.position.set(0, 0, -s.d / 2 + 0.25);
  group.add(dealer.group);
  return (t) => dealer.tend(t);
}

function hilo(kit: Kit, group: THREE.Group, offer: Offer): Moving {
  kit.cylinder(1.25, 1.25, 0.12, WOOD, 0, 0.94, 0, 48);
  kit.cylinder(1.28, 1.28, 0.03, GOLD, 0, 0.93, 0, 48);
  kit.cylinder(1.1, 1.1, 0.02, paint('#4a1a78', 0.95), 0, 1.005, 0, 48);
  kit.cylinder(0.22, 0.5, 0.9, GOLD, 0, 0.45, 0, 32);
  // Two great cards turning over the table, with the way up and the way down.
  const pair = new THREE.Group();
  pair.position.y = 1.95;
  group.add(pair);
  const on = make3d(pair);
  const [front] = [['K', '♠', 0.02], ['5', '♥', -0.02]].map(([rank, suit, z]) => {
    const face = on.plane(0.95, 1.33, new THREE.MeshStandardMaterial({ map: playingCard(rank as string, suit as string), roughness: 0.35 }), 0, 0, z as number);
    if ((z as number) < 0) face.rotation.y = Math.PI;
    return face;
  });
  on.box(1.02, 1.4, 0.03, GOLD, 0, 0, 0);
  const arrow = (colour: string, x: number, down: boolean): THREE.Mesh => {
    const cone = kit.mesh(new THREE.ConeGeometry(0.2, 0.36, 4), glow(colour, 1.4), x, 1.9, 0);
    if (down) cone.rotation.x = Math.PI;
    return cone;
  };
  const up = arrow('#46ff7a', -0.95, false);
  const low = arrow('#ff3d4d', 0.95, true);
  const decor = live(new THREE.Group());
  group.add(decor);
  const laid = make3d(decor);
  let alone = true;
  hiloStand(group, { pair, front: front!, up, low, decor, idle: (on) => void (alone = on) }, offer);
  for (let i = 0; i < 5; i++) card(laid, ['3', 'J', '10', '2', 'A'][i]!, '♠♥♦♣♠'[i]!, (i - 2) * 0.24, 1.02 + i * 0.002, 0.7, (2 - i) * 0.12);
  return (t) => {
    if (alone) pair.rotation.y = t * 0.7;
    up.position.y = 1.95 + Math.abs(Math.sin(t * 2)) * 0.2;
    low.position.y = 1.95 - Math.abs(Math.sin(t * 2)) * 0.2;
  };
}

/**
 * Builds what stands at a station into `group`. `at` tells two of a kind apart; `offer` is called by a
 * machine that is played where it stands.
 */
export function buildMachine(s: Station, group: THREE.Group, at: number, offer: Offer): Moving | undefined {
  const kit = make3d(group);
  switch (s.kind) {
    case 'slots':
      return slotMachine(kit, s, at, group, offer, { body: ['#c01225', '#1a4fb8', '#7a1fa8'][at % 3]!, title: 'PIZZA ROLLS', neon: '#ffd23f', reels: 3 });
    case 'ogre': {
      const spin = slotMachine(kit, s, at, group, offer, { body: '#2f6b1c', title: 'OGRE STOMP', neon: '#8dff4a', reels: 5 });
      const head = ogreHead(group);
      return (t) => {
        spin(t);
        head.rotation.y = Math.sin(t * 0.8 + at) * 0.35;
        head.position.y = 3.02 + Math.abs(Math.sin(t * 1.6 + at)) * 0.05;
      };
    }
    case 'wheel':
      return wheel(kit, s, group, offer);
    case 'plinko':
      return plinko(kit, s, group, offer);
    case 'marbles':
      return marbles(kit, s, group, offer);
    case 'scratch':
      offer(scratchStand(group));
      return scratch(kit, s, group);
    case 'battleship':
      return battleship(kit, group, offer);
    case 'ttt':
      return noughts(kit, group, offer);
    case 'mines':
      return arcade(kit, s, minesArt, 'MINESWEEPER', '#ffb52e', (screen, w, h) => offer(minesStand(screen, w, h)));
    case 'blackjack':
      return blackjack(kit, s, group, offer);
    case 'hilo':
      return hilo(kit, group, offer);
    case 'billiards':
      return billiards(kit, s, offer);
    case 'roulette':
      return roulette(kit, group, offer);
    case 'claw':
      return clawMachine(kit, group, offer);
    case 'poker':
      stool(kit, 0, 1.15, paint('#1f4f8a', 0.6));
      return arcade(kit, s, pokerArt, 'VIDEO POKER', '#39d5ff', (screen, w, h) => offer(pokerStand(screen, w, h)));
    case 'airhockey':
      return airHockey(kit, s, group, offer);
    case 'tv':
      return tvSet(kit, s.x < 0 ? 'left' : 'right', offer);
    case 'jukebox':
      return jukebox(kit, offer);
    default:
      if (TABLES.has(s.kind)) openTable(kit, TABLES.get(s.kind)!, offer);
      else arcadeMachine(s.kind, kit, group, offer);
      return undefined;
  }
}
