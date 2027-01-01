// The middle of the hall: a marble fountain in three tiers with moving water, and a cut diamond over it.
import * as THREE from 'three';
import { CHASE, GOLD, glow, make3d } from './kit.js';
import { painted } from './paint.js';
import { live } from './play.js';

const TAU = Math.PI * 2;
const DROPS = 420;
const JETS = 14;

/** A brilliant: the flat table on top, the crown's facets, the girdle, and the long point below. */
function brilliant(): THREE.BufferGeometry {
  const ring = (n: number, r: number, y: number, turn = 0): THREE.Vector3[] => Array.from({ length: n }, (_, i) => new THREE.Vector3(Math.cos(((i + turn) / n) * TAU) * r, y, Math.sin(((i + turn) / n) * TAU) * r));
  const table = ring(8, 0.56, 0.34);
  const star = ring(8, 0.8, 0.2, 0.5);
  const girdle = ring(16, 1, 0.03);
  const under = ring(16, 1, -0.03);
  const keel = ring(8, 0.42, -0.62, 0.5);
  const at: number[] = [];
  const face = (...p: THREE.Vector3[]): void => {
    for (let i = 2; i < p.length; i++) {
      const [a, b, c] = [p[0]!, p[i - 1]!, p[i]!];
      const out = b.clone().sub(a).cross(c.clone().sub(a)).dot(a.clone().add(b).add(c));
      for (const v of out > 0 ? [a, b, c] : [a, c, b]) at.push(v.x, v.y, v.z);
    }
  };
  const point = new THREE.Vector3(0, -0.98, 0);
  face(...table);
  for (let i = 0; i < 8; i++) {
    const n = (i + 1) % 8;
    face(table[i]!, table[n]!, star[i]!);
    face(table[n]!, star[i]!, girdle[(i * 2 + 2) % 16]!);
    face(table[n]!, star[n]!, girdle[(i * 2 + 2) % 16]!);
    face(star[i]!, girdle[i * 2]!, girdle[i * 2 + 1]!);
    face(star[i]!, girdle[i * 2 + 1]!, girdle[(i * 2 + 2) % 16]!);
    face(keel[i]!, under[i * 2]!, under[i * 2 + 1]!);
    face(keel[i]!, under[i * 2 + 1]!, under[(i * 2 + 2) % 16]!);
    face(keel[i]!, keel[n]!, under[(i * 2 + 2) % 16]!);
    face(keel[i]!, keel[n]!, point);
  }
  for (let i = 0; i < 16; i++) face(girdle[i]!, girdle[(i + 1) % 16]!, under[(i + 1) % 16]!, under[i]!);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Array((at.length / 3) * 2).fill(0), 2));
  g.computeVertexNormals();
  return g;
}

