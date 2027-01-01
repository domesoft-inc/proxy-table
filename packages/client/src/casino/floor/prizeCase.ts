// The Wheel of Fortune's featured item, in a lit case beside the wheel: its picture, moving if it is
// one that moves, its name, how rare it is and when it changes.
import * as THREE from 'three';
import { FEATURED_ODDS, TIERS, canWin, featuredEnds, featuredItem, wonFeatured } from '@proxytable/shared';
import { profile } from '../../progress/profile.js';
import { itemById } from '../../store/catalog.js';
import { BACKS } from '../../store/content/backs.js';
import { EMOTES } from '../../store/content/emotes.js';
import { SOUNDS } from '../../store/content/sounds.js';
import { THEMES, themeFailed, themePicture } from '../../set/uiThemes.js';
import { H, W } from '../../set/worlds/kit.js';
import { previewCard } from '../../store/card.js';
import { preview, type Preview } from '../../store/preview.js';
import { motionLevel } from '../../ui/motion.js';
import { DARK, GOLD, make3d } from './kit.js';
import { fitText, painted } from './paint.js';
import { live } from './play.js';
import { art } from './screen.js';

const WIDE = 720;
const HIGH = 1008;
/** The picture's place on it, and its size as the store draws it. */
const AT = { x: 80, y: 120, size: 560 };
const SHOWN = 280;
/** Seconds between two pictures, and how near you have to be for it to move. */
const EVERY = 1 / 20;
const FAR = 16;

const drawing = (svg: string): string => `data:image/svg+xml,${encodeURIComponent(svg)}`;
const clock = (ms: number): string => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60].map((v) => String(v).padStart(2, '0')).join(':');
};

export interface PrizeCase {
  group: THREE.Group;
  /** `away`: how far off you are; `turning`: the wheel is, and the case must not give the end away. */
  move(dt: number, away: number, turning: boolean): void;
}

