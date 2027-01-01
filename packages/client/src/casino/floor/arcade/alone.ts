// One machine or table by itself, for who opens it from the Games list instead of walking up to it.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import '../floor.css';
import { button, make } from '../../../progress/ui.js';
import { chase, make3d, paint } from '../kit.js';
import { Peek } from '../peek.js';
import { clear } from '../people.js';
import { FOV, NEAR, type Host, type Stand } from '../play.js';
import { buildMachine } from '../machines.js';
import { STATIONS } from '../plan.js';
import { TABLES } from '../../tables/index.js';

const KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space']);

export function openAlone(root: HTMLElement, onClose: () => void, kind: string): void {
  const page = make('div', 'pg-page cs-scene cs-arcade-alone');
  const canvas = make('canvas');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#0a0414');
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.45;
  pmrem.dispose();
  // White boards and cards want less light than a dark machine.
  const table = TABLES.has(kind);
  scene.add(new THREE.HemisphereLight('#ffe8d8', '#3a1a50', table ? 0.6 : 1.1));
  const lamp = new THREE.PointLight('#ffd9b0', table ? 13 : 40, 20, 1.6);
  lamp.position.set(1.5, 4.5, 3.5);
  scene.add(lamp);
  const room = make3d(scene);
  room.plane(30, 30, paint('#1c1034', 0.5), 0, 0, 0).rotation.x = -Math.PI / 2;
  room.plane(30, 12, paint('#160b2a', 0.8), 0, 6, -2.6);
  const group = new THREE.Group();
  scene.add(group);
  let stand: Stand | undefined;
  const station = STATIONS.find((s) => s.kind === kind);
  if (station) buildMachine(station, group, 0, (it) => void (stand = it));
  if (!stand) return onClose();
  const machine = stand;

  const camera = new THREE.PerspectiveCamera(FOV, 1, NEAR, 100);
  const hand = new THREE.Vector2();
  const ray = new THREE.Raycaster();
  const aimed = (): THREE.Raycaster => {
    ray.setFromCamera(hand, camera);
    return ray;
  };
  let covered = 0.2;
  const host: Host = {
    on: (mesh) => aimed().intersectObject(mesh, false)[0] ?? null,
    pick: (things) => aimed().intersectObjects(things, true)[0] ?? null,
    sight: () => aimed().ray.clone(),
    aspect: () => camera.aspect,
    below: () => covered,
    show: (look, mine) => machine.show(mine ?? look),
    spin: () => false,
    here: () => null,
    purse: () => {},
    turned: () => peek.yaw,
  };
  const peek = new Peek();
  const game = machine.sit(host);
  game.panel.classList.add('cs-3d-game');
  const on = new AbortController();
  const heard = { signal: on.signal };
  const leave = (): void => {
    cancelAnimationFrame(frame);
    on.abort();
    watch.disconnect();
    game.close();
    clear(scene);
    scene.environment?.dispose();
    renderer.dispose();
    page.remove();
    onClose();
  };
  page.append(canvas, button('st-btn', '← Back', leave), game.panel);
  root.append(page);

  const reach = (e: PointerEvent): void => {
    const box = canvas.getBoundingClientRect();
    hand.set(((e.clientX - box.left) / box.width) * 2 - 1, 1 - ((e.clientY - box.top) / box.height) * 2);
  };
  canvas.addEventListener('pointermove', (e) => {
    if (peek.move(e, game)) return;
    reach(e);
    game.point?.(e);
  }, heard);
  canvas.addEventListener('pointerdown', (e) => {
    reach(e);
    canvas.setPointerCapture?.(e.pointerId);
    (document.activeElement as HTMLElement | null)?.blur?.();
    if (!peek.press(e, game)) game.press?.(e);
  }, heard);
  for (const end of ['pointerup', 'pointercancel'] as const) canvas.addEventListener(end, (e) => {
    const was = peek.release();
    if (was && (!was.click || end === 'pointercancel')) return;
    if (was) game.press?.(was.click!);
    game.release?.(e);
  }, heard);
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    game.orbit ? peek.wheel(e) : game.wheel?.(e);
  }, { ...heard, passive: false });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault(), heard);
  addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    if (!e.repeat && !(e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) && game.key?.(e.code)) {
      e.preventDefault();
      return e.stopPropagation();
    }
    if (!KEYS.has(e.code) || !game.held) return;
    if (e.code === 'Space' && e.target instanceof HTMLButtonElement) return;
    game.held.add(e.code);
    e.preventDefault();
    e.stopPropagation();
  }, { ...heard, capture: true });
  addEventListener('keyup', (e) => void game.held?.delete(e.code), { ...heard, capture: true });
  addEventListener('blur', () => game.held?.clear(), heard);

  const size = (): void => {
    const w = page.clientWidth || 1;
    const h = page.clientHeight || 1;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.5));
    renderer.setSize(w, h, false);
  };
  const watch = new ResizeObserver(size);
  watch.observe(page);
  size();
  let last = performance.now();
  let measured = 0;
  let frame = requestAnimationFrame(draw);
  function draw(now: number): void {
    frame = requestAnimationFrame(draw);
    const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
    last = now;
    if ((measured -= dt) <= 0) {
      measured = 0.25;
      const high = Math.min(0.5, (game.panel.offsetHeight + 24) / Math.max(1, page.clientHeight));
      if (Math.abs(high - covered) > 0.025) covered = high;
    }
    game.move?.(dt);
    machine.move?.(dt, 0);
    chase(now / 1000);
    const view = peek.turn(game.view(), game.orbit);
    peek.settle(dt, game);
    camera.position.copy(view.from);
    camera.up.copy(view.up ?? new THREE.Vector3(0, 1, 0));
    camera.lookAt(view.to);
    const fov = view.fov ?? FOV;
    const near = view.near ?? NEAR;
    if (fov !== camera.fov || near !== camera.near) {
      camera.fov = fov;
      camera.near = near;
      camera.updateProjectionMatrix();
    }
    renderer.render(scene, camera);
  }
}
