// Battleship as the board game: a table with a stool on either side, and before each player a case with
// their own sea lying flat and the enemy's standing up behind it, so that neither sees the other's ships.
import * as THREE from 'three';
import { SEA, shipCells, type Ship } from '@proxytable/shared';
import { OWN, openBattleship, type BattleLook, type SeaLook } from '../battleship.js';
import { flat } from './flat.js';
import { CHROME, DARK, GOLD, WOOD, make3d, paint, stool, type Kit } from './kit.js';
import { clear, figure } from './people.js';
import { fitText, painted } from './paint.js';
import { corners, frame, live, type Offer } from './play.js';

const TOP = 0.78;
/** One square of the sea. */
const CELL = 0.088;
const WIDE = CELL * SEA;
const SQUARES = SEA * SEA;

/** A sea seen from above, lettered across and numbered down. */
const chart = (ground: string, line: string): THREE.CanvasTexture =>
  painted(1100, 1100, (g) => {
    g.fillStyle = '#0c1c2c';
    g.fillRect(0, 0, 1100, 1100);
    g.fillStyle = ground;
    g.fillRect(100, 100, 1000, 1000);
    g.strokeStyle = line;
    g.lineWidth = 3;
    g.fillStyle = '#dff2ff';
    for (let i = 0; i < SEA; i++) {
      fitText(g, 'ABCDEFGHIJ'[i]!, 150 + i * 100, 52, 90, 56);
      fitText(g, String(i + 1), 50, 154 + i * 100, 80, 56);
    }
    for (let i = 0; i <= SEA; i++) {
      g.beginPath();
      g.moveTo(100 + i * 100, 100);
      g.lineTo(100 + i * 100, 1100);
      g.moveTo(100, 100 + i * 100);
      g.lineTo(1100, 100 + i * 100);
      g.stroke();
    }
    g.fillStyle = 'rgba(0, 0, 0, 0.55)';
    for (let i = 0; i < SQUARES; i++) {
      g.beginPath();
      g.arc(150 + (i % SEA) * 100, 150 + Math.floor(i / SEA) * 100, 11, 0, Math.PI * 2);
      g.fill();
    }
  });

/** The middle of a stretch of squares on a sea lying in x and z, its first row furthest off. */
const middle = (cells: readonly number[]): [number, number] => {
  const at = (pick: (c: number) => number): number => (cells.reduce((sum, c) => sum + pick(c), 0) / cells.length + 0.5 - SEA / 2) * CELL;
  return [at((c) => c % SEA), at((c) => Math.floor(c / SEA))];
};

/** One sea of a case: what is on it, in its own space, lying flat. */
class Sea {
  readonly group = new THREE.Group();
  readonly surface: THREE.Mesh;
  private readonly pegs: Record<'hit' | 'miss', THREE.InstancedMesh>;
  private readonly fleet = live(new THREE.Group());
  private readonly ghost = live(new THREE.Group());
  private readonly tiles: THREE.Mesh[];
  private laid = '';

  constructor(map: THREE.Texture) {
    // The chart has a tenth more, for the letters and numbers.
    const paper = new THREE.Mesh(new THREE.PlaneGeometry(WIDE * 1.1, WIDE * 1.1).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map, roughness: 0.4, emissive: '#ffffff', emissiveMap: map, emissiveIntensity: 0.25 }));
    paper.position.set(-WIDE * 0.05, 0, -WIDE * 0.05);
    this.surface = live(new THREE.Mesh(new THREE.PlaneGeometry(WIDE, WIDE).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ visible: false })));
    const peg = (colour: string): THREE.InstancedMesh => {
      const mesh = live(new THREE.InstancedMesh(new THREE.CapsuleGeometry(CELL * 0.17, CELL * 0.28, 4, 12), new THREE.MeshStandardMaterial({ color: colour, roughness: 0.3, emissive: colour, emissiveIntensity: 0.25 }), SQUARES));
      mesh.count = 0;
      mesh.frustumCulled = false;
      return mesh;
    };
    this.pegs = { hit: peg('#ff2d2d'), miss: peg('#ffffff') };
    const tile = new THREE.PlaneGeometry(CELL * 0.94, CELL * 0.94).rotateX(-Math.PI / 2);
    this.tiles = Array.from({ length: 5 }, () => new THREE.Mesh(tile, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.6 })));
    this.ghost.add(...this.tiles);
    this.group.add(paper, this.surface, this.pegs.hit, this.pegs.miss, this.fleet, this.ghost);
    this.light([], '');
  }

  /** Lights some squares up. */
  light(cells: readonly number[], colour: string): void {
    this.tiles.forEach((tile, i) => {
      const cell = cells[i];
      tile.visible = cell !== undefined;
      if (cell === undefined) return;
      const [x, z] = middle([cell]);
      tile.position.set(x, 0.006, z);
      (tile.material as THREE.MeshBasicMaterial).color.set(colour);
    });
  }

  draw(sea: SeaLook, ships: readonly Ship[]): void {
    const matrix = new THREE.Matrix4();
    for (const kind of ['hit', 'miss'] as const) {
      const cells = sea.shots.filter((s) => s.hit === (kind === 'hit'));
      this.pegs[kind].count = cells.length;
      cells.forEach(({ cell }, i) => {
        const [x, z] = middle([cell]);
        // A peg stands in the ship where there is one.
        this.pegs[kind].setMatrixAt(i, matrix.makeTranslation(x, kind === 'hit' ? 0.05 : 0.02, z));
      });
      this.pegs[kind].instanceMatrix.needsUpdate = true;
    }
    const sunk = new Set(sea.sunk.map((s) => s.at));
    const all = [...ships.filter((s) => !sunk.has(s.at)), ...sea.sunk];
    const laid = JSON.stringify([all, sea.sunk.length]);
    if (laid === this.laid) return;
    this.laid = laid;
    for (const child of [...this.fleet.children]) clear(child);
    for (const ship of all) this.fleet.add(live(warship(ship, sunk.has(ship.at))));
  }
}

