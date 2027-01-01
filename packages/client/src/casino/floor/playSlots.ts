// The slot machines played where they stand: the reels behind the glass are the game's own.
import * as THREE from 'three';
import { SYMBOLS } from '@proxytable/shared';
import { motionLevel } from '../../ui/motion.js';
import { pictureUrl } from '../pictures.js';
import { FIRST_STOP_MS, NEXT_STOP_MS, openSlots } from '../slots.js';
import { flat } from './flat.js';
import { bezier, spray } from './motion.js';
import { painted } from './paint.js';
import { isNumbers, straightOn, type Stand } from './play.js';
import { art } from './screen.js';

const COUNT = SYMBOLS.length;
const CELL = 256;
const ease = bezier(0.2, 0.7, 0.3, 1.06);

/** The game's symbols one under another, round and round; three of them show. */
export function reelStrip(): THREE.CanvasTexture {
  const texture = painted(CELL, CELL * COUNT, () => {});
  const g = (texture.image as HTMLCanvasElement).getContext('2d')!;
  const draw = (): void => {
    g.fillStyle = '#fff8e6';
    g.fillRect(0, 0, CELL, CELL * COUNT);
    const all = SYMBOLS.map((s, i) => art(g, pictureUrl(s.icon), 24, i * CELL + 24, CELL - 48, CELL - 48));
    texture.needsUpdate = true;
    if (all.includes(false)) setTimeout(draw, 150);
  };
  draw();
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(1, 3 / COUNT);
  return texture;
}

/** How far the strip is moved for symbol `at` to be on the pay line. */
export const reelAt = (at: number): number => 1 - (at + 2) / COUNT;

export interface SlotParts {
  glass: THREE.Group;
  w: number;
  strips: readonly THREE.Texture[];
  line: THREE.MeshStandardMaterial;
  lever: THREE.Object3D;
  /** The machine's own turning, while nobody plays. */
  idle(on: boolean): void;
}

export function slotsStand(group: THREE.Group, { glass, w, strips, line, lever, idle }: SlotParts): Stand {
  const calm = line.emissiveIntensity;
  const rolls = spray(group, new THREE.Vector3(0, 0.75, 0.6));
  let from = strips.map((s) => s.offset.y);
  let to = from;
  let look: { reels: number[]; spin: number; times: number } | null = null;
  /** Seconds into the spin on show. */
  let into = 99;
  return {
    show(raw) {
      const { reels, spin, times } = (raw ?? {}) as { reels?: unknown; spin?: unknown; times?: unknown };
      const good = isNumbers(reels, 3) && reels.every((r) => r >= 0 && r < COUNT);
      idle(!good);
      if (!good) return void (look = null);
      const before = look;
      look = { reels, spin: Number(spin) || 0, times: Number(times) || 0 };
      if (before && before.spin !== look.spin && motionLevel() === 'full') {
        into = 0;
        from = strips.map((s) => s.offset.y);
        // Down, so towards the symbols before: some turns, and on to the one it stops at.
        to = from.map((at, i) => {
          const end = reelAt(look!.reels[i]!);
          return at + 3 + i + (((end - at) % 1) + 1) % 1;
        });
      } else if (!before || before.spin !== look.spin) {
        into = 99;
        strips.forEach((s, i) => (s.offset.y = reelAt(look!.reels[i]!)));
        from = to = strips.map((s) => s.offset.y);
      }
      if (look.times > 1 && before?.times !== look.times) rolls.go(Math.min(90, Math.round(20 + look.times)));
    },
    move(dt) {
      rolls.move(dt);
      if (!look) return void (line.emissiveIntensity = calm);
      into += dt;
      if (into < 5) strips.forEach((s, i) => (s.offset.y = from[i]! + (to[i]! - from[i]!) * ease((into * 1000) / (FIRST_STOP_MS + NEXT_STOP_MS * i))));
      lever.rotation.x = into < 0.5 ? Math.sin((into / 0.5) * Math.PI) * 1.1 : 0;
      line.emissiveIntensity = look.times > 0 ? 3 + 3 * Math.sin(into * 14) : calm;
    },
    sit: (host) => flat(host, openSlots, () => ({
      view: () => straightOn(glass, w * 0.92, 0.66, host.aspect(), host.below(), 1.5),
      stand: () => ({ x: -0.45, z: 1.35, yaw: -0.3 }),
    })),
  };
}
