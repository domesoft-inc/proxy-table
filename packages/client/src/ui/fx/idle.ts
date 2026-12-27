// The resting look of each keyword, as layers inside the card's element. All movement is in fx.css,
// which stops it when the Motion setting is Minimal or Off.
import * as flyingLook from './looks/flying.js';
import * as hasteLook from './looks/haste.js';
import * as menaceLook from './looks/menace.js';
import * as reachLook from './looks/reach.js';
import { FX, type FxCard, type FxId } from './spec.js';

/** The looks drawn by their own markup. */
const DRAWN: Partial<Record<FxId, { markup: string; behind: boolean }>> = { flying: flyingLook, haste: hasteLook, menace: menaceLook, reach: reachLook };

/** More than this many animated looks on one card hides the art; the rest show as icons only. */
export const MAX_LOOKS = 2;
/** The demo playground raises this to show every look at once. */
export const limits = { looks: MAX_LOOKS };

/** How many pieces each look is made of (particles, links, wings). */
const PIECES: Partial<Record<FxId, number>> = {
  deathtouch: 5, indestructible: 5,  trample: 3, landwalk: 5,
  banding: 2, fear: 2, enchant: 2, siphon: 6,
};

const TINT: Readonly<Record<string, string>> = { white: '#f5eeca', blue: '#4aa8ff', black: '#8a6bb0', red: '#ff5a48', green: '#4fd06a' };
const LETTER: Readonly<Record<string, string>> = { W: 'white', U: 'blue', B: 'black', R: 'red', G: 'green' };
const TERRAIN: Readonly<Record<string, string>> = { island: '#4ac4ff', forest: '#5fc46a', swamp: '#8a7ab8', mountain: '#e0764a', plains: '#efe3a0', desert: '#d8b46a', land: '#b9a27a' };

export function tintOf(word: string | undefined): string {
  return TINT[LETTER[word ?? ''] ?? word ?? ''] ?? '#c9c9d6';
}

export function terrainOf(land: string | null): string {
  return TERRAIN[land ?? 'land'] ?? TERRAIN.land!;
}

function span(className: string): HTMLElement {
  const el = document.createElement('span');
  el.className = className;
  return el;
}

/** The end of `data-fx` on a card that shows its keywords as icons alone. */
const PLAIN = '|plain';

/** Takes what `decorate` put on the card off it: the looks alone, or the icons too. */
function strip(card: HTMLElement, icons: boolean): void {
  for (const child of Array.from(card.childNodes) as Element[]) {
    if (child.classList?.contains('kwfx') || (icons && child.classList?.contains('kwicons'))) child.remove();
  }
  for (const id of card.className.split(' ')) if (id.startsWith('has-fx-')) card.classList.remove(id);
}

/** Takes the looks off a card now and leaves its icons, as `decorate` with `looks: false` would. */
export function plain(card: HTMLElement): void {
  const key = card.dataset.fx;
  if (key === undefined || key.endsWith(PLAIN)) return;
  strip(card, false);
  card.dataset.fx = key + PLAIN;
}

/**
 * Puts a card's looks on its element, replacing what was there. Unchanged keywords are left alone,
 * so a redraw of the table never restarts an animation. Without `looks` the card gets the icons
 * and nothing that is drawn round it or moves.
 */
export function decorate(card: HTMLElement, fx: FxCard, colors: readonly string[] = [], { looks: withLooks = true }: { looks?: boolean } = {}): void {
  const key = fx.ids.join(' ') + '|' + fx.protection.join(' ') + '|' + (fx.land ?? '') + '|' + colors.join('') + (withLooks ? '' : PLAIN);
  if (card.dataset.fx === key || (card.dataset.fx === undefined && fx.ids.length === 0)) return;
  strip(card, true);
  if (fx.ids.length === 0) {
    delete card.dataset.fx;
    return;
  }
  card.dataset.fx = key;
  const box = span('kwfx');
  const back = span('kwfx behind');
  const icons = span('kwicons');
  // Flash has no resting look.
  const looks = withLooks ? fx.ids.filter((id) => id !== 'flash') : [];
  for (const id of looks.slice(0, limits.looks)) {
    const layer = span('fx fx-' + id);
    for (let i = 0; i < (PIECES[id] ?? 0); i++) {
      const piece = span('p');
      piece.style.setProperty?.('--i', String(i));
      layer.append(piece);
    }
    if (id === 'protection') layer.style.setProperty?.('--tint', tintOf(fx.protection[0]));
    if (id === 'intimidate') layer.style.setProperty?.('--tint', tintOf(colors[0]));
    if (id === 'landwalk') layer.style.setProperty?.('--tint', terrainOf(fx.land));
    const drawn = DRAWN[id];
    if (drawn?.markup) layer.innerHTML = drawn.markup;
    (drawn?.behind ? back : box).append(layer);
    card.classList.add('has-fx-' + id);
  }
  for (const id of fx.ids) {
    const icon = span('kwicon');
    icon.textContent = FX[id].icon;
    icon.title = FX[id].name;
    icons.append(icon);
  }
  if (withLooks) card.append(back, box, icons);
  else card.append(icons);
}
