// The casino hall in 3D: the building, its lights, and a place for every machine (machines.ts).
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import blackjackRoom from '../art/blackjack-room.svg';
import battleshipRoom from '../art/battleship-room.svg';
import ogreRoom from '../art/ogre/room.svg';
import wheelRoom from '../art/wheel-room.svg';
import { fountain } from './fountain.js';
import { furnish } from './furniture.js';
import { BULB, chase, DARK, GOLD, make3d } from './kit.js';
import { buildMachine, type Moving } from './machines.js';
import { monitors, type Monitors } from './monitors.js';
import { neonLines } from './neon.js';
import { carpet, marbled, neon, picture, wallpaper } from './paint.js';
import { COLUMNS, HALL, PLOTS, STATIONS, STATUE, type Station } from './plan.js';
import type { Stand } from './play.js';
import { joinStill } from './still.js';
import { breaks } from './warm.js';

/** The signs over the open tables. */
const TABLE_SIGNS: readonly (readonly [kind: string, text: string, colour: string, width: number])[] = [
  ['holdem', 'TEXAS HOLD’EM', '#46ff88', 2.8], ['omaha', 'OMAHA', '#39d5ff', 2], ['stud', '7-CARD STUD', '#ff4a5e', 2.6], ['draw', '5-CARD DRAW', '#c79bff', 2.6], ['uno', 'UNO', '#ffd23f', 1.6], ['phase10', 'PHASE 10', '#ff6bd6', 2.2],
  ['monopoly', 'MONOPOLY', '#ff4a5e', 2.6], ['yahtzee', 'YAHTZEE', '#ffb52e', 2.2], ['candyland', 'CANDYLAND', '#ff6bd6', 2.6], ['trouble', 'TROUBLE', '#39d5ff', 2.2], ['ispy', 'I SPY', '#46ff88', 1.7], ['operation', 'OPERATION', '#ff4a5e', 2.6],
  ['chess', 'CHESS', '#ffd23f', 1.8], ['checkers', 'CHECKERS', '#ff4a5e', 2.4], ['go', 'GO', '#39d5ff', 1.2], ['othello', 'OTHELLO', '#46ff88', 2.2], ['backgammon', 'BACKGAMMON', '#ffb52e', 2.7], ['dominoes', 'DOMINOES', '#c79bff', 2.4],
  ['chinese', 'CHINESE CHECKERS', '#ff6bd6', 3], ['connect4', 'CONNECT 4', '#ffd23f', 2.3], ['jenga', 'JENGA', '#ffb52e', 1.8], ['icebreak', 'BREAK THE ICE', '#39d5ff', 2.7], ['hippos', 'HUNGRY HIPPOS', '#46ff88', 2.8],
  ['guests', 'MYSTERY GUEST', '#ffd23f', 2.8], ['life', 'FORTUNE’S ROAD', '#ff8ad0', 3], ['isles', 'HEARTH & HARBOUR', '#7dffa8', 3.2], ['rails', 'STEAMWAYS', '#ffb060', 3], ['words', 'SPELLWRIGHT', '#c79bff', 2.5], ['quiz', 'QUIZZARD’S TOWER', '#39d5ff', 3], ['gizmo', 'THE GIZMO', '#ff6bd6', 2.2], ['mancala', 'MANCALA', '#ffb52e', 2.1], ['corners', 'CORNERSTONES', '#39d5ff', 2.7],
];

export interface World {
  scene: THREE.Scene;
  /** Gets ready what `camera` sees, and leaves out the machines behind you; without one, everything there is. */
  look(camera?: THREE.PerspectiveCamera): void;
  /** `t` is the time in seconds; everything that turns or blinks follows it. */
  move(t: number): void;
  /** The scores beside the machines. */
  monitors: Monitors;
  /** The machines that are played where they stand (play.ts). */
  stands: ReadonlyMap<Station, { group: THREE.Group; stand: Stand }>;
}

