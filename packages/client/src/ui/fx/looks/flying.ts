// Flying: a pair of feathered angel wings at the shoulders.
import * as k from '../kit.js';

/** A feather from its quill to its rounded tip, `w` wide, bowed a little. */
function feather(bx: number, by: number, tx: number, ty: number, w: number, tone: string): string {
  const vx = tx - bx;
  const vy = ty - by;
  const len = Math.hypot(vx, vy);
  const at = (along: number, side: number): string =>
    `${(bx + vx * along - (vy / len) * w * side).toFixed(1)} ${(by + vy * along + (vx / len) * w * side).toFixed(1)}`;
  return `<path class="${tone}" d="M${at(0, 0)}C${at(0.25, 0.55)} ${at(0.86, 0.72)} ${at(1, 0.06)}C${at(0.94, -0.42)} ${at(0.35, -0.5)} ${at(0, 0)}Z"/>`
    + `<path class="shaft" d="M${at(0.1, 0)}Q${at(0.55, 0.14)} ${at(0.88, 0.05)}"/>`;
}

type Quill = readonly [number, number, number, number, number];
const row = (tone: string, quills: readonly Quill[]): string => quills.map((q) => feather(...q, tone)).join('');

/** How far below a feather its shadow lies, in the wing's own units. */
const DROP = 1.3;
/**
 * The shadow of a row, drawn rather than filtered: the outlines again, a little lower, dark and
 * wider (flying.css). A `drop-shadow` filter over the wing would be worked out again on every
 * frame, because the tips turn inside it.
 */
const shade = (quills: readonly Quill[]): string =>
  quills.map(([bx, by, tx, ty, w]) => feather(bx, by + DROP, tx, ty + DROP, w, 'sh').replace(/<path class="shaft"[^>]*>/, '')).join('');

// The left wing, in a 100 x 150 box: the shoulder is at the right edge, the tips hang to the left.
const PRIMARIES: readonly Quill[] = [
  [38, 22, 2, 50, 11], [42, 24, 2, 73, 12], [45, 27, 6, 96, 13], [49, 30, 14, 117, 14], [53, 33, 25, 134, 14], [58, 36, 39, 146, 14],
];
const SECONDARIES: readonly Quill[] = [[63, 42, 52, 137, 14], [69, 47, 63, 126, 13], [75, 52, 73, 113, 12], [81, 56, 82, 100, 11], [86, 59, 90, 87, 10]];
const MIDDLE: readonly Quill[] = [
  [32, 19, 10, 40, 10], [38, 18, 14, 60, 11], [45, 20, 23, 79, 12], [52, 25, 34, 91, 12], [59, 32, 46, 93, 12], [66, 39, 58, 91, 12], [73, 45, 69, 86, 11], [80, 51, 80, 79, 10],
];
const SMALL: readonly Quill[] = [
  [36, 14, 20, 32, 8], [43, 13, 28, 43, 9], [50, 16, 37, 51, 10], [57, 23, 46, 57, 10], [64, 30, 55, 62, 10], [71, 37, 64, 65, 10], [79, 45, 74, 68, 10], [87, 52, 84, 71, 9],
];

const ARM = 'M96 60C84 50 72 30 60 15C52 5 40 7 29 22C42 14 50 18 59 29C70 44 82 58 96 68Z';
const WING = '<svg viewBox="0 0 100 150" preserveAspectRatio="none" aria-hidden="true">'
  // The shadows first, under every feather; that of the tips turns with them.
  + `<g class="ang-tips ang-shade">${shade(PRIMARIES)}</g>`
  + `<g class="ang-shade">${shade([...SECONDARIES, ...MIDDLE, ...SMALL])}<path class="sh" transform="translate(0 ${DROP})" d="${ARM}"/></g>`
  + `<g class="ang-tips">${row('f1', PRIMARIES)}</g>`
  + row('f2', SECONDARIES)
  + row('f3', MIDDLE)
  + row('f4', SMALL)
  // The arched bone of the wing, over the roots of the feathers.
  + `<path class="arm" d="${ARM}"/>`
  + '</svg>';

