// The arcade games you throw at: Buzzer Beater (hoops, on NBA night), Hail Mary Heat (footballs through rings) and
// Lucky Lane (balls rolled up a ramp). Aim with the mouse; how long you hold is how hard you throw.
import * as THREE from 'three';
import { blip, clack, jingle, plop, rise, strike } from '../../sound.js';
import { CHROME, DARK, GOLD, WOOD, glow, paint, type Kit } from '../kit.js';
import { spray } from '../motion.js';
import { fitText, painted } from '../paint.js';
import { corners, frame, live, type Host, type Offer } from '../play.js';
import { arcadeStand, type Hand, type Round } from './cabin.js';
import { BALLS, LINE, PLANE, RINGS, TOUCHDOWN, defenders, kickoff, pass, play, quarter, ringAt, type Passing } from './passing.js';
import { TAU, bulbs, clamp, flatten, marquee } from './shell.js';

const G = 9.8;
/** How long the button is held for the hardest throw. */
const FULL_S = 0.9;

/** The scoreboard over a machine: big lit figures. */
function board(kit: Kit, w: number, h: number, x: number, y: number, z: number, colour: string): (a: string, b: string) => void {
  const texture = painted(512, Math.round((512 * h) / w), () => {});
  const material = new THREE.MeshBasicMaterial({ map: texture, color: '#dddddd' });
  live(kit.plane(w, h, material, x, y, z));
  const g = (texture.image as HTMLCanvasElement).getContext('2d')!;
  const H = (texture.image as HTMLCanvasElement).height;
  let was = '-';
  return (a, b) => {
    if (was === a + b) return;
    was = a + b;
    g.fillStyle = '#0a0512';
    g.fillRect(0, 0, 512, H);
    g.fillStyle = colour;
    fitText(g, a, b ? 160 : 256, H / 2 + 4, b ? 270 : 470, H * 0.74);
    g.fillStyle = '#ff5f5f';
    if (b) fitText(g, b, 400, H / 2 + 4, 180, H * 0.62);
    texture.needsUpdate = true;
  };
}

interface Throwing extends Round {
  /** x, y, z, dx, dy, dz, age, scored */
  balls: number[][];
  /** How far the throw is drawn, 0 to 1, or -1. */
  pull: number;
  aim: number[];
  time: number;
  streak: number;
}

/** Draws the throw while the button is down, and says with what force it is let go. */
function pulled(s: Throwing, dt: number, hand: Hand): number | null {
  if (hand.press) s.pull = 0;
  if (s.pull >= 0 && hand.down) {
    // Held too long, the arm tires and it swings back down.
    s.pull += dt / FULL_S;
    if (s.pull > 2) s.pull = 0;
  }
  if (!hand.lift || s.pull < 0) return null;
  const force = s.pull > 1 ? 2 - s.pull : s.pull;
  s.pull = -1;
  return force;
}

/** The meter beside the hand: fills as you hold. How much is right, you find out by throwing. */
function meter(kit: Kit, x: number, y: number, z: number): (pull: number) => void {
  kit.box(0.09, 0.66, 0.03, DARK, x, y, z);
  const bar = live(kit.box(0.045, 0.6, 0.04, glow('#ffd23f', 1.6), x, y, z + 0.004));
  return (pull) => {
    const f = pull < 0 ? 0.001 : clamp(pull > 1 ? 2 - pull : pull, 0.001);
    bar.scale.y = f;
    bar.position.y = y - 0.3 + f * 0.3;
  };
}

// ---- Buzzer Beater -------------------------------------------------------------------------------

