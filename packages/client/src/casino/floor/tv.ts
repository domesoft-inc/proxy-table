// The TV on the wall: a YouTube video that everyone in the hall sees and hears, put on by whoever walks
// up to it. The player is a page of YouTube's own, laid under the 3D picture, which is left open where
// the screen is; so whatever stands before the TV hides it, as it should.
import * as THREE from 'three';
import { CSS3DObject, CSS3DRenderer } from 'three/examples/jsm/renderers/CSS3DRenderer.js';
import { VIDEO_ID, type FloorVideo } from '@proxytable/shared';
import { duckMusic } from '../../audio/musicPlayer.js';
import { getPref, setPref } from '../../prefs.js';
import { button, make } from '../../progress/ui.js';
import { slider } from './jukebox.js';
import { DARK, GOLD, glow, type Kit } from './kit.js';
import { fitText, painted } from './paint.js';
import { live, straightOn, type Offer, type Stand } from './play.js';
import { canSearch, linked, pictureOf, search, type Video } from './youtube.js';

const W = 5.28;
const H = (W * 9) / 16;
/** The player's own size, in its page's dots. */
const DOTS = 1280;
const PLAYER = 'https://www.youtube-nocookie.com';
const VOLUME = 'casino.tv';
/** Metres within which a TV's own sound is as loud as it gets, and from which it is not heard. */
const NEAR = 5;
const FAR = 30;
/** Nearer than this the casino's music makes way for it. */
const HUSH = 18;
/** How loud the hall's loudspeakers play beside the set itself. */
const HALL = 0.85;

const UNTITLED = 'A YouTube video';


export interface Tv extends Stand {
  /** What is on, from the server. */
  hear(video: FloorVideo | null): void;
  /** Lays the player under the picture; `tell` passes on what is put on, false when there is nobody to. */
  hang(page: HTMLElement, canvas: HTMLCanvasElement, tell: (video: { v: string; title: string } | null, on?: string) => boolean): void;
  /** Every frame, once the picture is drawn; `away` is how far you are from it, and `hall` how loud the hall's loudspeakers play it, 0 to 1. */
  draw(camera: THREE.PerspectiveCamera, away: number, hall: number): void;
  /** When what is on began, or null while nothing is. */
  began(): number | null;
  close(): void;
}

