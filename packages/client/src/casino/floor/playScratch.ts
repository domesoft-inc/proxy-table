// A scratch card held up at the counter: the silver comes off under a gold coin. Whoever looks on sees
// the same card, and the same strokes.
import * as THREE from 'three';
import { SCRATCH_THEMES, SCRATCH_TIERS, type ScratchCard } from '@proxytable/shared';
import { onProfile } from '../../progress/profile.js';
import { button, make } from '../../progress/ui.js';
import { motionLevel } from '../../ui/motion.js';
import { coat, FOIL } from '../foil.js';
import { pictureUrl, preloadPictures } from '../pictures.js';
import { n } from '../room.js';
import { nameOf, pileOf, scratchGame, testDrops } from '../scratchGame.js';
import { GOLD } from './kit.js';
import { fitText, painted } from './paint.js';
import { isNumbers, straightOn, text, type Host, type Played, type Stand } from './play.js';

/** The card in metres and in dots, and its nine places in dots. */
const CARD = { w: 0.42, h: 0.56 };
const W = 768;
const H = 1024;
const AREA = { x: 54, y: 300, size: 660 };
const DOT = CARD.w / W;
const BITS = 90;
/** A stroke is told by a point every so far along it, and no more than so many numbers in all. */
const STEP = 5;
const MOST = 2400;

/** What can be seen of a card. */
interface CardLook {
  /** Another one for each card laid. */
  id: string;
  tier: number;
  theme: ScratchCard['theme'] | null;
  /** What is under the silver, once it has been touched. */
  icons: readonly string[];
  /** x and y of the points rubbed over; -1 before each new stroke. */
  strokes: readonly number[];
  /** Places cleared without rubbing. */
  cleared: readonly number[];
  winning: readonly number[];
  done: boolean;
  /** Where the coin is on the card, in metres from its middle. */
  coin: readonly number[] | null;
  rubbing: boolean;
}

function readLook(raw: object | null): CardLook | null {
  const l = (raw ?? {}) as Partial<CardLook>;
  if (typeof l.id !== 'string' || !Number.isInteger(l.tier) || !SCRATCH_TIERS[l.tier!] || !Array.isArray(l.icons) || !isNumbers(l.strokes) || !isNumbers(l.cleared) || !isNumbers(l.winning)) return null;
  return {
    id: l.id,
    tier: l.tier!,
    theme: typeof l.theme === 'string' && Object.hasOwn(SCRATCH_THEMES, l.theme) ? l.theme : null,
    icons: l.icons.map((i) => text(i, 80)),
    strokes: l.strokes,
    cleared: l.cleared,
    winning: l.winning,
    done: !!l.done,
    coin: isNumbers(l.coin, 2) ? l.coin : null,
    rubbing: !!l.rubbing,
  };
}

