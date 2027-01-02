// The six makes of player, each with its own build and armour. All of them are this casino's own.
// They are laid out standing, looking along +z, in metres.
import { armour, barrel, belt, frame, hand, hub, piston, works, type Tin } from './parts.js';
import { JOINTS, painting, type Plates } from './plates.js';

export const MAKES = ['dozer', 'harrier', 'reaper', 'boiler', 'ram', 'shade'] as const;
export type Make = (typeof MAKES)[number];

/** Where the joints are: for the limbs, those on the left. */
export interface Build {
  hip: readonly [number, number]; knee: number; foot: number;
  waist: number; chest: number; head: number;
  shoulder: readonly [number, number]; elbow: number; hand: number;
}
const build = (shoulder: number, hip: number, more: Partial<Build> = {}): Build => ({ hip: [hip, 0.9], knee: 0.5, foot: 0.1, waist: 1, chest: 1.16, head: 1.52, shoulder: [shoulder, 1.4], elbow: 1.13, hand: 0.87, ...more });
export const BUILDS: Record<Make, Build> = {
  dozer: build(0.335, 0.135, { head: 1.47 }),
  harrier: build(0.235, 0.1, { hip: [0.1, 0.94], knee: 0.53 }),
  reaper: build(0.215, 0.095, { hip: [0.095, 0.95], knee: 0.53, elbow: 1.11, hand: 0.83 }),
  boiler: build(0.315, 0.125),
  ram: build(0.285, 0.12),
  shade: build(0.245, 0.1, { hip: [0.1, 0.92], head: 1.53 }),
};

/** The main colour, the second, the trim, the bare metal, and the light of the eyes. */
export type Colours = readonly [main: string, second: string, trim: string, metal: string, eyes: string];
export const COLOURS: Record<Make, readonly Colours[]> = {
  dozer: [['#b5531c', '#2c2a2b', '#d9a441', '#8b8d92', '#ff3a1a'], ['#5d6135', '#25261f', '#c96a22', '#8a8a82', '#ff2a1a'], ['#7a1f1c', '#2b2626', '#c9c0a8', '#85868b', '#ff5a1e'], ['#8d7a4e', '#33302a', '#7a2418', '#7f8186', '#ff3014']],
  harrier: [['#14555a', '#191d24', '#c27a3a', '#8f979d', '#ff3b22'], ['#2b2d33', '#8f2f12', '#d8a23c', '#92969c', '#ff2a18'], ['#4d6b2c', '#1f2420', '#d4cfa8', '#8b9290', '#ff4a1c'], ['#7d5a1e', '#241d19', '#1f6b66', '#a08f74', '#ff2a1a']],
  reaper: [['#3f6b1f', '#161a14', '#a8c43a', '#7f877c', '#ff2414'], ['#1f2226', '#7d1420', '#c9c4b4', '#85888d', '#ff2018'], ['#8a5a14', '#1d1814', '#e0b64a', '#8a8578', '#ff3012'], ['#0f5a4c', '#151a1c', '#c0603a', '#7f8a8a', '#ff2a20']],
  boiler: [['#7c1a1a', '#2a2423', '#b5803c', '#9a7a55', '#ff6a1c'], ['#22402f', '#1f2321', '#c08a42', '#a08360', '#ff5516'], ['#3a3d42', '#241f1e', '#b4552a', '#a2774e', '#ff4a14'], ['#a3672c', '#2c221b', '#5a2a1c', '#8d8272', '#ff3c12']],
  ram: [['#c9bfa6', '#5a1522', '#b98a35', '#8e8c88', '#ff2a1c'], ['#3a2a22', '#a3702c', '#d8cba8', '#8a857c', '#ff3a18'], ['#4a5560', '#26292e', '#c9a04a', '#9a9ea3', '#ff2a1a'], ['#64201a', '#211c1c', '#cdb98a', '#8f8880', '#ff4a20']],
  shade: [['#221d3a', '#14131b', '#a33a78', '#7d7f8c', '#ff1f3a'], ['#1a2a3a', '#101418', '#b08a4a', '#7f8a94', '#ff3020'], ['#3a1520', '#151013', '#9a9aa2', '#85808a', '#ff2a1a'], ['#2f3a34', '#131614', '#c4b04a', '#808a84', '#ff2818']],
};

// ---- a bulldozer on legs: tracks on its back and forearms, a blade on each shoulder, a mortar

