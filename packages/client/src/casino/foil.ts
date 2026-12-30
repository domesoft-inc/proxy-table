// The silver over a scratch card: drawn on a canvas, rubbed away along the pointer. Which places are
// uncovered is worked out from the strokes themselves, so it needs no reading back of pixels.
import { rasp } from './sound.js';
import { make } from '../progress/ui.js';

/** The canvas's own size; the page scales it. */
export const FOIL = 300;
const BRUSH = 22;
/** Each place is tested at this many points across and down. */
const POINTS = 7;
/** How much of a place has to be rubbed off before it counts as scratched. */
const ENOUGH = 0.5;

export interface Foil {
  element: HTMLElement;
  /** A fresh silver coat. */
  cover(): void;
  /** Takes the silver off one place (the keyboard's way, and Scratch all). */
  clear(place: number): void;
}

/** `begun` on every stroke; `opened` once for each of the nine places rubbed clear. */
export function foil(begun: () => void, opened: (place: number) => void): Foil {
  const canvas = make('canvas', 'cs-foil') as HTMLCanvasElement;
  canvas.setAttribute('aria-hidden', 'true');
  canvas.width = canvas.height = FOIL;
  const ink = (): CanvasRenderingContext2D | null => canvas.getContext?.('2d') ?? null;
  const size = FOIL / 3;
  let rubbed: Set<number>[] = [];
  let done = new Set<number>();
  let last: [number, number] | null = null;

  function rub([x1, y1]: [number, number]): void {
    const [x0, y0] = last ?? [x1, y1];
    last = [x1, y1];
    const c = ink();
    if (c) {
      c.globalCompositeOperation = 'destination-out';
      c.lineCap = 'round';
      c.lineJoin = 'round';
      c.lineWidth = BRUSH * 2;
      c.beginPath();
      c.moveTo(x0, y0);
      c.lineTo(x1 + 0.01, y1);
      c.stroke();
      // Flakes come away unevenly.
      for (let i = 0; i < 10; i++) {
        c.beginPath();
        c.arc(x1 + (Math.random() - 0.5) * BRUSH * 2.6, y1 + (Math.random() - 0.5) * BRUSH * 2.6, 1 + Math.random() * 3.5, 0, Math.PI * 2);
        c.fill();
      }
    }
    const dx = x1 - x0;
    const dy = y1 - y0;
    const length = dx * dx + dy * dy || 1;
    for (let place = 0; place < 9; place++) {
      if (done.has(place)) continue;
      for (let k = 0; k < POINTS * POINTS; k++) {
        const px = ((place % 3) + ((k % POINTS) + 0.5) / POINTS) * size;
        const py = (Math.floor(place / 3) + (Math.floor(k / POINTS) + 0.5) / POINTS) * size;
        const t = Math.max(0, Math.min(1, ((px - x0) * dx + (py - y0) * dy) / length));
        if (Math.hypot(px - x0 - t * dx, py - y0 - t * dy) <= BRUSH) rubbed[place]!.add(k);
      }
      if (rubbed[place]!.size >= POINTS * POINTS * ENOUGH) {
        clear(place);
        opened(place);
      }
    }
  }

  function at(e: PointerEvent): [number, number] {
    const box = canvas.getBoundingClientRect();
    return [((e.clientX - box.left) / box.width) * FOIL, ((e.clientY - box.top) / box.height) * FOIL];
  }
  canvas.addEventListener('pointerdown', (e) => {
    const p = e as PointerEvent;
    canvas.setPointerCapture?.(p.pointerId);
    last = null;
    begun();
    rasp(0.6);
    rub(at(p));
  });
  canvas.addEventListener('pointermove', (e) => {
    const p = e as PointerEvent;
    if (p.buttons & 1) {
      rasp(Math.min(1, Math.hypot(p.movementX ?? 0, p.movementY ?? 0) / 30));
      rub(at(p));
    }
    else last = null;
  });
  canvas.addEventListener('pointerup', () => (last = null));

  function clear(place: number): void {
    done.add(place);
    ink()?.clearRect((place % 3) * size, Math.floor(place / 3) * size, size, size);
  }

  function cover(): void {
    rubbed = Array.from({ length: 9 }, () => new Set<number>());
    done = new Set();
    last = null;
    const c = ink();
    if (!c) return;
    c.globalCompositeOperation = 'source-over';
    const silver = c.createLinearGradient(0, 0, FOIL, FOIL);
    ['#8d939d', '#e6eaf0', '#a7adb8', '#f3f5f8', '#8d939d', '#cfd4dc'].forEach((colour, i, all) => silver.addColorStop(i / (all.length - 1), colour));
    c.fillStyle = silver;
    c.fillRect(0, 0, FOIL, FOIL);
    // The grain of the coating, and the words printed on it.
    for (let i = 0; i < 2600; i++) {
      c.fillStyle = Math.random() < 0.5 ? 'rgba(255,255,255,0.35)' : 'rgba(40,44,54,0.22)';
      c.fillRect(Math.random() * FOIL, Math.random() * FOIL, 1.5, 1.5);
    }
    c.fillStyle = 'rgba(70,74,86,0.55)';
    c.font = 'bold 17px system-ui, sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    for (let place = 0; place < 9; place++) c.fillText('SCRATCH', (place % 3 + 0.5) * size, (Math.floor(place / 3) + 0.5) * size);
  }

  return { element: canvas, cover, clear };
}