/** The card, its silver, the coin and what flies off, held up over the counter. */
function heldCard(group: THREE.Group, rubbed: (place: number) => void, sounds: () => boolean) {
  preloadPictures();
  const hand = new THREE.Group();
  hand.position.set(0, 1.45, 0.62);
  hand.rotation.x = -0.55;
  /** Where the card is held once it is up: your eyes do not follow it. */
  const rest = hand.clone();
  group.add(hand);

  const print = painted(W, H, () => {});
  const g = (print.image as HTMLCanvasElement).getContext('2d')!;
  const silver = coat(rubbed, 2, sounds);
  const foilMap = new THREE.CanvasTexture(silver.canvas);
  foilMap.colorSpace = THREE.SRGBColorSpace;
  foilMap.anisotropy = 8;
  const edge = new THREE.MeshStandardMaterial({ color: '#e8dcc0', roughness: 0.6 });
  // Unlit, as the counter's lamps would wash them out.
  const face = new THREE.MeshBasicMaterial({ map: print, color: '#cfcfcf' });
  const card = new THREE.Mesh(new THREE.BoxGeometry(CARD.w, CARD.h, 0.004), [edge, edge, edge, edge, face, edge]);
  const side = AREA.size * DOT;
  const foil = new THREE.Mesh(new THREE.PlaneGeometry(side, side), new THREE.MeshBasicMaterial({ map: foilMap, color: '#b4b4b4', transparent: true }));
  foil.position.set((AREA.x + AREA.size / 2 - W / 2) * DOT, (H / 2 - AREA.y - AREA.size / 2) * DOT, 0.0032);
  hand.add(card, foil);

  const coin = new THREE.Group();
  const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.006, 40), GOLD);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.034, 0.003, 8, 40), GOLD);
  rim.rotation.x = Math.PI / 2;
  coin.add(disc, rim);
  hand.add(coin);

  // What flies off: silver flakes, and gold for a win.
  const bits = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshStandardMaterial({ color: '#ffffff', metalness: 0.6, roughness: 0.35, side: THREE.DoubleSide, emissive: '#444444' }), BITS);
  bits.frustumCulled = false;
  const flying = Array.from({ length: BITS }, () => ({ at: new THREE.Vector3(), go: new THREE.Vector3(), spin: 0, size: 0, left: 0 }));
  let nextBit = 0;
  const colour = new THREE.Color();
  function fling(at: THREE.Vector3, count: number, look: string, force: number, size: number): void {
    if (motionLevel() !== 'full') return;
    for (let k = 0; k < count; k++) {
      const i = nextBit++ % BITS;
      const bit = flying[i]!;
      bit.at.copy(at);
      bit.go.set((Math.random() - 0.5) * force, Math.random() * force * 0.8, Math.random() * force * 0.35);
      bit.spin = Math.random() * 6;
      bit.size = size * (0.5 + Math.random());
      bit.left = 0.9;
      bits.setColorAt(i, colour.set(look));
    }
    if (bits.instanceColor) bits.instanceColor.needsUpdate = true;
  }
  hand.add(bits);
  const place = new THREE.Object3D();

  // ---- the card's print
  let shown: Pick<CardLook, 'tier' | 'theme' | 'icons' | 'winning'> | null = null;
  const images = new Map<string, HTMLImageElement>();
  function image(icon: string): HTMLImageElement {
    let img = images.get(icon);
    if (!img) {
      img = new Image();
      img.onload = () => paint();
      img.src = pictureUrl(icon);
      images.set(icon, img);
    }
    return img;
  }
  function paint(): void {
    if (!shown) return;
    const { icons, winning } = shown;
    const tier = SCRATCH_TIERS[shown.tier]!;
    const ground = g.createLinearGradient(0, 0, W, H);
    ground.addColorStop(0, '#1a0b14');
    ground.addColorStop(0.45, tier.color);
    ground.addColorStop(1, '#1a0b14');
    g.fillStyle = ground;
    g.fillRect(0, 0, W, H);
    g.strokeStyle = '#ffe58a';
    g.lineWidth = 14;
    g.strokeRect(14, 14, W - 28, H - 28);
    g.shadowColor = '#000';
    g.shadowBlur = 12;
    g.fillStyle = '#ffffff';
    fitText(g, nameOf({ id: '', tier: shown.tier, ...(shown.theme ? { theme: shown.theme } : {}) }), W / 2, 92, W - 100, 64);
    g.fillStyle = '#ffe58a';
    fitText(g, `Match 3 to win ${n(tier.rolls)}`, W / 2, 190, W - 120, 56);
    g.shadowBlur = 0;
    const cell = AREA.size / 3;
    for (let i = 0; i < 9; i++) {
      const x = AREA.x + (i % 3) * cell + 8;
      const y = AREA.y + Math.floor(i / 3) * cell + 8;
      g.save();
      g.beginPath();
      g.roundRect(x, y, cell - 16, cell - 16, 22);
      g.fillStyle = '#241a1e';
      g.fill();
      g.clip();
      const img = icons[i] ? image(icons[i]!) : null;
      if (img?.complete && img.naturalWidth) g.drawImage(img, x, y, cell - 16, cell - 16);
      g.restore();
      const won = winning.includes(i);
      g.strokeStyle = won ? '#ffd23f' : '#fff4d6';
      g.lineWidth = won ? 16 : 5;
      g.beginPath();
      g.roundRect(x, y, cell - 16, cell - 16, 22);
      g.stroke();
    }
    print.needsUpdate = true;
  }

  /** A new card comes up from under the counter. */
  let rise = 0;
  let coinAt: readonly number[] | null = null;
  let rubbing = false;
  hand.visible = false;

  return {
    hand,
    rest,
    card,
    foil,
    silver,
    /** Fresh silver, on a card that comes up from under the counter. */
    cover(): void {
      silver.cover();
      foilMap.needsUpdate = true;
      foil.visible = true;
      rise = motionLevel() === 'full' ? 1 : 0;
    },
    scratched: (): void => void (foilMap.needsUpdate = true),
    print(look: NonNullable<typeof shown>): void {
      shown = look;
      paint();
    },
    flake: (x: number, y: number): void => fling(new THREE.Vector3((x / FOIL - 0.5) * side + foil.position.x, (0.5 - y / FOIL) * side + foil.position.y, 0.02), 1, '#d5dae2', 0.35, 0.007),
    done(places: readonly number[]): void {
      foil.visible = false;
      for (const i of places) fling(new THREE.Vector3(((i % 3) - 1) * (side / 3) + foil.position.x, (1 - Math.floor(i / 3)) * (side / 3) + foil.position.y, 0.02), 28, '#ffd23f', 0.9, 0.012);
    },
    coin(at: readonly number[] | null, busy: boolean): void {
      coinAt = at;
      rubbing = busy;
    },
    move(dt: number): void {
      if (!hand.visible) return;
      rise = Math.max(0, rise - dt * 3);
      hand.position.y = rest.position.y - rise * rise * 0.5;
      coin.visible = !!coinAt && foil.visible;
      if (coinAt) {
        // Standing on its rim, leaning back out of the way of what it uncovers.
        coin.position.set(coinAt[0]! + 0.012, coinAt[1]! - 0.026, 0.03);
        coin.rotation.set(rubbing ? 0.75 : 1.1, 0, rubbing ? Math.sin(performance.now() / 45) * 0.12 - 0.3 : -0.3);
      }
      flying.forEach((bit, i) => {
        bit.left = Math.max(0, bit.left - dt);
        bit.go.y -= dt * 1.9;
        bit.at.addScaledVector(bit.go, dt);
        place.position.copy(bit.at);
        place.rotation.set(bit.spin + bit.left * 9, bit.spin * 2 + bit.left * 7, 0);
        place.scale.setScalar(bit.left > 0 ? bit.size : 0);
        place.updateMatrix();
        bits.setMatrixAt(i, place.matrix);
      });
      bits.instanceMatrix.needsUpdate = true;
    },
  };
}
type Held = ReturnType<typeof heldCard>;

