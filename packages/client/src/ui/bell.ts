// A bell on every other player's plate: ring it to get their attention. Everyone sees the plate
// flash; the chime is for the two it concerns, and for those who only watch. The server limits how often it can be rung.
import type { PlayerView, ServerMsg } from '@proxytable/shared';
import { audio } from '../audio/engine.js';
import { onServerMessage } from '../net/serverBus.js';
import './bell.css';
import { h } from './dom.js';
import { registerTableFeature } from './tableFeatures.js';

const FLASH_MS = 1600;

export const bellFor = (seat: number, mySeat: number, watching: boolean): boolean => !watching && seat !== mySeat;

/** What a message from the server means for the bell, or null when it is not about it. */
export function ringFor(m: ServerMsg, mySeat: number, watching: boolean): { seat: number; chime: boolean } | null {
  if (m.t !== 'cue' || m.cue !== 'ding') return null;
  return { seat: m.to, chime: watching || (m.to === mySeat || m.from === mySeat) };
}

registerTableFeature(({ root, opponentArea }, ui) => {
  const bells = new Map<number, HTMLElement>();
  const watching = (): boolean => ui.rules?.spectator === true || ui.pov !== undefined || (ui.view.seat as number | null) === null;
  const plate = (seat: number): HTMLElement | null | undefined =>
    opponentArea(seat)?.querySelector<HTMLElement>('.seat-plate') ?? root.querySelector<HTMLElement>(`.seat-area[data-seat="${seat}"] .seat-plate`);
  const off = onServerMessage((m) => {
    const ring = ringFor(m, ui.view.seat, watching());
    if (!ring) return;
    const target = plate(ring.seat);
    if (target) {
      target.classList.remove('dinged');
      // Read so that the animation starts again when one ring follows another.
      void target.offsetWidth;
      target.classList.add('dinged');
      setTimeout(() => target.classList.remove('dinged'), FLASH_MS);
    }
    if (ring.chime) audio().play(['ding']);
  });
  return {
    update(view: PlayerView) {
      for (const p of view.players) {
        const at = plate(p.seat);
        let bell = bells.get(p.seat);
        if (!at || !bellFor(p.seat, view.seat, watching())) {
          bell?.remove();
          continue;
        }
        if (!bell) {
          const seat = p.seat;
          bell = h('button.btn.ghost.small.bell', { type: 'button', onclick: () => void ui.send({ t: 'ding', seat }) }, '🔔');
          bells.set(seat, bell);
        }
        bell.title = `Ring ${p.name}'s bell`;
        bell.setAttribute('aria-label', bell.title);
        if (bell.parentNode !== at) at.append(bell);
      }
    },
    destroy() {
      off();
      for (const bell of bells.values()) bell.remove();
    },
  };
});
