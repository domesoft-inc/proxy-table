// The casino floor, walked in first person: the hall drawn in 3D, the keys and the mouse, and the
// others there (link.ts). Some machines are played where they stand (play.ts); the others open their
// game over the floor. Leaving the game puts you back where you stood.
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { measureOf, scoreCard, type FloorWalker } from '@proxytable/shared';
import '../casino.css';
import './floor.css';
import { getPref, setPref } from '../../prefs.js';
import { myPlayerId, onProfile, profile } from '../../progress/profile.js';
import { button, make } from '../../progress/ui.js';
import { toggleFullScreen } from '../../ui/fullScreen.js';
import { motionLevel } from '../../ui/motion.js';
import { isSettingsOpen, openSettings } from '../../ui/settingsDialog.js';
import { BOARD, recordOf, type Choice } from '../games.js';
import { n } from '../room.js';
import { numberOf } from './human/look.js';
import { joinFloor } from './link.js';
import { playerKey } from './monitors.js';
import { Mouse } from './mouse.js';
import { Peek } from './peek.js';
import { clear, Crowd } from './people.js';
import { DOORWAY, facing, hasRoom, OPEN, placeFor, SITS, STATIONS, walk, type Spot, type Station } from './plan.js';
import { FOV, NEAR, type Host, type Played, type Stand, type Stool } from './play.js';
import { Shows } from './shows.js';
import type { Tv } from './tv.js';
import { later } from './later.js';
import { warmUp } from './warm.js';
import { buildWorld } from './world.js';

const EYES = 1.66;
const WIDE = 70;
/** Seconds it takes to stand up from a machine. */
const RISE = 0.45;
/** Never closer to the carpet than this. */
const LOWEST = 0.3;
const UP = new THREE.Vector3(0, 1, 0);
/** The picture without its smooth edges and its glow, for a computer that finds the hall heavy. */
const LIGHT = 'casino.light';
const WALK = 3.6;
const RUN = 6.4;
/** What stands here that is no game, and what E does there. */
const THINGS = [
  { kind: 'tv', name: 'TV', about: 'Pick a YouTube video for everyone here.', ask: 'Put on a video' },
  { kind: 'jukebox', name: 'The jukebox', about: 'Turn the music up, down or off, just for you.', ask: 'Use the jukebox' },
];
const GAMES = new Map<string, Pick<Choice, 'kind' | 'name' | 'about' | 'stats'> & { ask?: string; open?: Choice['open'] }>([...BOARD.flatMap((s) => s.games), ...THINGS].map((g) => [g.kind, g]));

/** The keys that walk, by where they are on the keyboard. */
const KEYS: Readonly<Record<string, 'ahead' | 'back' | 'left' | 'right' | 'turnLeft' | 'turnRight' | 'run'>> = {
  KeyW: 'ahead', ArrowUp: 'ahead', KeyS: 'back', ArrowDown: 'back', KeyA: 'left', KeyD: 'right',
  ArrowLeft: 'turnLeft', ArrowRight: 'turnRight', ShiftLeft: 'run', ShiftRight: 'run',
};

function myName(): string {
  try {
    return localStorage.getItem('proxytable:name')?.trim().slice(0, 24) || 'Guest';
  } catch {
    return 'Guest';
  }
}

/** Your figure's number. It goes by the id of the profile, which is made once and never changes, and does not tell what that id is. */
function myLook(): number | undefined {
  const id = myPlayerId();
  return id === undefined ? undefined : numberOf(id);
}