function dozer(k: Plates, b: Build, c: Tin): void {
  const { main, second, trim, metal, dark, light } = c;
  const [sx, sy] = b.shoulder;
  const hx = b.hip[0];
  const flat = Math.PI / 2;
  frame(k, b, c, 1.35);
  armour(k, b, c, 'wedge', 1.35, 0.9);
  // A cab for a chest, with a grille under it.
  k.block('chest', main, [0.5, 0.25, 0.3], [0, 1.33, 0.01], { top: [0.86, 0.8] });
  k.block('chest', second, [0.38, 0.13, 0.26], [0, 1.17, 0.01], { top: [1.2, 1.1] });
  k.block('chest', dark, [0.3, 0.13, 0.03], [0, 1.345, 0.145], { turn: [-0.14, 0, 0] });
  for (let i = 0; i < 4; i++) k.block('chest', metal, [0.27, 0.014, 0.03], [0, 1.3 + i * 0.03, 0.158 - i * 0.004]);
  k.block({ both: 'chest' }, trim, [0.055, 0.17, 0.05], [0.195, 1.34, 0.14], { turn: [-0.14, 0, 0] });
  k.block({ both: 'chest' }, light, [0.03, 0.018, 0.02], [0.195, 1.385, 0.162]);
  k.block('waist', second, [0.24, 0.09, 0.2], [0, 1.04, 0.02]);
  k.block('hips', main, [0.25, 0.13, 0.22], [0, 0.9, 0], { top: [1.25, 1] });
  k.block('hips', trim, [0.1, 0.13, 0.04], [0, 0.9, 0.12], { top: [1.4, 1] });
  for (const y of [1.24, 1.16]) k.rod({ both: 'chest' }, metal, 0.011, 0.011, 0.02, [0.15, y, 0.16], [flat, 0, 0], 8);
  works(k, { both: 'chest' }, c, 0.1, 0.15, [0.235, 1.3, 0], [0, flat, 0], 3);
  k.hose({ both: 'chest' }, dark, [[0.12, 1.14, 0.13], [0.2, 1.1, 0.14], [0.235, 1.19, 0.08]], 0.011);
  // Head: low and wide, a slit of a visor under a brow like a ram, and a jaw of iron teeth.
  const h = b.head;
  k.block('head', dark, [0.17, 0.15, 0.19], [0, h + 0.09, 0.0]);
  k.block('head', main, [0.27, 0.05, 0.23], [0, h + 0.19, 0.01], { top: [0.72, 0.75] });
  k.slab('head', trim, [[-0.14, 0.02], [-0.06, -0.012], [0, -0.028], [0.06, -0.012], [0.14, 0.02], [0.1, 0.045], [-0.1, 0.045]], 0.05, [0, h + 0.158, 0.11], [0.2, 0, 0]);
  k.block('head', light, [0.15, 0.016, 0.02], [0, h + 0.118, 0.096]);
  for (const x of [-0.05, 0.05]) k.block('head', light, [0.034, 0.024, 0.02], [x, h + 0.116, 0.099], { turn: [0, 0, x * 5] });
  k.slab({ both: 'head' }, second, [[-0.08, 0.06], [-0.06, -0.06], [0.05, -0.075], [0.1, -0.03], [0.085, 0.03], [0.02, 0.06]], 0.03, [0.095, h + 0.085, 0.02], [0, -flat, 0]);
  k.block('head', main, [0.15, 0.05, 0.07], [0, h + 0.015, 0.1], { top: [1.15, 0.8] });
  for (let i = 0; i < 6; i++) for (const s of [0, 1]) k.block('head', metal, [0.015, 0.026, 0.02], [(i - 2.5) * 0.022 + s * 0.006, h + 0.05 + s * 0.028, 0.125 - Math.abs(i - 2.5) * 0.004], { top: s ? [1, 1] : [0.5, 0.6], plain: true });
  hub(k, { both: 'head' }, c, 0.036, [0.118, h + 0.1, -0.02]);
  for (const z of [-0.05, -0.08]) k.rod({ both: 'head' }, metal, 0.004, 0.007, 0.12, [0.105, h + 0.23, z], [-0.25, 0, -0.1], 6);
  // Two tracks stand up on the back.
  track(k, { both: 'chest' }, c, 0.14, 1.3, -0.23, 0.46, 0.1);
  k.block('chest', dark, [0.2, 0.2, 0.1], [0, 1.3, -0.18]);
  // The mortar on the right: two barrels, fed from a drum.
  for (const x of [-0.205, -0.125]) barrel(k, 'chest', c, 0.03, 0.42, [x, 1.53, -0.2], [0.95, 0, 0], true);
  k.block('chest', main, [0.19, 0.1, 0.12], [-0.165, 1.53, -0.17], { turn: [-0.3, 0, 0] });
  k.rod('chest', second, 0.06, 0.06, 0.1, [-0.165, 1.47, -0.27], [0, 0, flat], 14);
  belt(k, 'chest', c, [[-0.1, 1.47, -0.3], [0, 1.43, -0.31], [0.09, 1.48, -0.3]], 0.009);
  // Exhausts on the left.
  for (const x of [0.12, 0.17]) {
    k.rod('chest', dark, 0.02, 0.022, 0.2, [x, 1.6, -0.2], [-0.15, 0, 0], 12);
    k.hoop('chest', trim, 0.021, 0.006, [x, 1.695, -0.214], [flat, 0, 0], 12);
  }
  // Shoulders: blades bent like a plough's.
  k.block('shoulder', second, [0.118, 0.160, 0.149], [sx + 0.045, sy + 0.035, 0], { top: [0.8, 0.8] });
  k.slab('shoulder', trim, [[-0.14, -0.09], [0.14, -0.09], [0.12, 0.1], [-0.12, 0.1]], 0.03, [sx + 0.155, sy + 0.035, 0], [0, flat, 0]);
  for (const z of [-0.07, 0, 0.07]) k.block('shoulder', dark, [0.02, 0.15, 0.022], [sx + 0.17, sy + 0.035, z]);
  k.block('shoulder', second, [0.074, 0.141, 0.081], [sx, 1.245, 0]);
  track(k, 'elbow', c, sx + 0.06, 1.0, 0, 0.25, 0.06);
  k.block('elbow', second, [0.074, 0.188, 0.093], [sx, 0.995, 0], { top: [0.85, 0.85] });
  for (const z of [-0.055, 0.055]) k.block('shoulder', light, [0.014, 0.014, 0.05], [sx + 0.05, sy + 0.125, z]);
  hand(k, b, c, 1.3);
  // A cutter of six barrels turns under the right arm.
  const gun = ['elbow', -1] as const;
  k.from([sx - 0.005, 1.06, 0.105], [0, 0, 0], () => {
    k.rod(gun, second, 0.045, 0.045, 0.1, [0, -0.02, 0], undefined, 14);
    for (let i = 0; i < 6; i++) k.rod(gun, metal, 0.0095, 0.0095, 0.24, [Math.sin(i * 1.047) * 0.026, -0.17, Math.cos(i * 1.047) * 0.026], undefined, 8);
    for (const y of [-0.13, -0.27]) k.hoop(gun, trim, 0.036, 0.008, [0, y, 0], [flat, 0, 0], 14);
    k.rod(gun, light, 0.014, 0.014, 0.01, [0, -0.28, 0], undefined, 8);
  });
  // Legs like pillars.
  k.block('hip', second, [0.105, 0.254, 0.118], [hx + 0.01, 0.735, 0.01], { top: [1.1, 1.05] });
  k.block('hip', second, [0.05, 0.16, 0.12], [hx + 0.1, 0.75, 0]);
  k.block('knee', trim, [0.13, 0.12, 0.06], [hx, 0.51, 0.085], { top: [0.8, 0.8] });
  k.block('knee', second, [0.124, 0.273, 0.136], [hx + 0.005, 0.3, 0.005], { top: [0.82, 0.8] });
  k.block('knee', second, [0.068, 0.188, 0.019], [hx + 0.005, 0.29, 0.108], { turn: [-0.07, 0, 0], top: [0.8, 1] });
  k.block('foot', second, [0.2, 0.07, 0.34], [hx + 0.005, 0.035, 0.04], { top: [0.9, 0.9] });
  k.block('foot', main, [0.17, 0.07, 0.16], [hx + 0.005, 0.09, 0.07], { top: [0.8, 0.6], lean: [0, -0.03] });
  piston(k, 'knee', c, [hx + 0.11, 0.42, 0.03], [hx + 0.115, 0.17, 0.05], 0.014);
  works(k, 'knee', c, 0.12, 0.2, [hx + 0.005, 0.3, -0.108], [0, Math.PI, 0], 5);
  k.slab('foot', trim, [[-0.1, 0], [0.1, 0], [0.11, 0.065], [0.04, 0.05], [0, 0.075], [-0.04, 0.05], [-0.11, 0.065]], 0.03, [hx + 0.005, 0, 0.215], [-0.15, 0, 0]);
}

/** A track round its wheels, on end. */
function track(k: Plates, on: Parameters<Plates['block']>[0], { metal, dark, second }: Tin, x: number, y: number, z: number, long: number, wide: number): void {
  const flat = Math.PI / 2;
  const r = long * 0.16;
  k.block(on, second, [wide * 0.75, long - 2 * r, r * 1.5], [x, y, z]);
  for (const s of [-1, 1]) {
    k.rod(on, dark, r, r, wide, [x, y + s * (long / 2 - r), z], [0, 0, flat], 10);
    k.rod(on, metal, r * 0.5, r * 0.5, wide * 1.08, [x, y + s * (long / 2 - r), z], [0, 0, flat], 8);
  }
  const links = Math.round(long / 0.055);
  for (let i = 0; i < links; i++) for (const s of [-1, 1]) k.block(on, dark, [wide, (long / links) * 0.62, 0.02], [x, y + ((i + 0.5) / links - 0.5) * (long - r), z + s * r]);
}

// ---- a bird of prey: a beak, a keel for a chest, and blades folded down the back like feathers