const RIM = { y: 2.35, z: -1.05, r: 0.215 };
export function hoops(kit: Kit, group: THREE.Group, offer: Offer): void {
  const w = 1.6;
  const iron = paint('#3a3346', 0.5, 0.6);
  kit.box(w, 0.75, 3, paint('#17408b', 0.35, 0.2), 0, 0.375, -0.1);
  for (const s of [-1, 1]) {
    kit.box(0.02, 0.16, 3, paint('#c9082a', 0.35), s * (w / 2 + 0.005), 0.5, -0.1);
    kit.box(0.02, 0.05, 3, paint('#ffffff', 0.35), s * (w / 2 + 0.006), 0.64, -0.1);
  }
  for (const s of [-1, 1]) {
    kit.box(0.08, 3.2, 0.08, iron, s * (w / 2 - 0.02), 1.6, 1.3);
    kit.box(0.08, 3.2, 0.08, iron, s * (w / 2 - 0.02), 1.6, -1.55);
    kit.box(0.08, 0.08, 2.9, iron, s * (w / 2 - 0.02), 3.2, -0.12);
    // Netting at the sides.
    for (let i = 0; i < 9; i++) kit.box(0.008, 2.3, 0.008, CHROME, s * (w / 2 - 0.02), 2, -1.3 + i * 0.3);
    for (let i = 0; i < 6; i++) kit.box(0.008, 0.008, 2.8, CHROME, s * (w / 2 - 0.02), 1 + i * 0.4, -0.12);
  }
  // Hardwood, with the key and the arc painted on it.
  const court = new THREE.MeshStandardMaterial({ roughness: 0.3, map: painted(512, 1024, (g) => {
    for (let i = 0; i < 16; i++) {
      g.fillStyle = `hsl(31 ${52 + (i % 3) * 5}% ${54 + ((i * 7) % 5) * 2}%)`;
      g.fillRect(i * 32, 0, 31, 1024);
    }
    g.fillStyle = '#c9082a';
    g.fillRect(156, 0, 200, 400);
    g.strokeStyle = '#ffffff';
    g.lineWidth = 8;
    g.strokeRect(156, 0, 200, 400);
    g.beginPath();
    g.arc(256, 400, 100, 0, TAU);
    g.stroke();
    g.beginPath();
    g.arc(256, 60, 240, 0, Math.PI);
    g.stroke();
  }) });
  const chute = kit.box(w - 0.1, 0.03, 2.7, court, 0, 0.86, -0.15);
  chute.rotation.x = 0.08;
  kit.box(w, 0.2, 0.06, GOLD, 0, 0.82, 1.38);
  kit.box(w, 2.4, 0.08, paint('#0d1a3a', 0.7), 0, 2, -1.6);
  // Champions' banners in the rafters of the back wall.
  ['#c9082a', '#17408b', '#fdb927', '#0b7a3b'].forEach((colour, i) => {
    const map = painted(128, 200, (g) => {
      g.fillStyle = colour;
      g.beginPath();
      for (const [x, y] of [[0, 0], [128, 0], [128, 170], [64, 200], [0, 170]] as const) g.lineTo(x, y);
      g.fill();
      g.fillStyle = '#ffffff';
      fitText(g, 'CHAMPS', 64, 44, 112, 30);
      fitText(g, String([23, 8, 33, 30][i]), 64, 112, 100, 82);
    });
    kit.plane(0.27, 0.42, new THREE.MeshStandardMaterial({ map, transparent: true, roughness: 0.9 }), (i - 1.5) * 0.38, 1.5, -1.555);
  });
  marquee(kit, 'BUZZER BEATER', '#ff8a1e', w - 0.1, 0.36, 0, 3.4, 1.3);
  bulbs(kit, [-w / 2, 3.17, 1.36], [w / 2, 3.17, 1.36], 15);
  const show = board(kit, 0.9, 0.24, 0, 3.02, -1.54, '#ffd23f');
  // The hoop, which slides from side to side late on.
  const goal = live(new THREE.Group());
  group.add(goal);
  const on = { mesh: (geometry: THREE.BufferGeometry, material: THREE.Material, x: number, y: number, z: number) => { const m = live(new THREE.Mesh(geometry, material)); m.position.set(x, y, z); goal.add(m); return m; } };
  on.mesh(new THREE.BoxGeometry(0.86, 0.6, 0.03), paint('#f4efe6', 0.3), 0, RIM.y + 0.22, RIM.z - 0.27);
  for (const [bw, bh, x, y] of [[0.86, 0.03, 0, 0.51], [0.86, 0.03, 0, -0.07], [0.03, 0.6, -0.42, 0.22], [0.03, 0.6, 0.42, 0.22], [0.34, 0.025, 0, 0.3], [0.34, 0.025, 0, 0.06], [0.025, 0.24, -0.16, 0.18], [0.025, 0.24, 0.16, 0.18]] as const) on.mesh(new THREE.BoxGeometry(bw, bh, 0.012), glow('#e8364f', 0.9), x, RIM.y + y, RIM.z - 0.25);
  on.mesh(new THREE.TorusGeometry(RIM.r, 0.014, 10, 36).rotateX(Math.PI / 2), glow('#ff5a1e', 0.9), 0, RIM.y, RIM.z);
  const net = on.mesh(new THREE.CylinderGeometry(RIM.r, 0.12, 0.3, 14, 4, true), new THREE.MeshStandardMaterial({ color: '#ffffff', wireframe: true }), 0, RIM.y - 0.15, RIM.z);
  const ballMap = painted(256, 128, (g) => {
    g.fillStyle = '#d9641e';
    g.fillRect(0, 0, 256, 128);
    g.strokeStyle = '#2a1208';
    g.lineWidth = 4;
    for (const x of [0, 64, 128, 192, 256]) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, 128); g.stroke(); }
    g.beginPath(); g.moveTo(0, 64); g.lineTo(256, 64); g.stroke();
  });
  const leather = new THREE.MeshStandardMaterial({ map: ballMap, roughness: 0.7 });
  const R = 0.115;
  const balls = Array.from({ length: 7 }, () => { const m = live(new THREE.Mesh(new THREE.SphereGeometry(R, 24, 16), leather)); group.add(m); return m; });
  const ready = live(new THREE.Mesh(new THREE.SphereGeometry(R, 24, 16), leather));
  group.add(ready);
  const force = meter(kit, 0.62, 1.45, 1.28);
  const slide = (s: Throwing | null): number => (s && s.time > 25 ? Math.sin((s.time - 25) * 1.3) * 0.36 : 0);
  let swish = 0;
  let scored = 0;
  offer(arcadeStand<Throwing>('hoops', 'Buzzer Beater', {
    how: 'NBA night: 45 seconds on the shot clock. Point where to throw, hold the mouse button to wind up and let go to shoot: the longer you hold, the harder you throw. Baskets are 2 points, 3 in the last 15 seconds, and more for a streak.',
    fresh: () => ({ score: 0, left: 45, over: false, say: 'Tip-off!', balls: [], pull: -1, aim: [0, 0], time: 0, streak: 0 }),
    place: { x: 0, z: 2.05, yaw: 0 },
    view: (host: Host) => frame(corners(-0.72, 0.72, 0.95, 3.05, -1.5, 0.9), new THREE.Vector3(0, 0.02, 1), host.aspect(), host.below()),
    tick(s, dt, hand) {
      s.time += dt;
      const quarter = Math.min(3, Math.floor(s.time / 11.25));
      if (s.left > 0 && Math.min(3, Math.floor((s.time - dt) / 11.25)) !== quarter) s.say = ['', '2nd quarter', '3rd quarter', '4th quarter: threes!'][quarter]!;
      const ray = hand.ray();
      const k = (RIM.z - ray.origin.z) / (ray.direction.z || -1);
      s.aim[0] = clamp(ray.origin.x + ray.direction.x * k, -0.7, 0.7);
      const go = pulled(s, dt, hand);
      if (go !== null && s.balls.length < 7) {
        // At 0.62 it drops into the middle of the ring.
        const far = 2.05 * (0.74 + go * 0.42);
        const up = 6.1;
        const rise0 = RIM.y - 1.15;
        const air = (up + Math.sqrt(Math.max(0.1, up * up - 2 * G * rise0))) / G;
        s.balls.push([0, 1.15, 1, s.aim[0]! / air, up, -far / air, 0, 0]);
        plop();
      }
      const gx = slide(s);
      for (const b of s.balls) {
        for (let i = 0; i < 3; i++) {
          const h = dt / 3;
          const was = b[1]!;
          b[4]! -= G * h;
          b[0]! += b[3]! * h;
          b[1]! += b[4]! * h;
          b[2]! += b[5]! * h;
          // The board.
          if (b[2]! < RIM.z - 0.25 + R && b[5]! < 0 && Math.abs(b[0]! - gx) < 0.5 && b[1]! > RIM.y - 0.12 && b[1]! < RIM.y + 0.6) {
            b[5]! *= -0.5;
            b[2] = RIM.z - 0.25 + R;
            clack();
          }
          if (b[2]! < -1.5 + R) { b[2] = -1.5 + R; b[5]! *= -0.4; }
          if (Math.abs(b[0]!) > w / 2 - R - 0.06) { b[0] = Math.sign(b[0]!) * (w / 2 - R - 0.06); b[3]! *= -0.5; }
          // The ring: a hoop of iron the ball can sit on, or fall through.
          const dx = b[0]! - gx;
          const dz = b[2]! - RIM.z;
          const flat = Math.hypot(dx, dz) || 0.001;
          const off = Math.hypot(flat - RIM.r, b[1]! - RIM.y);
          if (off < R && off > 0) {
            const nx = ((dx / flat) * (flat - RIM.r)) / off;
            const nz = ((dz / flat) * (flat - RIM.r)) / off;
            const ny = (b[1]! - RIM.y) / off;
            const v = b[3]! * nx + b[4]! * ny + b[5]! * nz;
            b[0]! += nx * (R - off);
            b[1]! += ny * (R - off);
            b[2]! += nz * (R - off);
            if (v < 0) {
              b[3]! -= 1.45 * v * nx;
              b[4]! -= 1.45 * v * ny;
              b[5]! -= 1.45 * v * nz;
              if (v < -0.7) clack();
            }
          }
          if (!b[7] && was >= RIM.y && b[1]! < RIM.y && flat < RIM.r) {
            b[7] = 1;
            s.streak += 1;
            const worth = (s.left < 15 ? 3 : 2) + Math.min(3, Math.floor(s.streak / 3));
            s.score += worth;
            s.say = s.left <= 0 ? `At the buzzer! +${worth}` : s.streak > 4 ? `On fire! +${worth}` : s.streak > 2 ? `${s.streak} in a row! +${worth}` : `+${worth}`;
            b[3]! *= 0.3;
            b[5]! *= 0.3;
            if (s.streak > 2) rise(s.streak);
            else blip();
          }
          if (b[1]! < 0.95 + R && b[4]! < 0) {
            if (!b[7]) { s.streak = 0; b[7] = 2; }
            b[1] = 0.95 + R;
            b[4]! *= -0.45;
            b[5] = 0.9;
          }
        }
        b[6]! += dt;
      }
      s.balls = s.balls.filter((b) => b[6]! < 2.6);
      if (s.left <= 0 && s.balls.every((b) => b[7])) s.over = true;
      if (s.left <= 0) s.pull = -1;
    },
    draw(s, dt) {
      goal.position.x = slide(s);
      const list = s?.balls ?? [];
      balls.forEach((m, i) => {
        const b = list[i];
        m.visible = !!b;
        if (!b) return;
        m.position.set(b[0]!, b[1]!, b[2]!);
        m.rotation.x = -b[6]! * 7;
      });
      const pull = s?.pull ?? -1;
      ready.visible = !s || s.left > 0;
      ready.position.set((s?.aim[0] ?? 0) * 0.25, 1.1 - Math.max(0, pull > 1 ? 2 - pull : pull) * 0.14, 1.02);
      force(pull);
      if (s && s.score > scored) swish = 1;
      scored = s?.score ?? 0;
      swish = Math.max(0, swish - dt * 2.5);
      net.scale.set(1 - swish * 0.18, 1 + Math.sin(swish * 9) * 0.2, 1 - swish * 0.18);
      show(s ? String(s.score) : 'DUNK', s ? String(Math.ceil(s.left)) : '');
    },
  }));
}