/** `list` opens the games as a list instead. */
export async function openFloor(root: HTMLElement, onClose: () => void, list: () => void): Promise<void> {
  const page = make('div', 'cs-3d');
  const wait = make('p', 'cs-3d-wait', 'Opening the doors…');
  page.append(wait);
  root.append(page);
  const canvas = make('canvas');
  const renderer = new THREE.WebGLRenderer({ canvas, powerPreference: 'high-performance' });
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  // Nothing that casts one moves far: the shadows are painted once.
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;
  const world = await buildWorld(renderer, (kind) => (GAMES.get(kind)?.open ? GAMES.get(kind)!.name : undefined));
  // The casino was closed while it was built.
  if (!page.isConnected) {
    for (const { stand } of world.stands.values()) (stand as Partial<Tv>).close?.();
    clear(world.scene);
    return renderer.dispose();
  }
  const crowd = new Crowd((kind) => (GAMES.get(kind)?.open ? GAMES.get(kind)!.name : undefined), (kind) => SITS.has(kind));
  world.scene.add(crowd.group);
  const camera = new THREE.PerspectiveCamera(WIDE, 1, NEAR, 115);
  camera.rotation.order = 'YXZ';
  let light = getPref(LIGHT, false);
  const canvasOf = (): THREE.WebGLRenderTarget => new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: light ? 0 : 4 });
  const composer = new EffectComposer(renderer, canvasOf());
  composer.addPass(new RenderPass(world.scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.22, 0.5, 0.95);
  // A lamp mirrored in polished metal is a point thousands of times as bright as a sign: left so, it
  // would glow over half the picture.
  bloom.materialHighPassFilter.fragmentShader = bloom.materialHighPassFilter.fragmentShader.replace('65504.0', '3.0');
  // The glow leaves the picture as open as it is: the TV shows through it (tv.ts).
  Object.assign(bloom.blendMaterial, { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor });
  bloom.enabled = !light;
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  // ---- you
  const you: Spot & { pitch: number } = { ...DOORWAY, pitch: 0 };
  let playing: string | null = null;
  /** The machine you play at where it stands. */
  let seated: { game: Played; group: THREE.Group; station: Station; stand: Stand; /** See `placeFor`. */ place: number | null; left(): void } | null = null;
  let rising = 0;
  const held = new Set<string>();
  const speed = { x: 0, z: 0 };
  let step = 0;
  let near: Station | null = null;

  // ---- what is written over the picture
  const purse = make('div', 'cs-3d-purse');
  const people = make('p', 'cs-3d-people');
  const prompt = button('cs-3d-prompt', '', () => use());
  prompt.hidden = true;
  const help = make('p', 'cs-3d-help', 'W A S D to walk, Shift to run, E to play, Z to zoom. The mouse looks around: click if it does not. Esc for the menu.');
  const hint = make('p', 'cs-3d-hint');
  page.append(canvas, make('i', 'cs-3d-dot'), people, purse, prompt, help, wait);

  const say = (): void => {
    const { rolls, scratchCards } = profile();
    const cards = scratchCards?.length ?? 0;
    purse.replaceChildren(make('b', '', `${n(rolls - (seated?.game.hidden?.() ?? 0))} Pizza Rolls`), make('span', '', `${n(cards)} scratch card${cards === 1 ? '' : 's'}`));
  };
  const count = (): void => {
    const others = crowd.size;
    people.textContent = !link.together ? 'No game server: you are here alone' : others ? `${others} other${others === 1 ? '' : 's'} here` : 'Nobody else is here yet';
  };
  /** Shows what another plays at a machine, unless you play at it yourself. */
  const watching = (at: number, look: object | null): void => {
    const station = STATIONS[at];
    const stand = station && world.stands.get(station)?.stand;
    if (stand && seated?.station !== station) stand.show(look);
    stand?.others?.(shows.all(at).filter((l) => l !== look || seated?.station === station));
    if (station && station === near) ask();
  };
  const shows = new Shows(watching);
  const tvs = STATIONS.filter((s) => s.kind === 'tv').map((place) => ({ place, set: world.stands.get(place)!.stand as Tv }));
  const link = joinFloor(myName(), myLook(), () => you, crowd, shows, () => count(), (at, msg) => {
    if (seated && STATIONS[at] === seated.station) seated.game.heard?.(msg);
  }, (video, which) => tvs[which]?.set.hear(video), (walker, card) => world.monitors.put(playerKey(walker.name, walker.look), walker.name, card));
  tvs.forEach(({ set }, which) => set.hang(page, canvas, (video, on) => link.tv(which, video, on)));
  let told = '';
  /** Your own numbers, for the monitors here and at the others'. Money waits until you get up, or it would tell how a spin ends. */
  const score = (): void => {
    if (playing && measureOf(playing) === 'money') return;
    const card = scoreCard(profile(), Date.now());
    const now = JSON.stringify(card);
    if (now === told) return;
    told = now;
    world.monitors.mine(myName(), card);
    link.scores(card);
  };
  const offProfile = onProfile(() => {
    say();
    score();
  });
  say();
  score();
  count();

  // ---- looking and walking
  function look(dx: number, dy: number): void {
    const pace = 0.0023 / zoom;
    you.yaw -= dx * pace;
    you.pitch = Math.min(1.2, Math.max(-1.2, you.pitch - dy * pace));
  }
  const on = new AbortController();
  const heard = { signal: on.signal };
  const mouse = new Mouse(canvas, () => ready && !playing && !paused(), () => {
    // Esc lets go of the mouse, and the browser keeps that press to itself.
    if (!playing) pause();
  }, on.signal);
  canvas.addEventListener('click', () => {
    if (!seated) mouse.click(use);
  }, heard);
  // At a machine the pointer is a hand, not a look around.
  const hand = new THREE.Vector2();
  const ray = new THREE.Raycaster();
  const aimed = (): THREE.Raycaster => {
    ray.setFromCamera(hand, camera);
    return ray;
  };
  function reach(e: PointerEvent): void {
    const box = canvas.getBoundingClientRect();
    hand.set(((e.clientX - box.left) / box.width) * 2 - 1, 1 - ((e.clientY - box.top) / box.height) * 2);
  }
  const peek = new Peek();
  /** Z looks twice as near. At a machine what the pointer is on stays under it, so that moving it goes all over the picture. */
  let closer = false;
  let zoom = 1;
  function magnify(dt: number): void {
    const to = closer ? 2 : 1;
    if (zoom === 1 && to === 1) return;
    zoom = Math.abs(zoom - to) < 0.004 || motionLevel() === 'off' ? to : zoom + (to - zoom) * (1 - Math.exp(-dt * 14));
    if (zoom === 1) return camera.clearViewOffset();
    const [w, h] = [page.clientWidth || 1, page.clientHeight || 1];
    const [x, y] = seated ? [hand.x, hand.y] : [0, 0];
    camera.setViewOffset(w, h, ((w - w / zoom) * (x + 1)) / 2, ((h - h / zoom) * (1 - y)) / 2, w / zoom, h / zoom);
  }
  canvas.addEventListener('pointerdown', (e) => {
    if (!seated) return;
    reach(e);
    canvas.setPointerCapture?.(e.pointerId);
    (document.activeElement as HTMLElement | null)?.blur?.();
    if (!peek.press(e, seated.game)) seated.game.press?.(e);
  }, heard);
  for (const end of ['pointerup', 'pointercancel'] as const) canvas.addEventListener(end, (e) => {
    const was = peek.release();
    if (was && (!was.click || end === 'pointercancel')) return;
    if (was) seated?.game.press?.(was.click!);
    seated?.game.release?.(e);
  }, heard);
  canvas.addEventListener('contextmenu', (e) => e.preventDefault(), heard);
  canvas.addEventListener('wheel', (e) => {
    if (!seated) return;
    e.preventDefault();
    seated.game.orbit ? peek.wheel(e) : seated.game.wheel?.(e);
  }, { ...heard, passive: false });
  addEventListener('pointermove', (e) => {
    if (seated) {
      if (peek.move(e, seated.game)) return;
      if (e.target !== canvas) return;
      reach(e);
      return seated.game.point?.(e);
    }
    if (playing || paused()) return;
    if (mouse.free && (!(e.buttons & 1) || e.target !== canvas)) return;
    look(e.movementX, e.movementY);
  }, heard);
  // Ahead of the app's own keys, which would act on the screen under this one.
  addEventListener('keydown', (e) => {
    // The settings lie over the menu, and hear their own keys.
    if ((playing && !seated) || isSettingsOpen()) return;
    if (!ready) {
      // Behind the message there is only the way back.
      e.stopPropagation();
      if (e.code !== 'Escape') return;
      e.preventDefault();
      return close(onClose);
    }
    // A prize on the screen is taken first.
    const prize = root.querySelector<HTMLElement>('.cs-win button');
    if (e.code === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      if (e.repeat) return;
      if (prize) prize.click();
      // The press that let go of the mouse has opened it already.
      else if (!paused()) pause();
      else if (performance.now() - opened > 300) resume();
      return;
    }
    // The menu's own buttons still hear Tab, Enter and Space.
    if (paused()) return e.stopPropagation();
    if (seated?.game.claims?.(e.code) && !e.metaKey) {
      seated.game.held?.add(e.code);
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    if (e.code === 'KeyZ' && !e.ctrlKey && !e.altKey && !e.metaKey && !(e.target instanceof HTMLInputElement && e.target.type !== 'range')) {
      if (!e.repeat) closer = !closer;
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    if (seated && !(e.target instanceof HTMLInputElement && e.target.type !== 'range')) {
      if (e.code === 'KeyE' && !e.ctrlKey && !e.altKey && !e.metaKey) {
        if (!e.repeat) prize ? prize.click() : standUp();
      }
      else if (seated.game.held && !e.ctrlKey && !e.altKey && !e.metaKey && (KEYS[e.code] || (e.code === 'Space' && !(e.target instanceof HTMLButtonElement)))) seated.game.held.add(e.code);
      else if (e.ctrlKey || e.altKey || e.metaKey || e.repeat || e.target instanceof HTMLSelectElement || !seated.game.key?.(e.code)) return;
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    if (playing || e.ctrlKey || e.altKey || e.metaKey) return;
    const way = KEYS[e.code];
    if (way) {
      held.add(way);
      // The browser may have refused the mouse when the doors opened, for want of a click or a key.
      if (!e.repeat && mouse.free) mouse.take();
    }
    else if (e.code === 'KeyE' && !e.repeat) use();
    else return;
    e.preventDefault();
    e.stopPropagation();
    help.classList.add('read');
  }, { ...heard, capture: true });
  addEventListener('keyup', (e) => {
    held.delete(KEYS[e.code] ?? '');
    seated?.game.held?.delete(e.code);
  }, { ...heard, capture: true });
  addEventListener('blur', () => {
    held.clear();
    seated?.game.held?.clear();
  }, heard);

  // ---- the menu
  const menu = make('div', 'cs-3d-menu');
  let opened = 0;
  const paused = (): boolean => menu.isConnected;
  function pause(): void {
    if (paused()) return;
    opened = performance.now();
    held.clear();
    seated?.game.held?.clear();
    peek.drop();
    mouse.letGo();
    const box = make('div', 'cs-3d-menu-box');
    const say = (): string => (light ? 'Picture: lighter, for a slow computer' : 'Picture: full');
    const lighter = button('st-btn', say(), () => {
      setLight(!light);
      lighter.textContent = say();
    });
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-label', 'Menu');
    const go = button('cs-3d-menu-go', seated ? 'Back to the game' : 'Back to the casino', () => resume());
    const keys = make('dl');
    for (const [key, what] of seated
      ? [['E', 'Leave the game'], ['Z', 'Look twice as near'], ...(seated.game.key ? [['V', 'Change the view']] : []), ['Right-click, held', 'Turn the view around the game'], ...(seated.game.orbit ? [['Mouse wheel', 'Nearer or farther']] : []), ['F11', 'Full screen']]
      : [['W A S D', 'Walk'], ['Shift', 'Run'], ['Mouse', 'Look around'], ['E', 'Play what you stand at'], ['Z', 'Look twice as near'], ['F11', 'Full screen']]) keys.append(make('dt', '', key!), make('dd', '', what!));
    box.append(
      make('h2', 'cs-neon', 'Casino'), go,
      ...(seated ? [button('st-btn', 'Leave the game', () => { resume(); standUp(); })] : []),
      button('st-btn', 'Games list', () => close(list)),
      button('st-btn', 'Settings', () => openSettings()),
      button('st-btn', 'Full screen', () => void toggleFullScreen().catch(() => {})),
      lighter,
      button('st-btn', 'Leave the casino', () => close(onClose)),
      keys,
    );
    menu.replaceChildren(box);
    page.append(menu);
    go.focus();
  }
  function resume(): void {
    menu.remove();
    if (!seated) mouse.take();
  }

  /** Who has a machine to themselves, or nothing when you can play at it. */
  function taken(station: Station): string | null {
    const at = STATIONS.indexOf(station);
    const there = shows.who(at);
    return hasRoom(station.kind, there.length, shows.at(at)?.table !== undefined) ? null : there.map((id) => crowd.name(id) ?? 'Someone').join(' and ');
  }

  function use(): void {
    if (!near || playing) return;
    if (near.kind === 'exit') return close(onClose);
    const game = GAMES.get(near.kind);
    if (!game || taken(near)) return;
    playing = game.kind;
    held.clear();
    mouse.letGo();
    const seat = world.stands.get(near);
    if (seat) return sitDown(near, seat);
    link.tell(you, playing);
    page.remove();
    game.open!(root, () => {
      playing = null;
      root.append(page);
      say();
      score();
      ask();
      last = performance.now();
      frame = requestAnimationFrame(draw);
      mouse.take();
    });
  }

  function sitDown(station: Station, { group, stand }: { group: THREE.Group; stand: Stand }): void {
    group.updateMatrixWorld(true);
    const back = group.matrixWorld.clone().invert();
    const at = STATIONS.indexOf(station);
    // What is still on its way when you get up changes the machine no more.
    let here = true;
    const host: Host = {
      on: (mesh) => aimed().intersectObject(mesh, false)[0] ?? null,
      pick: (things) => aimed().intersectObjects(things, true)[0] ?? null,
      sight: () => aimed().ray.clone().applyMatrix4(back),
      aspect: () => camera.aspect,
      below: () => covered,
      show(look, mine) {
        if (!here) return;
        stand.show(mine ?? look);
        link.show(at, look);
      },
      spin: () => here && link.spin(at),
      here: () => shows.at(at),
      purse: say,
      turned: () => peek.yaw,
    };
    const game = stand.sit(host);
    game.panel.classList.add('cs-3d-game');
    seated = { game, group, station, stand, place: null, left: () => void (here = false) };
    speed.x = speed.z = 0;
    page.classList.add('seated');
    hint.textContent = `E to leave · Z to zoom · ${game.key ? 'V for another view · ' : ''}hold right-click to ${game.orbit ? 'look all around it' : 'turn the view'} · Esc for the menu`;
    page.append(hint, game.panel);
    say();
  }

  function standUp(): void {
    if (!seated) return;
    const { game, station, left } = seated;
    left();
    seated = null;
    playing = null;
    rising = RISE;
    game.close();
    const at = STATIONS.indexOf(station);
    link.show(at, null);
    watching(at, shows.at(at));
    game.panel.remove();
    hint.remove();
    peek.reset();
    page.classList.remove('seated');
    closer = false;
    crowd.makeWay(null);
    say();
    score();
    ask();
    mouse.take();
  }

  /** Where the camera is going, and how far of the way it gets in this frame. */
  const goal = new THREE.PerspectiveCamera();
  goal.rotation.order = 'YXZ';
  function glide(part: number, fov: number, near = NEAR): void {
    camera.position.lerp(goal.position, part);
    camera.quaternion.slerp(goal.quaternion, part);
    if (Math.abs(camera.fov - fov) > 0.01 || Math.abs(camera.near - near) > 0.005) {
      camera.fov += (fov - camera.fov) * part;
      camera.near += (near - camera.near) * part;
      camera.updateProjectionMatrix();
    }
  }

  /** The words for what you are standing at. */
  function ask(): void {
    const game = near && GAMES.get(near.kind);
    prompt.hidden = !near;
    if (!near) return;
    const key = make('kbd', '', 'E');
    const words = make('span');
    const by = near && taken(near);
    // At an open table you sit down beside whoever is there.
    const waiting = near && (OPEN.has(near.kind) ? shows.who(STATIONS.indexOf(near)).length > 0 : shows.at(STATIONS.indexOf(near))?.table !== undefined);
    if (game && by) words.append(make('b', '', game.name), make('span', '', `${by} ${by.includes(' and ') ? 'are' : 'is'} playing here. Watch, or play it from the Games list.`));
    else if (game) {
      words.append(make('b', '', game.ask ?? (waiting ? `Join ${shows.who(STATIONS.indexOf(near!)).map((id) => crowd.name(id) ?? 'someone').join(' and ')} at ${game.name}` : `Play ${game.name}`)), make('span', '', game.about));
      const record = recordOf(game);
      if (record) words.append(make('small', '', record));
    } else words.append(make('b', '', 'Leave the casino'));
    prompt.replaceChildren(...(by ? [] : [key]), words);
  }

  // ---- drawing
  const sharpest = (): number => Math.min(devicePixelRatio || 1, light ? 1 : 1.5);
  let sharp = sharpest();
  function setLight(to: boolean): void {
    light = to;
    setPref(LIGHT, to || undefined);
    bloom.enabled = !light;
    composer.reset(canvasOf());
    sharp = sharpest();
    size();
  }
  function size(): void {
    const w = page.clientWidth || 1;
    const h = page.clientHeight || 1;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(sharp);
    renderer.setSize(w, h, false);
    composer.setPixelRatio(sharp);
    composer.setSize(w, h);
  }
  const watch = new ResizeObserver(size);
  watch.observe(page);
  size();

  let last = performance.now();
  let frame = 0;
  let closed = false;
  /** The hall has been drawn once: before that there is nothing to walk in. */
  let ready = false;
  const begin = (): void => {
    // The shadows are painted with the first picture, of everything there is.
    if (closed) return;
    world.look();
    composer.render(0);
    wait.remove();
    last = performance.now();
    ready = true;
    mouse.take();
    frame = requestAnimationFrame(draw);
  };
  const soon = later();
  // Once the message can be read.
  requestAnimationFrame(() => setTimeout(() => {
    if (closed) return;
    void warmUp(renderer, world.scene, soon, camera, composer.renderTarget1, () => closed)
      // Without it the hall only stands still for a while at first.
      .catch((error: unknown) => console.warn('The hall could not be made ready beforehand.', error))
      .then(begin);
  }, 0));
  /** Frames and their time since the last look at how fast this machine draws. */
  let frames = 0;
  let spent = 0;

  function draw(now: number): void {
    if (playing && !seated) return;
    frame = requestAnimationFrame(draw);
    const real = (now - last) / 1000;
    last = now;
    const dt = Math.min(0.1, Math.max(0, real));

    if (seated) lookAtGame(dt);
    else wander(dt);
    magnify(dt);
    if (seated) {
      const { spot, place } = besideIt(seated);
      link.tell(spot, playing, place);
    } else link.tell(you, playing);
    for (const [at, { stand }] of world.stands) stand.move?.(dt, Math.hypot(at.x - you.x, at.z - you.z));
    crowd.move(dt);
    world.move(motionLevel() === 'off' ? 0 : now / 1000);
    world.monitors.draw(dt);
    world.look(camera);
    composer.render(dt);
    sound();
    keepUp(real);
  }

  /** The TVs. The hall's loudspeakers play the one put on last, lower where you stand right before another. */
  function sound(): void {
    const all = tvs.map(({ place, set }) => ({ set, began: set.began(), away: Math.hypot(place.x - camera.position.x, place.z - camera.position.z) }));
    const last = all.reduce<(typeof all)[number] | null>((best, it) => (it.began !== null && (!best || it.began > best.began!) ? it : best), null);
    for (const it of all) it.set.draw(camera, it.away, it !== last ? 0 : all.some((o) => o !== it && o.began !== null && o.away < 9) ? 0.2 : 1);
  }

  /** Where the others see you while you play. */
  function besideIt(here: NonNullable<typeof seated>): { spot: Spot; place?: FloorWalker['place'] } {
    const { game, group } = here;
    const inHall = ({ x, z, yaw }: Stool): Spot => {
      const at = group.localToWorld(new THREE.Vector3(x, 0, z));
      return { x: at.x, z: at.z, yaw: yaw + group.rotation.y };
    };
    const want = game.stand();
    if (want.own) return { spot: inHall(want), place: 'own' };
    const places = want.waits ? [want] : [want, ...(game.spare ?? [])];
    const { at, spot } = placeFor(places.map(inHall), crowd.placed(), link.me, here.place);
    here.place = at;
    return { spot, ...(want.waits || at >= places.length ? { place: 'stands' } : {}) };
  }

  /** How much of the picture the game's panel covers, measured now and then. */
  let covered = 0.2;
  let measured = 0;
  function lookAtGame(dt: number): void {
    const { game, group } = seated!;
    measured -= dt;
    if (measured <= 0) {
      measured = 0.25;
      const now = Math.min(0.5, (game.panel.offsetHeight + 24) / Math.max(1, page.clientHeight));
      // A line more or less does not move the camera.
      if (Math.abs(now - covered) > 0.025) covered = now;
    }
    game.move?.(dt);
    const view = peek.turn(game.view(), game.orbit);
    goal.up.copy(view.up ?? UP).applyQuaternion(group.quaternion);
    goal.position.copy(group.localToWorld(view.from.clone()));
    goal.position.y = Math.max(LOWEST, goal.position.y);
    goal.lookAt(group.localToWorld(view.to.clone()));
    peek.settle(dt, game);
    glide(motionLevel() === 'off' ? 1 : 1 - Math.exp(-dt * (peek.held ? 18 : 6)), view.fov ?? FOV, peek.held ? NEAR : view.near);
    crowd.makeWay(goal.position, seated!.station);
  }

  function wander(dt: number): void {
    // Where the keys want to go, reached and left softly.
    const has = (way: string): number => (held.has(way) ? 1 : 0);
    you.yaw += (has('turnLeft') - has('turnRight')) * dt * 2.2;
    const ahead = has('ahead') - has('back');
    const side = has('right') - has('left');
    const pace = (held.has('run') ? RUN : WALK) / Math.max(1, Math.hypot(ahead, side));
    const sin = Math.sin(you.yaw);
    const cos = Math.cos(you.yaw);
    const soft = Math.min(1, dt * 11);
    speed.x += ((-sin * ahead + cos * side) * pace - speed.x) * soft;
    speed.z += ((-cos * ahead - sin * side) * pace - speed.z) * soft;
    const to = walk(you, speed.x * dt, speed.z * dt);
    const went = Math.hypot(to.x - you.x, to.z - you.z);
    you.x = to.x;
    you.z = to.z;
    step += went * 2.1;
    const bob = motionLevel() === 'full' && went > 0.001 ? Math.sin(step * 2) * 0.022 : 0;
    goal.position.set(you.x, EYES + bob, you.z);
    goal.rotation.set(you.pitch, you.yaw, 0);
    // Standing up from a machine takes a moment; otherwise you are where you are.
    glide(rising > dt && motionLevel() !== 'off' ? dt / rising : 1, WIDE);
    rising = Math.max(0, rising - dt);

    const there = facing(you);
    if (there !== near) {
      near = there;
      ask();
    }
  }

  function keepUp(real: number): void {
    // A machine that cannot keep up draws fewer dots, then does without the glow.
    if (real < 0.25) {
      frames++;
      spent += real;
    }
    if (spent > 2) {
      // Under 30 a second, which some screens and windows are held to however fast the machine.
      const slow = spent / frames > 1 / 24;
      frames = spent = 0;
      if (slow && sharp > 0.75) {
        sharp = Math.max(0.75, sharp - 0.25);
        size();
      } else if (slow) bloom.enabled = false;
    }
  }

  function close(then: () => void): void {
    closed = true;
    seated?.left();
    seated?.game.close();
    seated = null;
    cancelAnimationFrame(frame);
    on.abort();
    offProfile();
    watch.disconnect();
    if (!mouse.free) document.exitPointerLock();
    for (const { set } of tvs) set.close();
    link.close();
    crowd.empty();
    clear(world.scene);
    clear(soon);
    world.scene.environment?.dispose();
    composer.dispose();
    renderer.dispose();
    page.remove();
    then();
  }
}
