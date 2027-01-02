// The chain from an enchantment (or anything else put on a card) to what it is on, whoever's that is.
// cards.ts marks each card with what it is on (data-on, or data-on-seat for a player); this draws one
// chain for each over the table, on both kinds of table. It never takes a click.
import { eachBelow } from './dom.js';
import { registerTableFeature } from './tableFeatures.js';

export interface ChainPair {
  from: HTMLElement;
  to: HTMLElement;
}

const SVG = 'http://www.w3.org/2000/svg';
/** After the last change: by then a card has finished sliding or turning. */
const SETTLE_MS = 350;

/** Every chain the table below `root` calls for: both ends must be on screen. */
export function chainPairs(root: HTMLElement): ChainPair[] {
  const cards = new Map<string, HTMLElement>();
  const seats = new Map<string, HTMLElement>();
  const tied: HTMLElement[] = [];
  const note = (el: HTMLElement): void => {
    const data = el.dataset;
    if (data?.iid) cards.set(data.iid, el);
    if (data?.lifeSeat !== undefined) seats.set(data.lifeSeat, el);
    if (data?.on || data?.onSeat) tied.push(el);
  };
  note(root);
  eachBelow(root, note);
  return tied.flatMap((from) => {
    const to = from.dataset.on ? cards.get(from.dataset.on) : seats.get(from.dataset.onSeat!);
    return to && to !== from ? [{ from, to }] : [];
  });
}

type Point = { x: number; y: number };

/** A slightly slack chain between two points, as an SVG path. */
export function chainPath(a: Point, b: Point): string {
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  const sag = Math.min(40, length * 0.12);
  const r = (n: number): string => n.toFixed(1);
  return `M${r(a.x)} ${r(a.y)} Q${r((a.x + b.x) / 2)} ${r((a.y + b.y) / 2 + sag)} ${r(b.x)} ${r(b.y)}`;
}

export interface ChainDrawing {
  /** The table has been drawn again: now, on the next frame, and once more when it has settled. */
  changed(): void;
  /** The table scrolled: once on the next frame, however many times it is told before then. */
  moved(): void;
  stop(): void;
}

/**
 * When the chains are drawn. Each drawing walks and measures the whole table, so a burst of
 * scrolling draws once a frame, and a change does not ask for a frame that is already coming.
 */
export function chainDrawing(draw: () => void, frame: ((fn: () => void) => unknown) | null = typeof requestAnimationFrame === 'function' ? requestAnimationFrame : null): ChainDrawing {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let coming = false;
  let stopped = false;
  const nextFrame = (): void => {
    if (coming) return;
    if (!frame) return draw();
    coming = true;
    frame(() => {
      coming = false;
      if (!stopped) draw();
    });
  };
  return {
    changed() {
      draw();
      if (frame) nextFrame();
      clearTimeout(timer);
      timer = setTimeout(draw, SETTLE_MS);
    },
    moved: nextFrame,
    stop() {
      stopped = true;
      clearTimeout(timer);
    },
  };
}

registerTableFeature(({ root, main }) => {
  if (typeof document.createElementNS !== 'function') return {};
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('class', 'chains');
  svg.setAttribute('aria-hidden', 'true');
  root.append(svg);
  let chained: HTMLElement[] = [];

  const draw = (): void => {
    // Asking the browser for one tie is far cheaper than the walk over every card of the table.
    const pairs = root.querySelector('[data-on], [data-on-seat]') ? chainPairs(root) : [];
    // Nothing is on anything, now or last time: nothing to measure and nothing to take away.
    if (pairs.length === 0 && chained.length === 0 && svg.childNodes.length === 0) return;
    for (const el of chained) el.classList.remove('chained');
    chained = pairs.map((p) => p.to);
    for (const el of chained) el.classList.add('chained');
    const origin = root.getBoundingClientRect();
    const paths: SVGElement[] = [];
    for (const { from, to } of pairs) {
      const f = from.getBoundingClientRect();
      const t = to.getBoundingClientRect();
      if (!(f.width > 0 && t.width > 0)) continue;
      // A card tucked under its host shows its left edge only: the chain starts there.
      const overlapping = f.left < t.right && t.left < f.right && f.top < t.bottom && t.top < f.bottom;
      const a = { x: f.left - origin.left + (overlapping ? 6 : f.width / 2), y: f.top - origin.top + f.height / 2 };
      const b = { x: t.left - origin.left + t.width / 2, y: t.top - origin.top + t.height / 2 };
      for (const cls of ['chain-metal', 'chain-hole']) {
        const path = document.createElementNS(SVG, 'path');
        path.setAttribute('class', cls);
        path.setAttribute('d', chainPath(a, b));
        paths.push(path);
      }
    }
    svg.replaceChildren(...paths);
  };
  const drawing = chainDrawing(draw);
  // A window that changes size may still be settling a moment later; a scroll is where it is.
  const resized = (): void => drawing.changed();
  const scrolled = (): void => drawing.moved();
  window.addEventListener?.('resize', resized);
  main.addEventListener('scroll', scrolled, true);
  const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(resized) : null;
  observer?.observe(main);
  return {
    update: () => drawing.changed(),
    destroy: () => {
      drawing.stop();
      window.removeEventListener?.('resize', resized);
      observer?.disconnect();
      svg.remove();
    },
  };
});