export function prizeCase(): PrizeCase {
  const group = new THREE.Group();
  const kit = make3d(group);
  const [w, h] = [1.5, 2.1];
  const y = 0.75 + h / 2;
  kit.box(1.1, 0.7, 0.5, DARK, 0, 0.35, 0);
  kit.box(1.62, 0.08, 0.6, GOLD, 0, 0.72, 0);
  kit.box(w + 0.14, h + 0.14, 0.12, GOLD, 0, y, -0.02);
  const texture = painted(WIDE, HIGH, () => {});
  const g = (texture.image as HTMLCanvasElement).getContext('2d')!;
  const face = live(kit.plane(w, h, new THREE.MeshBasicMaterial({ map: texture, color: '#e0e0e0' }), 0, y, 0.05));
  face.castShadow = false;

  let shown = '';
  let view: Preview | null = null;
  let since = 1;
  let gone = false;

  /** The store's own preview, put onto the picture layer by layer. */
  function layers(id: string): void {
    const item = itemById(id);
    if (!item) return;
    const { x, y: top, size } = AT;
    const [mid, middle] = [x + size / 2, top + size / 2];
    if (item.category === 'emote' || item.category === 'back') {
      const svg = (item.category === 'emote' ? EMOTES : BACKS).find((i) => i.id === id)?.svg;
      if (svg && item.category === 'emote') art(g, drawing(svg), mid - 200, middle - 200, 400, 400);
      else if (svg) art(g, drawing(svg), mid - 180, middle - 252, 360, 504);
    } else if (item.category === 'sound') fitText(g, SOUNDS.find((s) => s.id === id)?.icon ?? '🔊', mid, middle, size, 300);
    else if (item.category === 'theme') {
      const theme = THEMES.find((it) => it.id === id);
      const wide = (size * W) / H;
      if (theme && !themeFailed(id)) art(g, themePicture(theme), mid - wide / 2, top, wide, size);
      else fitText(g, '🎨', mid, middle, size, 300);
    }
    else {
      if (!view) {
        view = preview(item, SHOWN, SHOWN);
        // Something to see even where nothing moves.
        view.frame?.(Date.now(), motionLevel() === 'full' ? 16 : 400);
      }
      const by = size / SHOWN;
      for (const child of Array.from(view.element.children) as HTMLElement[]) {
        if (child instanceof HTMLCanvasElement) g.drawImage(child, x, top, size, size);
        else if (child.classList.contains('st-card')) {
          const [cx, cy, cw, ch] = [child.style.left, child.style.top, child.style.width, child.style.height].map((v) => parseFloat(v) * by) as [number, number, number, number];
          const own = previewCard();
          if (own && art(g, own, x + cx, top + cy, cw, ch)) continue;
          const paint = g.createLinearGradient(x + cx, top + cy, x + cx + cw, top + cy + ch);
          paint.addColorStop(0, '#6d7fb8');
          paint.addColorStop(1, '#2b3566');
          g.fillStyle = paint;
          g.beginPath();
          g.roundRect(x + cx, top + cy, cw, ch, 12);
          g.fill();
          g.fillStyle = '#9db0f0';
          g.beginPath();
          g.roundRect(x + cx + 10, top + cy + ch * 0.14, cw - 20, ch * 0.68, 8);
          g.fill();
        }
      }
    }
  }

  /** Whether it can be won still. */
  let open = true;
  function draw(turning: boolean): void {
    const now = Date.now();
    const item = featuredItem(now);
    if (item.id !== shown) {
      shown = item.id;
      view = null;
    }
    // The wheel has the last word: nothing here gives the end away.
    if (!turning) {
      gone = wonFeatured(profile(), now);
      open = canWin(profile(), item, now);
    }
    const tier = TIERS.find((t) => t.id === item.rarity)!;
    const night = g.createRadialGradient(WIDE / 2, AT.y + AT.size / 2, 40, WIDE / 2, HIGH / 2, 640);
    night.addColorStop(0, tier.color);
    night.addColorStop(0.55, '#2a1240');
    night.addColorStop(1, '#12061c');
    g.fillStyle = night;
    g.fillRect(0, 0, WIDE, HIGH);
    g.fillStyle = '#ffd75e';
    fitText(g, 'FEATURED PRIZE', WIDE / 2, 64, WIDE - 60, 68);
    if (gone) {
      g.fillStyle = '#ffffff';
      fitText(g, 'You won it!', WIDE / 2, AT.y + AT.size / 2, WIDE - 80, 110);
    } else {
      g.fillStyle = 'rgba(8, 4, 16, 0.45)';
      g.beginPath();
      g.roundRect(AT.x, AT.y, AT.size, AT.size, 30);
      g.fill();
      g.save();
      g.clip();
      g.fillStyle = '#ffffff';
      layers(item.id);
      g.restore();
      g.strokeStyle = tier.color;
      g.lineWidth = 6;
      g.beginPath();
      g.roundRect(AT.x, AT.y, AT.size, AT.size, 30);
      g.stroke();
      g.fillStyle = '#ffffff';
      fitText(g, itemById(item.id)?.name ?? item.id, WIDE / 2, 748, WIDE - 60, 76);
      g.fillStyle = tier.color;
      fitText(g, tier.label, WIDE / 2, 826, WIDE - 60, 52);
      g.fillStyle = '#ffe9b8';
      fitText(g, open ? `1 spin in ${FEATURED_ODDS[item.rarity]} wins it` : 'Yours already', WIDE / 2, 892, WIDE - 60, 44);
    }
    g.fillStyle = '#d9c9ee';
    fitText(g, `${gone ? 'Next prize' : 'Changes'} in ${clock(featuredEnds(now) - now)}`, WIDE / 2, 958, WIDE - 60, 40);
    texture.needsUpdate = true;
  }

  return {
    group,
    move(dt, away, turning) {
      since += dt;
      const moves = view?.frame && motionLevel() === 'full' && away < FAR;
      if (since < (moves ? EVERY : 1)) return;
      if (moves) view!.frame!(Date.now(), Math.min(100, since * 1000));
      since = 0;
      draw(turning);
    },
  };
}
