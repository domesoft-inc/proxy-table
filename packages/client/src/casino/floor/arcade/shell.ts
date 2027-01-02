// The arcade's cabinets, and their screens: a canvas a game paints on.
import * as THREE from 'three';
import { CHASE, CHROME, DARK, GOLD, glow, lit, paint, type Kit } from '../kit.js';
import { neon, painted } from '../paint.js';
import { live, straightOn, type Host, type View } from '../play.js';
import { ownColours, quick } from '../screen.js';

export const flatten = (kit: Kit, outline: readonly (readonly [number, number])[], w: number, material: THREE.Material, x = 0): void => {
  const shape = new THREE.Shape(outline.map(([z, y]) => new THREE.Vector2(z, y)));
  const geometry = new THREE.ExtrudeGeometry(shape, { depth: w, bevelEnabled: true, bevelThickness: 0.015, bevelSize: 0.02, bevelSegments: 2 });
  geometry.rotateY(-Math.PI / 2);
  kit.mesh(geometry, material, x + w / 2, 0, 0);
};

/** Lit letters over a machine. */
export function marquee(kit: Kit, title: string, colour: string, w: number, h: number, x: number, y: number, z: number, tilt = 0): void {
  const back = kit.box(w + 0.08, h + 0.08, 0.1, GOLD, x, y, z - 0.055);
  const face = kit.plane(w, h, lit(neon(title, colour, w / h, '#0c0818'), 1), x, y, z);
  back.rotation.x = face.rotation.x = tilt;
}

/** A row of bulbs that the light runs along. */
export function bulbs(kit: Kit, from: readonly [number, number, number], to: readonly [number, number, number], count: number, r = 0.022): void {
  const a = new THREE.Vector3(...from);
  const b = new THREE.Vector3(...to);
  for (let i = 0; i < count; i++) {
    const p = a.clone().lerp(b, i / Math.max(1, count - 1));
    kit.mesh(new THREE.SphereGeometry(r, 8, 6), CHASE[i % 3]!, p.x, p.y, p.z);
  }
}

export interface Glass {
  mesh: THREE.Mesh;
  w: number;
  h: number;
  /** The whole of it, for the eyes. */
  view(host: Host): View;
  /** Paints it, less often the farther off you are; `away` is 0 for whoever plays at it. */
  paint(dt: number, away: number, draw: (g: CanvasRenderingContext2D) => void): void;
  /** Where the player points, in dots. */
  under(at: (mesh: THREE.Mesh) => THREE.Intersection | null): { x: number; y: number } | null;
}

/** A screen of W by H dots, `w` metres wide. Dim enough that its white words do not flare. */
export function glassOn(group: THREE.Object3D, W: number, H: number, w: number, x: number, y: number, z: number, tilt = 0): Glass {
  const h = (w * H) / W;
  const texture = quick(painted(W, H, () => {})) as THREE.CanvasTexture;
  texture.generateMipmaps = false;
  texture.minFilter = THREE.LinearFilter;
  const mesh = live(new THREE.Mesh(new THREE.PlaneGeometry(w, h), ownColours(new THREE.MeshBasicMaterial({ map: texture }), 0.74)));
  mesh.position.set(x, y, z);
  mesh.rotation.x = tilt;
  group.add(mesh);
  const g = (texture.image as HTMLCanvasElement).getContext('2d')!;
  let since = 9;
  let blank = true;
  // Painted only while somebody can see it.
  let seen = true;
  mesh.onBeforeRender = () => void (seen = true);
  return {
    mesh, w, h,
    view: (host) => straightOn(mesh, w, h, host.aspect(), host.below(), 1.06),
    paint(dt, away, draw) {
      since += dt;
      // From the other room there is nothing to see.
      if (!blank && (away > 34 || (away > 0 && !seen))) return;
      if (since < (away > 22 ? 1 : away > 14 ? 0.3 : away > 9 ? 0.12 : away > 0 ? 1 / 24 : 1 / 70)) return;
      since = 0;
      seen = false;
      blank = false;
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.globalAlpha = 1;
      g.shadowBlur = 0;
      draw(g);
      texture.needsUpdate = true;
    },
    under(at) {
      const uv = at(mesh)?.uv;
      return uv ? { x: uv.x * W, y: (1 - uv.y) * H } : null;
    },
  };
}

