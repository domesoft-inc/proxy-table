// Words that stand at a machine and change as it is played: a score, a total, a name.
import * as THREE from 'three';
import { fitText, painted } from './paint.js';
import { live } from './play.js';

export interface Label {
  mesh: THREE.Mesh;
  /** '' hides it. */
  say(text: string, colour?: string): void;
}

export function label(to: THREE.Object3D, w: number, h: number, ground = 'rgba(16, 6, 14, 0.8)'): Label {
  const high = 128;
  const wide = Math.round((high * w) / h);
  const texture = painted(wide, high, () => {});
  const g = (texture.image as HTMLCanvasElement).getContext('2d')!;
  const mesh = live(new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: texture, transparent: true, color: '#d9d9d9' })));
  mesh.visible = false;
  to.add(mesh);
  let said = '';
  return {
    mesh,
    say(text, colour = '#ffe58a') {
      mesh.visible = !!text;
      if (`${text}${colour}` === said || !text) return;
      said = `${text}${colour}`;
      g.clearRect(0, 0, wide, high);
      g.fillStyle = ground;
      g.beginPath();
      g.roundRect(2, 2, wide - 4, high - 4, 34);
      g.fill();
      g.fillStyle = colour;
      fitText(g, text, wide / 2, high / 2 + 4, wide - 40, 88);
      texture.needsUpdate = true;
    },
  };
}