function harrier(k: Plates, b: Build, c: Tin): void {
  const { main, second, trim, metal, dark, light } = c;
  const [sx, sy] = b.shoulder;
  const hx = b.hip[0];
  const flat = Math.PI / 2;
  frame(k, b, c, 0.9);
  armour(k, b, c, 'blade', 1.0, 1.5);
  // Two plates meet in a keel.
  k.slab({ both: 'chest' }, main, [[0, -0.16], [0.1, -0.06], [0.16, 0.1], [0.1, 0.15], [0, 0.11]], 0.05, [0.012, 1.34, 0.115], [-0.1, 0.55, 0]);
  k.block('chest', second, [0.3, 0.24, 0.17], [0, 1.33, 0], { top: [1.15, 0.9] });
  k.slab('chest', trim, [[-0.018, -0.17], [0.018, -0.17], [0.03, 0.12], [-0.03, 0.12]], 0.05, [0, 1.335, 0.14], [-0.1, 0, 0]);
  for (let i = 0; i < 3; i++) k.slab({ both: 'chest' }, dark, [[0, 0], [0.07, 0.025], [0.07, 0.037], [0, 0.012]], 0.016, [0.05, 1.3 + i * 0.03, 0.135], [-0.1, 0.55, 0]);
  k.slab('waist', main, [[0, -0.07], [0.07, 0.02], [0.05, 0.06], [-0.05, 0.06], [-0.07, 0.02]], 0.05, [0, 1.06, 0.07]);
  k.block('hips', second, [0.19, 0.09, 0.14], [0, 0.94, 0], { top: [1.2, 1] });
  k.slab('hips', trim, [[0, -0.13], [0.045, 0], [0.03, 0.05], [-0.03, 0.05], [-0.045, 0]], 0.03, [0, 0.93, 0.085], [0.12, 0, 0]);
  k.rod('chest', dark, 0.036, 0.036, 0.03, [0, 1.395, 0.155], [flat, 0, 0], 16);
  k.hoop('chest', metal, 0.034, 0.007, [0, 1.395, 0.172]);
  k.dome('chest', light, [0.025, 0.014, 0.025], [0, 1.395, 0.168], [flat, 0, 0]);
  works(k, { both: 'chest' }, c, 0.1, 0.14, [0.155, 1.3, 0], [0, flat, 0], 8);
  k.hose({ both: 'chest' }, metal, [[0.05, 1.19, 0.08], [0.12, 1.17, 0.1], [0.15, 1.25, 0.05]], 0.008);
  // Head: a hooked beak that stands open, eyes under slanted brows, a crest swept back.
  const h = b.head;
  k.block('head', dark, [0.1, 0.13, 0.14], [0, h + 0.1, 0], { top: [0.8, 0.85] });
  k.slab('head', trim, [[-0.02, 0.05], [0.07, 0.045], [0.145, -0.005], [0.158, -0.06], [0.125, -0.03], [0.1, -0.022], [0.03, -0.02], [-0.02, -0.01]], 0.052, [0, h + 0.11, 0.055], [0, -flat, 0]);
  k.slab('head', second, [[-0.03, 0.02], [0.06, 0.012], [0.11, -0.012], [0.05, -0.022], [-0.03, -0.018]], 0.04, [0, h + 0.055, 0.05], [0, -flat, 0]);
  for (let i = 0; i < 4; i++) k.block({ both: 'head' }, metal, [0.007, 0.016, 0.009], [0.02 - i * 0.003, h + 0.078 + i * 0.002, 0.085 + i * 0.018], { top: [0.3, 0.3], turn: [Math.PI, 0, 0], plain: true });
  k.slab({ both: 'head' }, main, [[-0.09, 0.075], [-0.1, -0.05], [-0.03, -0.075], [0.01, -0.045], [0.07, 0.018], [0.05, 0.05]], 0.02, [0.058, h + 0.11, 0.02], [0, -flat, 0.14]);
  k.slab({ both: 'head' }, second, [[-0.05, 0], [0.08, -0.03], [0.07, -0.006], [-0.03, 0.03]], 0.022, [0.062, h + 0.143, 0.035], [0, -flat, 0.2]);
  k.slab({ both: 'head' }, light, [[-0.02, 0.006], [0.026, -0.009], [0.022, 0.004], [-0.014, 0.016]], 0.016, [0.062, h + 0.118, 0.066], [0, -flat + 0.25, 0]);
  hub(k, { both: 'head' }, c, 0.021, [0.07, h + 0.075, -0.02]);
  for (const [x, tilt, long] of [[0, 0, 0.2], [0.03, 0.12, 0.18], [0.05, 0.26, 0.13]] as const) {
    k.slab(x ? { both: 'head' } : 'head', x === 0.03 ? main : trim, [[-long, 0.085], [-long * 0.85, 0.045], [0.04, 0], [0.05, 0.035]], 0.013, [x, h + 0.155 - x * 0.3, 0], [0, -flat, -tilt]);
  }
  // The feathers hang from a hinge at each shoulder blade.
  for (let i = 0; i < 6; i++) {
    const long = 0.66 - i * 0.055;
    const fan = 0.06 + i * 0.125;
    k.slab({ both: 'chest' }, i % 2 ? second : main, [[-0.035, 0.03], [-0.05, -long * 0.6], [0, -long], [0.045, -long * 0.72], [0.04, 0.03]], 0.014, [0.095 + i * 0.013, 1.45 + i * 0.01, -0.15 - i * 0.015], [0.14, 0.12, fan]);
    k.slab({ both: 'chest' }, trim, [[-0.008, 0], [-0.008, -long * 0.75], [0.008, -long * 0.75], [0.008, 0]], 0.02, [0.095 + i * 0.013, 1.45 + i * 0.01, -0.153 - i * 0.015], [0.14, 0.12, fan]);
  }
  hub(k, { both: 'chest' }, c, 0.052, [0.115, 1.46, -0.25], [-flat, 0, 0], true);
  works(k, 'chest', c, 0.12, 0.22, [0, 1.35, -0.09], [0, Math.PI, 0], 4);
  k.rod({ both: 'chest' }, dark, 0.045, 0.03, 0.13, [0.06, 1.25, -0.12], [0.3, 0, 0]);
  k.rod({ both: 'chest' }, light, 0.024, 0.024, 0.01, [0.06, 1.185, -0.14], [0.3, 0, 0]);
  // Pointed shoulders and quills on the forearms.
  k.slab('shoulder', main, [[-0.09, -0.06], [0.03, -0.11], [0.1, 0.02], [0.09, 0.1], [-0.07, 0.07]], 0.15, [sx + 0.025, sy + 0.01, 0]);
  k.slab('shoulder', trim, [[-0.02, -0.02], [0.02, -0.03], [0.09, 0.1], [0.05, 0.09]], 0.05, [sx + 0.07, sy + 0.04, 0]);
  k.block('shoulder', second, [0.046, 0.122, 0.053], [sx, 1.24, 0]);
  k.block('elbow', second, [0.053, 0.188, 0.062], [sx, 1.0, 0], { top: [0.8, 1.15] });
  for (let i = 0; i < 3; i++) k.slab('elbow', i % 2 ? main : trim, [[0, 0], [-0.13 + i * 0.02, 0.13], [-0.03, 0.06], [0.01, 0.045]], 0.012, [sx + 0.045, 0.92 + i * 0.05, -0.03], [0, -flat, 0]);
  hand(k, b, c, 1.02, 0.035);
  // A pair of light guns over each wrist.
  for (const z of [-0.02, 0.02]) barrel(k, 'elbow', c, 0.011, 0.2, [sx + 0.062, 1.05, z + 0.015], [Math.PI, 0, 0], true);
  // Thighs, then shins with a spur, then talons.
  k.block('hip', second, [0.068, 0.254, 0.087], [hx + 0.01, 0.755, 0.01], { top: [1.2, 1.25] });
  k.slab('hip', second, [[-0.06, 0.11], [-0.03, -0.1], [0.04, -0.06], [0.06, 0.11]], 0.025, [hx + 0.075, 0.79, 0], [0, flat, 0]);
  k.slab('knee', trim, [[0, -0.1], [0.045, 0.02], [0.025, 0.08], [-0.025, 0.08], [-0.045, 0.02]], 0.04, [hx, 0.535, 0.075]);
  k.block('knee', second, [0.056, 0.282, 0.062], [hx, 0.32, 0.02], { top: [1.15, 1.2] });
  k.slab('knee', trim, [[0.02, 0.05], [0, -0.05], [-0.13, 0.07]], 0.02, [hx, 0.38, -0.06], [0, -flat, 0]);
  k.block('foot', second, [0.085, 0.07, 0.13], [hx, 0.055, 0], { top: [0.8, 0.7] });
  for (const a of [-0.32, 0, 0.32]) k.slab('foot', a ? metal : trim, [[-0.02, 0.055], [-0.02, 0], [0.05, 0.005], [0.16, 0], [0.09, 0.05]], 0.032, [hx + a * 0.1, 0, 0.045], [0, -flat + a, 0]);
  for (const z of [-0.035, 0.035]) k.block('hip', light, [0.01, 0.05, 0.008], [hx + 0.092, 0.82, z]);
  k.slab('foot', metal, [[0.02, 0.05], [0.02, 0], [-0.1, 0]], 0.03, [hx, 0, -0.04], [0, -flat, 0]);
}

// ---- an insect: a three-cornered head with great eyes, a ribbed body, scythes along the forearms

