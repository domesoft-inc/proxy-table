// Each opponent's hand as a count and a row of card backs on their seat plate. Only the hand count
// is used: a back carries no id, name, art or anything else about a card.
import './opponentHand.css';
import type { PlayerView } from '@proxytable/shared';
import { cardBack } from './cardFace.js';
import { h, setText } from './dom.js';
import { motionLevel } from './motion.js';
import { registerTableFeature } from './tableFeatures.js';
import { MAX_OPPONENTS, opponentsOf } from './viewModel.js';

/** More backs than this overlap into a solid block anyway; the badge has the true count. */
const MAX_BACKS = 30;
const LEAVE_MS = 220;

let held = false;

/** The connection dropped: what differs in the next state is catching up, so do not animate it. */
export function holdHandAnimation(): void {
  held = true;
}

interface Strip {
  element: HTMLElement;
  count: HTMLElement;
  fan: HTMLElement;
  backs: HTMLElement[];
}

function createStrip(): Strip {
  const count = h('span.opp-hand-count', { title: 'Cards in hand' });
  const fan = h('div.opp-hand-fan');
  return { element: h('div.opp-hand', null, count, fan), count, fan, backs: [] };
}

function resize(strip: Strip, size: number, animate: boolean): void {
  while (strip.backs.length < size) {
    const slot = h('div.opp-hand-slot', null, cardBack());
    if (animate) slot.classList.add('entering');
    strip.backs.push(slot);
    strip.fan.append(slot);
  }
  while (strip.backs.length > size) {
    const slot = strip.backs.pop()!;
    if (animate) {
      slot.classList.add('leaving');
      setTimeout(() => slot.remove(), LEAVE_MS);
    } else slot.remove();
  }
}

registerTableFeature(({ opponentArea }) => {
  const strips = new Map<number, Strip>();
  held = false;
  return {
    update(view: PlayerView, previous: PlayerView | null) {
      const still = previous === null || held || motionLevel() !== 'full';
      // A redraw of the same state does not use up the hold.
      if (view !== previous) held = false;
      for (const p of opponentsOf(view).slice(0, MAX_OPPONENTS)) {
        // The plate has a place for the hand; an area without one gets it under its heading.
        const area = opponentArea(p.seat);
        const place = area?.querySelector<HTMLElement>('.plate-hand') ?? area;
        if (!area || !place) continue;
        let strip = strips.get(p.seat);
        const fresh = !strip || strip.element.parentNode !== place;
        if (!strip || fresh) {
          strip = createStrip();
          strips.set(p.seat, strip);
          if (place === area) area.insertBefore(strip.element, area.childNodes[1] ?? null);
          else place.append(strip.element);
        }
        setText(strip.count, String(p.handCount));
        resize(strip, Math.min(p.handCount, MAX_BACKS), !still && !fresh);
      }
    },
  };
});
