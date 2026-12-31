// Shared pieces of the action effects: the overlay, particles, movement and sound.
import { fxSound, type FxSound } from './sfx.js';

export interface Stage {
  /** 0 to 1; 0 is silent. */
  volume: number;
}

export const stage: Stage = { volume: 0.7 };
/** Whether nobody can see the page: minimised, or fully covered by another window. */
export const unseen = (): boolean => typeof document !== 'undefined' && document.hidden === true;
/** The sound of a movement on screen: there is none for a movement nobody sees. */
export const sound = (s: FxSound): void => {
  if (!unseen()) fxSound(s, stage.volume);
};

export interface Point {
  x: number;
  y: number;
}

export const centre = (el: Element): Point & { w: number; h: number } => {
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height };
};
export const delta = (from: Element, to: Element, share: number): Point => {
  const a = centre(from);
  const b = centre(to);
  return { x: (b.x - a.x) * share, y: (b.y - a.y) * share };
};
export const px = (p: Point): string => `${p.x}px ${p.y}px`;

export const wait = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));

export function run(el: Element, frames: Keyframe[], options: KeyframeAnimationOptions): Promise<void> {
  const animation = el.animate(frames, options);
  // A page in the background never finishes an animation: do not wait on it for ever.
  const length = Number(options.duration ?? 0) + Number(options.delay ?? 0);
  return Promise.race([animation.finished.then(() => undefined, () => undefined), wait(length + 120)]);
}

export function layer(): HTMLElement {
  let el = document.querySelector<HTMLElement>('body > .fxlayer');
  if (!el) {
    el = document.createElement('div');
    el.className = 'fxlayer';
    document.body.append(el);
  }
  return el;
}

/** One throwaway piece in the overlay, centred on a point. */
export function bit(className: string, at: Point, w: number, h = w, color?: string): HTMLElement {
  const el = document.createElement('span');
  el.className = 'fxbit ' + className;
  Object.assign(el.style, { left: `${at.x - w / 2}px`, top: `${at.y - h / 2}px`, width: `${w}px`, height: `${h}px` });
  if (color) el.style.setProperty('--tint', color);
  layer().append(el);
  return el;
}

export async function fly(el: HTMLElement, frames: Keyframe[], options: KeyframeAnimationOptions): Promise<void> {
  await run(el, frames, { fill: 'both', ...options });
  el.remove();
}

/** A burst of particles thrown out from a point. */
export function burst(at: Point, color: string, count = 14, reach = 70, size = 9): void {
  for (let i = 0; i < count; i++) {
    const angle = (i / count) * Math.PI * 2 + (i % 3) * 0.4;
    const far = reach * (0.55 + ((i * 7) % 10) / 20);
    void fly(bit('dot', at, size, size, color), [
      { translate: '0 0', opacity: 1, scale: 1 },
      { translate: `${Math.cos(angle) * far}px ${Math.sin(angle) * far}px`, opacity: 0, scale: 0.2 },
    ], { duration: 520, easing: 'cubic-bezier(.2,.7,.4,1)' });
  }
}

export function ring(at: Point, color: string, size: number, ms = 520): Promise<void> {
  return fly(bit('ring', at, size, size, color), [{ scale: 0.2, opacity: 1 }, { scale: 1.6, opacity: 0 }], { duration: ms, easing: 'ease-out' });
}

export function shake(el: Element, strength = 8, ms = 360): Promise<void> {
  return run(el, [0, -1, 1, -0.7, 0.7, -0.3, 0].map((f) => ({ translate: `${f * strength}px 0` })), { duration: ms });
}

export function screenShake(): void {
  void shake(document.querySelector('main') ?? document.body, 14, 450);
}

export function flashOn(el: Element, color: string, ms = 500): void {
  const c = centre(el);
  void fly(bit('wash', c, c.w, c.h, color), [{ opacity: 0.85 }, { opacity: 0 }], { duration: ms, easing: 'ease-out' });
}

interface LungeOptions {
  ms?: number;
  share?: number;
  /** Lift above the straight line, in pixels. */
  arc?: number;
  /** Left behind along the way: an afterimage of this color. */
  trail?: string;
  /** Stay upright instead of leaning into the attack. */
  upright?: boolean;
  onHit?: () => void;
}

/** A card darts at a target and returns. */
export async function lunge(card: HTMLElement, target: Element, o: LungeOptions = {}): Promise<void> {
  const ms = o.ms ?? 460;
  const hit = delta(card, target, o.share ?? 0.7);
  const mid = { x: hit.x * 0.5, y: hit.y * 0.5 - (o.arc ?? 0) };
  // A tapped card is already turned by the table's own style; this only adds a lean.
  const lean = o.upright ? '0deg' : '6deg';
  if (o.trail) {
    const from = centre(card);
    for (let i = 1; i <= 5; i++) {
      const at = { x: from.x + (hit.x * i) / 6, y: from.y + (hit.y * i) / 6 - (o.arc ?? 0) * Math.sin((i / 6) * Math.PI) };
      void fly(bit('ghost', at, from.w * 0.9, from.h * 0.9, o.trail), [{ opacity: 0 }, { opacity: 0.55, offset: 0.2 }, { opacity: 0 }], { duration: 380, delay: (ms * 0.45 * i) / 6 });
    }
  }
  card.classList.add('fx-moving');
  setTimeout(() => o.onHit?.(), ms * 0.55);
  await run(card, [
    { translate: '0 0', rotate: '0deg', scale: 1 },
    { translate: px(mid), scale: 1.12, offset: 0.3 },
    { translate: px(hit), rotate: lean, scale: 1.08, offset: 0.55 },
    { translate: '0 0', rotate: '0deg', scale: 1 },
  ], { duration: ms, easing: 'cubic-bezier(.45,.05,.35,1)' });
  card.classList.remove('fx-moving');
}

/** A slash mark across a target. */
export function slash(target: Element, color: string, weight: number): void {
  const c = centre(target);
  const el = bit('slash', c, c.w * 1.3, weight, color);
  void fly(el, [{ scale: '0 1', opacity: 1, rotate: '-35deg' }, { scale: '1 1', opacity: 1, rotate: '-35deg', offset: 0.4 }, { scale: '1.15 0.3', opacity: 0, rotate: '-35deg' }], { duration: 420, easing: 'ease-out' });
}