export function scratchStand(group: THREE.Group): Stand {
  /** Made when someone first scratches. */
  let held: Held | null = null;
  /** The game played here; none while looking on. */
  let rubbed: ((place: number) => void) | null = null;
  const holding = (): Held => (held ??= heldCard(group, (i) => rubbed?.(i), () => !!rubbed));
  /** Another's card, as far as it has been drawn. */
  let seen: CardLook | null = null;
  let drawn = 0;

  return {
    show(raw) {
      // Your own card is already on the screen.
      if (rubbed) return;
      const next = readLook(raw);
      if (!next) {
        if (held) held.hand.visible = false;
        seen = null;
        return;
      }
      const it = holding();
      const before = seen?.id === next.id ? seen : null;
      seen = next;
      it.hand.visible = true;
      if (!before) {
        it.cover();
        drawn = 0;
      }
      if (!before || before.icons.length !== next.icons.length || before.winning.length !== next.winning.length) it.print(next);
      for (; drawn < next.strokes.length; drawn += 2) {
        const down = next.strokes[drawn] === -1;
        if (down) drawn++;
        const x = next.strokes[drawn]!;
        const y = next.strokes[drawn + 1]!;
        if (down) it.silver.down(x, y);
        else it.silver.to(x, y);
        it.flake(x, y);
      }
      for (const i of next.cleared) it.silver.clear(i);
      it.scratched();
      it.coin(next.coin, next.rubbing);
      if (next.done && !before?.done) it.done(next.winning);
    },
    move: (dt) => held?.move(dt),
    sit(host) {
      const it = holding();
      seen = null;
      it.coin(null, false);
      const game = play(host, it);
      rubbed = game.rubbed;
      return {
        ...game.played,
        close() {
          game.played.close();
          rubbed = null;
          it.hand.visible = false;
        },
      };
    },
  };
}