function reaper(k: Plates, b: Build, c: Tin): void {
  const { main, second, trim, metal, dark, light } = c;
  const [sx, sy] = b.shoulder;
  const hx = b.hip[0];
  const flat = Math.PI / 2;
  frame(k, b, c, 0.8);
  armour(k, b, c, 'hook', 0.88, 1.7);
  // Ribs round a spine, under a collar.
  for (let i = 0; i < 4; i++) k.block('chest', i % 2 ? second : main, [0.17 + i * 0.045, 0.045, 0.14 + i * 0.016], [0, 1.16 + i * 0.056, 0.012], { top: [1.15, 1.1] });
  k.slab('chest', main, [[0, -0.11], [0.12, -0.02], [0.2, 0.08], [0.07, 0.055], [0, 0.03], [-0.07, 0.055], [-0.2, 0.08], [-0.12, -0.02]], 0.06, [0, 1.4, 0.07], [-0.22, 0, 0]);
  k.slab('chest', light, [[0, -0.04], [0.016, 0], [0, 0.03], [-0.016, 0]], 0.02, [0, 1.36, 0.108], [-0.22, 0, 0]);
  for (let i = 0; i < 3; i++) k.block('waist', i % 2 ? main : second, [0.1 + i * 0.016, 0.036, 0.1 + i * 0.01], [0, 1 + i * 0.05, 0]);
  k.block('hips', main, [0.17, 0.08, 0.13], [0, 0.95, 0], { top: [0.75, 0.9] });
  // The shell that hangs behind, in rings that grow smaller.
  for (let i = 0; i < 5; i++) k.block('chest', i % 2 ? second : main, [0.2 - i * 0.028, 0.115, 0.09 - i * 0.01], [0, 1.4 - i * 0.095, -0.14 - Math.sin(i * 0.7) * 0.05], { turn: [0.25 - i * 0.16, 0, 0], top: [1.18, 1.1] });
  for (let i = 0; i < 5; i++) for (const s of [-1, 1]) k.slab('chest', metal, [[0, 0], [0.012, 0.01], [0.002, 0.075 - i * 0.008]], 0.012, [s * 0.03, 1.43 - i * 0.095, -0.19 - Math.sin(i * 0.7) * 0.05], [-0.9 - i * 0.1, 0, s * -0.35]);
  for (let i = 0; i < 3; i++) k.hose({ both: 'chest' }, i % 2 ? metal : dark, [[0.03, 1.18 + i * 0.05, 0.09], [0.1 + i * 0.02, 1.17 + i * 0.05, 0.085], [0.12 + i * 0.02, 1.2 + i * 0.05, 0]], 0.007);
  // Head: wide at the eyes, a point at the chin, and jaws that close from the sides.
  const h = b.head;
  k.slab('head', main, [[0, -0.07], [0.04, -0.04], [0.11, 0.055], [0.06, 0.1], [-0.06, 0.1], [-0.11, 0.055], [-0.04, -0.04]], 0.08, [0, h + 0.11, 0.01], [0.12, 0, 0]);
  k.slab('head', second, [[0, -0.08], [0.022, -0.02], [0.012, 0.09], [-0.012, 0.09], [-0.022, -0.02]], 0.03, [0, h + 0.115, 0.06], [0.12, 0, 0]);
  // Each eye is a cluster of lenses in one socket.
  k.slab({ both: 'head' }, dark, [[-0.012, -0.042], [0.036, -0.014], [0.062, 0.045], [0.012, 0.036]], 0.03, [0.04, h + 0.125, 0.048], [0.12, 0.25, 0]);
  for (const [x, y, r] of [[0.02, 0.014, 0.019], [0.046, 0.035, 0.012], [0.006, -0.018, 0.011], [0.028, -0.012, 0.007]] as const) {
    k.hoop({ both: 'head' }, metal, r, 0.003, [0.04 + x, h + 0.125 + y, 0.066 - x * 0.25], [0.12, 0.25, 0], 12);
    k.dome({ both: 'head' }, light, [r * 0.9, r * 0.7, r * 0.9], [0.04 + x, h + 0.125 + y, 0.062 - x * 0.25], [flat, 0, -0.25]);
  }
  k.slab({ both: 'head' }, second, [[-0.03, 0], [0.095, 0.055], [0.12, 0.1], [0.05, 0.07], [-0.03, 0.03]], 0.035, [0.02, h + 0.15, 0.06], [0.12, 0.1, 0]);
  for (const [x, long] of [[0.02, 0.085], [0.04, 0.065]] as const) k.slab({ both: 'head' }, metal, [[0, 0.01], [0.014, 0], [0.012, -long * 0.6], [-0.012, -long]], 0.014, [x, h + 0.052, 0.062 - x * 0.3], [-0.15, 0, 0]);
  k.hose({ both: 'head' }, trim, [[0.05, h + 0.19, 0], [0.075, h + 0.27, -0.03], [0.09, h + 0.32, -0.12]], 0.006);
  // Shoulders in two shells.
  k.slab('shoulder', main, [[-0.05, 0.05], [-0.06, -0.02], [0.05, -0.075], [0.085, -0.02], [0.045, 0.075]], 0.13, [sx + 0.025, sy + 0.005, 0]);
  k.slab('shoulder', trim, [[-0.02, -0.03], [0.04, -0.07], [0.06, -0.04], [0.02, 0.0]], 0.15, [sx + 0.045, sy - 0.035, 0]);
  k.block('shoulder', second, [0.034, 0.141, 0.040], [sx, 1.235, 0]);
  k.block('elbow', second, [0.040, 0.226, 0.053], [sx, 0.975, 0], { top: [0.8, 1.2] });
  // The scythes lie back along the arm, clear of whatever the hands do.
  k.slab('elbow', metal, [[0.02, -0.13], [0.045, -0.07], [0.03, 0.08], [-0.05, 0.25], [-0.19, 0.36], [-0.09, 0.22], [-0.05, 0.06]], 0.014, [sx + 0.05, 0.98, -0.05], [0, -flat, 0]);
  k.slab('elbow', trim, [[0.03, -0.1], [0.05, -0.05], [0.03, 0.08], [-0.02, 0.06], [-0.01, -0.06]], 0.026, [sx + 0.05, 0.98, -0.05], [0, -flat, 0]);
  // The edge of each scythe burns.
  k.slab('elbow', light, [[0.028, 0.1], [-0.042, 0.256], [-0.18, 0.358], [-0.052, 0.264], [0.034, 0.1]], 0.005, [sx + 0.05, 0.98, -0.05], [0, -flat, 0]);
  piston(k, 'elbow', c, [sx + 0.066, 0.9, -0.03], [sx + 0.066, 1.06, -0.06], 0.008);
  hub(k, 'elbow', c, 0.026, [sx + 0.072, 0.98, -0.045], undefined, true);
  hand(k, b, c, 1, 0.055);
  // Long thin legs with a hooked knee.
  k.block('hip', second, [0.053, 0.282, 0.065], [hx + 0.005, 0.755, 0.01], { top: [1.3, 1.35] });
  k.slab('hip', trim, [[-0.05, 0.08], [0, -0.14], [0.05, 0.08]], 0.02, [hx + 0.062, 0.82, 0.01], [0, flat, 0]);
  k.slab('knee', trim, [[-0.045, -0.07], [0.02, -0.09], [0.035, 0.03], [0.09, 0.11], [-0.02, 0.05]], 0.05, [hx, 0.53, 0.05], [0, -flat, 0]);
  k.block('knee', second, [0.040, 0.301, 0.053], [hx, 0.315, 0.01], { top: [1.25, 1.35] });
  for (let i = 0; i < 3; i++) k.slab('knee', metal, [[0.01, 0.02], [0.01, -0.02], [-0.06, 0.03]], 0.014, [hx, 0.25 + i * 0.08, -0.04], [0, -flat, 0]);
  for (const a of [-0.3, 0.3]) k.slab('foot', main, [[-0.05, 0.075], [-0.06, 0], [0.09, 0], [0.19, 0.005], [0.06, 0.06]], 0.036, [hx + a * 0.09, 0, 0.01], [0, -flat + a, 0]);
  k.block('foot', dark, [0.06, 0.07, 0.08], [hx, 0.06, 0]);
  k.slab('foot', metal, [[0.02, 0.05], [0.02, 0.01], [-0.1, 0]], 0.022, [hx, 0, -0.02], [0, -flat, 0]);
  for (let i = 0; i < 3; i++) k.slab('hip', metal, [[0.01, 0.02], [0.01, -0.02], [-0.05, 0.03]], 0.012, [hx + 0.02, 0.68 + i * 0.07, -0.055], [0, -flat, 0]);
  // Two spines rise from the shoulder blades.
  k.slab({ both: 'chest' }, trim, [[0.02, -0.05], [0.035, 0.03], [-0.04, 0.17], [-0.12, 0.25], [-0.07, 0.12], [-0.03, -0.03]], 0.016, [0.1, 1.44, -0.11], [0, -flat, -0.35]);
}

