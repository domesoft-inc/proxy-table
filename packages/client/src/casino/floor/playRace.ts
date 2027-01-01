// The marble race on its great screen. Whoever plays sees the game's own picture on it; everyone else
// is told which race it is and how far it has got, and runs the same one.
import * as THREE from 'three';
import { seededRandom } from '@proxytable/shared';
import { HIGH, WIDE, createPainter } from '../marbleDraw.js';
import { MOST_SHOWN, STEP, makeRace, step, type Race } from '../marbleSim.js';
import { openMarbles, type RaceLook } from '../marbles.js';
import { flat } from './flat.js';
import { ownColours, quick } from './screen.js';
import { live, straightOn, text, type Offer } from './play.js';

/** Someone further off than this sees the picture stand still. */
const FAR = 18;
/** Milliseconds of a frame a watched race may take to work out. */
const BUDGET_MS = 5;

function readLook(raw: object | null): RaceLook | null {
  const it = raw as Partial<RaceLook> | null;
  const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
  if (!it || !num(it.seed) || !num(it.count) || !num(it.seconds) || !num(it.time) || it.count < 2 || it.count > MOST_SHOWN || it.seconds <= 0 || it.seconds > 300) return null;
  const backers = (Array.isArray(it.backers) ? it.backers : []).slice(0, 8).filter((b) => Number.isInteger(b?.marble) && b.marble >= 0 && b.marble < it.count!);
  return {
    seed: it.seed, count: Math.floor(it.count), seconds: it.seconds, time: it.time, idle: !!it.idle, banner: typeof it.banner === 'string' ? it.banner.slice(0, 40) : '',
    backers: backers.map((b) => ({ marble: b.marble, label: text(b.label, 24), colour: /^#[0-9a-f]{6}$/i.test(text(b.colour, 9)) ? b.colour : '#ffffff' })),
  };
}

/** `still` hides what the machine shows by itself. */
export function raceStand(group: THREE.Group, h: number, y: number, still: (on: boolean) => void, offer: Offer): void {
  const w = (h * WIDE) / HIGH;
  const material = ownColours(new THREE.MeshBasicMaterial());
  const screen = live(new THREE.Mesh(new THREE.PlaneGeometry(w, h), material));
  screen.position.set(0, y, 0.09);
  screen.visible = false;
  group.add(screen);
  let texture: THREE.CanvasTexture | null = null;
  let size = '';
  const put = (canvas: HTMLCanvasElement): void => {
    // A texture keeps the size it began with.
    const now = `${canvas.width} ${canvas.height}`;
    if (!texture || texture.image !== canvas || size !== now) {
      texture?.dispose();
      texture = new THREE.CanvasTexture(canvas);
      quick(texture);
      texture.generateMipmaps = false;
      texture.minFilter = THREE.LinearFilter;
      texture.anisotropy = 8;
      material.map = texture;
      material.needsUpdate = true;
      size = now;
    }
    texture.needsUpdate = true;
  };
  /** The player's own picture, while you are the player. */
  let mine: HTMLCanvasElement | null = null;
  let look: RaceLook | null = null;
  let watched: { race: Race; seed: number; canvas: HTMLCanvasElement; paint(race: Race, look: RaceLook): void } | null = null;
  offer({
    show(raw) {
      look = readLook(raw);
      const on = !!look || !!mine;
      screen.visible = on;
      still(on);
      if (!look) watched = null;
    },
    move(dt, away) {
      if (mine) {
        return put(mine);
      }
      if (!look || away > FAR) return;
      if (!watched || watched.seed !== look.seed || watched.race.count !== look.count || watched.race.time > look.time + 3) {
        const canvas = document.createElement('canvas');
        canvas.width = WIDE;
        canvas.height = HIGH;
        const painter = createPainter(canvas);
        watched = {
          race: makeRace(look.count, look.seconds, seededRandom(look.seed)), seed: look.seed, canvas,
          paint: (race, now) => painter.paint(race, now.backers, now.banner, now.idle),
        };
      }
      const { race } = watched;
      const until = performance.now() + BUDGET_MS;
      // As fast as time goes by, faster to catch up, and not past what is known.
      let steps = race.time < look.time - 0.4 ? 400 : Math.round((race.time < look.time ? dt * 1.05 : 0) / STEP);
      while (steps-- > 0 && race.time < look.time && race.winner === null && performance.now() < until) step(race);
      watched.paint(race, look);
      race.hits.length = 0;
      put(watched.canvas);
    },
    sit: (host) => {
      watched = null;
      const played = flat(host, openMarbles, () => ({
        view: () => straightOn(screen, w, h, host.aspect(), host.below()),
        stand: () => ({ x: 0, z: 1.7, yaw: 0 }),
      }));
      mine = played.panel.querySelector('canvas');
      screen.visible = true;
      still(true);
      return {
        ...played,
        close() {
          mine = null;
          played.close();
        },
      };
    },
  });
}
