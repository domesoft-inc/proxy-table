// The watcher's view of the players' mice: a see-through pointer with the player's name, in their
// colour, over whatever they are over (aim.ts), with that card or pile lit up. It lies over the
// table and takes no clicks.
import type { Aim } from '@proxytable/shared';
import { placeOf, seatsAcross, type Place } from './aim.js';
import { cardBack } from './cardFace.js';
import { cardSize } from './cardSize.js';
import { h, setChildren, setText } from './dom.js';
import { previewSize } from './hoverZoom.js';

export interface Ghost {
  seat: number;
  name: string;
  aim: Aim;
  /** Also show the card they are on, large, beside the pointer. */
  preview: boolean;
  /** That card at the size of one's own enlarged card. */
  large?: boolean;
}

interface Mark {
  element: HTMLElement;
  name: HTMLElement;
  preview: HTMLElement;
  shown: string;
  /** The card they are dragging, carried by the pointer. */
  drag: HTMLElement;
  dragged: string | null;
}

/** Places worth lighting up when the pointer is on no card: the piles. */
const LIT_ZONES: readonly string[] = ['library', 'graveyard', 'exile', 'command'];

/** The room the card preview needs beside the pointer (see .ghost-preview). */
const PREVIEW_WIDTH = 180;
const PREVIEW_HEIGHT = 260;

/** As large as the card under one's own pointer is shown. */
function largeSize(): { width: number; height: number } {
  const viewport = { width: globalThis.innerWidth || 1280, height: globalThis.innerHeight || 800 };
  return previewSize(cardSize(viewport.height), viewport);
}

export class GhostLayer {
  readonly element = h('div.ghosts', { ariaHidden: 'true' });
  private readonly marks = new Map<number, Mark>();
  private lit: HTMLElement[] = [];

  /** `inWindow`: where an aim at one of the watched player's open windows is (mirror.ts). */
  show(root: HTMLElement, ghosts: readonly Ghost[], art: (iid: string) => HTMLElement | null, inWindow: (aim: Aim) => Place | null = () => null): void {
    for (const el of this.lit) {
      el.classList.remove('pov-point', 'pov-dragged');
      delete el.dataset.ghost;
    }
    this.lit = [];
    const drawn: HTMLElement[] = [];
    // One look through the table for all the pointers.
    const across = ghosts.some((g) => g.aim.zone !== 'panel') ? seatsAcross(root) : new Set<number>();
    for (const ghost of ghosts) {
      const windowed = ghost.aim.zone === 'panel';
      const place = windowed ? inWindow(ghost.aim) : placeOf(root, ghost.aim);
      if (!place) continue;
      const mark = this.mark(ghost.seat);
      setText(mark.name, ghost.name);
      // The same element moves, so that it glides from place to place.
      mark.element.style.transform = `translate(${Math.round(place.x)}px, ${Math.round(place.y)}px)`;
      // The preview hangs below and to the right; near those edges it goes the other way.
      const room = ghost.large ? largeSize() : null;
      mark.element.classList.toggle('near-bottom', place.y > (globalThis.innerHeight || Infinity) - (room?.height ?? PREVIEW_HEIGHT));
      // A player on the far side is a dot: only the look differs, never the place.
      mark.element.classList.toggle('across', !windowed && across.has(ghost.seat));
      mark.element.classList.toggle('near-right', place.x > (globalThis.innerWidth || Infinity) - (room?.width ?? PREVIEW_WIDTH));
      const size = ghost.large ? largeSize() : null;
      mark.preview.classList.toggle('large', size !== null);
      Object.assign(mark.preview.style, { width: size ? `${size.width}px` : '', height: size ? `${size.height}px` : '' });
      const held = ghost.aim.drag ?? null;
      if (held !== mark.dragged) {
        setChildren(mark.drag, held === null ? [] : [(held && art(held)) || cardBack()]);
        mark.dragged = held;
      }
      mark.drag.hidden = held === null;
      if (held !== null) {
        const width = cardSize(globalThis.innerHeight || 800);
        Object.assign(mark.drag.style, { width: `${width}px`, height: `${Math.round(width * 1.4)}px` });
        const source = held ? root.querySelector?.<HTMLElement>(`[data-iid="${CSS.escape(held)}"]`) : null;
        if (source) {
          source.classList.add('pov-dragged');
          this.lit.push(source);
        }
      }
      const wanted = held === null && ghost.preview && ghost.aim.iid !== undefined ? ghost.aim.iid : '';
      if (wanted !== mark.shown) {
        const picture = wanted ? art(wanted) : null;
        setChildren(mark.preview, picture ? [picture] : []);
        mark.shown = picture ? wanted : '';
      }
      mark.preview.hidden = mark.shown === '';
      drawn.push(mark.element);
      if (windowed) continue; // the copy lights itself up
      if (place.el.dataset.iid !== undefined || place.el.classList.contains('opp-hand-slot') || LIT_ZONES.includes(ghost.aim.zone)) {
        place.el.classList.add('pov-point');
        place.el.dataset.ghost = String(ghost.seat % 6);
        this.lit.push(place.el);
      }
    }
    setChildren(this.element, drawn);
  }

  private mark(seat: number): Mark {
    let mark = this.marks.get(seat);
    if (!mark) {
      const name = h('span.ghost-name');
      const preview = h('div.ghost-preview.card');
      preview.hidden = true;
      const drag = h('div.ghost-drag.card');
      drag.hidden = true;
      mark = { element: h('div.ghost-cursor', { dataset: { ghost: String(seat % 6) } }, drag, h('span.ghost-arrow'), name, preview), name, preview, shown: '', drag, dragged: null };
      this.marks.set(seat, mark);
    }
    return mark;
  }
}