/** A tall cabinet with a great screen: what the video games stand in. */
export function upright(kit: Kit, group: THREE.Group, title: string, colour: string, body: string, W = 1280, H = 800): Glass {
  const w = 1.5;
  flatten(kit, [[-0.55, 0], [0.38, 0], [0.38, 0.86], [0.56, 0.95], [0.56, 1.02], [0.2, 1.1], [0.02, 2.14], [0.3, 2.24], [0.3, 2.62], [-0.55, 2.62]], w - 0.1, paint(body, 0.3, 0.25));
  // The side panels, a little larger, edged with light.
  for (const s of [-1, 1]) {
    flatten(kit, [[-0.6, 0], [0.44, 0], [0.44, 0.88], [0.66, 0.98], [0.66, 1.08], [0.34, 1.2], [0.2, 2.1], [0.42, 2.24], [0.42, 2.7], [-0.6, 2.7]], 0.05, DARK, s * (w / 2 - 0.01));
    const edge = glow(colour, 1.7);
    const path = [[0.45, 0.02], [0.45, 0.88], [0.67, 0.98], [0.67, 1.08], [0.35, 1.2], [0.21, 2.1], [0.43, 2.24], [0.43, 2.7]] as const;
    for (let i = 1; i < path.length; i++) {
      const [z1, y1] = path[i - 1]!;
      const [z2, y2] = path[i]!;
      const bar = kit.box(0.02, Math.hypot(z2 - z1, y2 - y1), 0.02, edge, s * (w / 2 + 0.015), (y1 + y2) / 2, (z1 + z2) / 2);
      bar.rotation.x = Math.atan2(z2 - z1, y2 - y1);
    }
  }
  marquee(kit, title, colour, w - 0.12, 0.34, 0, 2.43, 0.335);
  kit.box(w - 0.1, 0.96, 0.02, DARK, 0, 1.63, 0.105).rotation.x = -0.171;
  const glass = glassOn(group, W, H, 1.34, 0, 1.625, 0.13, -0.171);
  // The deck: a stick and buttons.
  kit.cylinder(0.055, 0.065, 0.02, CHROME, -0.36, 1.045, 0.42, 20);
  kit.cylinder(0.012, 0.012, 0.14, CHROME, -0.36, 1.11, 0.42, 10);
  kit.ball(0.042, glow(colour, 0.7), -0.36, 1.19, 0.42);
  ['#ff4a5e', '#ffd23f', '#5cf08a', '#39d5ff'].forEach((c, i) => void (kit.cylinder(0.036, 0.04, 0.035, glow(c, 1.1), 0.1 + i * 0.12, 1.045 - (i % 2) * 0.004, 0.42 + (i % 2) * 0.05).rotation.x = 0.2));
  // The front: a coin door in a painted panel.
  kit.box(0.44, 0.42, 0.02, paint('#22222c', 0.4, 0.7), 0, 0.4, 0.405);
  for (const s of [-1, 1]) {
    kit.box(0.08, 0.1, 0.02, glow('#ff8a1e', 1), s * 0.1, 0.48, 0.417);
    kit.box(0.012, 0.05, 0.022, DARK, s * 0.1, 0.48, 0.42);
  }
  bulbs(kit, [-w / 2 + 0.12, 0.8, 0.405], [w / 2 - 0.12, 0.8, 0.405], 15);
  return glass;
}

/** A soft light round a point, `hex` in the middle. */
export function halo(g: CanvasRenderingContext2D, x: number, y: number, r: number, hex: string): void {
  const light = g.createRadialGradient(x, y, 0, x, y, r);
  light.addColorStop(0, `${hex}99`);
  light.addColorStop(1, `${hex}00`);
  g.fillStyle = light;
  g.fillRect(x - r, y - r, r * 2, r * 2);
}

/** The words over a picture, for the screens. */
export function caption(g: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, colour: string, align: CanvasTextAlign = 'center'): void {
  g.font = `900 ${size}px system-ui, sans-serif`;
  g.textAlign = align;
  g.textBaseline = 'middle';
  g.lineJoin = 'round';
  g.lineWidth = size * 0.2;
  g.strokeStyle = 'rgba(8, 4, 20, 0.85)';
  g.strokeText(text, x, y);
  g.fillStyle = colour;
  g.fillText(text, x, y);
}

/** The bar along the top of a screen: score, time, and a word. */
export function topBar(g: CanvasRenderingContext2D, W: number, left: string, middle: string, right: string): void {
  const shade = g.createLinearGradient(0, 0, 0, 90);
  shade.addColorStop(0, 'rgba(6, 3, 16, 0.8)');
  shade.addColorStop(1, 'rgba(6, 3, 16, 0)');
  g.fillStyle = shade;
  g.fillRect(0, 0, W, 90);
  caption(g, left, 28, 38, 40, '#ffe58a', 'left');
  caption(g, middle, W / 2, 38, 40, '#ffffff');
  caption(g, right, W - 28, 38, 40, '#7ff3ff', 'right');
}

/** The picture of a machine nobody plays at: its name, and how to begin. */
export function attract(g: CanvasRenderingContext2D, W: number, H: number, title: string, colour: string, t: number): void {
  g.fillStyle = 'rgba(6, 3, 16, 0.35)';
  g.fillRect(0, 0, W, H);
  caption(g, title, W / 2, H * 0.42 + Math.sin(t * 2) * 8, Math.min(130, (W * 1.5) / title.length), colour);
  if (t % 1.2 < 0.8) caption(g, 'WALK UP AND PRESS E', W / 2, H * 0.62, 48, '#ffffff');
}
export { TAU, clamp } from './shapes.js';