function warship(ship: Ship, sunk: boolean): THREE.Group {
  const group = new THREE.Group();
  const cells = shipCells(ship);
  if (!cells.length) return group;
  const [x, z] = middle(cells);
  group.position.set(x, 0.012, z);
  group.rotation.y = ship.down ? Math.PI / 2 : 0;
  const { box, cylinder, mesh } = make3d(group);
  const steel = new THREE.MeshStandardMaterial({ color: sunk ? '#5c1a16' : '#8d99a6', roughness: 0.5, metalness: 0.3 });
  const deck = new THREE.MeshStandardMaterial({ color: sunk ? '#2c0d0b' : '#5d6874', roughness: 0.6 });
  const long = ship.length * CELL;
  const hull = mesh(new THREE.CapsuleGeometry(CELL * 0.34, long - CELL * 0.8, 4, 14), steel, 0, 0, 0);
  hull.rotation.z = Math.PI / 2;
  hull.scale.z = 1;
  hull.scale.x = 0.7;
  box(long * 0.3, 0.03, CELL * 0.4, deck, 0, 0.032, 0);
  box(long * 0.12, 0.03, CELL * 0.28, steel, 0, 0.056, 0);
  for (const side of ship.length > 2 ? [-1, 1] : [1]) {
    cylinder(CELL * 0.14, CELL * 0.16, 0.022, deck, side * long * 0.3, 0.034, 0, 12);
    const gun = cylinder(0.005, 0.005, CELL * 0.45, deck, side * (long * 0.3 + CELL * 0.22), 0.038, 0, 6);
    gun.rotation.z = Math.PI / 2;
  }
  return group;
}

const cell = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) < SQUARES;
const readShips = (raw: unknown): Ship[] => (Array.isArray(raw) ? (raw as Partial<Ship>[]).filter((s) => cell(s?.at) && Number.isInteger(s.length)).slice(0, 5).map((s) => ({ at: s.at!, length: Math.max(1, Math.min(5, s.length!)), down: !!s.down })) : []);

function readSea(raw: unknown): SeaLook {
  const { shots, sunk } = (raw ?? {}) as Partial<SeaLook>;
  return {
    shots: Array.isArray(shots) ? shots.filter((s) => cell(s?.cell)).slice(0, SQUARES).map((s) => ({ cell: s.cell, hit: !!s.hit })) : [],
    sunk: readShips(sunk),
  };
}

function readLook(raw: object | null): BattleLook | null {
  const look = raw as Partial<BattleLook> | null;
  if (!look || !Array.isArray(look.seas)) return null;
  const { ghost } = look;
  return {
    ...(typeof look.table === 'string' ? { table: look.table } : {}),
    foe: look.foe === true,
    seat: look.seat === 1 ? 1 : 0,
    seas: [readSea(look.seas[0]), readSea(look.seas[1])],
    ships: readShips(look.ships),
    ...(Array.isArray(ghost?.cells) ? { ghost: { cells: ghost.cells.filter(cell).slice(0, 5), fits: !!ghost.fits } } : {}),
  };
}