// ---- Hail Mary Heat --------------------------------------------------------------------------------

const disc2 = (g: CanvasRenderingContext2D, x: number, y: number, r: number, colour: string): void => {
  g.fillStyle = colour;
  g.beginPath();
  g.arc(x, y, r, 0, TAU);
  g.fill();
};
export function gridiron(kit: Kit, group: THREE.Group, offer: Offer): void {
  const w = 2.3;
  const BACK = -1.75;
  const turf = new THREE.MeshStandardMaterial({ roughness: 0.95, map: painted(256, 512, (g) => {
    for (let i = 0; i < 8; i++) { g.fillStyle = i % 2 ? '#2f8a45' : '#277a3b'; g.fillRect(0, i * 64, 256, 64); }
    g.fillStyle = '#ffffff';
    for (let i = 1; i < 8; i++) g.fillRect(0, i * 64 - 3, 256, 6);
  }) });
  kit.box(w, 0.7, 3.7, paint('#1d3a7a', 0.4, 0.2), 0, 0.35, 0);
  const grass = kit.plane(w - 0.1, 3.5, turf, 0, 0.715, 0);
  grass.rotation.x = -Math.PI / 2;
  for (const s of [-1, 1]) {
    kit.box(0.09, 3.4, 0.09, CHROME, s * (w / 2), 1.7, 1.75);
    kit.box(0.06, 3.3, 3.5, paint('#142a5a', 0.6), s * (w / 2), 1.65, 0);
  }
  kit.box(w, 3.3, 0.1, paint('#0f1f44', 0.8), 0, 1.65, BACK);
  // The crowd, painted: heads and scarves.
  const crowd = new THREE.MeshStandardMaterial({ roughness: 1, map: painted(512, 512, (g) => {
    g.fillStyle = '#0c1836';
    g.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 420; i++) {
      const x = Math.random() * 512;
      const y = Math.floor(i / 30) * 36 + Math.random() * 8;
      g.fillStyle = `hsl(${Math.random() * 360} 60% 45%)`;
      g.fillRect(x - 9, y + 12, 18, 18);
      g.fillStyle = ['#f0c8a0', '#a86a45', '#6b3f28', '#dca57a'][i % 4]!;
      g.beginPath(); g.arc(x, y + 6, 8, 0, TAU); g.fill();
    }
  }) });
  kit.plane(w - 0.15, 2.3, crowd, 0, 2.05, BACK + 0.06);
  marquee(kit, 'HAIL MARY HEAT', '#7ff3ff', w - 0.1, 0.44, 0, 3.6, 1.72);
  bulbs(kit, [-w / 2, 3.32, 1.78], [w / 2, 3.32, 1.78], 21);
  const show = board(kit, 1.1, 0.26, 0, 3.12, BACK + 0.08, '#ffd23f');
  const rings = RINGS.map((r) => {
    const g = live(new THREE.Group());
    const material = glow(r.pay === 40 ? '#ffd23f' : r.pay === 20 ? '#ff5f9e' : '#5cf08a', 1.3).clone();
    g.add(new THREE.Mesh(new THREE.TorusGeometry(r.r, 0.03, 12, 40), material));
    const label = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 0.12), new THREE.MeshBasicMaterial({ transparent: true, map: painted(128, 76, (c) => { c.fillStyle = '#ffffff'; fitText(c, String(r.pay), 64, 40, 120, 66); }) }));
    label.position.y = r.r + 0.11;
    g.add(label);
    live(g);
    group.add(g);
    return { g, material };
  });
  const skin = new THREE.MeshStandardMaterial({ color: '#7a3d1c', roughness: 0.6 });
  const shape = new THREE.SphereGeometry(0.09, 20, 14).scale(1, 1, 1.7);
  const laces = new THREE.BoxGeometry(0.02, 0.012, 0.14);
  const ball = (): THREE.Mesh => {
    const m = live(new THREE.Mesh(shape, skin));
    const l = live(new THREE.Mesh(laces, paint('#ffffff', 0.5)));
    l.position.y = 0.088;
    m.add(l);
    group.add(m);
    return m;
  };
  const balls = Array.from({ length: 4 }, ball);
  const ready = ball();
  // The defenders: painted players on rails, arms up, in the other team's colours.
  const shirt = new THREE.MeshStandardMaterial({ roughness: 0.6, transparent: true, alphaTest: 0.4, side: THREE.DoubleSide, map: painted(256, 640, (g) => {
    g.lineJoin = g.lineCap = 'round';
    const limb = (colour: string, wide: number, ...at: number[]): void => {
      g.strokeStyle = colour;
      g.lineWidth = wide;
      g.beginPath();
      for (let i = 0; i < at.length; i += 2) g.lineTo(at[i]!, at[i + 1]!);
      g.stroke();
    };
    for (const s of [-1, 1]) {
      limb('#f4f4f4', 50, 128 + s * 32, 390, 128 + s * 44, 500, 128 + s * 40, 600);
      limb('#8d1430', 30, 128 + s * 42, 540, 128 + s * 40, 606);
      limb('#16161c', 34, 128 + s * 34, 618, 128 + s * 58, 620);
      limb('#8d1430', 44, 128 + s * 62, 226, 128 + s * 84, 150);
      limb('#a86a45', 30, 128 + s * 84, 146, 128 + s * 78, 66);
      disc2(g, 128 + s * 78, 44, 22, '#f4f4f4');
    }
    g.fillStyle = '#b3122c';
    g.beginPath();
    g.roundRect(52, 196, 152, 210, 40);
    g.fill();
    g.fillStyle = '#ffffff';
    fitText(g, '66', 128, 300, 110, 110);
    disc2(g, 128, 140, 52, '#8d1430');
    g.fillStyle = '#ffffff';
    g.fillRect(119, 88, 18, 50);
    limb('#d8d8e0', 9, 84, 156, 172, 156);
    limb('#d8d8e0', 9, 88, 176, 168, 176);
  }) });
  const men = [0, 1].map(() => {
    const m = live(new THREE.Mesh(new THREE.PlaneGeometry(0.5, 1.25), shirt));
    group.add(m);
    return m;
  });
  kit.box(w - 0.14, 0.03, 0.05, CHROME, 0, 0.74, LINE);
  // The balls still to throw stand in a rack at your left.
  const rack = Array.from({ length: BALLS }, (_, i) => {
    const m = live(new THREE.Mesh(shape, skin));
    m.scale.setScalar(0.52);
    m.position.set(-0.98 + (i % 2) * 0.085, 0.86 + Math.floor(i / 2) * 0.1, 0.55);
    group.add(m);
    return m;
  });
  kit.box(0.2, 1.05, 0.02, CHROME, -0.94, 1.32, 0.46);
  const burst = spray(group, new THREE.Vector3(0, 2.4, -1), 1.2);
  const drive = Array.from({ length: 4 }, (_, i) => {
    const material = glow('#5cf08a', 1.3).clone();
    live(kit.mesh(new THREE.SphereGeometry(0.035, 14, 10), material, 0.72 + i * 0.09, 3.12, BACK + 0.1));
    return material;
  });
  let t = 0;
  let downs = 0;
  offer(arcadeStand<Passing>('gridiron', 'Hail Mary Heat', {
    how: `You have ${BALLS} footballs. Point at a ring and click to throw; the ball takes a moment to get there, so lead the rings that move. Now and then a ring you already have flashes: it pays double, if the ball gets there before it goes dark. Hit the same ring twice in a row and it pays less and less. Hit all four for a TOUCHDOWN: +${TOUCHDOWN}. From the second quarter defenders knock down what flies low.`,
    fresh: () => kickoff(),
    place: { x: 0, z: 2.3, yaw: 0 },
    view: (host: Host) => frame(corners(-1.02, 1.02, 0.85, 3.25, -1.6, 0.8), new THREE.Vector3(0, 0.04, 1), host.aspect(), host.below()),
    tick(s, dt, hand) {
      const ray = hand.ray();
      const k = (PLANE - ray.origin.z) / (ray.direction.z || -1);
      s.aim = [clamp(ray.origin.x + ray.direction.x * k, -1, 1), clamp(ray.origin.y + ray.direction.y * k, 0.9, 3.1)];
      const q = quarter(s);
      if (hand.press && pass(s)) {
        plop();
        if (quarter(s) !== q) s.say = `${['', '2nd', '3rd', '4th'][quarter(s)]} quarter`;
      }
      for (const what of play(s, dt)) {
        if (what === 'touchdown') jingle(true);
        else if (what === 'double') rise(4);
        else if (what === 'hit') blip();
        else if (what === 'caught') clack();
        else strike(0.3);
      }
    },
    draw(s, dt) {
      t += dt;
      const time = s?.time ?? t;
      const q = s ? quarter(s) : 1;
      rings.forEach(({ g, material }, i) => {
        const { x, y } = ringAt(i, time, q);
        g.position.set(x, y, PLANE);
        const hot = s ? s.hot === i : Math.floor(time / 2) % 4 === i;
        // What was just hit is covered, and dim.
        material.emissiveIntensity = (hot ? 1.5 + Math.sin(t * 12) : s?.last === i ? 0.12 : 0.5) + (s?.lit[i] ?? 0) * 3;
      });
      const at = defenders(time, q);
      men.forEach((m, i) => {
        const x = at[i];
        m.visible = x !== undefined;
        const up = s?.caught[i] ?? 0;
        m.position.set(x ?? 0, 1.36 + Math.sin(Math.min(1, up) * Math.PI) * 0.16 + Math.abs(Math.sin(time * 7 + i)) * 0.02, LINE);
        m.rotation.z = Math.sin(time * 7 + i) * 0.04;
      });
      balls.forEach((m, i) => {
        const b = s?.balls[i];
        m.visible = !!b;
        if (!b) return;
        m.position.set(b[0]!, b[1]!, b[2]!);
        m.lookAt(group.localToWorld(new THREE.Vector3(b[0]! + b[3]!, b[1]! + b[4]!, b[2]! + b[5]!)));
        m.rotateZ(b[6]! * 14);
      });
      const inHand = !s || (s.snap <= 0 && s.left > 0 && s.stock > 0);
      ready.visible = inHand;
      ready.position.set(0.12, 1.2, 1.35);
      ready.rotation.set(-0.35, s ? -s.aim[0]! * 0.4 : 0, 0);
      // One of them is in your hand.
      rack.forEach((m, i) => void (m.visible = i < (s ? s.stock - (inHand ? 1 : 0) : BALLS)));
      drive.forEach((m, i) => void (m.emissiveIntensity = s?.drive[i] ? 2 : 0.08));
      if (s && s.downs > downs) burst.go(26);
      downs = s?.downs ?? 0;
      burst.move(dt);
      show(s ? String(s.score) : 'THROW', s ? `×${s.stock}` : '');
    },
  }));
}

