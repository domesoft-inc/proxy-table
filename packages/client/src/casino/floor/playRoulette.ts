// The roulette table: the wheel at one end, the cloth at the other, and everyone's chips on it.
import * as THREE from 'three';
import { FIRST_GROUP, ROULETTE_SPOTS, WHEEL_NUMBERS, isPocket, rouletteColour, type RouletteBet } from '@proxytable/shared';
import { BALL_MS, CLOTH, SPOT_COLOURS, clothSpot, openRoulette, spotAt, spotFace, type RouletteLook } from '../roulette.js';
import { flat } from './flat.js';
import { CHROME, DARK, GOLD, WOOD, make3d, paint, type Kit } from './kit.js';
import { label } from './label.js';
import { figure } from './people.js';
import { fitText, painted } from './paint.js';
import { corners, frame, isNumbers, live, num, type Offer } from './play.js';

const TOP = 0.96;
/** The side of a square on the cloth, and the cloth's top left corner. */
const CELL = 0.2;
const LEFT = -0.72;
const BACK = -0.5;
const WHEEL_X = -1.42;
const RIM = 0.6;
const POCKET = 0.36;
const EACH = (Math.PI * 2) / WHEEL_NUMBERS.length;
/** How long you go on looking at where the ball fell. */
const LINGER_MS = 1600;
const MOST_CHIPS = 500;
/** Your chips, then those of the others. */
const COLOURS = ['#ffc93c', '#39d5ff', '#ff6bd6', '#7dff9a', '#ffffff', '#ff8a4a'];

/** Where players stand: right end, far side, left end. */
const PLACES = [[2.6, 0.2, 1], [1.5, -1.6, 2], [-2.6, 0.2, -1], [-0.7, -1.6, 2], [2.6, -0.7, 1], [-1.7, -1.6, 2]].map(([x, z, turn]) => ({ x: x!, z: z!, yaw: (turn! * Math.PI) / 2 }));

const middle = (i: number): [number, number] => {
  const { x, y, w, h } = clothSpot(i);
  return [LEFT + (x + w / 2) * CELL, BACK + (y + h / 2) * CELL];
};

function readLook(raw: object | null): RouletteLook | null {
  const it = raw as Partial<RouletteLook> | null;
  if (!it || !Array.isArray(it.bets)) return null;
  const bets = it.bets.filter((b): b is RouletteBet => isNumbers(b, 2) && !!ROULETTE_SPOTS[b[0]!] && b[1]! > 0).slice(0, ROULETTE_SPOTS.length);
  return { bets, spin: num(it.spin), at: isPocket(it.at) ? it.at : null, still: !!it.still, won: num(it.won) };
}