export function battleship(kit: Kit, group: THREE.Group, offer: Offer): undefined {
  // ---- the table
  kit.box(1.5, 0.07, 2.3, WOOD, 0, TOP - 0.035, 0);
  kit.box(1.54, 0.03, 2.34, GOLD, 0, TOP - 0.075, 0);
  kit.box(1.34, 0.004, 2.14, paint('#123a5c', 0.9, 0), 0, TOP + 0.001, 0);
  for (const z of [-0.7, 0.7]) {
    kit.cylinder(0.09, 0.14, TOP - 0.1, WOOD, 0, (TOP - 0.1) / 2, z);
    kit.box(0.8, 0.05, 0.2, WOOD, 0, 0.025, z);
  }
  for (const z of [-1.36, 1.36]) stool(kit, 0, z, paint('#1f4f8a', 0.6));

  // ---- a case for each player, their backs together
  const water = chart('#1d63a8', '#8fd0ff');
  const radar = chart('#0d4a3f', '#54e0a8');
  const shell = paint('#2b3440', 0.45, 0.2);
  const cases = [0, 1].map((seat) => {
    const side = new THREE.Group();
    side.position.y = TOP;
    side.rotation.y = seat * Math.PI;
    group.add(side);
    const on = make3d(side);
    on.box(WIDE * 1.2, 0.05, WIDE * 1.2, shell, -WIDE * 0.05, 0.027, 0.66);
    const own = new Sea(water);
    own.group.position.set(0, 0.056, 0.7);
    side.add(own.group);
    // The lid stands up from the back of the case, leaning away.
    const lid = new THREE.Group();
    lid.position.set(0, 0.05, 0.13);
    lid.rotation.x = Math.PI / 2 - 0.06;
    side.add(lid);
    make3d(lid).box(WIDE * 1.2, 0.05, WIDE * 1.2, shell, -WIDE * 0.05, -0.03, -WIDE * 0.58);
    const theirs = new Sea(radar);
    theirs.group.position.set(0, 0.002, -WIDE * 0.54);
    lid.add(theirs.group);
    for (const x of [-0.4, 0.3]) on.cylinder(0.016, 0.016, 0.12, CHROME, x, 0.05, 0.14, 8).rotation.z = Math.PI / 2;
    // The tray of pegs at the players' right.
    on.box(0.13, 0.03, 0.5, DARK, 0.63, 0.016, 0.7);
    for (let i = 0; i < 14; i++) on.ball(0.014, paint(i % 2 ? '#ff2d2d' : '#ffffff', 0.3), 0.6 + (i % 3) * 0.025, 0.036, 0.52 + i * 0.026);
    return { own, theirs };
  });
  /** Sits opposite while the computer plays. */
  const foe = figure(50);
  foe.group.position.set(0, 0, -1.42);
  foe.group.rotation.y = Math.PI;
  group.add(live(foe.group));
  foe.group.visible = false;
  for (let i = 0; i < 20; i++) foe.move(0.1, 0, true);

  let look: BattleLook | null = null;
  const place = (mesh: THREE.Mesh, hit: THREE.Intersection | null): number | null => {
    const uv = hit?.uv;
    if (!uv || hit.object !== mesh) return null;
    return Math.min(SEA - 1, Math.floor(uv.x * SEA)) + Math.min(SEA - 1, Math.floor((1 - uv.y) * SEA)) * SEA;
  };
  offer({
    show(raw) {
      look = readLook(raw);
      foe.group.visible = !!look?.foe;
      const empty: SeaLook = { shots: [], sunk: [] };
      cases.forEach(({ own, theirs }, seat) => {
        const mine = look?.seat === seat;
        own.draw(look?.seas[seat] ?? empty, (mine && look?.ships) || []);
        own.light(mine && look?.ghost ? look.ghost.cells : [], look?.ghost?.fits ? '#7dff9a' : '#ff5a4a');
        theirs.draw(look?.seas[1 - seat] ?? empty, []);
        theirs.light([], '');
      });
    },
    move(dt) {
      if (foe.group.visible) foe.move(dt, 0, true);
    },
    sit: (host) => flat(host, openBattleship, (machine) => {
      let over: number | null = null;
      const under = (): number | null => {
        const { own, theirs } = cases[look?.seat ?? 0]!;
        const up = place(theirs.surface, host.on(theirs.surface));
        if (up !== null) return up;
        const down = place(own.surface, host.on(own.surface));
        return down === null ? null : down + OWN;
      };
      return {
        view() {
          const s = look?.seat === 1 ? -1 : 1;
          const [lid, tray] = [corners(-0.55, 0.45, TOP + 1.05, TOP + 1.05, s * 0.05, s * 0.05), corners(-0.55, 0.55, TOP, TOP, s * 0.2, s * 1.17)];
          return frame([...lid, ...tray], new THREE.Vector3(0, 0.85, s), host.aspect(), host.below());
        },
        stand: () => ({ x: 0, z: look?.seat === 1 ? -1.42 : 1.42, yaw: look?.seat === 1 ? Math.PI : 0 }),
        move() {
          const at = under();
          if (at !== over) {
            over = at;
            machine.over?.(at);
          }
          // Taking aim at the enemy's sea.
          const aiming = at !== null && at < OWN && !machine.over && !look?.seas[1 - (look?.seat ?? 0)]!.shots.some((s) => s.cell === at);
          cases[look?.seat ?? 0]!.theirs.light(aiming ? [at] : [], '#ffe58a');
        },
        press(e) {
          const at = under();
          if (at !== null || e.button === 2) machine.press?.(at ?? OWN, e.button === 2);
        },
      };
    }),
  });
  return undefined;
}
