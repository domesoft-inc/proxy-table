// The crate reel: a strip of prizes runs past a marker and slows to a stop on yours.
import { audioContext } from '../../audio/context.js';
import { gainFor } from '../../audio/volumes.js';

export interface Tile {
  name: string;
  color: string;
  picture: HTMLElement;
}

const WIDTH = 132;
export const LENGTH = 56;
export const LAND = 49;
export const SPIN_MS = 6200;

/** The click as a tile passes the marker. */
function tick(): void {
  const volume = gainFor('cards');
  const audio = volume > 0 ? audioContext() : null;
  if (!audio) return;
  // The context may have been made before the first click, by something else: wake it.
  if (audio.state !== 'running') void audio.resume().catch(() => undefined);
  const osc = audio.createOscillator();
  const gain = audio.createGain();
  osc.type = 'square';
  osc.frequency.value = 1500;
  gain.gain.setValueAtTime(0.1 * volume, audio.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + 0.03);
  osc.connect(gain).connect(audio.destination);
  osc.start();
  osc.stop(audio.currentTime + 0.035);
}

export interface Reel {
  element: HTMLElement;
  /** Moves to where it should be `t` milliseconds after it started; true once it has stopped. */
  at(t: number): boolean;
}

/** `tiles` holds LENGTH prizes; the one at LAND is the one it stops on. */
export function reel(tiles: readonly Tile[]): Reel {
  const element = document.createElement('div');
  element.className = 'cr-reel';
  const strip = document.createElement('div');
  strip.className = 'cr-strip';
  for (const { name, color, picture } of tiles) {
    const tile = document.createElement('div');
    tile.className = 'cr-tile';
    tile.style.setProperty('--tier', color);
    const frame = document.createElement('div');
    frame.className = 'cr-picture';
    frame.append(picture);
    const label = document.createElement('b');
    label.textContent = name;
    tile.append(frame, label);
    strip.append(tile);
  }
  const marker = document.createElement('div');
  marker.className = 'cr-marker';
  element.append(strip, marker);
  // Anywhere on the winning tile, so it does not always stop dead centre.
  const inside = 0.12 + Math.random() * 0.76;
  let passed = -1;
  return {
    element,
    at(t) {
      const k = Math.min(1, Math.max(0, t / SPIN_MS));
      const half = element.clientWidth / 2;
      const x = (LAND * WIDTH + WIDTH * inside - half) * (1 - (1 - k) ** 4.5);
      strip.style.transform = `translateX(${-x}px)`;
      const under = Math.floor((x + half) / WIDTH);
      if (under !== passed && k < 1) {
        passed = under;
        tick();
      }
      if (k < 1) return false;
      strip.children[LAND]?.classList.add('won');
      return true;
    },
  };
}
