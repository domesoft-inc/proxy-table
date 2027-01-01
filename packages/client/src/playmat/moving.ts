// How a moving mat is shown: as itself while the Motion setting is Full, otherwise as one still frame.
import { motionLevel } from '../ui/motion.js';

/** Makes a still data: URL of a moving picture's first frame, or null when the browser cannot. */
export type StillMaker = (data: string) => Promise<string | null>;

/** More than a table has seats; the oldest goes first. */
const KEPT = 8;

const bytesOf = (data: string): Blob => {
  const [head, base64] = data.split(',') as [string, string];
  return new Blob([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))], { type: head.slice(5, head.indexOf(';')) });
};

let makeStill: StillMaker = async (data) => {
  const bitmap = await createImageBitmap(bytesOf(data));
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  canvas.getContext('2d')?.drawImage(bitmap, 0, 0);
  bitmap.close();
  return canvas.toDataURL('image/png');
};

/** For tests, which have no canvas. */
export function useStillMaker(maker: StillMaker): void {
  makeStill = maker;
}

/** Short addresses for the pictures, so the style on the page does not hold megabytes. */
const playing = new Map<string, string>();
/** Null while the frame is being made, or when it could not be. */
const stills = new Map<string, string | null>();
const listeners = new Set<() => void>();

/** A still frame has been made: paint again. */
export function onStill(fn: () => void): () => void {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}

function keep<T>(map: Map<string, T>, key: string, value: T, drop?: (old: T) => void): void {
  map.set(key, value);
  for (const [other, old] of map) {
    if (map.size <= KEPT) break;
    map.delete(other);
    drop?.(old);
  }
}

/** What to draw for the moving picture `data` now; null for nothing yet. */
export function movingUrl(data: string): string | null {
  if (motionLevel() === 'full') {
    let url = playing.get(data);
    if (url === undefined) keep(playing, data, (url = URL.createObjectURL(bytesOf(data))), (old) => URL.revokeObjectURL(old));
    return url;
  }
  const still = stills.get(data);
  if (still !== undefined) return still;
  keep(stills, data, null);
  void makeStill(data)
    .catch(() => null)
    .then((made) => {
      // Newer mats may have taken its place while it was being made.
      if (made === null || !stills.has(data)) return;
      stills.set(data, made);
      for (const fn of [...listeners]) fn();
    });
  return null;
}
