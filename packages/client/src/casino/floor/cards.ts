// Cards that are dealt onto a table in the hall.
import * as THREE from 'three';
import { motionLevel } from '../../ui/motion.js';
import { RANKS, SUITS } from '../blackjackCards.js';
import { paint } from './kit.js';
import { painted, playingCard } from './paint.js';
import { live } from './play.js';

export const CARD_W = 0.25;
export const CARD_H = 0.35;
const shape = new THREE.BoxGeometry(CARD_W, 0.005, CARD_H);
const faces = new Map<number | null, THREE.Material>();

const back = (): THREE.CanvasTexture => painted(180, 252, (g) => {
  g.fillStyle = '#fffdf5';
  g.fillRect(0, 0, 180, 252);
  g.fillStyle = '#a3132c';
  g.fillRect(12, 12, 156, 228);
  g.strokeStyle = '#ffcf6b';
  g.lineWidth = 4;
  for (let i = -240; i < 180; i += 26) {
    g.save();
    g.beginPath();
    g.rect(12, 12, 156, 228);
    g.clip();
    g.beginPath();
    g.moveTo(i, 12);
    g.lineTo(i + 240, 252);
    g.moveTo(i + 240, 12);
    g.lineTo(i, 252);
    g.stroke();
    g.restore();
  }
});
/** The picture of a card, 0 to 51, or of its back. */
export function cardFace3d(card: number | null): THREE.Material {
  let face = faces.get(card);
  if (!face) {
    const map = card === null ? back() : playingCard(RANKS[card % 13]!, SUITS[Math.floor(card / 13)]![0]);
    face = new THREE.MeshStandardMaterial({ map, roughness: 0.45, emissive: '#ffffff', emissiveMap: map, emissiveIntensity: 0.12 });
    faces.set(card, face);
  }
  return face;
}

export const isCard = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) < 52;
/** The cards of a look, however it was made. */
export const readCards = (v: unknown, most: number): number[] => (Array.isArray(v) ? v.filter(isCard).slice(0, most) : []);

export interface CardRow {
  /** null is a card lying face down. */
  show(cards: readonly (number | null)[]): void;
  move(dt: number): void;
}

/** A hand of up to `most` cards about the middle of `to`; new ones fly in from `shoe`. */
export function cardRow(to: THREE.Object3D, most: number, gap: number, shoe: THREE.Vector3): CardRow {
  const white = paint('#fffdf5', 0.5, 0);
  const meshes = Array.from({ length: most }, () => {
    const mesh = live(new THREE.Mesh(shape, [white, white, cardFace3d(null), white, white, white]));
    mesh.castShadow = true;
    mesh.visible = false;
    to.add(mesh);
    return mesh;
  });
  let down: readonly (number | null)[] = [];
  /** Seconds until each card leaves the shoe. */
  const waits = meshes.map(() => 0);
  const place = (i: number): THREE.Vector3 => new THREE.Vector3((i - (down.length - 1) / 2) * gap, 0.004 + i * 0.006, 0);
  return {
    show(cards) {
      const had = down;
      const still = motionLevel() !== 'full';
      down = cards.slice(0, most);
      let fresh = 0;
      meshes.forEach((mesh, i) => {
        const card = down[i];
        mesh.visible = card !== undefined;
        if (card === undefined) return;
        (mesh.material as THREE.Material[])[2] = cardFace3d(card);
        // A hand that starts with other cards is a new one.
        if (i >= had.length || (had[0] !== down[0] && had[0] !== null)) {
          waits[i] = 0.14 * fresh++;
          mesh.position.copy(shoe);
        }
        if (still) mesh.position.copy(place(i));
      });
    },
    move(dt) {
      meshes.forEach((mesh, i) => {
        if (!mesh.visible) return;
        waits[i]! -= dt;
        if (waits[i]! > 0) return;
        mesh.position.lerp(place(i), 1 - Math.exp(-dt * 11));
      });
    },
  };
}