/** Takes a second or more, in which the page goes on. */
export async function buildWorld(renderer: THREE.WebGLRenderer, nameOf: (kind: string) => string | undefined): Promise<World> {
  const pause = breaks();
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#0a0408');
  scene.fog = new THREE.Fog('#1a0812', 48, 110);
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.24;
  pmrem.dispose();
  const moving: Moving[] = [];
  const { width: W, depth: D, height: H } = HALL;
  const { box, cylinder, mesh } = make3d(scene);

  // ---- the floor, the walls and the ceiling
  const rug = carpet();
  rug.repeat.set(W / 3, D / 3);
  const floor = mesh(new THREE.PlaneGeometry(W, D), new THREE.MeshStandardMaterial({ map: rug, roughness: 0.95 }), 0, 0, 0);
  floor.rotation.x = -Math.PI / 2;
  // A marble walk from the door around the fountain to the Wheel.
  const marble = new THREE.MeshStandardMaterial({ map: marbled(), roughness: 0.22, metalness: 0.1 });
  const inlay = new THREE.MeshStandardMaterial({ color: '#c98f34', roughness: 0.25, metalness: 0.9 });
  box(4.4, 0.02, D - 4, inlay, 0, 0.005, 1.5);
  // Laid in slabs, each showing the whole pattern.
  for (let z = -D / 2 + 4.5 + 1; z < D / 2; z += 4) box(4.1, 0.03, 3.97, marble, 0, 0.006, z);
  cylinder(4.75, 4.75, 0.03, inlay, STATUE.x, 0.008, STATUE.z, 64);
  cylinder(4.6, 4.6, 0.04, marble, STATUE.x, 0.01, STATUE.z, 64);

  for (const [w, x, z, turn] of [[W, 0, -D / 2, 0], [W, 0, D / 2, 2], [D, -W / 2, 0, 1], [D, W / 2, 0, 3]] as const) {
    const paper = wallpaper();
    paper.repeat.set(w / 4, 1);
    const wall = mesh(new THREE.PlaneGeometry(w, H), new THREE.MeshStandardMaterial({ map: paper, roughness: 0.8 }), x, H / 2, z);
    wall.rotation.y = (turn * Math.PI) / 2;
  }
  const ceiling = mesh(new THREE.PlaneGeometry(W, D), new THREE.MeshStandardMaterial({ color: '#1c0a14', roughness: 0.9 }), 0, H, 0);
  ceiling.rotation.x = Math.PI / 2;
  ceiling.castShadow = false;
  const beam = new THREE.MeshStandardMaterial({ color: '#3b1820', roughness: 0.6 });
  const spots: [number, number, number][] = [];
  for (let x = -36; x <= 36; x += 6) {
    box(0.35, 0.4, D, beam, x, H - 0.2, 0).castShadow = false;
    for (let z = -15; z <= 15; z += 3) spots.push([x, H - 0.42, z]);
  }
  for (let z = -12; z <= 12; z += 6) box(W, 0.4, 0.35, beam, 0, H - 0.2, z).castShadow = false;
  // A gold cornice, with a row of bulbs under it.
  for (const [w, d, x, z] of [[W, 0.3, 0, -D / 2], [W, 0.3, 0, D / 2], [0.3, D, -W / 2, 0], [0.3, D, W / 2, 0]] as const) {
    box(w, 0.35, d, GOLD, x, H - 0.6, z).castShadow = false;
    const long = Math.max(w, d);
    for (let i = 0.5; i < long; i++) spots.push(w > d ? [i - long / 2, H - 0.9, z - Math.sign(z) * 0.2] : [x - Math.sign(x) * 0.2, H - 0.9, i - long / 2]);
  }
  const bulbs = new THREE.InstancedMesh(new THREE.SphereGeometry(0.07, 8, 6), BULB, spots.length);
  spots.forEach(([x, y, z], i) => bulbs.setMatrixAt(i, new THREE.Matrix4().makeTranslation(x, y, z)));
  scene.add(bulbs);

  // ---- the columns
  const stone = new THREE.MeshStandardMaterial({ color: '#7a1f33', roughness: 0.25, metalness: 0.15 });
  for (const [x, z] of COLUMNS) {
    cylinder(0.42, 0.46, H, stone, x, H / 2, z, 28);
    // The TVs are heard everywhere: two loudspeakers on each column.
    for (const side of [-1, 1]) {
      box(0.34, 0.62, 0.26, DARK, x + side * 0.56, 4.2, z).rotation.y = side * 0.5;
      for (const [y, r] of [[4.06, 0.12], [4.36, 0.07]] as const) cylinder(r, r, 0.3, GOLD, x + side * 0.56, y, z, 20).rotation.set(Math.PI / 2, 0, side * -0.5);
    }
    for (const [y, r, h] of [[0.25, 0.62, 0.5], [0.6, 0.53, 0.2], [H - 1, 0.55, 0.25], [H - 0.65, 0.68, 0.5]] as const) cylinder(r, r, h, GOLD, x, y, z, 28);
  }

  // ---- pictures of the casino's rooms on the walls
  const hang = (url: string, x: number, z: number, turn: number, w = 4.8): void => {
    const group = new THREE.Group();
    group.position.set(x, 4.5, z);
    group.rotation.y = (turn * Math.PI) / 2;
    scene.add(group);
    const on = make3d(group);
    on.box(w + 0.3, (w * 9) / 16 + 0.3, 0.12, GOLD, 0, 0, 0.06);
    const map = picture(url, 1024, 576, '#160a14');
    on.mesh(new THREE.PlaneGeometry(w, (w * 9) / 16), new THREE.MeshStandardMaterial({ map, emissive: '#ffffff', emissiveMap: map, emissiveIntensity: 0.35, roughness: 0.5 }), 0, 0, 0.13);
  };
  hang(wheelRoom, -18, D / 2, 2);
  hang(ogreRoom, -8.5, D / 2, 2);
  hang(blackjackRoom, 10.5, D / 2, 2);
  hang(battleshipRoom, 18, D / 2, 2);
  hang(blackjackRoom, -28, -D / 2, 0);
  hang(ogreRoom, 28, -D / 2, 0);

  // ---- signs on the walls, and hung over the tables
  const sign = (text: string, colour: string, x: number, y: number, z: number, turn: number, w: number, h = 0.9): void => {
    const map = neon(text, colour, w / h);
    const face = new THREE.MeshStandardMaterial({ color: '#000000', emissive: '#ffffff', emissiveMap: map, emissiveIntensity: 0.95, roughness: 0.4 });
    const group = new THREE.Group();
    group.position.set(x, y, z);
    group.rotation.y = (turn * Math.PI) / 2;
    scene.add(group);
    const on = make3d(group);
    on.box(w + 0.16, h + 0.16, 0.14, GOLD, 0, 0, 0);
    for (const back of [0, Math.PI]) {
      const plane = on.mesh(new THREE.PlaneGeometry(w, h), face, 0, 0, back ? -0.075 : 0.075);
      plane.rotation.y = back;
    }
  };
  sign('SLOTS', '#ff3d6e', -W / 2 + 0.2, 4.6, 8.35, 1, 6, 1.3);
  sign('SCRATCH CARDS', '#ffb000', -W / 2 + 0.2, 4.4, -11, 1, 5, 0.9);
  sign('KARTS', '#ffd23f', -W / 2 + 0.2, 5, 14.6, 1, 4.4, 1.1);
  sign('CARDS & MINES', '#39d5ff', W / 2 - 0.2, 4.6, 14, 3, 6, 1.1);
  sign('CARS', '#ff3d6e', W / 2 - 0.2, 5, -11.5, 3, 4.4, 1.1);
  sign('BIKES', '#ff4fd8', W / 2 - 0.2, 5, 0.9, 3, 4.4, 1.1);
  sign('CARD TABLES', '#ffd23f', -24.1, 5.2, -5.5, 0, 6, 1.1);
  sign('GAME NIGHT', '#ff6bd6', -24.1, 5.2, 5.9, 0, 6, 1.1);
  sign('BOARD GAMES', '#39d5ff', 24.1, 5.2, -5.5, 0, 6, 1.1);
  sign('STEADY HANDS', '#46ff88', 24.1, 5.2, 5.9, 0, 6, 1.1);
  sign('PARLOUR', '#ffd23f', -33.9, 5.2, 0.3, 0, 4.4, 1);
  sign('PARLOUR', '#ff6bd6', 33.9, 5.2, 0.3, 0, 4.4, 1);
  sign('EXIT', '#46ff88', 0, 4.1, D / 2 - 0.2, 2, 2.4, 0.8);
  const rod = (x: number, y: number, z: number): void => void cylinder(0.02, 0.02, H - y, GOLD, x, (H + y) / 2, z, 6);
  for (const x of [-24.1, 24.1]) for (const z of [-5.5, 5.9]) for (const side of [-1, 1]) rod(x + side * 2.6, 5.75, z);
  for (const x of [-33.9, 33.9]) for (const side of [-1, 1]) rod(x + side * 1.9, 5.7, 0.3);
  for (const [kind, text, colour, w] of [['blackjack', 'BLACKJACK', '#ffd23f', 3.6], ['hilo', 'HIGHER OR LOWER', '#ff6bd6', 3.8], ['billiards', 'BILLIARDS', '#46ff88', 3.4], ['airhockey', 'AIR HOCKEY', '#39d5ff', 3.4], ['battleship', 'BATTLESHIP', '#39d5ff', 3.4], ['ttt', 'TIC-TAC-TOE', '#ff6bd6', 3.4], ['roulette', 'ROULETTE', '#ff4a5e', 3.4], ...TABLE_SIGNS] as const) {
    const { x, z } = STATIONS.find((s) => s.kind === kind)!;
    const small = TABLE_SIGNS.some((t) => t[0] === kind);
    const y = text === 'BILLIARDS' ? 4.3 : small ? 3.3 : 3.9;
    sign(text, colour, x, y, z, 0, w, small ? 0.5 : 0.75);
    rod(x - w / 2 + 0.3, y + 0.4, z);
    rod(x + w / 2 - 0.3, y + 0.4, z);
  }

  // ---- the door you came in by
  const wood = new THREE.MeshStandardMaterial({ color: '#4a1f12', roughness: 0.45 });
  box(4.4, 3.5, 0.3, GOLD, 0, 1.75, D / 2);
  for (const side of [-1, 1]) {
    box(1.9, 3.2, 0.4, wood, side * 0.98, 1.6, D / 2 - 0.02);
    cylinder(0.04, 0.04, 0.7, GOLD, side * 0.2, 1.4, D / 2 - 0.3, 10);
    // Red ropes along the way in.
    for (const z of [D / 2 - 2.6, D / 2 - 5.4]) {
      cylinder(0.05, 0.05, 1, GOLD, side * 2.7, 0.5, z, 12);
      cylinder(0.2, 0.22, 0.06, GOLD, side * 2.7, 0.03, z, 20);
      mesh(new THREE.SphereGeometry(0.08, 14, 10), GOLD, side * 2.7, 1.04, z);
    }
    const rope = new THREE.QuadraticBezierCurve3(new THREE.Vector3(side * 2.7, 0.92, D / 2 - 2.6), new THREE.Vector3(side * 2.7, 0.45, D / 2 - 4), new THREE.Vector3(side * 2.7, 0.92, D / 2 - 5.4));
    mesh(new THREE.TubeGeometry(rope, 20, 0.045, 8), new THREE.MeshStandardMaterial({ color: '#b3122c', roughness: 0.7 }), 0, 0, 0);
  }

  // ---- the fountain
  fountain(scene, moving, stone, STATUE.x, STATUE.z);

  neonLines(scene, moving);

  // ---- the chandeliers
  const glass = new THREE.MeshStandardMaterial({ color: '#fff2cf', emissive: '#ffcf7a', emissiveIntensity: 0.3, metalness: 0.2, roughness: 0.1 });
  const drops: [number, number, number][] = [];
  for (const [x, z] of [[0, 0], [-10, 1], [10, 1], [0, 10.5], [-10, -11], [10, -11], [-24.1, 0.3], [24.1, 0.3], [-24.1, -11], [24.1, -11], [-24.1, 11.5], [24.1, 11.5], [-36.8, 0.3], [36.8, 0.3]] as const) {
    const y = 6.1;
    cylinder(0.03, 0.03, H - y, GOLD, x, (H + y) / 2, z, 8);
    for (const [r, down] of [[1.15, 0], [0.72, 0.42], [0.34, 0.78]] as const) {
      const hoop = mesh(new THREE.TorusGeometry(r, 0.04, 8, 40), GOLD, x, y + down, z);
      hoop.rotation.x = Math.PI / 2;
      const count = Math.round(r * 18);
      for (let i = 0; i < count; i++) {
        const a = (i / count) * Math.PI * 2;
        drops.push([x + Math.cos(a) * r, y + down - 0.2, z + Math.sin(a) * r]);
      }
    }
    // Those at the ends only shine: every light costs every dot of the picture.
    if (z < -5 || (x && z > 5)) continue;
    // Over the open tables at the ends it falls off slowly: bright enough far off, and no glare near by.
    const light = Math.abs(x) > 20 ? new THREE.PointLight('#ffcf94', 7, 32, 0.9) : new THREE.PointLight('#ffcf94', 30, 32, 1.65);
    light.position.set(x, y - 0.5, z);
    scene.add(light);
  }
  const crystals = new THREE.InstancedMesh(new THREE.OctahedronGeometry(0.075), glass, drops.length);
  drops.forEach(([x, y, z], i) => crystals.setMatrixAt(i, new THREE.Matrix4().makeScale(1, 2.2, 1).setPosition(x, y, z)));
  scene.add(crystals);

  // ---- the light. The sun over it all is only for the shadows under the tables, painted once.
  scene.add(new THREE.HemisphereLight('#ffe0c0', '#4a1830', 0.42));
  for (const [colour, power, x, y, z] of [['#ff4f86', 26, -39.6, 3.4, 9], ['#7dff5a', 20, -39.4, 3.2, 1.7], ['#ffb545', 26, -20.4, 3.4, -13], ['#35c8ff', 32, 39.2, 3.4, 11], ['#ff5fd0', 46, 0, 5, -12], ['#ff8ae0', 32, 39, 4, -6]] as const) {
    const light = new THREE.PointLight(colour, power * 0.42, 13, 1.8);
    light.position.set(x, y, z);
    scene.add(light);
  }
  const sun = new THREE.DirectionalLight('#fff0dc', 0.55);
  sun.position.set(5, 30, 7);
  sun.castShadow = true;
  sun.shadow.mapSize.set(4096, 4096);
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.03;
  Object.assign(sun.shadow.camera, { left: -45, right: 45, top: 25, bottom: -25, near: 10, far: 44 });
  scene.add(sun);

  // ---- the machines
  const stands = new Map<Station, { group: THREE.Group; stand: Stand }>();
  /** Each machine with the room it takes up: who sits there, and what flies out of it, as well. */
  const places: { group: THREE.Group; room: THREE.Sphere }[] = [];
  for (const [i, station] of STATIONS.entries()) {
    await pause();
    const group = new THREE.Group();
    group.position.set(station.x, 0, station.z);
    group.rotation.y = (station.turn * Math.PI) / 2;
    const step = buildMachine(station, group, i, (stand) => void stands.set(station, { group, stand }));
    if (step) moving.push(step);
    scene.add(group);
    places.push({ group, room: new THREE.Sphere(new THREE.Vector3(station.x, 1.8, station.z), Math.hypot(station.w, station.d) / 2 + 3) });
  }

  for (const plot of PLOTS) {
    await pause();
    const group = new THREE.Group();
    group.position.set(plot.x, 0, plot.z);
    group.rotation.y = (plot.turn * Math.PI) / 2;
    furnish(plot, group);
    scene.add(group);
  }
  const boards = monitors(scene, STATIONS, nameOf);
  moving.push(chase);
  const move = (t: number): void => {
    for (const step of moving) step(t);
  };
  joinStill(scene, move);

  // Where everything is, is worked out anew only for what can be seen.
  scene.matrixWorldAutoUpdate = false;
  scene.updateMatrixWorld(true);
  const sight = new THREE.Frustum();
  const through = new THREE.Matrix4();
  const look = (camera?: THREE.PerspectiveCamera): void => {
    camera?.updateMatrixWorld();
    if (camera) sight.setFromProjectionMatrix(through.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    for (const { group, room } of places) group.visible = !camera || sight.intersectsSphere(room);
    for (const child of scene.children) if (child.visible) child.updateMatrixWorld();
  };
  return { scene, move, look, stands, monitors: boards };
}
