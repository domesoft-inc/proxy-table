// Papers, plaques and letters laid on a table for the moment: painted for the occasion, always readable.
import * as THREE from 'three';
import { painted } from '../floor/paint.js';

/** A flat picture, face up with its head away from you, `w` wide; painted `px` dots wide. */
export function paper(w: number, h: number, px: number, draw: (g: CanvasRenderingContext2D, W: number, H: number) => void, bright = 1): THREE.Object3D {
  const H = Math.round((px * h) / w);
  const map = painted(px, H, (g) => draw(g, px, H));
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map, transparent: true, color: new THREE.Color(bright, bright, bright), side: THREE.DoubleSide }));
  mesh.rotation.x = -Math.PI / 2;
  // It is thrown away with its picture (pieces.ts).
  mesh.userData.own = true;
  return new THREE.Group().add(mesh);
}
/** Words in lines as wide as `width`, the whole centred on `y`; back comes how many there are. */
export function lines(g: CanvasRenderingContext2D, text: string, x: number, y: number, width: number, size: number, most: number, font = 'system-ui, sans-serif', weight = 800): number {
  for (let px = size; ; px -= 2) {
    g.font = `${weight} ${px}px ${font}`;
    const out: string[] = [];
    for (const word of text.split(' ')) {
      const longer = out.length ? `${out.at(-1)} ${word}` : word;
      if (out.length && g.measureText(longer).width <= width) out[out.length - 1] = longer;
      else out.push(word);
    }
    if ((out.length > most || out.some((l) => g.measureText(l).width > width)) && px > 12) continue;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    out.forEach((l, i) => g.fillText(l, x, y + (i - (out.length - 1) / 2) * px * 1.16));
    return out.length;
  }
}
/** Old paper, its edge a little burnt. */
export function parchment(g: CanvasRenderingContext2D, W: number, H: number, r = 26): void {
  const fill = g.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.2, W / 2, H / 2, Math.max(W, H) * 0.62);
  fill.addColorStop(0, '#fbeec9');
  fill.addColorStop(0.8, '#efd9a2');
  fill.addColorStop(1, '#c99a55');
  g.fillStyle = fill;
  g.beginPath();
  g.roundRect(4, 4, W - 8, H - 8, r);
  g.fill();
  g.strokeStyle = '#7a4a1c';
  g.lineWidth = 5;
  g.stroke();
}
