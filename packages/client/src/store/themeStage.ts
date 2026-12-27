// Hangs a theme's scene in an element: one picture, or, for the themes that move, a stack of pieces
// that the page animates itself. It fills the element the way `background-size: cover` would.
import { themePicture, themePieces, type Theme } from '../set/uiThemes.js';
import { H, W } from '../set/worlds/kit.js';
import type { Motion } from '../set/worlds/scene.js';

const pct = (part: number, whole: number): string => `${Math.round((part / whole) * 10000) / 100}%`;

function animation(el: HTMLElement, motion: Motion, box: { x: number; y: number; w: number; h: number }): void {
  const set = (name: string, value: string): void => el.style.setProperty(name, value);
  let name: string = motion.kind;
  let ease = 'ease-in-out';
  if (motion.kind === 'drift') set('--dx', pct(motion.by, box.w));
  if (motion.kind === 'bob') set('--dy', pct(motion.by, box.h));
  if (motion.kind === 'sway') {
    el.style.transformOrigin = `${pct(motion.at[0] - box.x, box.w)} ${pct(motion.at[1] - box.y, box.h)}`;
    set('--turn', `${motion.deg}deg`);
    // A whole circle goes round and round; anything less swings back.
    if (motion.deg >= 180) {
      name = 'spin';
      ease = 'linear';
    }
  }
  if (motion.kind === 'fly') {
    set('--dx', pct(motion.by[0], box.w));
    set('--dy', pct(motion.by[1], box.h));
    ease = 'linear';
  }
  if (motion.kind === 'fall' || motion.kind === 'rise') ease = 'linear';
  el.style.animation = `pts-${name} ${motion.dur}s ${ease} infinite`;
}

export function mountScene(host: HTMLElement, theme: Theme): void {
  const doc = host.ownerDocument;
  const stage = doc.createElement('div');
  stage.className = 'pts';
  stage.setAttribute('aria-hidden', 'true');
  const box = doc.createElement('div');
  box.className = 'pts-box';
  stage.append(box);
  const picture = (src: string): HTMLImageElement => {
    const img = doc.createElement('img');
    img.src = src;
    img.alt = '';
    return img;
  };
  const moving = themePieces(theme);
  if (!moving) box.append(picture(themePicture(theme)));
  else {
    for (const piece of moving) {
      const el = doc.createElement('div');
      el.className = 'pts-piece';
      Object.assign(el.style, { left: pct(piece.box.x, W), top: pct(piece.box.y, H), width: pct(piece.box.w, W), height: pct(piece.box.h, H) });
      el.append(picture(piece.src));
      const kind = piece.motion?.kind;
      // A second copy a screen away, so that what falls or rises never runs out.
      if (kind === 'fall' || kind === 'rise') {
        const again = picture(piece.src);
        again.style.top = kind === 'fall' ? '-100%' : '100%';
        el.append(again);
      }
      if (piece.motion) animation(el, piece.motion, piece.box);
      box.append(el);
    }
  }
  host.append(stage);
}