const side = (which: 'l' | 'r'): string => `<span class="ang-side ${which}"><span class="ang-wing">${WING}</span></span>`;

/** Markup inside the card's `.fx-flying` layer. */
export const markup = side('l') + side('r');
/** True: the layer sits behind the card face. */
export const behind = true;

/** Feathers shaken loose, tumbling outward and down. */
function shed(at: k.Point, size: number, count: number): void {
  for (let i = 0; i < count; i++) {
    const angle = (i / count) * Math.PI * 2 + 0.5;
    const far = size * (0.7 + (i % 3) * 0.3);
    const x = Math.cos(angle) * far;
    const y = Math.sin(angle) * far * 0.6;
    void k.fly(k.bit('angfeather', at, size * 0.16, size * 0.42), [
      { translate: '0 0', rotate: '0deg', opacity: 1 },
      { translate: `${x}px ${y}px`, rotate: `${x > 0 ? 110 : -110}deg`, opacity: 1, offset: 0.45 },
      { translate: `${x * 1.15}px ${y + size * 0.7}px`, rotate: `${x > 0 ? 70 : -70}deg`, opacity: 0 },
    ], { duration: 950 + (i % 3) * 120, easing: 'cubic-bezier(.2,.6,.45,1)' });
  }
}

export async function flying(source: HTMLElement, target: Element, groundBlocker?: HTMLElement): Promise<void> {
  if (groundBlocker) {
    // The flyer passes overhead while the blocker leaps, meets the air and falls back.
    void k.wait(200).then(() => bounce(groundBlocker, source));
  }
  const from = k.centre(source);
  const to = k.centre(target);
  const ms = 850;
  const arc = 150;
  shed(from, from.w, 7);
  // Motes of light left along the flight path.
  for (let i = 1; i <= 9; i++) {
    const t = i / 10;
    const at = { x: from.x + (to.x - from.x) * 0.85 * t + ((i % 3) - 1) * from.w * 0.18, y: from.y + (to.y - from.y) * 0.85 * t - arc * Math.sin(t * Math.PI) };
    void k.fly(k.bit('angmote', at, from.w * (0.14 + (i % 3) * 0.05)), [
      { opacity: 0, scale: 0.3 },
      { opacity: 1, scale: 1.2, offset: 0.25 },
      { opacity: 0, scale: 0.2, translate: '0 14px' },
    ], { duration: 560, delay: ms * 0.55 * t });
  }
  setTimeout(() => {
    const hit = { x: from.x + (to.x - from.x) * 0.85, y: from.y + (to.y - from.y) * 0.85 };
    void k.ring(hit, '#ffe9ac', from.w * 1.4, 460);
    shed(hit, from.w * 0.8, 5);
  }, ms * 0.55);
  await k.lunge(source, target, { ms, arc, share: 0.85 });
}

export async function bounce(blocker: HTMLElement, flyer: Element): Promise<void> {
  const up = k.delta(blocker, flyer, 0.35);
  const c = k.centre(blocker);
  await k.run(blocker, [{ translate: '0 0' }, { translate: k.px(up) }], { duration: 220, easing: 'ease-out', fill: 'forwards' });
  k.sound('clank');
  const top = { x: c.x + up.x, y: c.y + up.y - c.h / 2 };
  void k.ring(top, '#ffe9ac', c.w * 1.3, 400);
  shed(top, c.w * 0.8, 5);
  await k.run(blocker, [{ translate: k.px(up) }, { translate: '0 0', offset: 0.6 }, { translate: '0 -10px', offset: 0.8 }, { translate: '0 0' }], { duration: 420, easing: 'ease-in' });
  for (const a of blocker.getAnimations()) if (a.effect?.getTiming().fill === 'forwards') a.cancel();
}