function play(host: Host, it: Held): { played: Played; rubbed: (place: number) => void } {
  const said = make('p', 'cs-said');
  said.setAttribute('aria-live', 'polite');
  const all = button('cs-bet cs-all', 'Scratch all', () => {
    for (let i = 0; i < 9; i++) game.scratch(i);
  });
  const next = button('cs-spin cs-next', 'Next card', () => {
    game.put(null);
    draw();
  });
  const pile = make('div', 'cs-pile');
  const row = make('div', 'cs-3d-row');
  row.append(all, next, ...testDrops());
  const panel = make('div');
  panel.append(said, row, pile);

  /** What the others see; written over as the card is scratched. */
  let look: (CardLook & { strokes: number[]; cleared: number[] }) | null = null;
  const change = (part: Partial<CardLook>): void => {
    if (!look) return;
    Object.assign(look, part);
    it.print(look);
  };
  const game = scratchGame({
    lay(card) {
      look = card && { id: `${card.id} ${Math.random()}`, tier: card.tier, theme: card.theme ?? null, icons: [], strokes: [], cleared: [], winning: [], done: false, coin: null, rubbing: false };
      it.hand.visible = !!card;
      it.cover();
      if (look) it.print(look);
    },
    under: (icons) => change({ icons }),
    open: () => {},
    done(winning) {
      change({ winning, done: true });
      it.done(winning);
    },
    clear(i) {
      it.silver.clear(i);
      it.scratched();
      look?.cleared.push(i);
    },
    say: (text) => void (said.textContent = text),
    draw: () => draw(),
  });
  function draw(): void {
    game.follow();
    all.hidden = !game.card || game.covered === 0;
    next.hidden = !game.card || game.covered > 0 || !game.waiting().length;
    pile.replaceChildren(...pileOf(game, draw));
    host.purse();
  }
  const off = onProfile(draw);
  draw();

  let rubbing = false;
  /** Whether the next point starts a stroke, and the last one told. */
  let lifted = true;
  let told: readonly [number, number] = [0, 0];
  /** Where the coin is on the silver, in its own size, when it is on it. */
  function on(): readonly [number, number] | null {
    const uv = game.card && host.on(it.foil)?.uv;
    return uv ? [uv.x * FOIL, (1 - uv.y) * FOIL] : null;
  }
  function rub(): void {
    const at = on();
    if (!at) {
      it.silver.up();
      lifted = true;
      return;
    }
    if (lifted) it.silver.down(...at);
    else it.silver.to(...at);
    it.scratched();
    it.flake(...at);
    if (look && look.strokes.length < MOST && (lifted || Math.hypot(at[0] - told[0], at[1] - told[1]) >= STEP)) {
      look.strokes.push(...(lifted ? [-1] : []), Math.round(at[0]), Math.round(at[1]));
      told = at;
    }
    lifted = false;
  }

  return {
    rubbed: (i) => {
      // Told too, as those who look on have only some of the points.
      look?.cleared.push(i);
      game.rubbed(i);
    },
    played: {
      panel,
      view: () => straightOn(it.rest, CARD.w, CARD.h, host.aspect(), 0.27),
      stand: () => ({ x: -0.5, z: 1.35, yaw: -0.35 }),
      move() {
        const spot = game.card && host.on(it.card);
        const at = spot ? it.hand.worldToLocal(spot.point.clone()) : null;
        const coin = at && [Math.round(at.x * 1000) / 1000, Math.round(at.y * 1000) / 1000];
        it.coin(coin, rubbing);
        if (look) host.show(Object.assign(look, { coin, rubbing }));
      },
      press(e) {
        if (e.button !== 0 || !on()) return;
        rubbing = lifted = true;
        void game.begin();
        rub();
      },
      point(e) {
        if (!(e.buttons & 1)) rubbing = false;
        if (rubbing) rub();
      },
      release() {
        rubbing = false;
        it.silver.up();
      },
      hidden: () => game.hidden,
      close() {
        off();
        // What is still on its way is not for the next card held here.
        game.put(null);
      },
    },
  };
}
