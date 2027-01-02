// Still artwork is painted once into an offscreen canvas and stamped after that. Without a
// document (tests) the painter just draws straight onto the target.
import type { G } from './paint.js';

interface Entry {
  canvas: HTMLCanvasElement;
  pixels: number;
}

const cache = new Map<string, Entry>();
/** About 128 MB of RGBA; the least recently used go first. */
const LIMIT = 32_000_000;
let held = 0;

/** Lets all of it go: called when the chests are closed, so that a game does not carry it along. */
export function dropSprites(): void {
  cache.clear();
  held = 0;
}

export function sprite(
  ctx: G, key: string, x0: number, y0: number, x1: number, y1: number, res: number,
  paint: (g: G) => void, at?: { x: number; y: number; scale: number },
): void {
  const k = at?.scale ?? 1;
  const ox = at?.x ?? 0;
  const oy = at?.y ?? 0;
  const entry = typeof document === 'undefined' ? null : lookup(`${key}@${res}`, x0, y0, x1, y1, res, paint);
  if (entry) {
    ctx.drawImage(entry.canvas, ox + x0 * k, oy + y0 * k, (x1 - x0) * k, (y1 - y0) * k);
    return;
  }
  ctx.save();
  ctx.translate(ox, oy);
  ctx.scale(k, k);
  paint(ctx);
  ctx.restore();
}

function lookup(key: string, x0: number, y0: number, x1: number, y1: number, res: number, paint: (g: G) => void): Entry | null {
  const found = cache.get(key);
  if (found) {
    cache.delete(key);
    cache.set(key, found);
    return found;
  }
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.ceil((x1 - x0) * res));
  canvas.height = Math.max(1, Math.ceil((y1 - y0) * res));
  const g = canvas.getContext('2d');
  if (!g) return null;
  g.setTransform(canvas.width / (x1 - x0), 0, 0, canvas.height / (y1 - y0), (-x0 * canvas.width) / (x1 - x0), (-y0 * canvas.height) / (y1 - y0));
  paint(g);
  const entry = { canvas, pixels: canvas.width * canvas.height };
  cache.set(key, entry);
  held += entry.pixels;
  for (const [old, e] of cache) {
    if (held <= LIMIT || old === key) break;
    cache.delete(old);
    held -= e.pixels;
  }
  return entry;
}
