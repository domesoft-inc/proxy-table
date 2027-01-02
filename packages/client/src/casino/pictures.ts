// The casino's pictures. The games name what is on a reel or a card by an emoji; this is the picture
// shown for it. The pictures are rendered ones, kept as files beside this.
import { make } from '../progress/ui.js';

const FILES = import.meta.glob('./art/icons/*.webp', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;

const NAMES: Record<string, readonly [file: string, name: string]> = {
  '🍕': ['roll', 'Pizza roll'], '👑': ['crown', 'Crown'], '🔥': ['flame', 'Flame'], '🧀': ['cheese', 'Cheese'], '🌶️': ['pepper', 'Pepper'], '🃏': ['joker', 'Joker'],
  '💰': ['money', 'Money'], '🎁': ['chest', 'Chest'],
  '🧙': ['wizard', 'Wizard hat'], '💧': ['drop', 'Water'], '🌳': ['tree', 'Tree'], '☀️': ['sun', 'Sun'], '💀': ['skull', 'Skull'], '🔮': ['orb', 'Crystal ball'],
  '🐉': ['dragon', 'Dragon'], '⚔️': ['swords', 'Swords'], '🛡️': ['shield', 'Shield'], '🏹': ['bow', 'Bow'], '📜': ['scroll', 'Scroll'], '🗡️': ['dagger', 'Dagger'],
  '🏀': ['ball', 'Basketball'], '🏆': ['trophy', 'Trophy'], '👟': ['sneaker', 'Sneaker'], '🥇': ['medal', 'Medal'], '🔔': ['bell', 'Bell'], '📣': ['horn', 'Megaphone'],
  '🦅': ['eagle', 'Eagle'], '🗽': ['liberty', 'Statue of Liberty'], '🎆': ['fireworks', 'Fireworks'], '⭐': ['star', 'Star'], '🍔': ['burger', 'Burger'], '🤠': ['hat', 'Cowboy hat'],
};

/** Kept, so that the browser holds on to what was fetched. */
let ready: HTMLImageElement[] = [];
/** Fetches and unpacks every picture ahead of time: one must be there the moment it is uncovered. */
export function preloadPictures(): void {
  if (ready.length) return;
  ready = Object.values(FILES).map((url) => {
    const img = new Image();
    img.src = url;
    void img.decode?.().catch(() => undefined);
    return img;
  });
}

export const pictureName = (icon: string): string => NAMES[icon]?.[1] ?? icon;

/** Where the picture for an icon is kept; '' for one without. */
export function pictureUrl(icon: string): string {
  const file = NAMES[icon]?.[0];
  return (file && FILES[`./art/icons/${file}.webp`]) || '';
}

/** `alt` '' where words beside it already say what it is. */
export function picture(icon: string, className = '', alt = pictureName(icon)): HTMLElement {
  const img = make('img', `cs-pic${className ? ` ${className}` : ''}`);
  img.setAttribute('src', pictureUrl(icon));
  img.setAttribute('alt', alt);
  img.setAttribute('draggable', 'false');
  return img;
}