// ---- a steam engine: a barrel with a fire in it, chimneys on its back, three eyes in a dome

function boiler(k: Plates, b: Build, c: Tin): void {
  const { main, second, trim, metal, dark, light } = c;
  const [sx, sy] = b.shoulder;
  const hx = b.hip[0];
  const flat = Math.PI / 2;
  frame(k, b, c, 1.2);
  armour(k, b, c, 'scale', 1.28, 0.8);
  k.rod('chest', main, 0.215, 0.225, 0.25, [0, 1.31, 0], undefined, 16);
  k.rod('chest', main, 0.13, 0.215, 0.07, [0, 1.47, 0], undefined, 16);
  k.rod('chest', second, 0.225, 0.15, 0.08, [0, 1.145, 0], undefined, 16);
  for (const y of [1.2, 1.42]) k.hoop('chest', trim, 0.222, 0.016, [0, y, 0], [flat, 0, 0], 16);
  for (let i = 0; i < 12; i++) for (const y of [1.2, 1.42]) k.block('chest', metal, [0.018, 0.018, 0.018], [Math.sin((i + 0.5) * 0.524) * 0.238, y, Math.cos((i + 0.5) * 0.524) * 0.238]);
  // The fire door.
  k.rod('chest', dark, 0.1, 0.1, 0.06, [0, 1.31, 0.2], [flat, 0, 0], 14);
  k.rod('chest', light, 0.075, 0.075, 0.01, [0, 1.31, 0.232], [flat, 0, 0], 14);
  k.hoop('chest', trim, 0.092, 0.016, [0, 1.31, 0.232]);
  for (const x of [-0.045, -0.015, 0.015, 0.045]) k.block('chest', dark, [0.012, 0.16, 0.02], [x, 1.31, 0.24]);
  // Chimneys, a little apart.
  k.rod({ both: 'chest' }, second, 0.042, 0.048, 0.4, [0.11, 1.52, -0.2], [-0.12, 0, -0.1], 12);
  k.rod({ both: 'chest' }, trim, 0.062, 0.045, 0.05, [0.13, 1.72, -0.225], [-0.12, 0, -0.1], 12);
  k.rod({ both: 'chest' }, metal, 0.018, 0.018, 0.26, [0.19, 1.3, -0.14]);
  k.block('chest', second, [0.28, 0.22, 0.09], [0, 1.3, -0.215]);
  k.block('hips', main, [0.25, 0.12, 0.21], [0, 0.91, 0], { top: [1.15, 1.1] });
  k.rod('hips', trim, 0.055, 0.055, 0.03, [0, 0.93, 0.115], [flat, 0, 0], 10);
  // Gauges, valves and pipes round the barrel.
  for (const [a, y] of [[0.85, 1.37], [1.15, 1.29], [0.8, 1.25]] as const) {
    k.from([Math.sin(a) * 0.222, y, Math.cos(a) * 0.222], [0, a, 0], () => {
      k.rod('chest', metal, 0.026, 0.026, 0.02, [0, 0, 0.005], [flat, 0, 0], 14);
      k.rod('chest', second, 0.02, 0.02, 0.024, [0, 0, 0.005], [flat, 0, 0], 14);
      k.block('chest', light, [0.003, 0.016, 0.004], [0.002, 0.004, 0.018], { turn: [0, 0, a] });
    });
  }
  for (const [x, r] of [[0.215, 0.012], [0.24, 0.009]] as const) k.hose({ both: 'chest' }, metal, [[x - 0.06, 1.14, 0.08], [x + 0.005, 1.2, 0.06], [x + 0.01, 1.32, -0.05], [x - 0.05, 1.45, -0.13]], r);
  k.from([-0.155, 1.25, 0.165], [0, -0.75, 0], () => {
    k.hoop('chest', trim, 0.028, 0.005, [0, 0, 0.03], undefined, 14);
    for (const a of [0, 1.047, 2.094]) k.block('chest', trim, [0.054, 0.006, 0.006], [0, 0, 0.03], { turn: [0, 0, a] });
    k.rod('chest', metal, 0.006, 0.006, 0.04, [0, 0, 0.015], [flat, 0, 0], 8);
  });
  works(k, 'chest', c, 0.2, 0.18, [0, 1.3, -0.262], [0, Math.PI, 0], 11);
  // Head: a riveted dome over a furnace mouth with iron fangs, and a mane of pipes.
  const h = b.head;
  k.rod('head', dark, 0.09, 0.1, 0.1, [0, h + 0.06, 0], undefined, 16);
  k.hoop('head', trim, 0.102, 0.012, [0, h + 0.112, 0], [flat, 0, 0], 20);
  k.dome('head', main, [0.103, 0.105, 0.103], [0, h + 0.11, 0]);
  for (let i = 0; i < 14; i++) k.dome('head', metal, [0.006, 0.005, 0.006], [Math.sin(i * 0.449) * 0.101, h + 0.13, Math.cos(i * 0.449) * 0.101], [flat, i * 0.449, 0]);
  for (const a of [-0.9, 0, 0.9]) k.hoop('head', trim, 0.104, 0.006, [0, h + 0.11, 0], [0, a, 0], 24);
  for (const [x, y, r] of [[-0.045, 0.1, 0.027], [0.045, 0.1, 0.027], [0, 0.155, 0.021]] as const) {
    k.rod('head', dark, r, r, 0.05, [x, h + y, 0.082], [flat, 0, 0], 16);
    k.hoop('head', metal, r, 0.005, [x, h + y, 0.107], undefined, 16);
    k.dome('head', light, [r * 0.72, 0.012, r * 0.72], [x, h + y, 0.103], [flat, 0, 0]);
    k.slab('head', second, [[-r * 1.3, 0], [r * 1.3, 0], [r * 0.9, r * 0.6], [-r * 0.9, r * 0.6]], 0.03, [x, h + y + r * 0.72, 0.1], [0.3, 0, x * -9]);
  }
  k.block('head', light, [0.1, 0.03, 0.02], [0, h + 0.035, 0.086]);
  for (let i = 0; i < 6; i++) for (const s of [0, 1]) k.block('head', metal, [0.013, 0.032, 0.016], [(i - 2.5) * 0.019 + s * 0.007, h + (s ? 0.052 : 0.02), 0.1 - Math.abs(i - 2.5) * 0.005], { top: [0.35, 0.4], turn: [0, 0, s ? Math.PI : 0], plain: true });
  k.block('head', trim, [0.13, 0.026, 0.05], [0, h + 0.002, 0.085], { top: [1, 0.9] });
  for (let i = 0; i < 4; i++) k.hose({ both: 'head' }, i % 2 ? metal : dark, [[0.085, h + 0.085 - i * 0.02, 0.02 - i * 0.02], [0.13, h + 0.06 - i * 0.02, -0.03 - i * 0.015], [0.06, h - 0.02, -0.1]], 0.009);
  // Arms like pipes, one of them ending in a burner.
  k.dome('shoulder', main, [0.115, 0.115, 0.125], [sx + 0.03, sy - 0.015, 0], [0, 0, -0.25], 0.55);
  k.hoop('shoulder', trim, 0.113, 0.013, [sx + 0.022, sy - 0.02, 0], [flat, -0.25, 0]);
  k.rod('shoulder', second, 0.06, 0.066, 0.14, [sx, 1.235, 0], undefined, 12);
  k.rod('elbow', second, 0.049, 0.058, 0.19, [sx, 0.99, 0], undefined, 12);
  for (const y of [0.91, 1.07]) k.hoop('elbow', trim, 0.08, 0.011, [sx, y, 0], [flat, 0, 0], 12);
  for (let i = 0; i < 8; i++) k.dome('shoulder', metal, [0.008, 0.007, 0.008], [sx + 0.022 + Math.sin(i * 0.785) * 0.115, sy - 0.022, Math.cos(i * 0.785) * 0.115], [0, 0, -0.25]);
  for (const a of [0.5, 2.6]) k.hose('elbow', metal, [[sx + Math.sin(a) * 0.05, 1.11, Math.cos(a) * 0.05], [sx + Math.sin(a) * 0.1, 1.0, Math.cos(a) * 0.1], [sx + Math.sin(a) * 0.06, 0.88, Math.cos(a) * 0.06]], 0.01);
  hand(k, b, c, 1.3, 0, 1);
  // The burner: a ring of jets round a great mouth, with its fuel on the forearm.
  const burner = ['hand', -1] as const;
  k.rod(burner, dark, 0.06, 0.05, 0.08, [sx, b.hand - 0.04, 0], undefined, 16);
  k.rod(burner, metal, 0.05, 0.082, 0.1, [sx, b.hand - 0.12, 0], undefined, 18);
  k.hoop(burner, trim, 0.08, 0.01, [sx, b.hand - 0.17, 0], [flat, 0, 0], 18);
  k.rod(burner, light, 0.066, 0.066, 0.006, [sx, b.hand - 0.168, 0], undefined, 18);
  for (let i = 0; i < 8; i++) k.rod(burner, dark, 0.01, 0.008, 0.06, [sx + Math.sin(i * 0.785) * 0.05, b.hand - 0.165, Math.cos(i * 0.785) * 0.05], undefined, 8);
  for (const z of [-0.035, 0.035]) {
    k.rod(['elbow', -1], second, 0.026, 0.026, 0.14, [sx + 0.1, 0.99, z], undefined, 12);
    k.dome(['elbow', -1], trim, [0.026, 0.02, 0.026], [sx + 0.1, 1.06, z]);
  }
  // Legs in rings, feet like buffers.
  k.rod('hip', second, 0.065, 0.056, 0.26, [hx, 0.735, 0], undefined, 12);
  k.hoop('hip', trim, 0.085, 0.012, [hx, 0.63, 0], [flat, 0, 0], 12);
  k.dome('knee', trim, [0.062, 0.07, 0.05], [hx, 0.5, 0.05], [flat, 0, 0]);
  k.rod('knee', second, 0.054, 0.076, 0.28, [hx, 0.3, 0], undefined, 12);
  k.hoop('knee', trim, 0.108, 0.013, [hx, 0.18, 0], [flat, 0, 0], 12);
  piston(k, 'knee', c, [hx + 0.1, 0.43, 0.03], [hx + 0.115, 0.17, 0.03], 0.015);
  for (let i = 0; i < 10; i++) k.dome('knee', metal, [0.007, 0.007, 0.007], [hx + Math.sin(i * 0.628) * 0.111, 0.205, Math.cos(i * 0.628) * 0.111]);
  for (let i = 0; i < 3; i++) k.block('hip', dark, [0.05, 0.01, 0.02], [hx, 0.7 + i * 0.028, 0.085]);
  k.block('foot', second, [0.19, 0.075, 0.3], [hx, 0.0375, 0.035], { top: [0.85, 0.85] });
  k.rod('foot', metal, 0.045, 0.045, 0.05, [hx, 0.055, 0.19], [flat, 0, 0], 12);
  k.block('foot', main, [0.15, 0.06, 0.14], [hx, 0.1, 0.02], { top: [0.8, 0.7] });
}