// ---- Lucky Lane ----------------------------------------------------------------------------------

const HOLES = [{ y: 0.3, x: 0, r: 0.33, pay: 10 }, { y: 0.42, x: 0, r: 0.22, pay: 20 }, { y: 0.52, x: 0, r: 0.13, pay: 30 }, { y: 0.88, x: 0, r: 0.1, pay: 50 }, { y: 1.05, x: -0.34, r: 0.09, pay: 100 }, { y: 1.05, x: 0.34, r: 0.09, pay: 100 }] as const;
/** A point of the target board, `up` metres along it, in the machine's space. */
const onBoard = (x: number, up: number, off = 0): THREE.Vector3 => new THREE.Vector3(x, 1.12 + up * 0.62 + off * 0.78, -1.02 - up * 0.78 + off * 0.62);
interface Lane extends Throwing { left0: number; pop: number[] }
export function alley(kit: Kit, group: THREE.Group, offer: Offer): void {
  const w = 1.15;
  flatten(kit, [[-2, 0], [2, 0], [2, 0.62], [1.7, 0.7], [-0.72, 0.78], [-1, 1.06], [-1.95, 1.9], [-2, 1.9]], w, paint('#0f4a5a', 0.4, 0.2));
  const boards = new THREE.MeshStandardMaterial({ roughness: 0.3, map: painted(256, 1024, (g) => {
    for (let i = 0; i < 8; i++) { g.fillStyle = `hsl(28 ${50 + (i % 3) * 6}% ${46 + ((i * 5) % 4) * 3}%)`; g.fillRect(i * 32, 0, 31, 1024); }
    g.fillStyle = '#5a2a12';
    for (const y of [420, 520, 620]) { g.beginPath(); g.moveTo(128, y); g.lineTo(148, y + 46); g.lineTo(108, y + 46); g.fill(); }
  }) });
  const run = kit.plane(w - 0.16, 2.44, boards, 0, 0.765, 0.5);
  run.rotation.x = -Math.PI / 2 + 0.033;
  const felt = kit.plane(w - 0.1, 1.3, paint('#1f1145', 0.9), ...onBoard(0, 0.6, 0.03).toArray());
  felt.rotation.x = -Math.PI / 2 + Math.atan2(0.62, 0.78);
  for (const s of [-1, 1]) {
    kit.box(0.09, 0.14, 2.9, WOOD, s * (w / 2 - 0.02), 0.8, 0.5);
    flatten(kit, [[-2, 0.8], [-0.7, 0.8], [-0.95, 1.4], [-1.75, 2.75], [-2, 2.75]], 0.06, paint('#0a3440', 0.4, 0.3), s * (w / 2 + 0.01));
  }
  kit.box(w, 0.9, 0.08, DARK, 0, 2.3, -1.96);
  marquee(kit, 'LUCKY LANE', '#ffd23f', w + 0.02, 0.36, 0, 2.95, -1.8);
  bulbs(kit, [-w / 2, 2.72, -1.74], [w / 2, 2.72, -1.74], 13);
  const show = board(kit, 0.9, 0.26, 0, 2.42, -1.9, '#5cf08a');
  const tilt = felt.rotation.x;
  const lights = HOLES.map((h, i) => {
    const material = glow(['#39d5ff', '#5cf08a', '#ffd23f', '#ff8a1e', '#ff3d6e', '#ff3d6e'][i]!, 0.9).clone();
    const ring = live(kit.mesh(new THREE.TorusGeometry(h.r, 0.018, 10, 40), material, ...onBoard(h.x, h.y, 0.045).toArray()));
    ring.rotation.x = tilt;
    if (i > 1) {
      const hole = kit.mesh(new THREE.CircleGeometry(Math.min(0.085, h.r), 26), paint('#050208', 1), ...onBoard(h.x, h.y, 0.04).toArray());
      hole.rotation.x = tilt;
    }
    const label = kit.plane(0.12, 0.07, new THREE.MeshBasicMaterial({ transparent: true, map: painted(128, 76, (g) => { g.fillStyle = '#ffffff'; fitText(g, String(h.pay), 64, 40, 120, 64); }) }), ...onBoard(h.x, h.y + (i < 3 ? -h.r + 0.05 : h.r + 0.05), 0.06).toArray());
    label.rotation.x = tilt;
    return material;
  });
  const R = 0.048;
  const wood = paint('#c23a2a', 0.25);
  const balls = Array.from({ length: 3 }, () => { const m = live(new THREE.Mesh(new THREE.SphereGeometry(R, 20, 14), wood)); group.add(m); return m; });
  const ready = live(new THREE.Mesh(new THREE.SphereGeometry(R, 20, 14), wood));
  const pointer = live(new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.12, 4), glow('#ffd23f', 1.4)));
  pointer.rotation.x = -Math.PI / 2;
  group.add(ready, pointer);
  for (let i = 0; i < 4; i++) kit.ball(R, wood, w / 2 - 0.12, 0.72, 1.86 - i * 0.1);
  const force = meter(kit, -0.72, 1.15, 0.9);
  let t = 0;
  offer(arcadeStand<Lane>('alley', 'Lucky Lane', {
    how: 'Nine balls. Point left or right to aim, hold the mouse button and let go: the longer you hold, the further it flies. The two small corner cups pay 100.',
    fresh: () => ({ score: 0, left: -1, over: false, say: '9 balls', balls: [], pull: -1, aim: [0, 0], time: 0, streak: 0, left0: 9, pop: [-1, 0] }),
    place: { x: 0, z: 2.4, yaw: 0 },
    view: (host: Host) => frame(corners(-0.55, 0.55, 0.75, 2.6, -1.9, 1.4), new THREE.Vector3(0, 0.62, 1), host.aspect(), host.below()),
    tick(s, dt, hand) {
      s.time += dt;
      const ray = hand.ray();
      const k = (-0.7 - ray.origin.z) / (ray.direction.z || -1);
      s.aim[0] = clamp((ray.origin.x + ray.direction.x * k) * 0.95, -0.46, 0.46);
      s.pop[1]! += dt;
      const go = pulled(s, dt, hand);
      if (go !== null && s.left0 > 0 && s.balls.length < 3) {
        s.left0 -= 1;
        // x, how far along (lane, then board), its speed; `up` is where on the board it will come down.
        const slack = (Math.random() - 0.5) * 0.045;
        s.balls.push([0, 0, 0, s.aim[0]! + (Math.random() - 0.5) * 0.02, clamp(0.02 + go * 0.95 + slack + (go > 0.93 ? 0.14 : 0), 0, 1.22), 0, 0, 0]);
        clack();
      }
      s.balls = s.balls.filter((b) => {
        b[6]! += dt;
        if (b[7] || b[6]! < 1.35) return b[6]! < 2.1;
        b[7] = 1;
        const at = HOLES.reduce((best, h, i) => (Math.hypot(b[3]! - h.x, b[4]! - h.y) < h.r - (i > 2 ? 0.012 : 0) ? (best < 0 || h.pay > HOLES[best]!.pay ? i : best) : best), -1);
        s.pop = [at, 0];
        const pay = at < 0 ? 0 : HOLES[at]!.pay;
        s.score += pay;
        s.say = `${pay ? `+${pay}` : 'Nothing'} · ${s.left0} left`;
        if (pay >= 50) rise(pay / 20);
        else if (pay) blip();
        else plop();
        return true;
      });
      if (!s.left0 && !s.balls.length) s.over = true;
    },
    draw(s, dt) {
      t += dt;
      const lit = s && s.pop[1]! < 0.8 ? s.pop[0]! : -1;
      lights.forEach((m, i) => void (m.emissiveIntensity = i === lit ? 2 + Math.sin(t * 30) : s ? 0.7 : 0.5 + Math.max(0, Math.sin(t * 3 - i)) * 1.2));
      balls.forEach((m, i) => {
        const b = s?.balls[i];
        m.visible = !!b;
        if (!b) return;
        const at = b[6]!;
        const end = onBoard(b[3]!, b[4]!, 0.04);
        const lip = new THREE.Vector3(b[3]! * 0.72, 0.93, -0.72);
        if (at < 0.75) m.position.lerpVectors(new THREE.Vector3(b[3]! * 0.05, 0.77, 1.6), lip.clone().setY(0.86), at / 0.75);
        else if (at < 1.35) {
          const k = (at - 0.75) / 0.6;
          m.position.lerpVectors(lip, end, k);
          m.position.y += Math.sin(k * Math.PI) * 0.3;
        } else m.position.copy(end).setY(end.y - (at - 1.35) * 0.35);
        m.rotation.x = -at * 20;
      });
      ready.visible = !s || s.left0 > 0;
      ready.position.set(0, 0.79, 1.6 + Math.max(0, s ? (s.pull > 1 ? 2 - s.pull : s.pull) : 0) * 0.14);
      pointer.visible = !!s && s.left0 > 0;
      pointer.position.set((s?.aim[0] ?? 0) * 0.35, 0.8, 1.05);
      pointer.rotation.z = -(s?.aim[0] ?? 0) * 0.4;
      force(s?.pull ?? -1);
      show(s ? String(s.score) : 'ROLL', s ? `×${s.left0}` : '');
    },
  }));
}