export function roulette(kit: Kit, group: THREE.Group, offer: Offer): (t: number) => void {
  // ---- the table
  kit.box(4.2, 0.12, 1.5, WOOD, 0, TOP - 0.06, 0);
  kit.box(4.26, 0.04, 1.56, GOLD, 0, TOP - 0.13, 0);
  for (const x of [-1.42, 1.3]) {
    kit.cylinder(0.16, 0.3, TOP - 0.15, WOOD, x, (TOP - 0.15) / 2, 0);
    kit.cylinder(0.42, 0.46, 0.06, WOOD, x, 0.03, 0);
  }
  const cloth = painted(1540, 700, (g) => {
    g.fillStyle = '#0b5a33';
    g.fillRect(0, 0, 1540, 700);
    const s = 100;
    g.translate(70, 100);
    ROULETTE_SPOTS.slice(0, FIRST_GROUP).forEach((_, i) => {
      const { x, y, w, h } = clothSpot(i);
      const { words, colour } = spotFace(i);
      if (colour) {
        g.fillStyle = colour;
        if (i > 36) {
          g.beginPath();
          g.moveTo((x + w / 2) * s, y * s + 12);
          g.lineTo((x + w) * s - 22, (y + 0.5) * s);
          g.lineTo((x + w / 2) * s, (y + 1) * s - 12);
          g.lineTo(x * s + 22, (y + 0.5) * s);
          g.fill();
        } else g.fillRect(x * s, y * s, w * s, h * s);
      }
      g.strokeStyle = '#ffe9a8';
      g.lineWidth = 4;
      g.strokeRect(x * s, y * s, w * s, h * s);
      g.fillStyle = '#fff6dc';
      if (words) fitText(g, words, (x + w / 2) * s, (y + h / 2) * s + 4, w * s - 14, i <= 36 ? 56 : 44);
    });
  });
  const felt = live(new THREE.Mesh(new THREE.PlaneGeometry(CELL * 15.4, CELL * 7).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: cloth, roughness: 0.95, emissive: '#ffffff', emissiveMap: cloth, emissiveIntensity: 0.12 })));
  felt.position.set(LEFT + CELL * 7, TOP + 0.003, BACK + CELL * 2.5);
  group.add(felt);
  /** The places themselves, for the pointer. */
  const places = live(new THREE.Mesh(new THREE.PlaneGeometry(CELL * CLOTH.w, CELL * CLOTH.h).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ visible: false })));
  places.position.set(LEFT + (CELL * CLOTH.w) / 2, TOP + 0.006, BACK + (CELL * CLOTH.h) / 2);
  group.add(places);
  const hint = live(new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#fff6b0', transparent: true, opacity: 0.4 })));
  hint.visible = false;
  group.add(hint);

  // ---- the wheel
  const wheel = new THREE.Group();
  wheel.scale.setScalar(1.14);
  wheel.position.set(WHEEL_X, TOP, 0);
  group.add(wheel);
  const bowl = make3d(wheel);
  bowl.mesh(new THREE.LatheGeometry([[0, 0], [RIM, 0], [RIM + 0.03, 0.1], [RIM - 0.02, 0.14], [0.535, 0.075], [0.515, 0.03]].map(([x, y]) => new THREE.Vector2(x, y)), 64), paint('#6a3513', 0.25, 0.1), 0, 0, 0);
  const rotor = live(new THREE.Group());
  rotor.position.y = 0.05;
  wheel.add(rotor);
  const numbers = painted(2048, 2048, (g) => {
    g.scale(2, 2);
    g.translate(512, 512);
    WHEEL_NUMBERS.forEach((v, i) => {
      g.save();
      g.rotate(i * EACH);
      g.fillStyle = SPOT_COLOURS[rouletteColour(v)];
      g.beginPath();
      g.moveTo(0, 0);
      g.arc(0, 0, 508, -Math.PI / 2 - EACH / 2, -Math.PI / 2 + EACH / 2);
      g.fill();
      g.strokeStyle = '#f0c65a';
      g.lineWidth = 4;
      g.stroke();
      g.fillStyle = '#ffffff';
      fitText(g, String(v), 0, -456, 74, 72);
      g.restore();
    });
    g.fillStyle = 'rgba(0, 0, 0, 0.45)';
    g.beginPath();
    g.arc(0, 0, 404, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#7a3d16';
    g.beginPath();
    g.arc(0, 0, 290, 0, Math.PI * 2);
    g.fill();
  });
  const spun = make3d(rotor);
  const disc = spun.mesh(new THREE.CircleGeometry(0.5, 74), new THREE.MeshStandardMaterial({ map: numbers, roughness: 0.35, emissive: '#ffffff', emissiveMap: numbers, emissiveIntensity: 0.45 }), 0, 0, 0);
  disc.rotation.x = -Math.PI / 2;
  spun.cylinder(0.04, 0.12, 0.1, GOLD, 0, 0.05, 0);
  spun.ball(0.05, GOLD, 0, 0.12, 0);
  for (let i = 0; i < 4; i++) {
    const arm = spun.cylinder(0.01, 0.014, 0.17, CHROME, Math.sin((i * Math.PI) / 2) * 0.09, 0.075, Math.cos((i * Math.PI) / 2) * 0.09, 8);
    arm.rotation.set(i % 2 ? 0 : Math.PI / 2, 0, i % 2 ? Math.PI / 2 : 0);
  }
  for (const child of rotor.children) live(child);
  const ball = live(new THREE.Mesh(new THREE.SphereGeometry(0.022, 16, 12), new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.15, emissive: '#ffffff', emissiveIntensity: 0.35 })));
  wheel.add(ball);
  const number = label(wheel, 0.5, 0.26, '#05070d');
  number.mesh.position.set(0, 0.62, -0.3);
  number.mesh.rotation.x = -0.45;

  // ---- the chips
  const chips = live(new THREE.InstancedMesh(new THREE.CylinderGeometry(0.052, 0.052, 0.015, 22), new THREE.MeshStandardMaterial({ roughness: 0.4 }), MOST_CHIPS));
  chips.count = 0;
  chips.frustumCulled = false;
  group.add(chips);
  const dealer = figure(3, true);
  dealer.group.rotation.y = Math.PI;
  dealer.group.position.set(0.4, 0, -1.02);
  group.add(dealer.group);

  let look: RouletteLook | null = null;
  let others: RouletteLook[] = [];
  let shown = 0;
  /** Seconds since the ball was thrown. */
  let into = 99;
  let turned = 0;
  let to: number | null = null;
  const lay = (): void => {
    const matrix = new THREE.Matrix4();
    const colour = new THREE.Color();
    let i = 0;
    const tables = [look, ...others].filter((l) => l !== null);
    tables.forEach((l, who) => {
      for (const [spot, amount] of l.bets) {
        const [x, z] = middle(spot);
        // Side by side, for as many as play.
        const off = tables.length > 1 ? (who - (tables.length - 1) / 2) * 0.05 : 0;
        const high = Math.min(8, 1 + Math.floor(Math.log2(Math.max(1, amount / 10))));
        for (let k = 0; k < high && i < MOST_CHIPS; k++, i++) {
          chips.setMatrixAt(i, matrix.makeTranslation(x + off, TOP + 0.014 + k * 0.016, z + off * 0.6));
          chips.setColorAt(i, colour.set((high - k) % 2 === 0 ? '#ffffff' : COLOURS[who % COLOURS.length]!));
        }
      }
    });
    chips.count = i;
    chips.instanceMatrix.needsUpdate = true;
    if (chips.instanceColor) chips.instanceColor.needsUpdate = true;
  };
  const throwIt = (l: RouletteLook | null): void => {
    if (!l || l.at === null) return;
    // Sat down to after it was thrown: it lies there already.
    into = l.still ? 99 : 0;
    to = l.at;
  };
  offer({
    show(raw) {
      const before = look;
      look = readLook(raw);
      if (look && (!before || look.spin !== shown)) {
        shown = look.spin;
        throwIt(look);
      }
      if (!look) to = null;
      lay();
    },
    others(looks) {
      others = looks.flatMap((l) => readLook(l) ?? []);
      lay();
    },
    move(dt) {
      into += dt;
      const part = Math.min(1, (into * 1000) / BALL_MS);
      turned -= dt * (part < 1 ? 1.5 - part : 0.35);
      rotor.rotation.y = turned;
      ball.visible = to !== null;
      if (to === null) return number.say('');
      const place = WHEEL_NUMBERS.indexOf(to as (typeof WHEEL_NUMBERS)[number]);
      // Against the wheel, slower and slower, until it lies in its pocket and goes round with it.
      const angle = turned - place * EACH + (1 - part) ** 2 * Math.PI * 2 * 7;
      const fall = Math.min(1, Math.max(0, (part - 0.55) / 0.4));
      const hop = part > 0.75 && part < 1 ? Math.abs(Math.sin((part - 0.75) * 38)) * 0.07 * (1 - part) * 4 : 0;
      const r = RIM - 0.06 + (POCKET - RIM + 0.06) * fall ** 1.5;
      ball.position.set(-Math.sin(angle) * r, 0.12 - 0.05 * fall + hop, -Math.cos(angle) * r);
      number.say(part < 1 ? '' : String(to), { red: '#ff6b7a', black: '#ffffff', green: '#7dff9a' }[rouletteColour(to)]);
    },
    sit: (host) => {
      // Round the ends and the far side, so that nobody stands before another's view.
      const place = PLACES[(others.length + (look ? 1 : 0)) % PLACES.length]!;
      const played = flat(host, openRoulette, (machine) => {
        const under = (): number | null => {
          const uv = host.on(places)?.uv;
          if (!uv) return null;
          return spotAt(uv.x * CLOTH.w, (1 - uv.y) * CLOTH.h);
        };
        return {
          // While the ball runs you lean over the wheel.
          view: () => (into * 1000 < BALL_MS + LINGER_MS
            ? frame(corners(WHEEL_X - 0.72, WHEEL_X + 0.72, TOP, TOP + 0.15, -0.72, 0.72), new THREE.Vector3(0.1, 1.9, 1), host.aspect(), host.below())
            : frame(corners(-2.15, 2.1, TOP, TOP + 0.1, -0.68, 0.6), new THREE.Vector3(0, 1.5, 1), host.aspect(), host.below())),
          stand: () => place,
          move() {
            const at = under();
            hint.visible = at !== null;
            if (at === null) return;
            const [hx, hz] = middle(at);
            const { w, h } = clothSpot(at);
            hint.position.set(hx, TOP + 0.007, hz);
            hint.scale.set(w * CELL, 1, h * CELL);
          },
          press(e) {
            const at = under();
            if (at !== null && (e.button === 0 || e.button === 2)) machine.press?.(at, e.button === 2);
          },
        };
      });
      return {
        ...played,
        close() {
          hint.visible = false;
          played.close();
        },
      };
    },
  });
  kit.box(0.5, 0.05, 0.24, DARK, 1.72, TOP + 0.02, -0.6);
  return (t) => {
    dealer.tend(t);
  };
}