// ---- a ram in plate: curled horns, a long face, a shield on one arm and a maul for the other hand

function ram(k: Plates, b: Build, c: Tin): void {
  const { main, second, trim, metal, dark, light } = c;
  const [sx, sy] = b.shoulder;
  const hx = b.hip[0];
  const flat = Math.PI / 2;
  frame(k, b, c, 1.1);
  armour(k, b, c, 'lame', 1.15, 1.1);
  k.slab('chest', main, [[0, -0.17], [0.13, -0.11], [0.2, 0.05], [0.16, 0.13], [0.06, 0.1], [-0.06, 0.1], [-0.16, 0.13], [-0.2, 0.05], [-0.13, -0.11]], 0.09, [0, 1.34, 0.11], [-0.08, 0, 0]);
  k.block('chest', second, [0.38, 0.28, 0.22], [0, 1.33, -0.01], { top: [1.05, 0.9] });
  for (let i = 0; i < 3; i++) k.slab('chest', i % 2 ? main : trim, [[0, -0.06], [0.1 - i * 0.02, 0], [0.1 - i * 0.02, 0.022], [0, -0.035], [-0.1 + i * 0.02, 0.022], [-0.1 + i * 0.02, 0]], 0.02, [0, 1.38 - i * 0.055, 0.162], [-0.08, 0, 0]);
  for (let i = 0; i < 3; i++) k.block('waist', i % 2 ? second : main, [0.23 + i * 0.02, 0.055, 0.17], [0, 0.995 + i * 0.05, 0.01], { top: [1.08, 1.05] });
  k.block('hips', second, [0.25, 0.1, 0.19], [0, 0.92, 0]);
  k.slab('hips', main, [[0, -0.2], [0.06, -0.12], [0.07, 0.04], [-0.07, 0.04], [-0.06, -0.12]], 0.03, [0, 0.92, 0.115], [-0.06, 0, 0]);
  k.slab('hips', trim, [[0, -0.14], [0.03, -0.09], [0.03, 0.01], [-0.03, 0.01], [-0.03, -0.09]], 0.04, [0, 0.915, 0.117], [-0.06, 0, 0]);
  works(k, { both: 'chest' }, c, 0.12, 0.17, [0.2, 1.31, -0.02], [0, flat, 0], 21);
  works(k, 'chest', c, 0.24, 0.18, [0, 1.33, -0.122], [0, Math.PI, 0], 22);
  k.block('chest', light, [0.05, 0.008, 0.01], [0, 1.245, 0.172], { turn: [-0.08, 0, 0] });
  // Head: a long armoured face, snorting, and a horn curled round each side, ribbed from root to point.
  const h = b.head;
  k.block('head', dark, [0.13, 0.14, 0.15], [0, h + 0.115, -0.01], { top: [0.8, 0.8] });
  k.slab('head', main, [[-0.03, -0.13], [0.03, -0.13], [0.045, -0.04], [0.07, 0.03], [0.05, 0.08], [-0.05, 0.08], [-0.07, 0.03], [-0.045, -0.04]], 0.05, [0, h + 0.125, 0.085], [-0.35, 0, 0]);
  k.slab('head', trim, [[-0.012, -0.12], [0.012, -0.12], [0.03, 0.05], [0, 0.085], [-0.03, 0.05]], 0.024, [0, h + 0.13, 0.112], [-0.35, 0, 0]);
  k.slab({ both: 'head' }, second, [[-0.06, 0.05], [-0.06, -0.04], [0.02, -0.09], [0.075, -0.1], [0.05, -0.03], [0.02, 0.04]], 0.022, [0.06, h + 0.1, 0.05], [0, -flat, -0.12]);
  k.block('head', metal, [0.066, 0.03, 0.06], [0, h - 0.012, 0.115], { top: [1.1, 1] });
  for (let i = 0; i < 4; i++) k.block('head', metal, [0.01, 0.018, 0.012], [(i - 1.5) * 0.015, h + 0.008, 0.147], { top: [0.4, 0.5], plain: true });
  k.rod({ both: 'head' }, dark, 0.007, 0.007, 0.02, [0.017, h + 0.03, 0.155], [flat, 0, 0], 8);
  k.slab({ both: 'head' }, light, [[-0.02, 0], [0.02, 0.012], [0.024, 0.026], [-0.012, 0.014]], 0.02, [0.045, h + 0.118, 0.088], [0, 0.4, 0]);
  k.slab({ both: 'head' }, main, [[-0.035, 0.005], [0.035, 0.03], [0.03, 0.055], [-0.03, 0.03]], 0.035, [0.042, h + 0.13, 0.092], [0, 0.35, 0]);
  const turns = 26;
  for (let i = 0; i < turns; i++) {
    const a = 2.3 - i * 0.205;
    const r = 0.094 - i * 0.0011;
    const size = 0.031 - i * 0.00102;
    k.rod({ both: 'head' }, i % 2 ? dark : i % 4 ? trim : metal, size * (i % 2 ? 0.86 : 1), size * (i % 2 ? 0.86 : 1), 0.0215, [0.085 + i * 0.0035, h + 0.115 + Math.sin(a) * r, -0.02 + Math.cos(a) * r], [-a, 0, 0], 12);
  }
  // Plates that overlap down the arms.
  for (let i = 0; i < 3; i++) k.block('shoulder', i % 2 ? trim : main, [0.17 - i * 0.02, 0.07, 0.21 - i * 0.022], [sx + 0.035 + i * 0.008, sy + 0.055 - i * 0.055, 0], { turn: [0, 0, -0.18], top: [0.78, 0.82] });
  k.block('shoulder', second, [0.056, 0.132, 0.062], [sx, 1.235, 0]);
  k.block('elbow', second, [0.065, 0.179, 0.077], [sx, 0.99, 0], { top: [0.82, 0.85] });
  // The shield, round and bossed.
  const shield = ['elbow', 1] as const;
  k.rod(shield, second, 0.165, 0.165, 0.025, [sx + 0.085, 1.0, 0], [0, 0, flat], 16);
  k.rod(shield, main, 0.1, 0.13, 0.03, [sx + 0.105, 1.0, 0], [0, 0, -flat], 16);
  k.hoop(shield, trim, 0.16, 0.014, [sx + 0.09, 1.0, 0], [0, flat, 0], 16);
  k.rod(shield, metal, 0.012, 0.045, 0.05, [sx + 0.14, 1.0, 0], [0, 0, -flat], 8);
  k.block(['elbow', -1], trim, [0.03, 0.15, 0.09], [sx + 0.065, 1.0, 0], { top: [1, 1.3] });
  for (const y of [0.96, 1.04]) k.rod(['elbow', -1], metal, 0.003, 0.02, 0.05, [sx + 0.1, y, 0], [0, 0, -flat], 6);
  for (let i = 0; i < 8; i++) {
    const a = i * 0.785;
    k.rod(shield, metal, 0.002, 0.015, 0.045, [sx + 0.1, 1 + Math.sin(a) * 0.145, Math.cos(a) * 0.145], [0, 0, -flat], 6);
    k.slab(shield, trim, [[-0.012, 0.045], [0, 0.03], [0.012, 0.045], [0.008, 0.125], [-0.008, 0.125]], 0.012, [sx + 0.112, 1, 0], [a, flat, 0]);
  }
  k.hoop(shield, light, 0.058, 0.004, [sx + 0.121, 1, 0], [0, flat, 0], 20);
  // The ram itself: a pile driver on the right arm, drawn back and ready.
  const drive = ['elbow', -1] as const;
  k.rod(drive, second, 0.05, 0.05, 0.17, [sx + 0.03, 1.02, -0.095], undefined, 16);
  for (const y of [0.95, 1.02, 1.09]) k.hoop(drive, trim, 0.05, 0.008, [sx + 0.03, y, -0.095], [flat, 0, 0], 16);
  k.rod(drive, metal, 0.03, 0.03, 0.12, [sx + 0.03, 0.88, -0.095], undefined, 14);
  k.rod(drive, metal, 0.036, 0.004, 0.11, [sx + 0.03, 0.78, -0.095], undefined, 12);
  hand(k, b, c, 1.25);
  // Thighs under hanging plates, hooves below.
  k.block('hip', second, [0.081, 0.254, 0.093], [hx, 0.735, 0], { top: [1.15, 1.1] });
  for (let i = 0; i < 3; i++) k.block('hip', i % 2 ? trim : main, [0.045, 0.095, 0.17 - i * 0.012], [hx + 0.088, 0.855 - i * 0.072, 0.005], { turn: [0, 0, 0.1], top: [0.8, 0.95] });
  k.block('knee', trim, [0.11, 0.13, 0.05], [hx, 0.52, 0.08], { top: [0.7, 0.8] });
  k.block('knee', second, [0.087, 0.254, 0.093], [hx, 0.315, 0.005], { top: [0.9, 0.95] });
  for (let i = 0; i < 3; i++) k.block('knee', second, [0.17 - i * 0.012, 0.05, 0.18 - i * 0.012], [hx, 0.155 + i * 0.045, 0.005], { top: [0.82, 0.82] });
  for (const x of [-0.042, 0.042]) k.block('foot', dark, [0.076, 0.09, 0.22], [hx + x, 0.045, 0.035], { top: [0.85, 0.62], lean: [0, -0.02] });
  k.block('foot', trim, [0.15, 0.03, 0.15], [hx, 0.1, 0]);
}

