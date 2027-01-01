// Tic-tac-toe on a small table for two, with wooden crosses and rings set down on a board.
import * as THREE from 'three';
import { motionLevel } from '../../ui/motion.js';
import { openTicTacToe } from '../tictactoe.js';
import { flat } from './flat.js';
import { GOLD, WOOD, paint, stool, type Kit } from './kit.js';
import { figure } from './people.js';
import { corners, frame, isNumbers, live, type Offer } from './play.js';

const TOP = 0.8;
const CELL = 0.29;
const spot = (at: number): [number, number] => [((at % 3) - 1) * CELL, (Math.floor(at / 3) - 1) * CELL];

export function noughts(kit: Kit, group: THREE.Group, offer: Offer): undefined {
  kit.cylinder(0.72, 0.72, 0.06, WOOD, 0, TOP - 0.03, 0, 48);
  kit.cylinder(0.74, 0.74, 0.03, GOLD, 0, TOP - 0.07, 0, 48);
  kit.cylinder(0.07, 0.1, TOP - 0.1, WOOD, 0, (TOP - 0.1) / 2, 0);
  kit.cylinder(0.36, 0.42, 0.05, WOOD, 0, 0.025, 0, 32);
  for (const z of [-1.18, 1.18]) stool(kit, 0, z, paint('#8a2f78', 0.6));
  // The board: nine squares with grooves between them.
  kit.box(CELL * 3 + 0.1, 0.03, CELL * 3 + 0.1, paint('#3a1c0e', 0.5), 0, TOP + 0.015, 0);
  for (let at = 0; at < 9; at++) kit.box(CELL - 0.02, 0.02, CELL - 0.02, paint('#e2b97c', 0.55, 0), spot(at)[0], TOP + 0.032, spot(at)[1]);

  const red = new THREE.MeshStandardMaterial({ color: '#d8232f', roughness: 0.35 });
  const blue = new THREE.MeshStandardMaterial({ color: '#2470e0', roughness: 0.35 });
  const won = new THREE.MeshStandardMaterial({ color: '#ffd23f', roughness: 0.25, emissive: '#ffb000', emissiveIntensity: 0.7 });
  const bar = new THREE.CapsuleGeometry(0.028, 0.21, 6, 14).rotateX(Math.PI / 2);
  const ring = new THREE.TorusGeometry(0.082, 0.028, 14, 40).rotateX(Math.PI / 2);
  const pieces = Array.from({ length: 9 }, (_, at) => {
    const cross = new THREE.Group();
    for (const turn of [1, -1]) {
      const arm = new THREE.Mesh(bar, red);
      arm.rotation.y = (turn * Math.PI) / 4;
      cross.add(arm);
    }
    const nought = new THREE.Mesh(ring, blue);
    const piece = live(new THREE.Group());
    piece.add(cross, nought);
    piece.position.set(spot(at)[0], TOP, spot(at)[1]);
    group.add(piece);
    return { piece, cross, nought, fall: 0, mark: '.' };
  });
  /** Where the next piece would go. */
  const hint = live(new THREE.Mesh(new THREE.PlaneGeometry(CELL - 0.03, CELL - 0.03).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#ffe58a', transparent: true, opacity: 0.55 })));
  hint.visible = false;
  group.add(hint);
  const surface = live(new THREE.Mesh(new THREE.PlaneGeometry(CELL * 3, CELL * 3).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ visible: false })));
  surface.position.y = TOP + 0.045;
  group.add(surface);
  const foe = figure(27);
  foe.group.position.set(0, 0, -1.25);
  foe.group.rotation.y = Math.PI;
  group.add(live(foe.group));
  foe.group.visible = false;
  for (let i = 0; i < 20; i++) foe.move(0.1, 0, true);

  const SHOWN = '.XO.....X';
  let seat = 0;
  let board = SHOWN;
  function set(next: string, line: readonly number[], drop: boolean): void {
    board = next;
    pieces.forEach((p, at) => {
      const mark = next[at]!;
      if (mark !== p.mark) p.fall = drop && mark !== '.' && motionLevel() === 'full' ? 0.35 : 0;
      p.mark = mark;
      p.cross.visible = mark === 'X';
      p.nought.visible = mark === 'O';
      const lit = line.includes(at);
      for (const arm of p.cross.children) (arm as THREE.Mesh).material = lit ? won : red;
      p.nought.material = lit ? won : blue;
      p.piece.position.y = TOP + 0.07 + p.fall;
    });
  }
  set(SHOWN, [], false);
  offer({
    show(raw) {
      const look = (raw ?? {}) as { board?: unknown; line?: unknown; seat?: unknown; foe?: unknown };
      const good = typeof look.board === 'string' && /^[.XO]{9}$/.test(look.board);
      foe.group.visible = good && !!look.foe;
      hint.visible = false;
      seat = look.seat === 1 ? 1 : 0;
      set(good ? (look.board as string) : SHOWN, isNumbers(look.line) ? look.line : [], good);
    },
    move(dt) {
      if (foe.group.visible) foe.move(dt, 0, true);
      for (const p of pieces) {
        if (p.fall <= 0) continue;
        p.fall = Math.max(0, p.fall - dt * 1.8);
        p.piece.position.y = TOP + 0.07 + p.fall;
      }
    },
    sit: (host) => {
      set('.........', [], false);
      return flat(host, openTicTacToe, (machine) => {
        const under = (): number | null => {
          const uv = host.on(surface)?.uv;
          return uv ? Math.min(2, Math.floor(uv.x * 3)) + Math.min(2, Math.floor((1 - uv.y) * 3)) * 3 : null;
        };
        return {
          view() {
            return frame(corners(-0.62, 0.62, TOP, TOP + 0.05, -0.6, 0.6), new THREE.Vector3(0, 1.25, seat ? -1 : 1), host.aspect(), host.below());
          },
          stand: () => ({ x: 0, z: seat ? -1.25 : 1.25, yaw: seat ? Math.PI : 0 }),
          move() {
            const at = under();
            hint.visible = at !== null && board[at] === '.';
            if (at !== null) hint.position.set(spot(at)[0], TOP + 0.046, spot(at)[1]);
          },
          press(e) {
            const at = under();
            if (at !== null && e.button === 0) machine.press?.(at, false);
          },
        };
      });
    },
  });
  return undefined;
}
