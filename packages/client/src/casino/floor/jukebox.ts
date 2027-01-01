// The jukebox by the door: the music on or off and how loud, for whoever turns it and nobody else. It is
// the same volume as the music's in the settings.
import * as THREE from 'three';
import { getVolume, setVolume } from '../../audio/volumes.js';
import { button, make } from '../../progress/ui.js';
import { CHROME, DARK, GOLD, WOOD, glow, lit, paint, type Kit } from './kit.js';
import { neon } from './paint.js';
import { live, type Offer } from './play.js';

const TUBES = ['#ff3d6e', '#ffb52e', '#46ff88', '#39d5ff', '#a56bff'];

export function slider(words: string, value: number, turned: (to: number) => void): HTMLLabelElement {
  const row = make('label', 'cs-3d-slide');
  const range = make('input');
  range.type = 'range';
  range.min = '0';
  range.max = '100';
  range.value = String(value);
  const said = make('b', '', `${value}%`);
  range.addEventListener('input', () => {
    said.textContent = `${range.value}%`;
    turned(Number(range.value));
  });
  row.append(make('span', '', words), range, said);
  return row;
}

export function jukebox(kit: Kit, offer: Offer): (t: number) => void {
  /** The front's outline: straight sides under a round top. */
  const arch = (r: number, foot: number, top: number): THREE.Shape => {
    const shape = new THREE.Shape();
    shape.moveTo(-r, foot);
    shape.lineTo(-r, top);
    shape.absarc(0, top, r, Math.PI, 0, true);
    shape.lineTo(r, foot);
    shape.closePath();
    return shape;
  };
  const solid = (r: number, foot: number, top: number, deep: number, material: THREE.Material, z: number): THREE.Mesh =>
    kit.mesh(new THREE.ExtrudeGeometry(arch(r, foot, top), { depth: deep, bevelThickness: 0.02, bevelSize: 0.02, bevelSegments: 2, curveSegments: 28 }), material, 0, 0, z);
  solid(0.66, 0.06, 1.25, 0.6, WOOD, -0.4);
  solid(0.5, 0.95, 1.25, 0.03, DARK, 0.21);
  // The tubes of light round it, each colour going round in turn.
  const tubes = TUBES.map((colour, i) => {
    const r = 0.635 - i * 0.03;
    const path = new THREE.CurvePath<THREE.Vector3>();
    path.add(new THREE.LineCurve3(new THREE.Vector3(-r, 0.2, 0), new THREE.Vector3(-r, 1.25, 0)));
    path.add(new THREE.CatmullRomCurve3(Array.from({ length: 21 }, (_, k) => new THREE.Vector3(-Math.cos((k / 20) * Math.PI) * r, 1.25 + Math.sin((k / 20) * Math.PI) * r, 0))));
    path.add(new THREE.LineCurve3(new THREE.Vector3(r, 1.25, 0), new THREE.Vector3(r, 0.2, 0)));
    const material = new THREE.MeshStandardMaterial({ color: colour, emissive: colour, emissiveIntensity: 1 });
    live(kit.mesh(new THREE.TubeGeometry(path, 90, 0.014, 8), material, 0, 0, 0.24));
    return material;
  });
  // The record under its glass, turning while there is music.
  const record = live(kit.mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.015, 40).rotateX(Math.PI / 2), DARK, 0, 1.32, 0.255));
  const grooves = [0.33, 0.28, 0.23].map((r) => new THREE.TorusGeometry(r, 0.004, 4, 48));
  for (const g of grooves) record.add(new THREE.Mesh(g, CHROME));
  const paper = new THREE.Mesh(new THREE.CircleGeometry(0.14, 30), paint('#e8364f', 0.5));
  paper.position.z = 0.012;
  record.add(paper);
  const mark = new THREE.Mesh(new THREE.PlaneGeometry(0.05, 0.1), paint('#ffe58a', 0.5));
  mark.position.set(0, 0.08, 0.014);
  record.add(mark);
  const arm = kit.box(0.018, 0.34, 0.02, CHROME, 0.33, 1.5, 0.29);
  arm.rotation.z = -0.6;
  kit.plane(1, 0.2, lit(neon('JUKEBOX', '#ffd23f', 5), 1), 0, 0.83, 0.245);
  // The grille.
  for (let i = -4; i <= 4; i++) kit.box(0.03, 0.46, 0.02, GOLD, i * 0.1, 0.42, 0.235);
  kit.box(0.94, 0.03, 0.04, GOLD, 0, 0.68, 0.235);
  kit.box(1.4, 0.08, 0.7, GOLD, 0, 0.04, -0.08);
  for (const [i, colour] of TUBES.entries()) kit.cylinder(0.028, 0.028, 0.03, glow(colour, 1.4), -0.2 + i * 0.1, 0.72, 0.25, 14).rotation.x = Math.PI / 2;

  const on = (): boolean => !getVolume('music').muted && getVolume('music').level > 0;
  offer({
    show() {},
    move(dt) {
      if (on()) record.rotation.z -= dt * 3.4;
    },
    sit(host) {
      const panel = make('div', 'cs-3d-set');
      const draw = (): void => {
        const { level, muted } = getVolume('music');
        const box = make('div', 'cs-3d-set-box');
        const power = button('st-btn cs-3d-power', muted ? 'Turn the music on' : 'Turn the music off', () => {
          setVolume('music', muted ? { muted: false, level: level || 40 } : { muted: true });
          draw();
        });
        box.append(make('b', 'cs-3d-set-title', muted ? 'The music is off' : 'The music is on'), power, slider('Volume', level, (to) => {
          setVolume('music', { level: to, muted: false });
          if (muted) draw();
        }), make('small', '', 'The same music volume as in your settings. Only you hear the change.'));
        if (getVolume('master').muted) {
          box.append(make('small', '', 'Your sound settings have everything muted.'), button('st-btn', 'Unmute it', () => {
            setVolume('master', { muted: false });
            draw();
          }));
        }
        panel.replaceChildren(box);
      };
      draw();
      return {
        panel,
        view() {
          const high = Math.max(2.1 / (1 - host.below()), 2 / host.aspect());
          const y = 1.02 - (high * host.below()) / 2;
          return { from: new THREE.Vector3(0, y, 0.24 + high / 2 / Math.tan(Math.PI / 8)), to: new THREE.Vector3(0, y, 0.24) };
        },
        stand: () => ({ x: 0, z: 1.2, yaw: 0 }),
        close: () => {},
      };
    },
  });
  return (t) => tubes.forEach((m, i) => void (m.emissiveIntensity = on() ? 0.35 + 0.65 * Math.max(0, Math.sin(t * 3 - i * 0.9)) : 0.12));
}