// ---- a phantom: a pointed hood, a coat of torn plates, folded rotor blades, a long gun on one arm

function shade(k: Plates, b: Build, c: Tin): void {
  const { main, second, trim, metal, dark, light } = c;
  const [sx, sy] = b.shoulder;
  const hx = b.hip[0];
  const flat = Math.PI / 2;
  frame(k, b, c, 0.95);
  armour(k, b, c, 'torn', 1.0, 1.4);
  k.block('chest', second, [0.3, 0.27, 0.18], [0, 1.32, 0], { top: [1.2, 0.95] });
  // Lapels cross over the chest.
  k.slab({ both: 'chest' }, main, [[-0.03, -0.17], [0.07, -0.13], [0.17, 0.1], [0.12, 0.15], [0.04, 0.13]], 0.045, [0, 1.34, 0.105], [-0.06, 0.18, 0]);
  k.slab({ both: 'chest' }, trim, [[-0.03, -0.17], [-0.012, -0.175], [0.058, 0.12], [0.04, 0.13]], 0.055, [0, 1.34, 0.108], [-0.06, 0.18, 0]);
  for (let i = 0; i < 3; i++) k.block('chest', light, [0.03 - i * 0.007, 0.008, 0.012], [0, 1.42 - i * 0.03, 0.098]);
  k.block('waist', main, [0.19, 0.1, 0.15], [0, 1.05, 0], { top: [1.2, 1.1] });
  k.block('hips', trim, [0.22, 0.035, 0.17], [0, 0.985, 0]);
  k.block('hips', second, [0.2, 0.09, 0.15], [0, 0.915, 0]);
  // The coat: its tails hang behind a chair, its front goes with the thighs.
  for (const [x, long, tilt] of [[0.05, 0.5, 0.03], [0.14, 0.42, 0.12]] as const) {
    k.slab({ both: 'hips' }, x > 0.1 ? second : main, [[-0.055, 0.03], [-0.05, -long * 0.8], [-0.015, -long * 0.7], [0.005, -long], [0.03, -long * 0.78], [0.06, -long * 0.86], [0.05, 0.03]], 0.014, [x, 0.97, -0.145 - (0.14 - x) * 0.4], [0.38, x > 0.1 ? -0.25 : 0, tilt]);
  }
  k.slab('hip', main, [[-0.05, 0.05], [-0.06, -0.22], [-0.01, -0.17], [0.02, -0.28], [0.06, -0.18], [0.05, 0.05]], 0.016, [hx + 0.085, 0.91, 0.01], [0, flat, 0]);
  works(k, 'chest', c, 0.2, 0.18, [0, 1.3, -0.092], [0, Math.PI, 0], 31);
  for (let i = 0; i < 2; i++) k.hose({ both: 'chest' }, i ? metal : dark, [[0.03, 1.19, 0.085], [0.11 + i * 0.02, 1.18, 0.09], [0.15, 1.26 + i * 0.03, 0.04]], 0.008);
  // Head: a mask like a skull deep in a hood of plates.
  const h = b.head;
  k.block('head', dark, [0.1, 0.16, 0.1], [0, h + 0.1, -0.01]);
  k.slab('head', metal, [[-0.018, -0.085], [0.018, -0.085], [0.03, -0.03], [0.045, 0.015], [0.04, 0.07], [-0.04, 0.07], [-0.045, 0.015], [-0.03, -0.03]], 0.03, [0, h + 0.1, 0.045], [0.08, 0, 0]);
  k.slab({ both: 'head' }, dark, [[-0.018, -0.014], [0.014, -0.006], [0.021, 0.02], [-0.016, 0.006]], 0.03, [0.021, h + 0.112, 0.052], [0.08, 0, 0]);
  k.slab({ both: 'head' }, light, [[-0.013, -0.007], [0.01, -0.001], [0.015, 0.012], [-0.011, 0.003]], 0.034, [0.021, h + 0.112, 0.053], [0.08, 0, 0]);
  for (let i = 0; i < 4; i++) k.block('head', dark, [0.005, 0.036, 0.01], [(i - 1.5) * 0.011, h + 0.04, 0.06], { plain: true });
  for (const [i, out] of [0, 1, 2].entries()) k.slab({ both: 'head' }, i % 2 ? second : main, [[0, 0.24 - out * 0.008], [0.035, 0.19], [0.088 + out * 0.005, 0.09], [0.085 + out * 0.008, -0.03 - out * 0.016], [0.062, -0.045], [0.058, 0.08], [0, 0.18]], 0.05, [0, h + 0.03, 0.075 - out * 0.052], [-0.06 * out, 0, 0]);
  k.slab({ both: 'head' }, trim, [[0, 0.222], [0.07, 0.09], [0.066, -0.04], [0.058, -0.045], [0.056, 0.08], [0, 0.186]], 0.014, [0, h + 0.03, 0.105]);
  k.block('head', main, [0.16, 0.255, 0.07], [0, h + 0.127, -0.09], { top: [0.12, 0.5], lean: [0, 0.03], edge: 0.008 });
  k.slab({ both: 'head' }, metal, [[0, 0], [0.012, 0], [0.05, 0.075], [0.03, 0.07]], 0.01, [0.07, h + 0.13, -0.03], [0, 0.5, 0]);
  // The rotor, its blades folded together and pointing down.
  k.rod('chest', metal, 0.05, 0.05, 0.08, [0, 1.42, -0.15], [flat, 0, 0], 10);
  k.rod('chest', trim, 0.025, 0.035, 0.05, [0, 1.42, -0.21], [-flat, 0, 0], 8);
  for (const a of [0.2, 0.46, 0.74]) k.slab({ both: 'chest' }, a === 0.46 ? metal : second, [[-0.014, 0], [-0.03, -0.12], [-0.03, -0.6], [0.01, -0.63], [0.022, -0.12], [0.014, 0]], 0.012, [0.01, 1.42, -0.175 + a * 0.01], [0.05, 0, a]);
  // Shoulders in torn layers.
  k.slab('shoulder', main, [[-0.08, 0.06], [-0.06, -0.04], [0.04, -0.13], [0.06, -0.06], [0.1, -0.08], [0.085, 0.03], [0.03, 0.085]], 0.17, [sx + 0.015, sy + 0.005, 0]);
  k.slab('shoulder', trim, [[-0.07, 0.07], [0.03, 0.09], [0.1, 0.02], [0.105, 0.035], [0.035, 0.108], [-0.07, 0.085]], 0.12, [sx + 0.015, sy + 0.005, 0]);
  k.block('shoulder', second, [0.046, 0.132, 0.053], [sx, 1.23, 0]);
  k.block('elbow', second, [0.053, 0.188, 0.062], [sx, 0.99, 0], { top: [0.85, 0.9] });
  k.slab(['elbow', 1], second, [[-0.05, 0.1], [-0.05, -0.08], [0, -0.13], [0.05, -0.08], [0.05, 0.1]], 0.02, [sx + 0.055, 1.0, 0], [0, flat, 0]);
  // The gun runs along the outside of the right forearm.
  const gun = ['elbow', -1] as const;
  k.block(gun, second, [0.06, 0.2, 0.085], [sx + 0.08, 1.01, 0]);
  barrel(k, gun, c, 0.024, 0.34, [sx + 0.085, 0.98, 0], [Math.PI, 0, 0], true);
  // Coils glow along it, between two rails, under a sight.
  for (let i = 0; i < 4; i++) k.hoop(gun, i % 2 ? metal : light, 0.033, 0.005, [sx + 0.085, 0.9 - i * 0.022, 0], [flat, 0, 0], 14);
  for (const z of [-0.036, 0.036]) k.block(gun, metal, [0.014, 0.2, 0.01], [sx + 0.085, 0.84, z]);
  k.rod(gun, dark, 0.014, 0.014, 0.1, [sx + 0.13, 1.0, 0], undefined, 12);
  k.rod(gun, light, 0.01, 0.01, 0.004, [sx + 0.13, 0.949, 0], undefined, 10);
  k.hose(gun, dark, [[sx + 0.1, 1.1, 0.03], [sx + 0.13, 1.15, 0.05], [sx + 0.03, 1.17, 0.05]], 0.01);
  // Three blades spread from the other wrist.
  for (const a of [-0.3, 0, 0.3]) k.slab(['elbow', 1], metal, [[-0.014, 0.08], [-0.012, -0.12], [0.006, -0.22], [0.016, -0.1], [0.014, 0.08]], 0.009, [sx + 0.072, 0.93, a * 0.07], [a, flat, 0]);
  hand(k, b, c, 1.08, 0.03);
  k.block('hip', second, [0.065, 0.263, 0.077], [hx, 0.745, 0], { top: [1.15, 1.15] });
  k.slab('knee', trim, [[0, -0.09], [0.045, 0.01], [0, 0.09], [-0.045, 0.01]], 0.035, [hx, 0.51, 0.07]);
  k.block('knee', second, [0.071, 0.291, 0.081], [hx, 0.31, 0.005], { top: [0.85, 0.9] });
  k.block('knee', second, [0.05, 0.24, 0.02], [hx, 0.3, 0.073], { turn: [-0.04, 0, 0] });
  k.slab('foot', main, [[-0.09, 0.0], [0.2, 0], [0.07, 0.085], [-0.06, 0.095]], 0.105, [hx, 0, 0], [0, -flat, 0]);
  k.block('foot', trim, [0.11, 0.018, 0.1], [hx, 0.03, 0.05]);
}