/** `name` tells it from the other TV: each has a volume of its own, so that you can turn one down. */
export function tvSet(kit: Kit, name: string, offer: Offer): undefined {
  const key = `${VOLUME}.${name}`;
  const volume = (): number => Math.max(0, Math.min(100, getPref<number>(key, getPref<number>(VOLUME, 60))));
  const y = 2.55;
  kit.box(W + 0.3, H + 0.3, 0.16, DARK, 0, y, -0.14);
  for (const s of [-1, 1]) {
    kit.box(W + 0.36, 0.05, 0.2, GOLD, 0, y + s * (H / 2 + 0.16), -0.12);
    kit.box(0.05, H + 0.36, 0.2, GOLD, s * (W / 2 + 0.16), y, -0.12);
  }
  // Light on the wall behind it.
  kit.box(W + 0.1, H + 0.1, 0.04, glow('#5b7bff', 1.6), 0, y, -0.235);
  // The shelf under it, with a speaker at each end.
  kit.box(W, 0.1, 0.42, DARK, 0, 0.62, -0.04);
  for (const s of [-1, 1]) {
    kit.box(0.5, 0.95, 0.4, DARK, s * (W / 2 - 0.3), 0.48, -0.03);
    for (const [up, r] of [[0.32, 0.17], [0.7, 0.1]] as const) kit.cylinder(r, r, 0.03, GOLD, s * (W / 2 - 0.3), up, 0.18, 24).rotation.x = Math.PI / 2;
  }
  const idle = new THREE.MeshBasicMaterial({
    color: '#d0d0d0',
    map: painted(1024, 576, (g) => {
      const night = g.createLinearGradient(0, 0, 1024, 576);
      night.addColorStop(0, '#1b1040');
      night.addColorStop(1, '#5a1648');
      g.fillStyle = night;
      g.fillRect(0, 0, 1024, 576);
      g.fillStyle = '#ff3355';
      g.beginPath();
      g.roundRect(402, 130, 220, 150, 40);
      g.fill();
      g.fillStyle = '#ffffff';
      g.beginPath();
      g.moveTo(480, 165);
      g.lineTo(480, 245);
      g.lineTo(552, 205);
      g.fill();
      fitText(g, 'Nothing is on', 512, 370, 900, 76);
      g.fillStyle = '#ffd98a';
      fitText(g, 'Walk up and press E to pick a video', 512, 460, 900, 44);
    }),
  });
  /** Clears the picture where it is, down to what lies under the canvas. */
  const open = new THREE.MeshBasicMaterial({ color: '#000000', opacity: 0, transparent: true, blending: THREE.NoBlending, fog: false, depthWrite: true });
  const screen = live(new THREE.Mesh(new THREE.PlaneGeometry(W, H), idle));
  screen.position.set(0, y, -0.055);
  kit.to.add(screen);

  let page: HTMLElement | null = null;
  let tell: (video: { v: string; title: string } | null, on?: string) => boolean = () => false;
  let layer: CSS3DRenderer | null = null;
  const scene = new THREE.Scene();
  let on: FloorVideo | null = null;
  let since = 0;
  let player: HTMLIFrameElement | null = null;
  let object: CSS3DObject | null = null;
  let trouble = '';
  /** Redraws the panel of whoever stands at it. */
  let changed = (): void => {};
  let loud = -1;
  let hushed = false;
  let size = '';
  const done = new AbortController();

  const order = (func: string, ...args: unknown[]): void => player?.contentWindow?.postMessage(JSON.stringify({ event: 'command', func, args }), PLAYER);

  function put(video: FloorVideo | null): void {
    on = video;
    since = performance.now() - (video?.s ?? 0) * 1000;
    trouble = '';
    loud = -1;
    object?.removeFromParent();
    player?.remove();
    player = object = null;
    page?.classList.remove('cs-3d-tv-hand');
    screen.material = video ? open : idle;
    if (video) {
      player = make('iframe');
      const ask = new URLSearchParams({ autoplay: '1', enablejsapi: '1', playsinline: '1', rel: '0', start: String(Math.max(0, video.s)), origin: location.origin });
      player.allow = 'autoplay; encrypted-media; picture-in-picture';
      player.referrerPolicy = 'strict-origin-when-cross-origin';
      player.title = video.title;
      player.src = `${PLAYER}/embed/${video.v}?${ask}`;
      // It tells of itself only to a page that says it listens.
      player.addEventListener('load', () => {
        player?.contentWindow?.postMessage(JSON.stringify({ event: 'listening', id: 1, channel: 'widget' }), PLAYER);
        loud = -1;
      });
      player.style.width = `${DOTS}px`;
      player.style.height = `${(DOTS * 9) / 16}px`;
      object = new CSS3DObject(player);
      scene.add(object);
    } else duckMusic((hushed = false), key);
    changed();
  }

  addEventListener('message', (e) => {
    if (!on || !player || e.source !== player.contentWindow || typeof e.data !== 'string') return;
    let said: { event?: string; info?: unknown };
    try {
      said = JSON.parse(e.data) as typeof said;
    } catch {
      return;
    }
    if (said.event === 'onReady' || said.event === 'initialDelivery') loud = -1;
    if (said.event === 'onError') {
      trouble = [101, 150].includes(Number(said.info)) ? 'Its maker does not let this video play outside YouTube. Pick another.' : 'That video would not play. Pick another.';
      changed();
    }
    // A pasted link comes without a title; the player knows it.
    const title = (said.info as { videoData?: { title?: unknown } } | null)?.videoData?.title;
    if (on.title === UNTITLED && typeof title === 'string' && title) {
      on.title = title;
      changed();
    }
    const state = said.event === 'onStateChange' ? said.info : (said.info as { playerState?: number } | null)?.playerState;
    if (state === 0) {
      const { v } = on;
      if (!tell(null, v)) put(null);
    }
  }, { signal: done.signal });
  // A click into the player takes the keys with it: they are taken back, for E and Esc.
  addEventListener('blur', () => setTimeout(() => {
    if (!player || document.activeElement !== player) return;
    player.blur();
    window.focus();
  }, 0), { signal: done.signal });
  // The player hears the pointer while it is over the screen; the first move heard here is one off it.
  addEventListener('pointermove', (e) => {
    if ((e.target as HTMLElement | null)?.tagName !== 'CANVAS') page?.classList.remove('cs-3d-tv-hand');
  }, { signal: done.signal });

  const tv: Tv = {
    show() {},
    hear: put,
    began: () => (on && !trouble ? since : null),
    hang(to, canvas, say) {
      page = to;
      tell = say;
      layer = new CSS3DRenderer();
      layer.domElement.className = 'cs-3d-tv';
      to.insertBefore(layer.domElement, canvas);
    },
    draw(camera, away, hall) {
      if (!layer || !object || !player || !page) return;
      const now = `${page.clientWidth} ${page.clientHeight}`;
      if (now !== size) layer.setSize(page.clientWidth, page.clientHeight);
      size = now;
      screen.matrixWorld.decompose(object.position, object.quaternion, object.scale);
      object.scale.multiplyScalar(W / DOTS);
      // Behind you it would be drawn turned inside out.
      const ahead = object.position.clone().sub(camera.position).dot(camera.getWorldDirection(new THREE.Vector3())) > 0.2;
      player.style.visibility = ahead ? 'visible' : 'hidden';
      layer.render(scene, camera);
      const share = Math.min(1, Math.max(0, (FAR - away) / (FAR - NEAR)));
      const want = Math.round(volume() * Math.max(share * share, hall * HALL));
      if (want !== loud) {
        loud = want;
        order('unMute');
        order('setVolume', want);
      }
      const hush = (away < HUSH || hall > 0.5) && volume() > 0;
      if (hush !== hushed) duckMusic((hushed = hush), key);
    },
    close() {
      put(null);
      done.abort();
      layer?.domElement.remove();
    },
    sit(host) {
      const panel = make('div', 'cs-3d-set cs-3d-set-tv');
      const box = make('div', 'cs-3d-set-box');
      const title = make('b', 'cs-3d-set-title');
      const said = make('small');
      const field = make('input');
      field.type = 'text';
      field.placeholder = canSearch() ? 'Search YouTube, or paste a link' : 'Paste a YouTube link';
      field.setAttribute('aria-label', field.placeholder);
      field.maxLength = 200;
      const list = make('div', 'cs-3d-videos');
      let asked = 0;
      const go = button('st-btn', canSearch() ? 'Search' : 'Play', () => void find());
      const off = button('st-btn', 'Turn it off', () => {
        if (on && !tell(null, on.v)) put(null);
      });
      const play = (v: string, name: string): void => {
        // A search still on its way has nothing more to say.
        asked++;
        if (!tell({ v, title: name })) put({ v, title: name, by: 'you', s: 0 });
        list.replaceChildren();
        field.value = said.textContent = '';
        field.blur();
      };
      const row = (it: Video): HTMLElement => {
        const b = button('cs-3d-video', '', () => play(it.v, it.title));
        const image = make('img');
        image.src = pictureOf(it.v);
        image.alt = '';
        const text = make('span');
        text.append(make('b', '', it.title), make('small', '', [it.by, it.long || 'Live'].filter(Boolean).join(' · ')));
        b.append(image, text);
        return b;
      };
      async function find(): Promise<void> {
        const text = field.value.trim();
        // Where words can be searched for, eleven letters are words.
        const v = linked(text) ?? (!canSearch() && VIDEO_ID.test(text) ? text : null);
        if (v) return play(v, UNTITLED);
        if (!text) return field.focus();
        if (!canSearch()) return void (said.textContent = 'That is not a link to a YouTube video. Searching works in the desktop app.');
        const mine = ++asked;
        said.textContent = 'Searching…';
        list.replaceChildren();
        try {
          const found = await search(text);
          if (mine !== asked) return;
          said.textContent = found.length ? '' : 'Nothing found. Try other words, or paste a link.';
          list.replaceChildren(...found.map(row));
          field.blur();
        } catch (error) {
          if (mine !== asked) return;
          console.warn('The YouTube search did not work.', error);
          said.textContent = 'YouTube did not answer. Try again, or paste a link.';
        }
      }
      field.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') void find();
      });
      const ask = make('div', 'cs-3d-ask');
      ask.append(field, go, off);
      box.append(title, ask, said, list, slider('Your volume for this TV, all over the casino', volume(), (to) => setPref(key, to)));
      panel.append(box);
      changed = () => {
        title.textContent = on ? `${on.title} · put on by ${on.by}` : 'Nothing is on';
        off.hidden = !on;
        if (trouble) said.textContent = trouble;
      };
      changed();
      return {
        panel,
        view: () => straightOn(screen, W + 0.2, H + 0.2, host.aspect(), host.below()),
        stand: () => ({ x: 0, z: 2.6, yaw: 0 }),
        point() {
          if (on && host.on(screen)) page?.classList.add('cs-3d-tv-hand');
        },
        close() {
          changed = () => {};
          page?.classList.remove('cs-3d-tv-hand');
        },
      };
    },
  };
  offer(tv);
  return undefined;
}