export function fountain(scene: THREE.Scene, moving: ((t: number) => void)[], stone: THREE.Material, x: number, z: number): void {
  const group = new THREE.Group();
  group.position.set(x, 0, z);
  scene.add(group);
  const { mesh, cylinder } = make3d(group);
  const marble = new THREE.MeshStandardMaterial({ color: '#f1e9dd', roughness: 0.2, metalness: 0.05 });
  const turned = (points: readonly (readonly [number, number])[], material: THREE.Material): void => void mesh(new THREE.LatheGeometry(points.map(([r, y]) => new THREE.Vector2(r, y)), 72), material, 0, 0, 0);

  // The pool, the stem and two bowls.
  turned([[0, 0.02], [2.2, 0.02], [2.2, 0.14], [2.06, 0.2], [2.02, 0.5], [2.16, 0.6], [2.16, 0.7], [1.92, 0.7], [1.88, 0.24], [0, 0.24]], stone);
  turned([[0.72, 0.24], [0.62, 0.42], [0.34, 0.62], [0.26, 0.98], [0.4, 1.12], [0.3, 1.3], [1.24, 1.56], [1.34, 1.68], [1.28, 1.72], [1.16, 1.62], [0.3, 1.46]], marble);
  turned([[0.36, 1.46], [0.2, 1.62], [0.16, 2.02], [0.26, 2.12], [0.18, 2.22], [0.68, 2.4], [0.75, 2.49], [0.7, 2.52], [0.6, 2.45], [0.12, 2.36]], marble);
  for (const [r, y, thick] of [[2.17, 0.65, 0.045], [2.2, 0.08, 0.05], [1.33, 1.69, 0.03], [0.74, 2.5, 0.022], [0.38, 1.12, 0.03], [0.26, 2.12, 0.022]] as const) mesh(new THREE.TorusGeometry(r, thick, 10, 80), GOLD, 0, y, 0).rotation.x = Math.PI / 2;
  // Gold pilasters and bulbs about the pool.
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * TAU;
    if (i % 2) mesh(new THREE.SphereGeometry(0.05, 10, 8), CHASE[((i - 1) / 2) % 3]!, Math.cos(a) * 2.07, 0.36, Math.sin(a) * 2.07);
    else {
      const post = mesh(new THREE.BoxGeometry(0.12, 0.34, 0.07), GOLD, Math.cos(a) * 2.05, 0.35, Math.sin(a) * 2.05);
      post.rotation.y = Math.PI / 2 - a;
    }
  }

  // The water: rings that wander over it, lit from below.
  const ripples = painted(512, 512, (g) => {
    g.fillStyle = '#1b86a8';
    g.fillRect(0, 0, 512, 512);
    g.lineCap = 'round';
    for (let i = 0; i < 260; i++) {
      const px = (i * 197.3) % 512;
      const py = (i * 331.7) % 512;
      g.strokeStyle = `rgba(${i % 3 ? '190, 250, 255' : '20, 90, 130'}, ${0.12 + (i % 5) * 0.05})`;
      g.lineWidth = 2 + (i % 4);
      for (const ox of [-512, 0, 512]) for (const oy of [-512, 0, 512]) {
        g.beginPath();
        g.ellipse(px + ox, py + oy, 16 + (i % 7) * 5, 7 + (i % 5) * 3, i, 0.2, 2.6);
        g.stroke();
      }
    }
  });
  ripples.wrapS = ripples.wrapT = THREE.RepeatWrapping;
  ripples.repeat.set(1.6, 1.6);
  const water = new THREE.MeshStandardMaterial({ map: ripples, emissive: '#7fe8ff', emissiveMap: ripples, emissiveIntensity: 0.55, roughness: 0.06, metalness: 0.15 });
  for (const [r, y] of [[1.9, 0.56], [1.2, 1.655], [0.63, 2.475]] as const) mesh(new THREE.CircleGeometry(r, 56), water, 0, y, 0).rotation.x = -Math.PI / 2;
  // Thin curtains falling from bowl to bowl.
  const falling = painted(512, 128, (g) => {
    for (let i = 0; i < 230; i++) {
      g.fillStyle = `rgba(215, 248, 255, ${0.1 + (i % 6) * 0.08})`;
      g.fillRect((i * 83.7) % 512, (i * 29) % 128, 1 + (i % 3), 26 + (i % 5) * 14);
    }
  });
  falling.wrapS = falling.wrapT = THREE.RepeatWrapping;
  const veil = new THREE.MeshStandardMaterial({ map: falling, transparent: true, depthWrite: false, side: THREE.DoubleSide, emissive: '#bff4ff', emissiveMap: falling, emissiveIntensity: 0.35, roughness: 0.1 });
  for (const [top, low, y1, y2] of [[0.76, 0.98, 2.49, 1.66], [1.35, 1.66, 1.69, 0.56]] as const) {
    const curtain = live(mesh(new THREE.CylinderGeometry(top, low, y1 - y2, 64, 1, true), veil, 0, (y1 + y2) / 2, 0));
    curtain.castShadow = false;
  }
  // Jets from the pool's rim, in high arcs towards the middle.
  const drops = live(new THREE.InstancedMesh(new THREE.SphereGeometry(0.022, 6, 5), glow('#c8f6ff', 0.9), DROPS));
  drops.castShadow = false;
  drops.frustumCulled = false;
  group.add(drops);

  // The diamond, held in gold, with light going round in it.
  const mount = live(new THREE.Group());
  mount.position.y = 3.55;
  group.add(mount);
  const on = make3d(mount);
  const ice = new THREE.MeshStandardMaterial({ color: '#d5f3ff', emissive: '#3f9fd8', emissiveIntensity: 0.3, roughness: 0.02, metalness: 0.55, envMapIntensity: 5, flatShading: true });
  const gem = on.mesh(brilliant(), ice, 0, 0, 0);
  gem.scale.setScalar(0.78);
  // Fine light along the crown's edges.
  const lines = new THREE.LineSegments(new THREE.EdgesGeometry(gem.geometry, 8), new THREE.LineBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.4 }));
  gem.add(lines);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU;
    const claw = new THREE.CatmullRomCurve3([new THREE.Vector3(0.05, -1.02, 0), new THREE.Vector3(0.36, -0.7, 0), new THREE.Vector3(0.74, -0.16, 0), new THREE.Vector3(0.83, 0.04, 0), new THREE.Vector3(0.74, 0.12, 0)]);
    on.mesh(new THREE.TubeGeometry(claw, 20, 0.028, 8), GOLD, 0, 0, 0).rotation.y = a;
  }
  live(mount);
  cylinder(0.05, 0.09, 0.2, GOLD, 0, 2.46, 0, 16);
  const glints = [0, 1, 2, 3].map((i) => {
    const map = painted(64, 64, (g) => {
      const soft = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      soft.addColorStop(0, 'rgba(255, 255, 255, 1)');
      soft.addColorStop(0.2, 'rgba(255, 255, 255, 0.4)');
      soft.addColorStop(1, 'rgba(255, 255, 255, 0)');
      g.fillStyle = soft;
      g.fillRect(24, 0, 16, 64);
      g.fillRect(0, 24, 64, 16);
    });
    const s = live(new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })));
    s.position.set(Math.cos(i * 1.9) * 0.62, 0.12 + (i % 2) * 0.18, Math.sin(i * 1.9) * 0.62);
    mount.add(s);
    return s;
  });

  const matrix = new THREE.Matrix4();
  moving.push((t) => {
    ripples.offset.set(t * 0.03, Math.sin(t * 0.4) * 0.05);
    falling.offset.y = t * 1.3;
    mount.rotation.y = t * 0.35;
    glints.forEach((s, i) => s.scale.setScalar(0.05 + 0.4 * Math.max(0, Math.sin(t * 1.7 + i * 1.9)) ** 8));
    for (let i = 0; i < DROPS; i++) {
      const jet = i % JETS;
      const part = (t * 0.85 + (i / DROPS) * 7.3) % 1;
      const a = (jet / JETS) * TAU;
      const r = 1.86 - part * 0.44 + Math.sin(i * 7.7) * 0.02;
      matrix.makeTranslation(Math.cos(a) * r + Math.sin(i * 3.1) * 0.02, 0.6 + 4 * part * (1 - part) * 1.15, Math.sin(a) * r + Math.cos(i * 5.3) * 0.02);
      drops.setMatrixAt(i, matrix);
    }
    drops.instanceMatrix.needsUpdate = true;
  });
}