const DRESS: Record<Make, (k: Plates, b: Build, c: Tin) => void> = { dozer, harrier, reaper, boiler, ram, shade };

export function dress(k: Plates, make: Make, [main, second, trim, metal, eyes]: Colours): void {
  DRESS[make](k, BUILDS[make], {
    main: painting('plate', main), second: painting('plate', second), trim: painting('plate', trim),
    metal: painting('steel', metal), dark: painting('steel', '#2b2b30'), light: painting('glow', eyes),
  });
}

/** Where each joint stands, by its number. */
export function places(make: Make): [number, number, number][] {
  const b = BUILDS[make];
  const at: [number, number, number][] = [];
  at[JOINTS.hips] = [0, b.hip[1], 0];
  at[JOINTS.waist] = [0, b.waist, 0];
  at[JOINTS.chest] = [0, b.chest, 0];
  at[JOINTS.head] = [0, b.head, 0];
  for (const [i, s] of [-1, 1].entries()) {
    at[JOINTS.shoulder[i]!] = [s * b.shoulder[0], b.shoulder[1], 0];
    at[JOINTS.elbow[i]!] = [s * b.shoulder[0], b.elbow, 0];
    at[JOINTS.hand[i]!] = [s * b.shoulder[0], b.hand, 0];
    at[JOINTS.hip[i]!] = [s * b.hip[0], b.hip[1], 0];
    at[JOINTS.knee[i]!] = [s * b.hip[0], b.knee, 0];
    at[JOINTS.foot[i]!] = [s * b.hip[0], b.foot, 0];
  }
  return at;
}
